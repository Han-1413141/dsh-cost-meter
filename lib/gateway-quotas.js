/**
 * CLIProxyAPI gateway quota host core (issue #87).
 *
 * This module owns only the CPA boundary: source policy, write-only management
 * key resolution, strict auth discovery, fixed management paths, bounded
 * concurrency and public-state normalization. Provider payload semantics remain
 * in gateway-quota-adapters.js. No raw auth/token/body is returned or logged.
 */

import { createHash, randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { fetchWithRetry, readJsonBounded } from './net.js'
import { isSupportedCurrency } from './currency-catalog.js'
import { MAX_MAGPIE_CHOICES, magpieDisplayOptions, magpieCount, magpieWindowKey, magpieWindowScope, orderMagpieRows, magpieCreditCount, magpieTotal, projectMagpieCards } from './magpie-credits.js'
import { MAX_QODER_ACCOUNTS, MAX_QODER_POOLS, qoderAccountRows } from './qoder-quotas.js'
import {
  GATEWAY_PROVIDER_ADAPTERS,
  canonicalGatewayProvider,
  parseWorkBuddyCredits,
  FORBIDDEN_REQUEST_MARKERS,
  ANTIGRAVITY_MODELS_URLS,
  ANTIGRAVITY_REQUEST_HEADERS,
  antigravityProjectId,
  antigravityManagerWindows,
} from './gateway-quota-adapters.js'

export const GATEWAY_MANAGEMENT_PATHS = Object.freeze({
  authFiles: '/v0/management/auth-files',
  apiCall: '/v0/management/api-call',
  workbuddyCredits: '/v0/management/plugins/workbuddy/credits',
  workBuddyCredits: '/v0/management/plugins/workbuddy/credits',
  magpieCards: '/magpie/quotas/cards',
})

/** 支持"一个 key 展开成多个 provider 分组"的额度网关类型。 */
const GATEWAY_SOURCE_TYPES = Object.freeze(['cliproxyapi', 'antigravity-manager', 'magpie', 'qoder'])

export const GATEWAY_ERROR_CODES = Object.freeze([
  'CPA_REDIRECT_REFUSED',
  'CPA_AUTH_FAILED',
  'CPA_OUTER_HTTP_ERROR',
  'CPA_INNER_HTTP_ERROR',
  'CPA_RESPONSE_INVALID',
  'PROVIDER_PARSE_ERROR',
  'PROVIDER_CAPABILITY_MISSING',
  'WORKBUDDY_PLUGIN_UNAVAILABLE',
  'SOURCE_BLOCKED_BY_POLICY',
])

const MAX_BODY_BYTES = 262144
const MAX_ACCOUNTS = 16
const DEFAULT_CONCURRENCY = 3
const MAX_AUTH_INDEX_LENGTH = 128
const MAX_PROVIDER_LENGTH = 64
const MAX_EMAIL_LENGTH = 256
const MAX_METADATA_LENGTH = 160
const MAX_ACCOUNT_ID_LENGTH = 128
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const SAFE_AUTH_KEYS = new Set([
  'auth_index', 'authIndex', 'provider', 'type', 'email', 'project_id', 'projectId',
  'account_type', 'accountType', 'account', 'label', 'status', 'status_message',
  'statusMessage', 'disabled', 'unavailable', 'plan_type', 'planType',
  'chatgpt_account_id', 'chatgptAccountId', 'using_api', 'usingApi', 'prefix',
  'user_id', 'userId', 'team_id', 'teamId',
])

function errorOf(code, message, extra = {}) {
  const error = new Error(String(message || code))
  error.code = code
  for (const [key, value] of Object.entries(extra)) {
    if (key === 'message' || key === 'stack') continue
    error[key] = value
  }
  return error
}

function asRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function boundedText(value, max) {
  return text(value).slice(0, max)
}

function safeNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function hostOf(url) {
  try { return new URL(url).host.toLowerCase() } catch { return '' }
}

export function isLoopbackHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  if (LOOPBACK_HOSTS.has(host)) return true
  const match = host.match(/^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (match) return match.slice(1).every(part => Number(part) >= 0 && Number(part) <= 255)
  return false
}

const isLoopback = isLoopbackHost

function sourceIdOf(source) {
  return boundedText(source?.id, MAX_METADATA_LENGTH)
}

/**
 * dsh-magpie-connector 的线路配置（只读）。cost-meter 不改它的文件，只在来源
 * 地址留空或凭据缺失时借用已配置好的线路与它自己存的 Key，免去重复填写。
 */
function magpieConnectorLine(baseURL) {
  const home = text(process.env.DSH_HOME) || join(homedir(), '.dsh')
  try {
    const settings = JSON.parse(readFileSync(join(home, 'plugins', 'dsh-magpie-connector', 'settings.json'), 'utf8'))
    const lines = settings.lines
    if (!Array.isArray(lines) || lines.length > 5 || (settings.credentialUpdatePending ?? []).length !== 0) return null
    const ids = new Set(), addresses = new Set()
    let selected = null
    for (const line of lines) {
      const address = normalizeGatewayBaseUrl(line.baseUrl, { allowPath: true })
      const mode = line.accessMode ?? 'direct'
      if (!/^[0-9a-f]{8}$/.test(line.id) || ids.has(line.id) || !['direct', 'cloudflare'].includes(mode)) return null
      ids.add(line.id)
      if (line.baseUrl === '') continue
      if (!address || !/\/v\d+$/.test(new URL(address).pathname) || addresses.has(address)) return null
      addresses.add(address)
      if (!selected && (!baseURL || address === baseURL)) selected = { id: line.id, baseURL: address, mode }
    }
    return selected
  } catch { return null }
}

/** Deterministic customVar name; value never appears in config/state. */
export function managementKeyVarOf(source) {
  const rawId = sourceIdOf(source)
  const id = rawId.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'GATEWAY'
  // Keep the readable prefix while adding an identity suffix so `a-b` and `a_b`
  // cannot address the same credential variable.
  const suffix = createHash('sha256').update(rawId).digest('hex').slice(0, 8).toUpperCase()
  const prefix = source?.type === 'antigravity-manager'
    ? 'ANTIGRAVITY_MANAGER_ADMIN_KEY'
    : source?.type === 'magpie' ? 'MAGPIE_GATEWAY_KEY'
      : source?.type === 'qoder' ? 'QODER_GATEWAY_KEY' : 'CLIPROXYAPI_MANAGEMENT_KEY'
  return `${prefix}_${id}_${suffix}`
}

export function gatewaySourceFingerprint(source, keyConfigured = false) {
  const cfg = normalizeGatewaySource(source)
  return JSON.stringify({
    id: cfg.id, type: cfg.type, baseURL: cfg.baseURL, enabled: cfg.enabled,
    display: cfg.display, refreshMinutes: cfg.refreshMinutes,
    includeProviders: cfg.includeProviders, allowedHosts: cfg.allowedHosts,
    allowInsecureHttp: cfg.allowInsecureHttp,
    antigravityOnlyGemini: cfg.type === 'antigravity-acp' ? false : cfg.antigravityOnlyGemini,
    keyConfigured: keyConfigured === true,
  })
}

export function normalizeGatewayBaseUrl(raw, { allowPath = false } = {}) {
  const candidate = text(raw).replace(/\/+$/, '')
  let parsed
  try { parsed = new URL(candidate) } catch { return null }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.search || parsed.hash) return null
  if (!allowPath) return parsed.pathname === '/' ? `${parsed.protocol}//${parsed.host.toLowerCase()}` : null
  // 允许带路径前缀(magpie 网关常见 /v1),但规范成"origin + 去尾斜杠的 path"。
  const path = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.protocol}//${parsed.host.toLowerCase()}${path}`
}

export function normalizeGatewaySource(raw) {
  const source = asRecord(raw) ?? {}
  const id = sourceIdOf(source)
  const type = boundedText(source.type, MAX_PROVIDER_LENGTH) || 'cliproxyapi'
  const baseURL = normalizeGatewayBaseUrl(source.baseURL, { allowPath: type === 'magpie' })
    ?? text(source.baseURL).replace(/\/+$/, '')
  const include = Array.isArray(source.includeProviders)
    ? [...new Set(source.includeProviders.map(value => canonicalGatewayProvider(boundedText(value, MAX_PROVIDER_LENGTH))).filter(Boolean))]
    : Object.keys(GATEWAY_PROVIDER_ADAPTERS)
  const allowedHosts = Array.isArray(source.allowedHosts)
    ? [...new Set(source.allowedHosts.map(value => boundedText(value, 255).toLowerCase()).filter(Boolean))].slice(0, 16)
    : []
  const refresh = Math.floor(Number(source.refreshMinutes))
  return {
    id,
    type,
    label: boundedText(source.label, 80) || id,
    baseURL,
    enabled: source.enabled !== false,
    display: ['sidebar', 'settings', 'both', 'off'].includes(source.display) ? source.display : 'both',
    refreshMinutes: Number.isInteger(refresh) ? Math.min(1440, Math.max(1, refresh)) : 15,
    includeProviders: include,
    allowedHosts,
    allowInsecureHttp: source.allowInsecureHttp === true,
    antigravityOnlyGemini: source.antigravityOnlyGemini === true,
    ...magpieDisplayOptions(source),
  }
}

export function assertGatewayTransportAllowed(baseUrl, { allowedHosts = [], allowInsecureHttp = false, allowPath = false } = {}) {
  let parsed
  try { parsed = new URL(baseUrl) } catch { throw errorOf('SOURCE_BLOCKED_BY_POLICY', 'gateway source baseURL is invalid') }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password
    || parsed.search || parsed.hash || (!allowPath && parsed.pathname !== '/')) {
    throw errorOf('SOURCE_BLOCKED_BY_POLICY', allowPath ? 'gateway source baseURL is invalid' : 'gateway source baseURL must be an origin')
  }
  const host = parsed.host.toLowerCase()
  const loopback = isLoopbackHost(parsed.hostname)
  const allow = new Set((Array.isArray(allowedHosts) ? allowedHosts : []).map(value => text(value).toLowerCase()))
  if (!loopback && !allow.has(host)) throw errorOf('SOURCE_BLOCKED_BY_POLICY', `gateway host ${host} is not in the exact allowlist`)
  if (parsed.protocol === 'http:' && !loopback && allowInsecureHttp !== true) throw errorOf('SOURCE_BLOCKED_BY_POLICY', 'non-loopback HTTP requires allowInsecureHttp')
  return null
}

export function validateGatewaySource(source) {
  const cfg = normalizeGatewaySource(source)
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(cfg.id)) throw errorOf('SOURCE_BLOCKED_BY_POLICY', 'gateway source id is invalid')
  if (!GATEWAY_SOURCE_TYPES.includes(cfg.type)) throw errorOf('SOURCE_BLOCKED_BY_POLICY', 'gateway source type is unsupported')
  const magpie = cfg.type === 'magpie'
  // qoder 与 magpie 同构：无 provider 分组概念，includeProviders 允许为空。
  const providerOptional = magpie || cfg.type === 'qoder'
  if (cfg.baseURL || !magpie) {
    if (normalizeGatewayBaseUrl(cfg.baseURL, { allowPath: magpie }) === null) {
      throw errorOf('SOURCE_BLOCKED_BY_POLICY', magpie ? 'gateway source baseURL is invalid' : 'gateway source baseURL must be an origin')
    }
    assertGatewayTransportAllowed(cfg.baseURL, { ...cfg, allowPath: magpie })
  }
  if (!providerOptional && cfg.includeProviders.length === 0) throw errorOf('SOURCE_BLOCKED_BY_POLICY', 'gateway source has no supported providers')
  return cfg
}

function endpoint(source, path) {
  return `${source.baseURL}${path}`
}

function headerValue(headers, name) {
  if (headers === null || headers === undefined) return ''
  if (typeof headers.get === 'function') return text(headers.get(name))
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === name.toLowerCase()) return text(value)
  return ''
}

function safeMessage(code, detail) {
  const suffix = text(detail).replace(/[\r\n]+/g, ' ').replace(/https?:\/\/[^\s]+/gi, '[endpoint]').slice(0, 160)
  return suffix ? `${code}: ${suffix}` : code
}

function responseStatusError(response, phase) {
  const status = Number(response?.status) || 0
  if (status === 401 || status === 403) return errorOf('CPA_AUTH_FAILED', `${phase} management authentication failed`, { status })
  return errorOf('CPA_OUTER_HTTP_ERROR', `${phase} HTTP ${status}`, { status })
}

function retryAfterMs(response) {
  const raw = headerValue(response?.headers, 'retry-after')
  if (!raw) return 0
  const seconds = Number(raw)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(5000, seconds * 1000)
  const date = Date.parse(raw)
  return Number.isFinite(date) ? Math.min(5000, Math.max(0, date - Date.now())) : 0
}

// CPA 是一个本地管理端点加上上游 Provider 的双跳链路。管理端或上游
// 偶发过载时，只有这些暂态 HTTP 状态才适合重试；认证/策略/解析失败必须立刻报错。
const RETRYABLE_GATEWAY_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504])
const GATEWAY_RESPONSE_ATTEMPTS = 2
const GATEWAY_RETRY_DELAY_MS = 300

function isRetryableGatewayStatus(status) {
  return RETRYABLE_GATEWAY_HTTP_STATUSES.has(Number(status))
}

function gatewayRetryDelay(response) {
  return retryAfterMs(response) || GATEWAY_RETRY_DELAY_MS
}

const sleep = (ms, signal) => delay(ms, undefined, { signal })

async function discardResponse(response) {
  // 重试前释放未消费的错误响应，避免多账号轮询占住连接池。
  try { await response?.body?.cancel() } catch { /* 清理失败不掩盖原始 HTTP 错误。 */ }
}

async function readJsonResponse(response, phase, { maxBytes = MAX_BODY_BYTES, signal } = {}) {
  if (!response || typeof response.ok !== 'boolean') throw errorOf('CPA_RESPONSE_INVALID', `${phase} response is invalid`)
  if (!response.ok) {
    await discardResponse(response)
    throw responseStatusError(response, phase)
  }
  try {
    const length = safeNumber(headerValue(response.headers, 'content-length'))
    if (length !== null && length > maxBytes) {
      await discardResponse(response)
      throw errorOf('CPA_RESPONSE_INVALID', `${phase} response is too large`)
    }
    const body = await readJsonBounded(response, maxBytes, { signal })
    signal?.throwIfAborted()
    return body
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.code === 'CPA_RESPONSE_INVALID') throw error
    throw errorOf('CPA_RESPONSE_INVALID', error?.code === 'RESPONSE_TOO_LARGE'
      ? `${phase} response is too large` : `${phase} response body is not readable JSON`)
  }
}

export async function cpaManagementFetch(url, key, init = {}, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const signal = init.signal ?? options.signal
  const headers = { ...(init.headers ?? {}), 'X-Management-Key': key }
  let response
  try {
    response = await fetchWithRetry(url, { ...init, headers, redirect: 'manual', signal }, {
      attempts: 2, timeoutMs: init.timeoutMs ?? 15_000, fetchImpl,
    })
  } catch (error) {
    signal?.throwIfAborted()
    if (error?.code) throw error
    throw errorOf('CPA_OUTER_HTTP_ERROR', 'management request failed', { status: 0 })
  }
  if (response.status >= 300 && response.status < 400) { await discardResponse(response); throw errorOf('CPA_REDIRECT_REFUSED', 'CPA redirect refused', { status: response.status }) }
  return readJsonResponse(response, new URL(url).pathname, { signal })
}

// 面板密码只发给 /panel/login。错误密码按 IP 限流，登录失败不自动重试。
// 同一地址、同一密码的并发刷新共享登录任务，取消某一刷新不影响其余请求。
// 同一进程内用随机盐派生会话索引，不把面板密码存入会话缓存。
const panelCacheSalt = randomBytes(32)
const derivePanelKey = promisify(scrypt)
const panelDerivations = new Set()
const PANEL_SESSIONS = new Map()
const PANEL_PENDING = new Map()
const PANEL_SESSION_BUFFER_MS = 300_000
const PANEL_TOKEN_SHAPE = /^([0-9]{10})\.[A-Za-z0-9_-]{8,64}\.[0-9a-f]{64}$/

function panelCacheKey(baseURL, password) {
  // 仅在派生过程中合并相同请求，保证并发等待者一起进入登录队列。
  for (const entry of panelDerivations) {
    if (entry.baseURL === baseURL && entry.password === password) return entry.promise
  }
  const entry = { baseURL, password }
  entry.promise = derivePanelKey(password, panelCacheSalt, 32).then(bytes => {
    if (!panelDerivations.has(entry)) throw errorOf('CPA_AUTH_FAILED', 'qoder credentials changed')
    return baseURL + '|' + bytes.toString('hex')
  }).finally(() => panelDerivations.delete(entry))
  panelDerivations.add(entry)
  return entry.promise
}

async function loginQoderPanel(source, password, fetchImpl, signal) {
  let response
  try {
    response = await fetchImpl(endpoint(source, '/panel/login'), {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
      redirect: 'manual',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    })
  } catch {
    throw errorOf('CPA_OUTER_HTTP_ERROR', 'qoder panel login failed')
  }
  if (response.status >= 300 && response.status < 400) {
    await discardResponse(response)
    throw errorOf('CPA_REDIRECT_REFUSED', 'CPA redirect refused', { status: response.status })
  }
  if ([401, 403, 429].includes(response.status)) {
    const detail = response.status === 401 ? 'qoder panel password rejected'
      : response.status === 429 ? 'qoder panel login throttled (too many attempts); wait before retrying'
        : 'qoder panel is locked: provision a panel password on the hub first'
    await discardResponse(response)
    throw errorOf('CPA_AUTH_FAILED', detail, { status: response.status })
  }
  const payload = await readJsonResponse(response, '/panel/login', { signal })
  const token = payload?.token
  const match = typeof token === 'string' && PANEL_TOKEN_SHAPE.exec(token)
  const expiresAt = Number(match?.[1]) * 1000
  if (payload?.ok !== true || !match || expiresAt <= Date.now()) {
    throw errorOf('CPA_RESPONSE_INVALID', 'qoder panel login returned no session token')
  }
  return { token, expiresAt }
}

async function qoderPanelToken(source, password, key, { fetchImpl, signal }) {
  signal?.throwIfAborted()
  const cached = PANEL_SESSIONS.get(key)
  if (cached?.expiresAt > Date.now() + PANEL_SESSION_BUFFER_MS) return cached.token
  PANEL_SESSIONS.delete(key)
  let task = PANEL_PENDING.get(key)
  if (!task) {
    const controller = new AbortController()
    const promise = loginQoderPanel(source, password, fetchImpl, controller.signal).then(session => {
      controller.signal.throwIfAborted()
      if (PANEL_SESSIONS.size >= 16) PANEL_SESSIONS.delete(PANEL_SESSIONS.keys().next().value)
      PANEL_SESSIONS.set(key, session)
      return session.token
    }).finally(() => {
      if (PANEL_PENDING.get(key) === task) PANEL_PENDING.delete(key)
    })
    task = { promise, controller, waiters: 0 }
    PANEL_PENDING.set(key, task)
  }
  task.waiters++
  let abort
  try {
    if (!signal) return await task.promise
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    return await Promise.race([task.promise, cancelled])
  } finally {
    signal?.removeEventListener('abort', abort)
    if (--task.waiters === 0 && PANEL_PENDING.get(key) === task) {
      PANEL_PENDING.delete(key)
      task.controller.abort()
    }
  }
}

// 改密、清除或卸载时也中止旧登录，防止它稍后把会话写回缓存。
export function resetQoderPanelSessions(baseURL = '') {
  const origin = normalizeGatewayBaseUrl(baseURL) || baseURL
  for (const entry of panelDerivations) {
    if (!origin || entry.baseURL === origin) panelDerivations.delete(entry)
  }
  const matches = key => !origin || key.startsWith(origin + '|')
  for (const key of PANEL_SESSIONS.keys()) if (matches(key)) PANEL_SESSIONS.delete(key)
  for (const [key, task] of PANEL_PENDING) {
    if (!matches(key)) continue
    PANEL_PENDING.delete(key)
    task.controller.abort()
  }
}

async function fetchManagement(source, path, managementKey, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const url = endpoint(source, path)
  const qoderPanel = source.type === 'qoder'
  const sessionKey = qoderPanel ? await panelCacheKey(source.baseURL, managementKey) : ''
  let panelToken = qoderPanel ? await qoderPanelToken(source, managementKey, sessionKey, { fetchImpl, signal: options.signal }) : ''
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(qoderPanel
      ? { 'X-Panel-Token': panelToken }
      : source.type === 'antigravity-manager' || source.type === 'magpie'
        ? { Authorization: 'Bearer ' + managementKey, ...options.accessHeaders }
        : { 'X-Management-Key': managementKey }),
  }
  let panelRelogged = false
  let transientRetries = GATEWAY_RESPONSE_ATTEMPTS - 1
  for (;;) {
    let response
    try {
      response = await fetchWithRetry(url, { method: 'GET', headers, redirect: 'manual', signal: options.signal }, {
        attempts: 2, timeoutMs: 15_000, fetchImpl,
      })
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error?.code) throw error
      throw errorOf('CPA_OUTER_HTTP_ERROR', 'management request failed', { status: 0 })
    }
    if (response.status >= 300 && response.status < 400) { await discardResponse(response); throw errorOf('CPA_REDIRECT_REFUSED', 'CPA redirect refused', { status: response.status }) }
    // hub 重启/改密会让旧 token 失效：丢弃会话重登一次（额外预算，不挤占暂态重试）。
    if (qoderPanel && (response.status === 401 || response.status === 403)) {
      if (PANEL_SESSIONS.get(sessionKey)?.token === panelToken) PANEL_SESSIONS.delete(sessionKey)
      if (response.status === 401 && !panelRelogged) {
        await discardResponse(response)
        panelRelogged = true
        panelToken = await qoderPanelToken(source, managementKey, sessionKey, { fetchImpl, signal: options.signal })
        headers['X-Panel-Token'] = panelToken
        continue
      }
    }
    // 管理端临时过载/限流时按 Retry-After 或短退避再试一次。
    if (isRetryableGatewayStatus(response.status) && transientRetries > 0) {
      transientRetries--
      await discardResponse(response)
      await sleep(gatewayRetryDelay(response), options.signal)
      continue
    }
    return { payload: await readJsonResponse(response, path, options), serverVersion: headerValue(response.headers, 'x-cpa-version') }
  }
}

/** Resolve only the management key value, never returning it to callers' state. */
export function resolveManagementKey(ctx, source) {
  return resolveGatewayCredential(ctx, managementKeyVarOf(source), source.type === 'qoder')
}

async function resolveGatewayCredential(ctx, varName, preserveWhitespace = false) {
  const secret = value => preserveWhitespace ? value : value.trim()
  const credentials = ctx?.get?.('credentials')
  if (credentials !== undefined) {
    try {
      const hit = await credentials.resolve(credentialRef(varName))
      if (typeof hit?.value === 'string' && hit.value.trim()) return { value: secret(hit.value), configured: true, source: text(hit.source) || 'store', varName }
    } catch {}
  }
  const env = process.env[varName]
  if (text(env)) return { value: secret(env), configured: true, source: 'env', varName }
  return { value: '', configured: false, source: 'none', varName }
}

function authCollection(payload) {
  if (Array.isArray(payload)) return payload
  const object = asRecord(payload)
  for (const key of ['auth_files', 'authFiles', 'files', 'accounts', 'data']) if (Array.isArray(object?.[key])) return object[key]
  return null
}

function strictAuth(raw) {
  const object = asRecord(raw)
  if (!object) return null
  const out = {}
  for (const key of SAFE_AUTH_KEYS) {
    if (!(key in object)) continue
    const value = object[key]
    if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') out[key] = value
  }
  const authIndex = boundedText(out.auth_index || out.authIndex, MAX_AUTH_INDEX_LENGTH)
  if (!authIndex) return null
  out.authIndex = authIndex
  if (typeof out.provider === 'string') out.provider = boundedText(out.provider, MAX_PROVIDER_LENGTH)
  if (typeof out.type === 'string') out.type = boundedText(out.type, MAX_PROVIDER_LENGTH)
  if (typeof out.email === 'string') out.email = boundedText(out.email, MAX_EMAIL_LENGTH)
  for (const key of ['project_id', 'projectId', 'account', 'label', 'status_message', 'statusMessage', 'plan_type', 'planType']) {
    if (typeof out[key] === 'string') out[key] = boundedText(out[key], MAX_METADATA_LENGTH)
  }
  if (!text(out.projectId) && text(out.project_id)) out.projectId = boundedText(out.project_id, MAX_METADATA_LENGTH)
  if (!text(out.chatgptAccountId) && text(out.chatgpt_account_id)) out.chatgptAccountId = boundedText(out.chatgpt_account_id, MAX_ACCOUNT_ID_LENGTH)
  if (!text(out.userId) && text(out.user_id)) out.userId = boundedText(out.user_id, MAX_ACCOUNT_ID_LENGTH)
  return out
}

export const pickAuthFileMetadata = strictAuth

export function discoverGatewayAccounts(payload, includeProviders = Object.keys(GATEWAY_PROVIDER_ADAPTERS)) {
  const rows = authCollection(payload)
  if (rows === null) throw errorOf('CPA_RESPONSE_INVALID', 'auth-files response has no account list')
  const allowed = new Set((Array.isArray(includeProviders) ? includeProviders : []).map(value => canonicalGatewayProvider(boundedText(value, MAX_PROVIDER_LENGTH))).filter(Boolean))
  const accounts = []
  const unsupported = new Set()
  for (const raw of rows) {
    const account = strictAuth(raw)
    if (account === null) continue
    const rawProvider = text(account.provider || account.type).toLowerCase()
    const provider = canonicalGatewayProvider(rawProvider)
    if (provider === null) {
      if (rawProvider) unsupported.add(rawProvider)
      continue
    }
    if (!allowed.has(provider)) continue
    accounts.push({ ...account, provider })
  }
  return { accounts: accounts.slice(0, MAX_ACCOUNTS), unsupportedProviders: [...unsupported].sort(), truncated: accounts.length > MAX_ACCOUNTS }
}

export const discoverAccounts = discoverGatewayAccounts

function stableAccountId(provider, account) {
  const identity = text(account.email) || text(account.account) || text(account.authIndex)
  return createHash('sha256').update(`${provider}\n${identity}`).digest('hex').slice(0, 16)
}

export function maskAccountLabel(account) {
  const email = boundedText(account?.email, MAX_EMAIL_LENGTH)
  const at = email.lastIndexOf('@')
  if (at > 0 && at < email.length - 1) {
    const local = email.slice(0, at)
    const domain = email.slice(at + 1)
    const visible = local.length <= 1 ? '*' : `${local[0]}***`
    return `${visible}@${domain.slice(0, 80)}`
  }
  const label = boundedText(account?.label || account?.account, MAX_METADATA_LENGTH)
  return label ? `${label.slice(0, 2)}***` : 'account'
}

export const maskLabel = maskAccountLabel

function publicAccount(account, patch = {}) {
  const provider = account.provider
  return {
    id: patch.id ?? stableAccountId(provider, account),
    provider,
    label: boundedText(patch.label, MAX_METADATA_LENGTH) || maskAccountLabel(account),
    status: patch.status || 'error',
    message: text(patch.message).slice(0, 160),
    windows: Array.isArray(patch.windows) ? patch.windows : [],
    ...(patch.plan ? { plan: text(patch.plan).slice(0, 40) } : {}),
    ...(patch.realm ? { realm: text(patch.realm).slice(0, 16) } : {}),
    ...(patch.credits !== undefined ? { credits: patch.credits } : {}),
  }
}

function normalizeInnerEnvelope(payload, phase) {
  const object = asRecord(payload)
  const status = Number(object?.status_code)
  if (!Number.isInteger(status) || typeof object.body !== 'string') throw errorOf('CPA_RESPONSE_INVALID', `${phase} envelope is invalid`)
  if (status < 200 || status >= 300) throw errorOf('CPA_INNER_HTTP_ERROR', `${phase} upstream HTTP ${status}`, { status })
  if (Buffer.byteLength(object.body, 'utf8') > MAX_BODY_BYTES) throw errorOf('CPA_RESPONSE_INVALID', `${phase} upstream body is too large`, { upstreamBody: true })
  try { return JSON.parse(object.body) } catch { throw errorOf('CPA_RESPONSE_INVALID', `${phase} upstream body is not JSON`, { upstreamBody: true }) }
}

async function apiCall(source, managementKey, account, request, options = {}) {
  options.signal?.throwIfAborted()
  const fetchImpl = options.fetchImpl ?? fetch
  // 副作用端点硬闸(FORBIDDEN_REQUEST_MARKERS 的实际执行点):任何请求(URL 或
  // body 序列化)命中消费/补全端点标记即拒绝发出——深度防御,防未来 adapter
  // 改动引入会烧积分或消耗 token 的端点(额度表绝不允许产生计费副作用)。
  const serializedRequest = JSON.stringify([request.method, request.url, request.data ?? ''])
  for (const marker of FORBIDDEN_REQUEST_MARKERS) {
    if (serializedRequest.includes(marker)) {
      throw errorOf('SOURCE_BLOCKED_BY_POLICY', `refusing side-effect endpoint: ${marker}`)
    }
  }
  const body = {
    auth_index: account.authIndex,
    method: request.method,
    url: request.url,
    header: { ...(request.headers ?? {}) },
    ...(request.data !== undefined ? { data: request.data } : {}),
  }
  // Project/account metadata is taken from strict discovery only; it is never public state.
  const projectId = antigravityProjectId(account)
  if (projectId && request.url.includes('cloudcode-pa')) {
    body.data = request.data || JSON.stringify({ project: projectId })
  }
  for (let attempt = 0; attempt < GATEWAY_RESPONSE_ATTEMPTS; attempt++) {
    let response
    try {
      response = await fetchWithRetry(endpoint(source, GATEWAY_MANAGEMENT_PATHS.apiCall), {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Management-Key': managementKey },
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: options.signal,
      }, { attempts: 2, timeoutMs: 30_000, fetchImpl })
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error?.code) throw error
      throw errorOf('CPA_OUTER_HTTP_ERROR', 'CPA api-call failed')
    }
    if (response.status >= 300 && response.status < 400) { await discardResponse(response); throw errorOf('CPA_REDIRECT_REFUSED', 'CPA redirect refused', { status: response.status }) }
    // api-call 是副作用闸门已校验的只读额度请求；仅对暂态管理端状态重放一次。
    if (isRetryableGatewayStatus(response.status) && attempt + 1 < GATEWAY_RESPONSE_ATTEMPTS) {
      await discardResponse(response)
      await sleep(gatewayRetryDelay(response), options.signal)
      continue
    }
    try {
      const envelope = await readJsonResponse(response, 'api-call', options)
      return normalizeInnerEnvelope(envelope, 'api-call')
    } catch (error) {
      options.signal?.throwIfAborted()
      // CPA 把上游 HTTP 状态装进 JSON envelope。429/5xx 同样属于暂态，
      // 但认证、策略与格式错误绝不重试。
      if (error?.code === 'CPA_INNER_HTTP_ERROR' && isRetryableGatewayStatus(error.status)
        && attempt + 1 < GATEWAY_RESPONSE_ATTEMPTS) {
        await sleep(GATEWAY_RETRY_DELAY_MS, options.signal)
        continue
      }
      throw error
    }
  }
  throw errorOf('CPA_OUTER_HTTP_ERROR', 'CPA api-call retry exhausted', { status: 0 })
}

const isGeminiWindow = window => /gemini/i.test(`${window.id} ${window.label}`)
const antigravityCanFallback = error => error?.code === 'CPA_INNER_HTTP_ERROR' || error?.code === 'PROVIDER_PARSE_ERROR'
  || error?.code === 'CPA_RESPONSE_INVALID' && error.upstreamBody === true

async function queryApiAccount(source, managementKey, account, options = {}) {
  options.signal?.throwIfAborted()
  const adapter = GATEWAY_PROVIDER_ADAPTERS[account.provider]
  if (!adapter || typeof adapter.requests !== 'function') return publicAccount(account, { status: 'unsupported', message: 'provider adapter is unavailable' })
  if (account.provider === 'codex' && !account.authIndex) return publicAccount(account, { status: 'capability_missing', message: 'PROVIDER_CAPABILITY_MISSING: Codex account metadata is missing' })
  if (account.provider === 'antigravity' && !text(account.project_id || account.projectId)) {
    return publicAccount(account, { status: 'capability_missing', message: 'PROVIDER_CAPABILITY_MISSING: Antigravity project metadata is missing' })
  }
  const requests = adapter.requests(account)
  const bodies = new Array(requests.length)
  const antigravityWindows = new Map()
  const collectAntigravity = payload => {
    const parsed = adapter.parse(payload)
    for (const window of parsed.windows) if (!antigravityWindows.has(window.id)) antigravityWindows.set(window.id, window)
  }
  const hasGemini = () => [...antigravityWindows.values()].some(isGeminiWindow)
  let fallbackAllowed = true
  let lastError = null
  for (let index = 0; index < requests.length; index++) {
    try {
      bodies[index] = await apiCall(source, managementKey, account, requests[index], options)
      if (account.provider === 'antigravity') {
        collectAntigravity(bodies[index])
        if (!hasGemini()) continue
      }
      if (account.provider !== 'xai') break
    } catch (error) {
      options.signal?.throwIfAborted()
      lastError = error
      if (account.provider === 'antigravity' && antigravityCanFallback(error)) continue
      if (account.provider === 'xai') continue
      fallbackAllowed = false
      break
    }
  }
  const available = bodies.filter(value => value !== undefined).length
  if (available === 0) {
    const code = lastError?.code || 'CPA_OUTER_HTTP_ERROR'
    return publicAccount(account, { status: 'error', message: safeMessage(code, lastError?.message) })
  }
  try {
    const unpack = value => {
      const object = asRecord(value)
      return object !== null && object.config !== undefined ? object.config : value
    }
    if (account.provider === 'antigravity') {
      if (fallbackAllowed && !hasGemini()) {
        for (const url of ANTIGRAVITY_MODELS_URLS) {
          options.signal?.throwIfAborted()
          try {
            const res = await apiCall(source, managementKey, account, {
              method: 'POST',
              url,
              headers: ANTIGRAVITY_REQUEST_HEADERS,
              data: '{}',
            }, options)
            options.signal?.throwIfAborted()
            collectAntigravity({ models: res?.models })
            if (hasGemini()) break
          } catch (error) {
            options.signal?.throwIfAborted()
            lastError = error
            if (!antigravityCanFallback(error)) break
          }
        }
      }
      if (antigravityWindows.size === 0) throw lastError ?? errorOf('PROVIDER_PARSE_ERROR', 'Antigravity has no valid quota windows')
      const windows = [...antigravityWindows.values()].filter(window => !source.antigravityOnlyGemini || isGeminiWindow(window))
      return publicAccount(account, { status: 'ok', windows })
    }
    const targetPayload = account.provider === 'xai'
      ? { weekly: unpack(bodies[0]), monthly: unpack(bodies[1]) }
      : bodies.find(value => value !== undefined)
    const parsed = adapter.parse(targetPayload, { now: options.now })
    return publicAccount(account, { status: 'ok', windows: parsed.windows, plan: parsed.plan })
  } catch (error) {
    options.signal?.throwIfAborted()
    const code = error?.code || 'PROVIDER_PARSE_ERROR'
    return publicAccount(account, { status: 'error', message: safeMessage(code, error?.message) })
  }
}

async function runLimited(items, limit, worker) {
  const results = new Array(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  })
  await Promise.all(runners)
  return results
}

async function queryWorkBuddy(source, managementKey, discovered, options = {}) {
  try {
    const response = await fetchManagement(source, GATEWAY_MANAGEMENT_PATHS.workbuddyCredits, managementKey, options)
    const parsed = parseWorkBuddyCredits(response.payload)
    const byIndex = new Map(discovered.map(account => [account.authIndex, account]))
    return parsed.accounts.map(row => {
      const authIndex = text(row.authIndex)
      const account = byIndex.get(authIndex) || { provider: 'workbuddy', authIndex }
      return publicAccount({ ...account, provider: 'workbuddy' }, {
        status: row.status === 'ok' ? 'ok' : row.status,
        message: row.message,
        windows: row.windows,
        credits: row.credits,
      })
    })
  } catch (error) {
    options.signal?.throwIfAborted()
    const code = error?.status === 404 ? 'WORKBUDDY_PLUGIN_UNAVAILABLE' : error?.code || 'CPA_OUTER_HTTP_ERROR'
    return discovered.map(account => publicAccount(account, { status: 'error', message: safeMessage(code, error?.message) }))
  }
}

export function emptyGatewayQuota(source = {}) {
  const cfg = normalizeGatewaySource(source)
  return {
    id: cfg.id,
    type: cfg.type,
    label: cfg.label,
    status: cfg.enabled === false || cfg.display === 'off' ? 'off' : 'error',
    message: '',
    fetchedAt: 0,
    attemptedAt: 0,
    serverVersion: '',
    keyConfigured: false,
    keySource: 'none',
    accounts: [],
    unsupportedProviders: [],
  }
}

export const emptyGatewayQuotaSource = emptyGatewayQuota

function managerSnapshot(payload, source, base) {
  if (!Array.isArray(payload?.accounts)) throw errorOf('CPA_RESPONSE_INVALID', 'Manager response has no account list')
  const rows = payload.accounts.filter(row => asRecord(row) && text(row.id) && !row.disabled && !row.proxy_disabled)
  const current = rows.findIndex(row => row.id === payload.current_account_id || row.is_current === true)
  if (current > 0) rows.unshift(...rows.splice(current, 1))
  const accounts = rows.slice(0, MAX_ACCOUNTS).map(row => {
    const blocked = row.validation_blocked === true || row.quota?.is_forbidden === true
    const windows = blocked ? [] : antigravityManagerWindows(row.quota, source.antigravityOnlyGemini)
    const account = { provider: 'antigravity', email: text(row.email), label: text(row.name), authIndex: row.id }
    return publicAccount(account, {
      id: stableAccountId('antigravity-manager', { authIndex: row.id }),
      windows, status: blocked ? 'error' : windows.length ? 'ok' : 'unknown',
      plan: text(row.quota?.subscription_tier),
    })
  })
  return { ...base, accounts, status: accounts.some(row => row.status !== 'ok') ? 'partial' : 'ok',
    fetchedAt: base.attemptedAt, message: rows.length > MAX_ACCOUNTS ? 'Showing the first 16 accounts' : '' }
}

/**
 * qoder2api-hub 的 /accounts 只读响应 → gatewayQuota 快照（形状对齐 managerSnapshot）。
 * 只展示真实账号：汇总用量（请求数 / 参考费用）已移除。
 */
function qoderSnapshot(accountsPayload, base) {
  const parsed = qoderAccountRows(accountsPayload)
  if (!parsed) throw errorOf('CPA_RESPONSE_INVALID', 'qoder response has no account list')
  const occurrences = new Map()
  const accounts = parsed.rows.map(row => {
    const identity = JSON.stringify([row.realm, row.uid ? 'uid' : 'nickname', row.uid || row.nickname])
    const order = (occurrences.get(identity) || 0) + 1
    occurrences.set(identity, order)
    const account = { provider: 'qoder', label: row.uid, authIndex: identity + '#' + order }
    let status = 'ok', message = ''
    if (!row.enabled) {
      status = 'error'
      message = '账号已停用'
    } else if (row.failed) {
      status = row.windows.length ? 'stale' : 'error'
      message = row.windows.length ? '额度刷新失败，显示上次快照' : '额度刷新失败'
    } else if (!row.windows.length) {
      status = 'unknown'
      message = '暂无额度数据'
    } else if (row.truncated) {
      status = 'partial'
      message = `仅显示前 ${MAX_QODER_POOLS} 个个人积分池`
    }
    return publicAccount(account, {
      label: row.nickname, windows: row.windows, status, message, plan: row.plan, realm: row.realm,
    })
  })
  const messages = []
  if (parsed.truncated) messages.push(`仅显示前 ${MAX_QODER_ACCOUNTS} 个账号`)
  if (parsed.rows.some(row => row.truncated)) messages.push(`每个账号仅显示前 ${MAX_QODER_POOLS} 个个人积分池`)
  return {
    ...base, accounts,
    status: messages.length || accounts.some(row => row.status !== 'ok') ? 'partial' : 'ok',
    fetchedAt: base.attemptedAt,
    message: messages.join('；'),
  }
}

function magpieUnit(value) {
  const unit = boundedText(value, 32)
  const code = unit.toUpperCase()
  return isSupportedCurrency(code) ? code : unit
}

function magpieWindowOf(window, index, provider) {
  const record = asRecord(window)
  if (!record) return null
  const rawName = boundedText(record.name, MAX_PROVIDER_LENGTH) || `window-${index + 1}`
  const id = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || `window-${index + 1}`
  const reading = record.used ?? record.usedPercent ?? record.percent
  // Older Qoder and Qianfan windows expose a credit pair without a unit.
  const explicit = magpieCount(record) ?? magpieCreditCount(record)
  const count = explicit ?? (/qoder|qianfan/i.test(provider) ? magpieCreditCount({ ...record, unit: 'credits' }) : null)
  // magpieCount rounds differences for point aggregation. Monetary amounts are
  // converted before display rounding, so retain all source digits here.
  if (isSupportedCurrency(record.unit) && count?.limit != null) {
    if (Number.isFinite(record.balance) && record.balance >= 0) count.used = count.limit - count.remaining
    else count.remaining = Math.max(0, count.limit - count.used)
  }
  const countPercent = count?.limit > 0 && count.used != null ? count.used / count.limit * 100 : null
  const used = record.notReadSince || record.text || record.unlimited || count && countPercent === null
    ? null : countPercent ?? (Number.isFinite(reading) ? reading : null)
  const percent = used === null ? null : Math.max(0, Math.min(100, used))
  return {
    id,
    label: boundedText(record.label, MAX_METADATA_LENGTH) || rawName,
    ...(record.unit ? { unit: record.unit } : count && !explicit ? { unit: 'credits' } : {}),
    ...(count ? {
      creditRemaining: count.remaining,
      ...(count.limit != null ? { creditUsed: count.used, creditLimit: count.limit } : {}),
    } : record.notReadSince ? { reading: '—' } : record.unlimited === true || text(record.display) ? { reading: boundedText(record.display, 80) || '∞' } : {}),
    ...(percent === null ? {} : { percent }),
    resetsAt: boundedText(record.resetsAt || record.resets_at, 40),
    periodHours: null,
    scope: magpieWindowScope(record),
  }
}

/** Magpie 网关:一张卡片一个 provider 分组,自动跟随服务端返回的 owned_by。 */
function magpieSnapshot(payload, base) {
  const cards = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.cards) ? payload.cards : null
  if (cards === null) throw errorOf('CPA_RESPONSE_INVALID', 'Magpie response has no card list')
  const discovered = new Map()
  for (const raw of cards.slice(0, MAX_MAGPIE_CHOICES)) {
    const card = asRecord(raw)
    if (!card) continue
    const provider = boundedText(card.provider, MAX_PROVIDER_LENGTH) || 'unknown'
    const user = boundedText(card.user ?? card.account, MAX_EMAIL_LENGTH)
    const name = boundedText(card.name ?? card.label, MAX_METADATA_LENGTH)
    // Resolve the unit before computing any totals. A row called "Credits"
    // with a currency must never be merged into a pool of points.
    const rawWindows = Array.isArray(card.windows) ? card.windows.map(window => {
      if (!asRecord(window)) return window
      return { ...window, unit: magpieUnit(text(window.unit) || window.currency) }
    }) : []
    const windows = rawWindows.slice(0, 8).map((window, i) => magpieWindowOf(window, i, provider)).filter(Boolean)
    const balance = Number.isFinite(card.balance) ? String(card.balance) : boundedText(card.balance, 80)
    const balanceUnit = magpieUnit(text(card.balanceUnit) || text(card.currency) || card.unit)
    if (balance) windows.push({ id: 'balance', label: '', reading: balance, ...(balanceUnit ? { unit: balanceUnit } : {}), resetsAt: null, periodHours: null, scope: 'balance' })
    const credit = asRecord(card.credits)
    const credits = credit && [credit.used, credit.remaining, credit.limit].some(Number.isFinite) ? {
      unit: magpieUnit(text(credit.unit) || credit.currency), used: Number.isFinite(credit.used) ? credit.used : null,
      remaining: Number.isFinite(credit.remaining) ? credit.remaining : null, limit: Number.isFinite(credit.limit) ? credit.limit : null,
      fetchedAt: null, packages: [],
    } : magpieTotal(rawWindows)
    if (credit && credits && (windows.length === 0 || balance)) {
      const limit = credits.limit, used = credits.used ?? (limit == null || credits.remaining == null ? null : Math.max(0, limit - credits.remaining))
      const remaining = credits.remaining ?? (limit == null || used == null ? null : Math.max(0, limit - used))
      if (remaining != null && remaining >= 0 && (!balance || limit != null)) {
        const row = { id: 'account-credits', label: credits.unit || 'Credits', scope: magpieWindowScope(credits), periodHours: null, resetsAt: null,
          ...(credits.unit ? { unit: credits.unit } : {}),
          creditRemaining: remaining, ...(limit != null && limit >= 0 && used != null && used >= 0 ? { creditLimit: limit, creditUsed: used,
            ...(limit > 0 ? { percent: Math.min(100, used / limit * 100) } : {}) } : {}) }
        windows.push(row)
      }
    }
    const identity = `${provider}:${user || name || provider}`
    const id = stableAccountId(provider, { email: user, account: name, authIndex: identity })
    discovered.set(id, publicAccount(
      { provider, email: user || name, label: user || name || provider, authIndex: identity },
      {
        id,
        status: card.error || card.status === 'error' ? 'error' : windows.length || credits ? 'ok' : 'unknown',
        windows,
        ...(boundedText(card.plan, 40) ? { plan: boundedText(card.plan, 40) } : {}),
        ...(credits ? { credits } : {}),
      },
    ))
  }
  const accounts = [...discovered.values()]
  return { ...base, accounts, status: accounts.some(row => row.status !== 'ok') ? 'partial' : 'ok',
    fetchedAt: Number(base.attemptedAt) || 0, serverVersion: boundedText(payload.version, 80) }
}

// A provider may repeat a balance as account credits. Hiding that window also
// hides its duplicate, even if a visible time window remains on the card.
function mirrorsCredits(window, credits) {
  if (window.id === 'account-credits') return true
  if (!credits || !isSupportedCurrency(credits.unit) || credits.remaining == null) return false
  // Match the client-side duplicate check even when the provider names the
  // balance "Wallet". Equal remainders alone do not identify different limits.
  if (credits.limit != null && credits.limit !== window.creditLimit) return false
  if (window.creditRemaining != null) return window.unit === credits.unit && window.creditRemaining === credits.remaining
  if (!window.reading || window.unit && window.unit !== credits.unit) return false
  if (window.unit && /^-?\d+(\.\d+)?e[+-]?\d{1,3}$/i.test(window.reading)) return Number(window.reading) === credits.remaining
  const [, unit, value] = /^([¥￥$€]|[A-Z]{3})?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/.exec(window.reading.trim()) ?? []
  const code = ({ '¥': 'CNY', '￥': 'CNY', '$': 'USD', '€': 'EUR' })[unit] ?? unit ?? window.unit
  return code === credits.unit && value != null && Number(value.replaceAll(',', '')) === credits.remaining
}

// The host caches masked account data so changing visibility takes effect without a new request.
export function visibleMagpieQuota(snapshot, source) {
  if (!['ok', 'partial', 'stale'].includes(snapshot.status)) return snapshot
  const all = orderMagpieRows(snapshot.accounts, source.accountOrder, account => account.id)
  const hidden = new Set(source.hiddenAccountIds)
  const visible = all.filter(account => !hidden.has(account.id))
  const projected = projectMagpieCards(visible, source)
  const choices = new Map()
  for (const account of [...all, ...projected]) for (const window of account.windows) {
    choices.set(magpieWindowKey(window), window.label || window.id)
  }
  const hiddenWindows = new Set(source.hiddenWindows)
  const accounts = projected.slice(0, MAX_ACCOUNTS).map(account => {
    const windows = account.windows.filter(window => !hiddenWindows.has(magpieWindowKey(window)))
    const card = { ...account, windows: orderMagpieRows(windows, source.windowOrder, magpieWindowKey) }
    if (account.windows.length && !windows.length || account.windows.some(window =>
      hiddenWindows.has(magpieWindowKey(window)) && mirrorsCredits(window, account.credits))) delete card.credits
    return card
  })
  return {
    ...snapshot,
    magpieWindows: [...choices].slice(0, MAX_MAGPIE_CHOICES).map(([id, label]) => ({ id, label })),
    magpieAccounts: all.map(({ id, provider, label }) => ({ id, provider, label })),
    status: snapshot.status === 'stale' ? 'stale' : accounts.some(row => row.status !== 'ok') ? 'partial' : 'ok',
    accounts,
    ...(projected.length > MAX_ACCOUNTS && snapshot.status !== 'stale' ? { message: 'Showing the first 16 visible cards' } : {}),
  }
}

/** Query one source. The returned object is safe for strict public state. */
export async function queryGatewayQuota(ctx, rawSource, options = {}) {
  options.signal?.throwIfAborted()
  const source = validateGatewaySource(rawSource)
  const clock = typeof options.now === 'function' ? options.now : () => typeof options.now === 'number' ? options.now : Date.now()
  const attemptedAt = Number(clock()) || Date.now()
  const base = { ...emptyGatewayQuota(source), attemptedAt }
  if (!source.enabled || source.display === 'off') return { ...base, status: 'off' }
  const magpie = source.type === 'magpie'
  const line = magpie ? magpieConnectorLine(source.baseURL) : null
  const effective = source.baseURL ? source : { ...source, baseURL: line?.baseURL || '' }
  if (!effective.baseURL) return { ...base, message: 'Magpie gateway address is not configured' }
  if (!source.baseURL) {
    // An inherited key stays on its own line. Remote HTTP still needs explicit opt-in.
    try {
      assertGatewayTransportAllowed(effective.baseURL, { ...source, allowPath: true, allowedHosts: [hostOf(effective.baseURL)] })
    } catch (error) { return { ...base, message: safeMessage(error.code, error.message) } }
  }
  let key = source.baseURL ? await resolveManagementKey(ctx, source) : { configured: false }
  let accessHeaders
  if (line) {
    const prefix = 'MAGPIE_LINE_' + line.id.toUpperCase() + '_'
    if (!key.configured) {
      key = await resolveGatewayCredential(ctx, prefix + 'API_KEY')
      if (key.configured) key.source = 'connector'
    }
    if (line.mode === 'cloudflare') {
      if (!line.baseURL.startsWith('https:')) return { ...base, message: 'Magpie Access requires HTTPS' }
      const [id, secret] = await Promise.all(['ACCESS_CLIENT_ID', 'ACCESS_CLIENT_SECRET'].map(field => resolveGatewayCredential(ctx, prefix + field)))
      if (!id.configured || !secret.configured) return { ...base, message: 'Magpie Access credentials are incomplete' }
      accessHeaders = { 'CF-Access-Client-Id': id.value, 'CF-Access-Client-Secret': secret.value }
    }
    const current = magpieConnectorLine(source.baseURL)
    if (current?.id !== line.id || current.baseURL !== line.baseURL || current.mode !== line.mode) return { ...base, message: 'Magpie line changed during refresh' }
  }
  options.signal?.throwIfAborted()
  base.keyConfigured = key.configured
  base.keySource = key.source || 'none'
  if (!key.configured) {
    return { ...base, message: source.type === 'qoder'
      ? 'CPA_AUTH_FAILED: qoder panel password is not configured'
      : 'CPA_AUTH_FAILED: management key is not configured' }
  }
  const fetchImpl = options.fetchImpl ?? fetch
  let authPayload
  let version = ''
  try {
    if (source.type === 'antigravity-manager') {
      const { payload } = await fetchManagement(source, '/api/accounts', key.value, { ...options, maxBytes: 2 * 1024 * 1024 })
      return managerSnapshot(payload, source, base)
    }
    if (source.type === 'qoder') {
      const { payload } = await fetchManagement(source, '/accounts?realm=all', key.value, { ...options, fetchImpl, maxBytes: 2 * 1024 * 1024 })
      return qoderSnapshot(payload, base)
    }
    if (source.type === 'magpie') {
      const { payload } = await fetchManagement(effective, GATEWAY_MANAGEMENT_PATHS.magpieCards, key.value, { ...options, accessHeaders })
      const envelope = text(payload?.status)
      if (envelope === 'forbidden' || envelope === 'unauthorized') throw errorOf('CPA_AUTH_FAILED', 'magpie gateway rejected the key', { status: 403 })
      if (envelope === 'unconfigured') throw errorOf('CPA_AUTH_FAILED', 'magpie gateway has no key configured', { status: 401 })
      if (envelope === 'error') throw errorOf('CPA_OUTER_HTTP_ERROR', 'magpie gateway error', { status: 0 })
      const snapshot = magpieSnapshot(payload, base)
      return options.deferMagpieDisplay ? snapshot : visibleMagpieQuota(snapshot, source)
    }
    const response = await fetchManagement(source, GATEWAY_MANAGEMENT_PATHS.authFiles, key.value, { ...options, fetchImpl })
    authPayload = response.payload
    version = response.serverVersion
  } catch (error) {
    options.signal?.throwIfAborted()
    return { ...base, status: 'error', message: safeMessage(error?.code || 'CPA_OUTER_HTTP_ERROR', error?.message) }
  }
  let discovery
  try {
    discovery = discoverGatewayAccounts(authPayload, source.includeProviders)
  } catch (error) {
    return { ...base, status: 'error', message: safeMessage(error?.code || 'CPA_RESPONSE_INVALID', error?.message) }
  }
  const normal = discovery.accounts.filter(account => account.provider !== 'workbuddy')
  const work = discovery.accounts.filter(account => account.provider === 'workbuddy')
  const apiAccounts = await runLimited(normal, DEFAULT_CONCURRENCY, account => queryApiAccount(source, key.value, account, { ...options, fetchImpl }))
  options.signal?.throwIfAborted()
  const workAccounts = work.length > 0 ? await queryWorkBuddy(source, key.value, work, { ...options, fetchImpl }) : []
  options.signal?.throwIfAborted()
  const accounts = [...apiAccounts, ...workAccounts]
  const successes = accounts.filter(account => account.status === 'ok').length
  const failures = accounts.filter(account => account.status === 'error' || account.status === 'capability_missing').length
  const status = accounts.length === 0 ? 'ok' : failures === 0 ? 'ok' : successes > 0 ? 'partial' : 'error'
  return {
    ...base,
    status,
    fetchedAt: Number(clock()) || attemptedAt,
    serverVersion: version,
    accounts,
    unsupportedProviders: discovery.unsupportedProviders,
    ...(discovery.truncated ? { message: 'auth-files account list truncated to 16 accounts' } : {}),
  }
}

export function gatewaySourceUsesVar(source, varName) {
  return !['agy-link', 'antigravity-acp', 'subscriptions', 'supergrok'].includes(source?.type) && managementKeyVarOf(source) === varName
}

export const __test = {
  authCollection,
  strictAuth,
  normalizeInnerEnvelope,
  stableAccountId,
  isLoopback,
  apiCall,
}
