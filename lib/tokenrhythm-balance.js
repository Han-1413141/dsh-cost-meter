/** Token Rhythm 账户可用余额（#290）；复用余额缓存及 DSH 只写凭据库。 */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { fetchWithRetry, readJsonBounded } from './net.js'

// 与官方网站账户页相同的 wallet summary / availableBalanceCny，见 docs/tokenrhythm-balance.md。
export const TOKENRHYTHM_BALANCE_URL = 'https://tokenrhythm.studio/api/wallet/summary'
// 官网登录接口：仅在 Cookie 失效时换回新的 tr_session，不读取账户资料。
export const TOKENRHYTHM_LOGIN_URL = 'https://tokenrhythm.studio/api/auth/login'
export const TOKENRHYTHM_COOKIE_VAR = 'TOKENRHYTHM_COOKIE'
export const TOKENRHYTHM_ACCOUNT_VAR = 'TOKENRHYTHM_ACCOUNT'
export const TOKENRHYTHM_PASSWORD_VAR = 'TOKENRHYTHM_PASSWORD'
export const TOKENRHYTHM_BALANCE_CREDENTIAL_VARS = ['TOKENRHYTHM_COOKIE', 'TOKENRHYTHM_ACCOUNT', 'TOKENRHYTHM_PASSWORD']
/** 自动登录冷却：一次登录尝试后 30 秒内不再向官网发起登录，避免密码错误时反复提交。 */
export const TOKENRHYTHM_LOGIN_COOLDOWN_MS = 30_000
const USER_AGENT = 'Mozilla/5.0 (compatible; dsh-cost-meter)'
const messages = {
  zh: {
    missing: '请填写 Token Rhythm 网站登录 Cookie（tr_session，不是模型 API Key），或绑定账号密码以自动登录',
    cookie: 'Token Rhythm Cookie 格式无效，请填写 tr_session 或包含它的 Cookie',
    account: 'Token Rhythm 账号格式无效，请填写邮箱或手机号',
    password: 'Token Rhythm 密码格式无效，请填写官网登录密码',
    network: 'Token Rhythm 余额网络请求失败，请稍后重试',
    redirect: 'Token Rhythm 余额接口发生重定向，已拒绝转发 Cookie',
    permission: 'Token Rhythm 登录已失效或无权查询，请登录官网后更新 Cookie',
    http: 'Token Rhythm 余额接口返回 HTTP {status}',
    payload: 'Token Rhythm 余额响应无效或过大，请稍后重试',
    amount: 'Token Rhythm 未返回有效的可用余额，未将其视为零余额',
    currency: 'Token Rhythm 余额币种不是 CNY，请检查平台接口',
    loginRejected: 'Token Rhythm 自动登录被拒绝，请检查已保存的账号和密码',
    loginFailed: 'Token Rhythm 自动登录失败（HTTP {status}），请稍后重试或改用 Cookie',
    loginNoSession: 'Token Rhythm 登录成功但没有返回会话，请改用粘贴 Cookie',
  },
  en: {
    missing: 'Enter the Token Rhythm website session cookie (tr_session, not a model API key), or bind account and password for automatic sign-in',
    cookie: 'Invalid Token Rhythm cookie; enter tr_session or a Cookie header containing it',
    account: 'Invalid Token Rhythm account; enter the email or phone number used on the website',
    password: 'Invalid Token Rhythm password; enter the website sign-in password',
    network: 'Token Rhythm balance network request failed; please retry later',
    redirect: 'Token Rhythm balance redirect refused to protect the cookie',
    permission: 'Token Rhythm session expired or access denied; sign in on the website and update the cookie',
    http: 'Token Rhythm balance returned HTTP {status}',
    payload: 'Token Rhythm balance response is invalid or too large; please retry later',
    amount: 'Token Rhythm returned no valid available balance; it was not treated as zero',
    currency: 'Token Rhythm balance currency is not CNY; check the platform API',
    loginRejected: 'Token Rhythm refused the automatic sign-in; check the saved account and password',
    loginFailed: 'Token Rhythm automatic sign-in failed (HTTP {status}); retry later or use a cookie',
    loginNoSession: 'Token Rhythm signed in but returned no session; paste a cookie instead',
  },
}
const failure = (locale, key, status = '') => new Error(messages[locale === 'en' ? 'en' : 'zh'][key].replace('{status}', String(status)))

export function parseTokenRhythmCookie(value, locale = 'zh') {
  const text = String(value ?? '').trim()
  if (!text || text.length > 16384 || /[\r\n]/.test(text)) throw failure(locale, 'cookie')
  if (/^[A-Za-z0-9._-]+$/.test(text)) return text
  const parts = text.replace(/^Cookie:\s*/i, '').split(';').map(part => part.trim())
  const sessions = parts.filter(part => /^tr_session\s*=/.test(part))
  const match = sessions.length === 1 && /^tr_session\s*=\s*([A-Za-z0-9._-]+)$/.exec(sessions[0])
  if (!match) throw failure(locale, 'cookie')
  return match[1]
}

/** 官网账号（邮箱或手机号）；只做长度与换行校验，不回显、不校验真实性。 */
export function parseTokenRhythmAccount(value, locale = 'zh') {
  const text = String(value ?? '').trim()
  if (!text || text.length > 256 || /[\u0000-\u001f\u007f]/.test(text)) throw failure(locale, 'account')
  return text
}

/** 官网登录密码；不 trim（密码可能含空格），只拒绝空值与换行。 */
export function parseTokenRhythmPassword(value, locale = 'zh') {
  const text = String(value ?? '')
  if (!text.trim() || text.length > 256 || /[\r\n]/.test(text)) throw failure(locale, 'password')
  return text
}

export function parseTokenRhythmBalance(payload, locale = 'zh') {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw failure(locale, 'payload')
  // 官网成功码为 0 / 200（兼容字符串）；拒绝夹带余额的业务错误，不回显原始响应。
  if ((payload.code !== undefined && ![0, '0', 200, '200'].includes(payload.code)) || payload.success === false) throw failure(locale, 'permission')
  const data = Object.hasOwn(payload, 'data') ? payload.data : payload
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw failure(locale, 'payload')
  if (data.currency !== undefined && data.currency !== 'CNY') throw failure(locale, 'currency')
  const raw = Object.hasOwn(data, 'availableBalanceCny') ? data.availableBalanceCny : data.available_balance_cny
  const text = typeof raw === 'string' ? raw.trim() : ''
  const remaining = typeof raw === 'number' ? raw : /^[+-]?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN
  if (!Number.isFinite(remaining)) throw failure(locale, 'amount')
  // 可用余额与累计消费/赠额/冻结金额分开；接口没有预算上限时不伪造百分比。
  return { remaining, unit: 'CNY', maxBudget: null, spend: null }
}

const readStoredCredential = async (credentials, name) => {
  try {
    const hit = await credentials?.resolve(credentialRef(name))
    if (typeof hit?.value === 'string' && hit.value.trim().length > 0) return hit.value
  } catch { /* 凭据库不可用时回落到环境变量。 */ }
  return null
}

const readEnvValue = name => {
  const raw = process.env[name]
  return typeof raw === 'string' && raw.trim().length > 0 ? raw : null
}

const readCredentialValue = async (credentials, name) => (await readStoredCredential(credentials, name)) ?? readEnvValue(name)

/** Set-Cookie 可能被合并成一行；按属性前逗号切分后逐行取 tr_session。 */
const sessionFromSetCookie = headers => {
  const lines = typeof headers?.getSetCookie === 'function'
    ? headers.getSetCookie()
    : String(headers?.get?.('set-cookie') ?? '').split(/,(?=[^;,]+=)/)
  for (const line of lines) {
    const match = /(?:^|;\s*)tr_session=([A-Za-z0-9._-]+)/.exec(String(line).trim())
    if (match) return match[1]
  }
  return ''
}

// 每份 ctx 独立保存冷却与登录得到的会话：测试用不同 ctx 互不影响，宿主内同一 ctx 共享。
const reloginStates = new WeakMap()
const sharedReloginState = { lastLoginAt: 0, inFlight: null, session: null, sourceKey: '' }
const reloginStateOf = ctx => {
  if (ctx === null || typeof ctx !== 'object') return sharedReloginState
  let state = reloginStates.get(ctx)
  if (state === undefined) {
    state = { lastLoginAt: 0, inFlight: null, session: null, sourceKey: '' }
    reloginStates.set(ctx, state)
  }
  return state
}

/**
 * 用账号密码向官网换一份新会话（POST /api/auth/login）。
 * 只取 Set-Cookie 里的 tr_session，不保留响应正文；账号密码不进入任何错误信息。
 */
async function loginTokenRhythm(account, password, locale, { fetchImpl, signal }) {
  let response
  try {
    response = await fetchWithRetry(TOKENRHYTHM_LOGIN_URL, {
      method: 'POST',
      redirect: 'manual', // 拒绝把密码转发给重定向目标。
      signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Referer: 'https://tokenrhythm.studio/account',
        Origin: 'https://tokenrhythm.studio',
        'User-Agent': USER_AGENT,
      },
      body: JSON.stringify({ account, password }),
    }, { attempts: 1, timeoutMs: 15000, fetchImpl })
  } catch {
    signal?.throwIfAborted()
    throw failure(locale, 'network')
  }
  const session = sessionFromSetCookie(response.headers)
  await response.body?.cancel().catch(() => {})
  if (response.status === 401 || response.status === 403) throw failure(locale, 'loginRejected')
  if (!response.ok) throw failure(locale, 'loginFailed', response.status)
  if (session === '') throw failure(locale, 'loginNoSession')
  return session
}

export async function queryTokenRhythmBalance(ctx, config, { fetchImpl = fetch, signal } = {}) {
  signal?.throwIfAborted()
  const locale = config?.locale
  const credentials = ctx?.get?.('credentials')
  const state = reloginStateOf(ctx)
  const storedCookie = await readStoredCredential(credentials, TOKENRHYTHM_COOKIE_VAR)
  const envCookie = readEnvValue(TOKENRHYTHM_COOKIE_VAR)
  // 登录得到的会话只在凭据来源未变化时复用：用户改了 Cookie 或环境变量后立即改用新来源。
  const sourceKey = (storedCookie ?? '') + '\u0000' + (envCookie ?? '')
  if (state.session !== null && state.sourceKey !== sourceKey) state.session = null
  state.sourceKey = sourceKey
  const account = await readCredentialValue(credentials, TOKENRHYTHM_ACCOUNT_VAR)
  const password = await readCredentialValue(credentials, TOKENRHYTHM_PASSWORD_VAR)
  // 无绑定（缺账号或缺密码）时绝不向官网提交登录。
  const bound = account !== null && password !== null
  const cookie = state.session ?? storedCookie ?? envCookie
  // 已绑定账号时 Cookie 格式错误不阻断自动登录；未绑定时仍按原样报 Cookie 错误。
  let initialSession = null
  if (cookie !== null) {
    try { initialSession = parseTokenRhythmCookie(cookie, locale) } catch (error) { if (!bound) throw error }
  }
  if (initialSession === null && !bound) throw Object.assign(failure(locale, 'missing'), { soft: true })

  const requestBalance = async session => {
    try {
      return await fetchWithRetry(TOKENRHYTHM_BALANCE_URL, {
        method: 'GET', redirect: 'manual', signal,
        headers: {
          Accept: 'application/json', Cookie: 'tr_session=' + session,
          Referer: 'https://tokenrhythm.studio/account', Origin: 'https://tokenrhythm.studio',
          'User-Agent': USER_AGENT,
        },
      }, { attempts: 2, timeoutMs: 15000, fetchImpl })
    } catch {
      signal?.throwIfAborted()
      throw failure(locale, 'network')
    }
  }
  /** 401/403 视为会话失效并释放响应体，交回 null 由上层决定是否重登。 */
  const liveResponse = async session => {
    const response = await requestBalance(session)
    if (response.status !== 401 && response.status !== 403) return response
    await response.body?.cancel().catch(() => {})
    return null
  }
  /** 把验证过的新会话写回凭据库；环境变量托管的 Cookie 不覆盖，避免遮蔽用户自己的同步脚本。 */
  const persistSession = async session => {
    if (storedCookie === null && envCookie !== null) return
    if (typeof credentials?.set !== 'function') return
    try {
      const current = await readStoredCredential(credentials, TOKENRHYTHM_COOKIE_VAR)
      if (current !== null && current !== storedCookie) return // 期间被他人改动，不覆盖。
      await credentials.set(credentialRef(TOKENRHYTHM_COOKIE_VAR), session)
    } catch { /* 写入失败只影响下次轮询，本次仍用新会话。 */ }
  }
  const relogin = async () => {
    if (state.inFlight !== null) return state.inFlight
    if (Date.now() - state.lastLoginAt < TOKENRHYTHM_LOGIN_COOLDOWN_MS) return null
    state.lastLoginAt = Date.now()
    const task = loginTokenRhythm(
      parseTokenRhythmAccount(account, locale), parseTokenRhythmPassword(password, locale), locale, { fetchImpl, signal },
    ).then(session => { state.session = session; return session })
    state.inFlight = task
    try { return await task } finally { if (state.inFlight === task) state.inFlight = null }
  }

  let response = initialSession === null ? null : await liveResponse(initialSession)
  if (response === null) {
    if (!bound) throw failure(locale, 'permission')
    const renewed = await relogin()
    if (renewed !== null) {
      response = await liveResponse(renewed)
      if (response !== null) await persistSession(renewed)
    }
    if (response === null) throw failure(locale, 'permission')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status >= 300 && response.status < 400) throw failure(locale, 'redirect')
    if (response.status === 401 || response.status === 403) throw failure(locale, 'permission')
    throw failure(locale, 'http', response.status)
  }
  let payload
  try { payload = await readJsonBounded(response) } catch {
    signal?.throwIfAborted()
    throw failure(locale, 'payload')
  }
  signal?.throwIfAborted()
  return { label: config?.customBalance?.label || 'Token Rhythm', ...parseTokenRhythmBalance(payload, locale) }
}
