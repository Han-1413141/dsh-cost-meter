// Personal China Token Plan. The console token belongs to one refresh only.
// Protocol: modelstudioai/cli, packages/core/src/console/gateway.ts and
// packages/commands/src/commands/usage/token-plan.ts.
import { resolveAliyunCredentials, signAliyunRequest } from './aliyun-balance.js'
import { fetchWithRetry, readJsonBounded } from './net.js'

const TOKEN_ENDPOINT = 'https://modelstudio.cn-beijing.aliyuncs.com/modelstudio/cli/generateAccessToken'
const USAGE_API = 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage'
const USAGE_ENDPOINT = 'https://bailian-cs.console.aliyun.com/cli/api.json?action=BroadScopeAspnGateway&product=sfm_bailian&api=' + encodeURIComponent(USAGE_API)
const FORM = new URLSearchParams({
  params: JSON.stringify({
    Api: USAGE_API,
    V: '1.0',
    Data: { cornerstoneParam: {
      protocol: 'V2', console: 'ONE_CONSOLE', productCode: 'p_efm',
      switchUserType: 3, consoleSite: 'BAILIAN_ALIYUN',
    } },
  }),
  region: 'cn-beijing',
}).toString()

const MESSAGES = {
  missing: ['请在千问额度卡填写阿里云 RAM AccessKey ID 和 AccessKey Secret。', 'Enter the RAM AccessKey ID and AccessKey Secret on the Qwen quota card.'],
  auth: ['获取百炼临时令牌失败，请检查 RAM 密钥、STS 有效期和系统时间。', 'Could not obtain a Bailian token. Check the RAM credentials, STS expiry and system clock.'],
  permission: ['请检查 RAM 用户的 AliyunTokenPlanReadOnlyAccess、AliyunBSSReadOnlyAccess 及百炼控制台的订阅套餐权限。', 'Check AliyunTokenPlanReadOnlyAccess, AliyunBSSReadOnlyAccess and the Subscribe Plan permission in Model Studio.'],
  invalid: ['百炼未返回有效的个人版 Token Plan 额度，请检查订阅状态。', 'No valid personal Token Plan quota was returned. Check the subscription status.'],
  network: ['阿里云额度查询失败，请稍后刷新。', 'Alibaba Cloud quota request failed. Refresh to retry.'],
  redirect: ['阿里云额度接口发生重定向，已停止请求。', 'Refused a redirect from the Alibaba Cloud quota endpoint.'],
}
function failure(locale, code) {
  return Object.assign(new Error(MESSAGES[code][locale === 'en' ? 1 : 0]), { code, soft: code === 'missing' })
}

export function signQwenTokenRequest(accessKeyId, accessKeySecret, securityToken, { now, nonce } = {}) {
  return signAliyunRequest({
    accessKeyId, accessKeySecret, securityToken, now, nonce,
    endpoint: TOKEN_ENDPOINT, contentType: 'application/json',
    action: 'GenerateCLIAccessToken', version: '2026-02-10',
  })
}

async function post(url, init, locale, { signal, fetchImpl }) {
  let response
  try {
    // A signed request has a one-use nonce. A later refresh signs a new request.
    response = await fetchWithRetry(url, { ...init, method: 'POST', redirect: 'manual', signal },
      { fetchImpl, attempts: 1, timeoutMs: 15000 })
  } catch {
    signal?.throwIfAborted()
    throw failure(locale, 'network')
  }
  if (!response.ok) {
    try { await response.body?.cancel?.() } catch { /* No error body is forwarded to the browser. */ }
    if (response.status >= 300 && response.status < 400) throw failure(locale, 'redirect')
    if (response.status >= 500 || response.status === 429) throw failure(locale, 'network')
    throw failure(locale, url === TOKEN_ENDPOINT ? 'auth' : 'permission')
  }
  try {
    return await readJsonBounded(response, 262144, { signal })
  } catch {
    signal?.throwIfAborted()
    throw failure(locale, url === TOKEN_ENDPOINT ? 'auth' : 'invalid')
  }
}

const amount = value => {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}
const formatCredits = value => value.toLocaleString('en-US', { maximumFractionDigits: 6 })

export function parseQwenAccessKeyUsage(envelope, locale = 'zh') {
  const data = envelope?.data
  const candidates = [envelope, data, data?.DataV2, data?.DataV2?.data, data?.DataV2?.data?.data, data?.data]
  if (candidates.some(item => item?.successResponse === false || item?.success === false || item?.Success === false)) {
    throw failure(locale, 'permission')
  }
  const prefixes = [['per5Hour', 'fiveHour'], ['per1Week', 'weekly'], ['per1Month', 'monthly']]
  const payload = [data?.DataV2?.data?.data, data?.DataV2?.data, data?.data, data]
    .find(item => prefixes.some(([prefix]) => item?.[prefix + 'Percentage'] != null))
  if (!payload) throw failure(locale, 'invalid')
  const windows = {}
  for (const [prefix, name] of prefixes) {
    const ratio = amount(payload[prefix + 'Percentage'])
    if (ratio === undefined || ratio > 1) continue
    const reset = amount(payload[prefix + 'ResetTime'])
    const resetsAt = reset >= 1e12 && reset <= 8640000000000000 ? new Date(reset).toISOString() : ''
    windows[name] = { percent: Math.round(ratio * 1e8) / 1e6, resetsAt }
  }
  if (!Object.keys(windows).length) throw failure(locale, 'invalid')

  // Some plans only expose a ratio. Never infer exact Credits from a rounded ratio.
  const used = amount(payload.per1MonthUsedCredits)
  const total = amount(payload.per1MonthTotalCredits)
  if (windows.monthly && total > 0 && used !== undefined && used <= total) {
    const label = locale === 'en' ? 'Monthly used' : '本月已用'
    windows.monthly.creditUsed = used
    windows.monthlyCredits = { resetsAt: '', text: label + ' ' + formatCredits(used) + ' / ' + formatCredits(total) + ' Credits' }
  }
  return { windows }
}

export async function queryQwenAccessKey(ctx, locale = 'zh', options = {}) {
  options.signal?.throwIfAborted()
  const [id, secret, sts] = await resolveAliyunCredentials(ctx)
  if (!id || !secret) throw failure(locale, 'missing')
  const session = await post(TOKEN_ENDPOINT, signQwenTokenRequest(id, secret, sts), locale, options)
  const token = session?.cliAccessToken ?? session?.data?.cliAccessToken
  if (session?.success === false || session?.successResponse === false || session?.Code && session.Code !== 'Success'
    || typeof token !== 'string' || !token.trim() || /[\r\n]/.test(token)) throw failure(locale, 'auth')
  const result = await post(USAGE_ENDPOINT, {
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Bearer ' + token.trim() },
    body: FORM,
  }, locale, options)
  return parseQwenAccessKeyUsage(result, locale)
}
