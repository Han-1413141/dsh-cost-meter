/**
 * 声明式自动重登(customBalances[n].relogin)。
 *
 * 背景:内置 adapter 里只有 Token Rhythm 带自动重登——它把「用账号密码换新会话」
 * 写死在代码里。通用 HTTP 卡(如清枢智汇)拿到的 401 只会退避重试,用户必须回
 * 官网重新复制 Cookie。本模块把这件事改成配置驱动:条目里可选写一段 relogin
 * 描述,余额查询遇到 401/403 时按描述登录一次、拿到新会话后重放原请求。
 *
 * 安全边界(声明式等于让一份可导入的配置去 POST 账号密码,必须逐条守住):
 *  · 登录 URL 必须 HTTPS,且主机名必须与余额查询主机相同——凭据只发往用户
 *    已经在查余额的那台主机,不可能被导向第三方;
 *  · 禁止重定向:登录请求 redirect: 'manual',3xx 直接失败,防止密码被带到别处;
 *  · 冷却:一次登录后 30 秒内不再尝试,密码错误时不会反复提交;
 *  · 单飞:同一 ctx 上并发的 401 只触发一次登录;
 *  · 无绑定不登录:登录体里引用的凭据占位符有一个没配置就绝不发起登录;
 *  · 密码不进错误信息、不进日志:错误文案只描述失败类型。
 */
import { createHash } from 'node:crypto'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { CREDENTIAL_PLACEHOLDER, readCredentialVar, placeholderNames } from './credential-var.js'
import { OPENAI_COST_KEY } from './openai-credits.js'
import { isModelGoTokenRef } from './modelgo-balance.js'
import { fetchWithRetry, readJsonBounded } from './net.js'
import { isLoopbackHost } from './gateway-quotas.js'
import { siteReloginFor } from './balance-login-sites.js'

/** 一次登录尝试后的冷却时间,与内置 Token Rhythm 保持同口径。 */
export const RELOGIN_COOLDOWN_MS = 30_000
/** 登录请求体上限:登录报文只该携带账号密码,不需要大载荷。 */
const MAX_LOGIN_BODY_BYTES = 4096

const messages = {
  zh: {
    url: '自动重登地址必须是 HTTPS 地址',
    host: '自动重登地址必须与余额查询使用同一主机',
    body: '自动重登请求体必须是对象或字符串',
    credential: '自动重登所需的凭据尚未配置，请先填写后再启用',
    rejected: '自动重登被拒绝，请检查已保存的账号和密码',
    failed: '自动重登失败（HTTP {status}）',
    network: '自动重登网络请求失败，请稍后重试',
    noSession: '自动重登成功但没有拿到新会话，请检查会话 Cookie 名称与字段',
    payload: '自动重登响应无效或过大',
  },
  en: {
    url: 'The automatic sign-in URL must be HTTPS',
    host: 'The automatic sign-in URL must use the same host as the balance request',
    body: 'The automatic sign-in body must be an object or a string',
    credential: 'A credential required by the automatic sign-in is not configured yet',
    rejected: 'The automatic sign-in was refused; check the saved account and password',
    failed: 'The automatic sign-in failed (HTTP {status})',
    network: 'The automatic sign-in request failed; please retry later',
    noSession: 'The automatic sign-in succeeded but returned no session; check the session cookie name and field',
    payload: 'The automatic sign-in response is invalid or too large',
  },
}
const failure = (locale, key, status = '') =>
  new Error(messages[locale === 'en' ? 'en' : 'zh'][key].replace('{status}', String(status)))

/** Set-Cookie 可能被合并成一行;按属性前逗号切分后逐行取指定 Cookie 名。 */
const cookieFromSetCookie = (headers, cookieName) => {
  const escaped = cookieName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`(?:^|;\\s*)${escaped}=([^;\\s]+)`)
  const lines = typeof headers?.getSetCookie === 'function'
    ? headers.getSetCookie()
    : String(headers?.get?.('set-cookie') ?? '').split(/,(?=[^;,]+=)/)
  for (const line of lines) {
    const match = pattern.exec(String(line).trim())
    if (match) return match[1]
  }
  return ''
}

/** 按点分路径从登录响应里取值(`data.session` / `token`)。 */
const readPath = (payload, path) => {
  let cursor = payload
  for (const segment of String(path).split('.')) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    if (!Object.hasOwn(cursor, segment)) return undefined
    cursor = cursor[segment]
  }
  return cursor
}

/**
 * 校验 relogin 描述的结构与安全边界。返回规范化后的描述;不合法时抛错。
 * 与余额查询同主机这一条是硬约束:它把「配置能 POST 密码到哪」锁死成用户
 * 已经在查余额的那台主机,导入他人配置也无法把密码送去第三方。
 * @param {unknown} relogin
 * @param {URL} balanceUrl 已解析的余额查询地址
 * @param {string} locale
 */
export function normalizeRelogin(relogin, balanceUrl, locale = 'zh') {
  if (relogin === null || typeof relogin !== 'object' || Array.isArray(relogin)) throw new Error('customBalance.relogin must be an object')
  let url
  try { url = new URL(String(relogin.url ?? '')) } catch { throw failure(locale, 'url') }
  // 与余额接口同口径:回环地址允许 HTTP(本机代理/自建服务),其余必须 HTTPS。
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) throw failure(locale, 'url')
  if (url.username || url.password || url.hash) throw failure(locale, 'url')
  if (url.origin !== balanceUrl.origin) throw failure(locale, 'host')
  if (String(relogin.method ?? 'POST').toUpperCase() !== 'POST') throw failure(locale, 'body')
  let body
  try {
    body = typeof relogin.body === 'string' && relogin.body.trim() ? JSON.parse(relogin.body) : relogin.body || {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error()
  } catch { throw failure(locale, 'body') }
  const cookieName = typeof relogin.sessionCookie === 'string' ? relogin.sessionCookie.trim() : ''
  const sessionPath = typeof relogin.sessionPath === 'string' ? relogin.sessionPath.trim() : ''
  if (cookieName === '' && sessionPath === '') throw failure(locale, 'noSession')
  return {
    url: url.href,
    method: 'POST',
    body,
    sessionCookie: cookieName,
    sessionPath,
    /** 拿到会话后写回哪个请求头模板,如 `{{TIERFLOW_COOKIE_HEADER}}` 的变量名。 */
    applyVar: typeof relogin.applyVar === 'string' ? relogin.applyVar.trim() : '',
    /** 写回值的前缀(如 `session=`),用于把裸会话拼成 Cookie 头。 */
    applyPrefix: typeof relogin.applyPrefix === 'string' ? relogin.applyPrefix : '',
  }
}

/** relogin 描述里引用到的全部凭据变量(供 UI 生成输入行与状态检查)。 */
export function reloginCredentialVars(entry) {
  const relogin = entry?.relogin
  if (relogin === null || typeof relogin !== 'object') return []
  const template = siteReloginFor(entry)
  const source = template === null ? relogin : template.relogin
  const names = [...placeholderNames(typeof source.body === 'string' ? source.body : JSON.stringify(source.body ?? {}))]
  // 模板模式下 applyVar 是「会话写回哪一行」,而那一行是余额请求头里的 Cookie,
  // 不是用户要手填的登录凭据;只有手填模式才把 applyVar 当成一个待填变量。
  if (template === null && typeof source.applyVar === 'string' && source.applyVar.trim() !== '') names.push(source.applyVar.trim())
  return [...new Set(names)]
}

/**
 * 条目实际生效的 relogin 描述:内置模板优先于空描述,手填描述优先于模板。
 * 返回 `{ spec, site }`;未启用返回 null。`spec` 已规范化,`site` 为命中的模板或 null。
 * @param {object} entry customBalances[n]
 * @param {URL} balanceUrl
 * @param {string} locale
 */
export function resolveRelogin(entry, balanceUrl, locale = 'zh') {
  const relogin = entry?.relogin
  if (relogin === undefined || relogin === null) return null
  const template = siteReloginFor(entry)
  // 空描述 + 未知站点 = 用户勾了自动重登但这里没有可用登录方式,当作「没有配置」,
  // 而不是把空对象丢给 normalizeRelogin 变成一条「地址必须是 HTTPS」的报错。
  if (template === null && (typeof relogin.url !== 'string' || relogin.url.trim() === '')) return null
  const source = template === null ? relogin : template.relogin
  const spec = normalizeRelogin(source, balanceUrl, locale)
  const sessionVars = Object.values(entry.request?.headers ?? {}).flatMap(placeholderNames)
  const accountVars = placeholderNames(JSON.stringify(spec.body))
  if (!sessionVars.includes(spec.applyVar) || accountVars.includes(spec.applyVar) || !accountVars.length
    || [spec.applyVar, ...accountVars].some(name => /^DSH_COST_METER_MODEL_/i.test(name)
      || name.toUpperCase() === OPENAI_COST_KEY || isModelGoTokenRef(name))) throw failure(locale, 'credential')
  const allowed = entry.allowedHosts ?? []
  if (allowed.length && !allowed.some(host => host.trim().toLowerCase() === balanceUrl.host.toLowerCase())) throw failure(locale, 'host')
  return { spec, site: template?.site ?? null }
}

const reloginStates = new WeakMap()
const sharedState = new Map()
const stateOf = ctx => {
  if (!ctx || typeof ctx !== 'object') return sharedState
  if (!reloginStates.has(ctx)) reloginStates.set(ctx, new Map())
  return reloginStates.get(ctx)
}

export function resetReloginState(ctx) {
  stateOf(ctx).clear()
}

async function loginBody(spec, ctx, locale) {
  const values = new Map()
  for (const name of placeholderNames(JSON.stringify(spec.body))) {
    const value = await readCredentialVar(ctx, name)
    if (!value) throw Object.assign(failure(locale, 'credential'), { soft: true })
    values.set(name, value)
  }
  // Substitute in JSON values before serialization so quotes and backslashes survive.
  const body = JSON.stringify(spec.body, (_key, value) => typeof value === 'string'
    ? value.replace(CREDENTIAL_PLACEHOLDER, (_match, name) => values.get(name)) : value)
  if (Buffer.byteLength(body, 'utf8') > MAX_LOGIN_BODY_BYTES) throw failure(locale, 'payload')
  return body
}

async function performLogin(spec, body, { fetchImpl, signal, locale }) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'Mozilla/5.0 (compatible; dsh-cost-meter)',
  }
  const target = new URL(spec.url)
  headers.Origin = target.origin
  let response
  try {
    response = await fetchWithRetry(spec.url, {
      method: spec.method,
      redirect: 'manual', // 拒绝把密码转发给重定向目标。
      signal,
      headers,
      body,
    }, { attempts: 1, timeoutMs: 15000, fetchImpl })
  } catch {
    signal?.throwIfAborted()
    throw failure(locale, 'network')
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {})
    throw failure(locale, 'rejected')
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel().catch(() => {})
    throw failure(locale, 'rejected')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw failure(locale, 'failed', response.status)
  }
  if (spec.sessionCookie !== '') {
    const session = cookieFromSetCookie(response.headers, spec.sessionCookie)
    await response.body?.cancel().catch(() => {})
    if (session === '') throw failure(locale, 'noSession')
    return session
  }
  let payload
  try { payload = await readJsonBounded(response) } catch {
    signal?.throwIfAborted()
    throw failure(locale, 'payload')
  }
  const value = readPath(payload, spec.sessionPath)
  if (typeof value !== 'string' || value === '') throw failure(locale, 'noSession')
  return value
}

/**
 * 取得(必要时登录换取)该条目的会话。
 * @param {import('cordis').Context} ctx
 * @param {object} entry customBalances[n]
 * @param {URL} balanceUrl
 * @param {{ fetchImpl?: Function, signal?: AbortSignal, locale?: string }} options
 * @returns {Promise<string|null>} 会话字符串;未配置 relogin 时返回 null
 */
export async function acquireReloginSession(ctx, entry, balanceUrl, { fetchImpl = fetch, signal, locale, force = false } = {}) {
  if (entry?.relogin === undefined || entry?.relogin === null) return null
  const spec = resolveRelogin(entry, balanceUrl, locale)?.spec ?? null
  if (spec === null) return null
  const body = await loginBody(spec, ctx, locale)
  const states = stateOf(ctx)
  const now = Date.now()
  for (const [key, value] of states) {
    if (!value.pending && now - value.started >= RELOGIN_COOLDOWN_MS) states.delete(key)
  }
  // Only identical accounts and endpoints may share an in-flight response.
  const key = createHash('sha256').update(JSON.stringify([spec, body])).digest('hex')
  const previous = states.get(key)
  if (previous?.pending) return previous.pending
  if (previous && !force) return previous.session
  const state = { started: now, session: null, pending: performLogin(spec, body, { fetchImpl, signal, locale }) }
  states.set(key, state)
  try { state.session = await state.pending; return state.session }
  finally { state.pending = null }
}

/**
 * 「立即登录」:强制登录一次并把会话写回凭据库。
 * 与自动重登共用同一条路径,差别只有两点——跳过 30 秒冷却(用户显式点击),
 * 以及把「拿到会话」本身当作成功(自动重登以余额查询成功为准)。
 * @returns {Promise<{ session: string, persisted: boolean }>}
 */
export async function loginReloginSession(ctx, entry, balanceUrl, { fetchImpl = fetch, signal, locale } = {}) {
  const target = resolveRelogin(entry, balanceUrl, locale)?.spec
  if (!target) throw failure(locale, 'credential')
  const previous = await readCredentialVar(ctx, target.applyVar)
  const session = await acquireReloginSession(ctx, entry, balanceUrl, { fetchImpl, signal, locale, force: true })
  if (session === null) throw new Error('customBalance.relogin is not configured')
  return { session, persisted: await persistReloginSession(ctx, target, session, previous) }
}

/**
 * 把新会话写回凭据库,使下一次轮询与其它卡片直接受益。
 * 与内置 Token Rhythm 同口径:用户用环境变量托管该变量时不覆盖(避免遮蔽同步脚本);
 * 写回前重读一次,期间被他人改动则放弃,不覆盖用户的更新。
 * @param {import('cordis').Context} ctx
 * @param {object} entry
 * @param {string} session
 */
export async function persistReloginSession(ctx, target, session, previous) {
  const varName = target.applyVar
  if (await readCredentialVar(ctx, varName) !== previous) return false
  if (String(process.env[varName] ?? '').trim() !== '') return false
  const credentials = ctx?.get?.('credentials')
  if (typeof credentials?.set !== 'function') return false
  try {
    await credentials.set(credentialRef(varName), target.applyPrefix + session)
    return true
  } catch {
    // 写入失败只影响下次轮询,本次仍可用新会话。
    return false
  }
}
