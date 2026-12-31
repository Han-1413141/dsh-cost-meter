import { quotaPercent } from './quota-percent.js'
/**
 * Official Bailian CLI bridge (GitHub modelstudioai/cli, npm bailian-cli, `bl` / `bailian`).
 * Credentials remain owned by the CLI (bl auth login --console / --api-key).
 * Reads Token Plan + Coding Plan quota windows through fixed read-only commands.
 */
import { bridgeCode, resolveNpmCli, runCliJson, runCliCommand } from './cli-bridge.js'
import { withBailianLocation, loginOnWindows } from './bailian-windows.js'

export const BAILIAN_TOKEN_PLAN_ARGS = Object.freeze(['usage', 'token-plan', '--output', 'json', '--quiet'])
export const BAILIAN_CODING_PLAN_ARGS = Object.freeze(['usage', 'coding-plan', '--output', 'json', '--quiet'])
export const BAILIAN_TOKEN_PLAN_RAW_ARGS = Object.freeze(['console', 'call', '--api', 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage', '--data', '{}', '--output', 'json', '--quiet'])
export const BAILIAN_AUTH_STATUS_ARGS = Object.freeze(['auth', 'status', '--output', 'json', '--quiet'])
export const BAILIAN_LOGIN_ARGS = Object.freeze(['auth', 'login', '--console'])

const MESSAGES = {
  zh: {
    missing: '未找到百炼 CLI。请在 DSH 所在机器安装 bailian-cli（npm install -g bailian-cli），运行 bl auth login --console，并重启 DSH 以更新 PATH。',
    failed: '百炼 CLI 查询失败，请在 DSH 主机运行 bl usage token-plan 或 bl usage coding-plan 查看错误。',
    timeout: '百炼 CLI 查询超时，请检查网络后刷新。',
    invalid: '百炼 CLI 返回的额度格式无效，请更新 CLI 后重试。',
    unavailable: '百炼 CLI 未返回可识别的计划额度，请检查订阅或更新 CLI 与插件。',
    auth: '百炼 CLI 未登录，请点击"登录"按钮或运行 bl auth login --console 完成授权。',
    loginFailed: '百炼 CLI 登录失败，请在 DSH 主机运行 bl auth login --console 检查后重试。',
    loginTimeout: '百炼 CLI 登录超时。若浏览器没有打开，请在 DSH 主机运行 bl auth login --console --no-browser，在本机打开终端给出的链接，授权后刷新额度。',
    loginBrowser: '无法打开默认浏览器。请在 DSH 主机运行 bl auth login --console --no-browser，在同一台机器上打开终端给出的链接，授权后刷新额度。',
    loginConfig: '百炼 CLI 无法准备配置目录或保存凭据。请检查配置目录和临时目录的写入权限，或将 BAILIAN_CONFIG_DIR 设为本人专用的可写 ASCII 绝对路径，重启 DSH 后重新登录。',
    loginInvalid: '百炼 CLI 登录状态格式无效，请更新 CLI 后重试。',
  },
  en: {
    missing: 'Bailian CLI not found. Install bailian-cli on the DSH host (npm install -g bailian-cli), run bl auth login --console, then restart DSH to refresh PATH.',
    failed: 'Bailian CLI query failed. Run bl usage token-plan or bl usage coding-plan on the DSH host for details.',
    timeout: 'Bailian CLI query timed out. Check the network and refresh.',
    invalid: 'Bailian CLI returned invalid quota data. Update the CLI and retry.',
    unavailable: 'Bailian CLI returned no recognized plan quota. Check the subscription or update the CLI and plugin.',
    auth: 'Bailian CLI not authenticated. Click the "Login" button or run bl auth login --console to authorize.',
    loginFailed: 'Bailian CLI login failed. Run bl auth login --console on the DSH host and retry.',
    loginTimeout: 'Bailian CLI login timed out. If no browser opened, run bl auth login --console --no-browser on the DSH host, open the printed link there, then refresh quota.',
    loginBrowser: 'Could not open the default browser. Run bl auth login --console --no-browser on the DSH host, open the printed link on that machine, then refresh quota.',
    loginConfig: 'Bailian CLI could not prepare the configuration directory or save credentials. Check write access to the configuration and temp directories, or set BAILIAN_CONFIG_DIR to a private writable absolute ASCII path, restart DSH and log in again.',
    loginInvalid: 'Bailian CLI returned invalid login status. Update the CLI and retry.',
  },
}
const message = (locale, code) => MESSAGES[locale === 'en' ? 'en' : 'zh'][code]
const fail = (locale, code) => Object.assign(new Error(message(locale, code)), { code, soft: code === 'missing' || code === 'unavailable' })
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0

const PERIOD_KEYS = [['per5Hour', 'fiveHour'], ['perWeek', 'weekly'], ['perBillMonth', 'monthly']]
const WINDOW_ORDER = ['fiveHour', 'weekly', 'monthly']

function windowOf(ratio, reset, locale) {
  if (!finite(ratio)) throw fail(locale, 'invalid')
  let resetsAt = ''
  if (reset !== undefined && reset !== 0) {
    if (!finite(reset) || !Number.isFinite(new Date(reset).getTime())) throw fail(locale, 'invalid')
    resetsAt = new Date(reset).toISOString()
  }
  return { percent: quotaPercent(ratio * 100), resetsAt }
}

function tokenWindows(payload, locale) {
  const windows = {}
  for (const [prefix, name] of [['per5Hour', 'fiveHour'], ['per1Week', 'weekly'], ['per1Month', 'monthly']]) {
    const ratio = payload[`${prefix}Percentage`]
    if (ratio !== undefined) windows[name] = windowOf(ratio, payload[`${prefix}ResetTime`], locale)
  }
  return windows
}

// Official CLI console responses may carry data.DataV2.data.data, data.data,
// or a flat payload. Keep this adapter limited to that published envelope.
function rawTokenPayload(response) {
  const data = response?.data, v2 = data?.DataV2
  return v2?.data?.data ?? v2?.data ?? v2 ?? data?.data ?? data ?? response
}

function codingWindows(payload, locale) {
  const windows = {}
  for (const [rawKey, name] of PERIOD_KEYS) {
    const cell = payload[rawKey]
    if (cell === undefined) continue
    if (!record(cell)) throw fail(locale, 'invalid')
    const total = cell.totalQuota
    // Unbounded or missing limits produce no window (the console prints "unlimited").
    if (total === undefined || total === 0) continue
    if (!finite(total)) throw fail(locale, 'invalid')
    const ratio = cell.percentage ?? (finite(cell.usedQuota) ? cell.usedQuota / total : undefined)
    if (ratio === undefined) continue
    windows[name] = windowOf(ratio, cell.resetTime, locale)
  }
  return windows
}

/**
 * Merge both payloads into the normalized windows contract.
 * Token Plan wins same-name windows, including the monthly personal plan;
 * Coding Plan fills missing windows. `source` records the subscriptions.
 */
export function parseBailianUsage(payloads, locale = 'zh') {
  const token = payloads?.token, coding = payloads?.coding
  let invalid = false
  const parse = (payload, reader) => {
    if (payload === null || payload === undefined) return {}
    try {
      if (!record(payload)) throw fail(locale, 'invalid')
      return reader(payload, locale)
    } catch { invalid = true; return {} }
  }
  const tokenWins = parse(token, tokenWindows)
  const codingWins = parse(coding, codingWindows)
  const windows = {}
  for (const name of WINDOW_ORDER) {
    const win = tokenWins[name] ?? codingWins[name]
    if (win !== undefined) windows[name] = win
  }
  if (Object.keys(windows).length === 0) throw fail(locale, invalid ? 'invalid' : 'unavailable')
  const sources = []
  if (Object.keys(tokenWins).length > 0) sources.push('Token Plan')
  if (Object.keys(codingWins).length > 0) {
    sources.push(typeof coding.instanceType === 'string' && coding.instanceType.length > 0
      ? `Coding Plan (${coding.instanceType})` : 'Coding Plan')
  }
  windows.source = { resetsAt: '', text: `${sources.join(' + ')} (CLI)` }
  return { windows }
}

async function readBailianAuthStatus(locale, options) {
  const command = await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env: options.env, platform: options.platform })
  if (!command) throw fail(locale, 'missing')
  const { signal, timeoutMs = 5000, maxBuffer = 1024 * 1024 } = options
  try {
    const status = await withBailianLocation(options, location => runCliJson({
      ...command,
      args: [...command.args, ...BAILIAN_AUTH_STATUS_ARGS],
      ...location, signal, timeoutMs, maxBuffer
    }))
    signal?.throwIfAborted()
    if (!record(status) || typeof status.authenticated !== 'boolean'
      || (status.console != null && !record(status.console))) throw fail(locale, 'invalid')
    return status
  } catch (error) {
    signal?.throwIfAborted()
    throw fail(locale, error.code === 'invalid' ? 'invalid' : bridgeCode(error))
  }
}

// The CLI can obtain a quota session from OpenAPI credentials. A model API
// key alone also sets the CLI's authenticated flag but only grants inference.
export async function checkBailianAuth(locale = 'zh', options = {}) {
  const status = await readBailianAuthStatus(locale, options)
  return { authenticated: status.authenticated && (record(status.console) || record(status.openapi)) }
}

/**
 * 执行百炼 CLI 登录。
 * @returns {Promise<{ok: boolean, message: string}>}
 */
export async function loginBailianCli(locale = 'zh', options = {}) {
  const command = await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env: options.env, platform: options.platform })
  if (!command) throw fail(locale, 'missing')
  const { platform = process.platform, signal, timeoutMs = 300000, maxBuffer = 1024 * 1024 } = options
  try {
    await withBailianLocation(options, location => {
      const login = { ...command, args: [...command.args, ...BAILIAN_LOGIN_ARGS], ...location, signal, timeoutMs, maxBuffer }
      return platform === 'win32' ? loginOnWindows(login, options.openBrowser) : runCliCommand(login)
    }, { login: true })
    signal?.throwIfAborted()
    const status = await readBailianAuthStatus(locale, { ...options, timeoutMs: Math.min(timeoutMs, 5000) })
    if (!status.authenticated || !record(status.console)) throw fail(locale, 'auth')
    return { ok: true, message: '' }
  } catch (error) {
    signal?.throwIfAborted()
    const kind = error.code ?? bridgeCode(error)
    if (kind === 'loginBrowser' || kind === 'loginConfig') throw fail(locale, kind)
    throw fail(locale, kind === 'auth' ? 'auth' : kind === 'timeout' ? 'loginTimeout'
      : kind === 'invalid' ? 'loginInvalid' : 'loginFailed')
  }
}

export async function queryBailianCli(locale = 'zh', options = {}) {
  const command = await resolveNpmCli({ packageName: 'bailian-cli', binName: 'bl', env: options.env, platform: options.platform })
  if (!command) throw fail(locale, 'missing')
  const { signal, timeoutMs = 15000, maxBuffer = 1024 * 1024 } = options
  return withBailianLocation(options, location => {
    const run = args => runCliJson({ ...command, args: [...command.args, ...args], ...location, signal, timeoutMs, maxBuffer })
    return queryBailianPlans(locale, signal, run)
  })
}

async function queryBailianPlans(locale, signal, run) {
  // Both commands may refresh the same CLI session. Finish one before starting the other.
  const payloads = {}
  const errors = []
  for (const [plan, args] of [['token', BAILIAN_TOKEN_PLAN_ARGS], ['coding', BAILIAN_CODING_PLAN_ARGS]]) {
    signal?.throwIfAborted()
    try {
      payloads[plan] = await run(args)
    } catch (error) {
      errors.push(error)
    }
  }
  signal?.throwIfAborted()
  if (errors.length === 2) {
    // Surface timeout first: it is the most actionable failure across both commands.
    throw fail(locale, bridgeCode(errors.find(e => e.kind === 'timeout') ?? errors.find(e => e.kind === 'exit' && e.exitCode === 3) ?? errors[0], { authExitCode: 3 }))
  }
  try {
    return parseBailianUsage(payloads, locale)
  } catch (error) {
    // CLI 2.1.0 strips per1Month* before emitting usage token-plan JSON. Only
    // recover raw usage when no regular quota exists and Token Plan answered.
    if (error.code === 'unavailable' && record(payloads.token)) {
      let raw
      try { raw = await run(BAILIAN_TOKEN_PLAN_RAW_ARGS) }
      catch (failure) { signal?.throwIfAborted(); throw fail(locale, bridgeCode(failure, { authExitCode: 3 })) }
      signal?.throwIfAborted()
      try {
        return parseBailianUsage({ token: rawTokenPayload(raw), coding: payloads.coding }, locale)
      } catch (failure) { if (failure.code !== 'unavailable') throw failure }
    }
    // With one command broken, a surviving source still answers; only when nothing
    // valid remains does the broken command's real failure become the message.
    if (error.code === 'unavailable' && errors.length) {
      throw fail(locale, bridgeCode(errors[0], { authExitCode: 3 }))
    }
    throw error
  }
}
