/**
 * Native, single-account SuperGrok OAuth and billing quota.
 *
 * Behavior adapted from V1ki/dsh-plugin-subscriptions:
 * - src/providers/grok.ts (OIDC, token grants, tier and billing endpoint)
 * - src/auth/oauth-flow.ts (loopback callback lifecycle)
 * - src/providers/common.ts (TokenManager freshness semantics)
 *
 * This module deliberately owns no model catalog, inference, account pool, or
 * reference-plugin credentials. Secrets live only in DSH's structured grant
 * record and never appear in public status, errors, or logs.
 */
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import * as credentialsApi from '@deepseek-ai/dsh-credentials'
import { fetchWithRetry, readJsonBounded } from './net.js'
import { GROK_BILLING_URL, parseSuperGrokBilling } from './supergrok-billing.js'

export const SUPERGROK_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828'
export const SUPERGROK_DISCOVERY_URL = 'https://auth.x.ai/.well-known/openid-configuration'
export const SUPERGROK_PREEMPT_MS = 2 * 60_000
const SUPERGROK_SCOPE = 'openid profile email offline_access grok-cli:access api:access'
const CALLBACK_PATH = '/callback'
const RECORD_TYPE = 'oauth'
const TOMBSTONE_TYPE = 'logged-out'
const MAX_TOKEN_LENGTH = 65536

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const cleanText = (value, max = 160) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)
  : ''
const validSecret = value => typeof value === 'string' && value.length > 0
  && value.length <= MAX_TOKEN_LENGTH && !/[\r\n]/.test(value)

class SuperGrokError extends Error {
  constructor(code, { status = 0, oauthCode = '', retryAfterMs = 0, stage = '' } = {}) {
    super(code)
    this.name = 'SuperGrokError'
    this.code = code
    this.status = status
    this.oauthCode = oauthCode
    this.retryAfterMs = retryAfterMs
    this.stage = stage
  }
}

const failure = (code, options) => new SuperGrokError(code, options)

function decodeJwt(token) {
  if (typeof token !== 'string') return undefined
  const parts = token.split('.')
  if (parts.length < 2) return undefined
  try {
    const value = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return object(value) ? value : undefined
  } catch { return undefined }
}

function accountFromIdToken(token) {
  const payload = decodeJwt(token)
  return cleanText(payload?.email ?? payload?.preferred_username ?? payload?.name ?? payload?.sub)
}

/** Build the stored session without retaining a discovered endpoint URL. */
export function superGrokSessionFromTokens(tokens, { now = Date.now(), fallback = null } = {}) {
  if (!object(tokens) || !validSecret(tokens.access_token)) throw failure('invalid-token')
  const refresh = tokens.refresh_token ?? fallback?.refresh
  if (!validSecret(refresh) || typeof tokens.expires_in !== 'number'
    || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0) throw failure('invalid-token')
  const expires = now() + tokens.expires_in * 1000
  if (!Number.isSafeInteger(expires) || expires <= now()) throw failure('invalid-token')
  const account = accountFromIdToken(tokens.id_token) || cleanText(fallback?.account)
  const scopes = cleanText(tokens.scope ?? fallback?.scopes, 512)
  return {
    type: RECORD_TYPE,
    access: tokens.access_token,
    refresh,
    expires,
    ...(account ? { account } : {}),
    ...(scopes ? { scopes } : {}),
  }
}

function sessionFromRecord(record) {
  if (record?.kind !== 'grant' || !object(record.payload) || record.payload.type !== RECORD_TYPE) return null
  const value = record.payload
  if (!validSecret(value.access) || !validSecret(value.refresh)
    || typeof value.expires !== 'number' || !Number.isSafeInteger(value.expires) || value.expires <= 0) return null
  const account = cleanText(value.account)
  const scopes = cleanText(value.scopes, 512)
  return {
    type: RECORD_TYPE,
    access: value.access,
    refresh: value.refresh,
    expires: value.expires,
    ...(account ? { account } : {}),
    ...(scopes ? { scopes } : {}),
  }
}

const grantRecord = session => ({ kind: 'grant', payload: session })
const tombstoneRecord = now => ({ kind: 'grant', payload: { type: TOMBSTONE_TYPE, at: now() } })

/** Validate every discovered endpoint before any credential-bearing request. */
export function assertSuperGrokEndpoint(value, field = 'endpoint') {
  let url
  try { url = new URL(value) } catch { throw failure('invalid-discovery', { stage: field }) }
  if (url.protocol !== 'https:' || (url.hostname !== 'x.ai' && !url.hostname.endsWith('.x.ai'))
    || url.username || url.password || (url.port && url.port !== '443') || url.hash) {
    throw failure('invalid-discovery', { stage: field })
  }
  return url.href
}

function retryAfterMs(response, now) {
  const value = response.headers?.get?.('retry-after')
  if (!value) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(86400000, seconds * 1000)
  const instant = Date.parse(value)
  return Number.isFinite(instant) && instant > now() ? Math.min(86400000, instant - now()) : 0
}

async function endpointFailure(response, stage, now, signal) {
  let oauthCode = ''
  try {
    const body = await readJsonBounded(response, 65536, { signal, timeoutMs: 5000 })
    if (typeof body?.error === 'string') oauthCode = cleanText(body.error, 80)
    else if (object(body?.error)) oauthCode = cleanText(body.error.code, 80)
  } catch { /* HTTP status remains useful when the bounded error body is not JSON. */ }
  return failure('http', { status: response.status, oauthCode, retryAfterMs: retryAfterMs(response, now), stage })
}

function abortReason(signal) {
  return signal?.reason instanceof Error ? signal.reason : failure('aborted')
}

async function withSignal(promise, signal) {
  if (!signal) return promise
  signal.throwIfAborted?.()
  let listener
  const cancelled = new Promise((_, reject) => {
    listener = () => reject(abortReason(signal))
    signal.addEventListener('abort', listener, { once: true })
  })
  try { return await Promise.race([promise, cancelled]) }
  finally { signal.removeEventListener('abort', listener) }
}

// Stable reason keys only. The host locale (DSH preference) can differ from the
// browser language under language "auto", so the client renders these codes itself.
const CODES = new Set([
  'unavailable', 'storage', 'connected', 'disconnected', 'cancelled', 'manual', 'denied',
  'entitlement', 'invalid', 'discovery', 'timeout', 'transport', 'expired', 'refresh',
  'conflict', 'billing', 'billingAuth', 'unknown', 'port', 'aborted',
])

/**
 * Create the single-account SuperGrok owner.
 * Public methods: status(), rpc(), readQuota(), dispose().
 */
export function createSuperGrokAuth(ctx, {
  fetchImpl = fetch, now = Date.now,
  flowTimeoutMs = 180000, requestTimeoutMs = 15000,
  listenHost = '127.0.0.1', listenPort = 56121,
  onChanged = () => {},
} = {}) {
  let disposed = false, attempt = null, generation = 0, lastError = ''
  let discoveryPromise = null, refreshInflight = null, refreshForced = false, quotaInflight = null
  const lifecycle = new AbortController()
  const reasonCode = code => CODES.has(code) ? code : 'billing'
  const loginError = error => {
    if (!(error instanceof SuperGrokError)) return 'storage'
    if (error.code === 'invalid-discovery') return 'discovery'
    if (error.code === 'invalid-token') return 'invalid'
    if (error.code === 'http') return error.stage === 'discovery' ? 'discovery' : 'denied'
    return reasonCode(error.code)
  }
  const changed = () => { try { onChanged() } catch { /* UI notification cannot change auth results. */ } }
  const credentials = () => {
    const service = ctx?.get?.('credentials')
    return typeof service?.readRecord === 'function' && typeof service?.modifyRecord === 'function'
      && typeof credentialsApi.credentialKey === 'function' ? service : null
  }
  const key = () => credentialsApi.credentialKey('cost-meter', 'supergrok')

  async function load() {
    const service = credentials()
    if (!service) return null
    try { return sessionFromRecord(await service.readRecord(key())) }
    catch (error) { throw failure('storage', { cause: error }) }
  }

  async function status() {
    const available = !!credentials()
    const result = {
      available,
      connected: false,
      busy: !!attempt,
      phase: attempt?.status ?? 'idle',
      account: '',
      expiresAt: 0,
      authorizeUrl: attempt?.status === 'waiting' ? attempt.authorizeUrl : '',
      // Stable reason key; the client renders it in the UI language.
      code: lastError || (available ? 'disconnected' : 'unavailable'),
      message: '',
    }
    if (!available) {
      return result
    }
    try {
      const session = await load()
      if (session) {
        result.connected = true
        result.account = session.account ?? ''
        result.expiresAt = session.expires
        result.code = 'connected'
      }
    } catch { result.code = 'storage' }
    return result
  }

  function live(item) {
    return !disposed && attempt === item && item.generation === generation
  }

  function closeServers(item) {
    for (const server of item?.servers ?? []) {
      try { server.close() } catch {}
      try { server.closeAllConnections() } catch {}
    }
    if (item) item.servers = []
  }

  function finish(item, code = '') {
    if (!item) return
    clearTimeout(item.timer)
    closeServers(item)
    item.controller.abort(failure(code || 'aborted'))
    if (attempt === item) attempt = null
    if (code) lastError = code
  }

  function cancel(code = 'cancelled') {
    generation++
    const current = attempt
    attempt = null
    if (current) finish(current, code)
    else if (code) lastError = code
  }

  async function discover(signal) {
    if (!discoveryPromise) {
      discoveryPromise = (async () => {
        let response
        try {
          response = await fetchWithRetry(SUPERGROK_DISCOVERY_URL, {
            headers: { accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal,
          }, { attempts: 1, timeoutMs: requestTimeoutMs, fetchImpl })
        } catch (error) {
          if (signal?.aborted) throw abortReason(signal)
          throw failure('transport', { stage: 'discovery' })
        }
        if (!response.ok) throw await endpointFailure(response, 'discovery', now, signal)
        let document
        try { document = await readJsonBounded(response, 131072, { signal, timeoutMs: requestTimeoutMs }) }
        catch { throw failure('invalid-discovery') }
        if (!object(document)) throw failure('invalid-discovery')
        return {
          authorizationEndpoint: assertSuperGrokEndpoint(document.authorization_endpoint, 'authorization_endpoint'),
          tokenEndpoint: assertSuperGrokEndpoint(document.token_endpoint, 'token_endpoint'),
        }
      })().catch(error => { discoveryPromise = null; throw error })
    }
    return withSignal(discoveryPromise, signal)
  }

  async function tokenRequest(url, params, stage, signal) {
    let response
    try {
      response = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams(params).toString(), redirect: 'error', cache: 'no-store', signal,
      }, { attempts: 1, timeoutMs: requestTimeoutMs, fetchImpl })
    } catch (error) {
      if (signal?.aborted) throw abortReason(signal)
      throw failure('transport', { stage })
    }
    if (!response.ok) {
      const error = await endpointFailure(response, stage, now, signal)
      if (stage === 'exchange' && error.status === 403) throw failure('entitlement', { stage })
      throw error
    }
    try { return await readJsonBounded(response, 262144, { signal, timeoutMs: requestTimeoutMs }) }
    catch { throw failure('invalid-token', { stage }) }
  }

  function callbackPage(success) {
    const title = success ? 'Login successful' : 'Login failed'
    const detail = success ? 'You can close this tab and return to DeepSeek Harness.' : 'Return to DeepSeek Harness and retry.'
    return '<!doctype html><html><head><meta charset="utf-8"><title>' + title + '</title></head>'
      + '<body style="font-family:sans-serif"><h1>' + title + '</h1><p>' + detail + '</p></body></html>'
  }

  async function bindAttempt(item, endpoints) {
    const verifier = randomBytes(32).toString('base64url')
    item.verifier = verifier
    item.challenge = createHash('sha256').update(verifier).digest('base64url')
    item.state = randomBytes(32).toString('base64url')
    item.nonce = randomBytes(8).toString('hex')
    item.codePromise = new Promise((resolve, reject) => {
      item.resolveCode = resolve
      item.rejectCode = reject
    })
    const handler = (request, response) => {
      let url
      try { url = new URL(request.url ?? '/', item.redirectUri) } catch {}
      const expected = item.redirectUri && new URL(item.redirectUri)
      if (request.method !== 'GET' || !url || url.origin !== expected?.origin
        || url.username || url.password || url.hash || url.pathname !== CALLBACK_PATH) {
        response.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        response.end('not found')
        return
      }
      if (url.searchParams.getAll('state').length !== 1 || url.searchParams.get('state') !== item.state) {
        response.writeHead(400, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        response.end('state mismatch')
        return
      }
      const providerError = url.searchParams.get('error')
      const code = url.searchParams.get('code')
      if (!providerError && (!code || url.searchParams.getAll('code').length !== 1 || code.length > 8192)) {
        response.writeHead(400, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        response.end('missing authorization code')
        return
      }
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      response.end(callbackPage(!providerError))
      closeServers(item)
      if (providerError) item.rejectCode(failure('denied'))
      else item.resolveCode(code)
    }
    const server = createServer({ maxHeaderSize: 8192, requestTimeout: 10000 }, handler)
    server.unref()
    item.servers = [server]
    await new Promise((resolve, reject) => {
      const onError = () => {
        server.close()
        reject(failure('port'))
      }
      server.once('error', onError)
      server.listen(listenPort, listenHost, () => {
        server.removeListener('error', onError)
        resolve()
      })
    })
    if (!live(item)) throw failure('cancelled')
    const address = server.address()
    if (!address || typeof address === 'string') throw failure('port')
    item.redirectUri = `http://${listenHost}:${address.port}${CALLBACK_PATH}`
    const params = new URLSearchParams({
      response_type: 'code', client_id: SUPERGROK_CLIENT_ID, redirect_uri: item.redirectUri,
      scope: SUPERGROK_SCOPE, code_challenge: item.challenge, code_challenge_method: 'S256',
      state: item.state, nonce: item.nonce, plan: 'generic', referrer: 'dsh-cost-meter',
    })
    item.authorizeUrl = `${endpoints.authorizationEndpoint}?${params.toString()}`
    item.status = 'waiting'
    item.timer = setTimeout(() => item.rejectCode(failure('timeout')), flowTimeoutMs)
    item.timer.unref?.()
  }

  function feedManual(item, raw) {
    if (!live(item) || item.status !== 'waiting') throw failure('manual')
    let url
    try { url = new URL(String(raw ?? '').trim()) } catch { throw failure('manual') }
    const expected = new URL(item.redirectUri)
    const states = url.searchParams.getAll('state'), codes = url.searchParams.getAll('code')
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== expected.origin
      || url.username || url.password || url.hash || url.pathname !== expected.pathname
      || states.length !== 1 || states[0] !== item.state || codes.length > 1) throw failure('manual')
    if (url.searchParams.get('error')) {
      item.rejectCode(failure('denied'))
      return
    }
    const code = url.searchParams.get('code')
    if (!code || code.length > 8192) throw failure('manual')
    closeServers(item)
    item.resolveCode(code)
  }

  async function tombstoneIfMatch(target, { requireAccess = false } = {}) {
    const service = credentials()
    if (!service || !target?.refresh) return false
    let removed = false
    try {
      await service.modifyRecord(key(), async current => {
        const existing = sessionFromRecord(current)
        if (!existing || existing.refresh !== target.refresh
          || (requireAccess && existing.access !== target.access)) return undefined
        removed = true
        return tombstoneRecord(now)
      })
    } catch { return false }
    if (removed) changed()
    return removed
  }

  async function completeLogin(item, endpoints) {
    const code = await withSignal(item.codePromise, item.controller.signal)
    if (!live(item)) throw failure('cancelled')
    item.status = 'finalizing'
    const tokens = await tokenRequest(endpoints.tokenEndpoint, {
      grant_type: 'authorization_code', client_id: SUPERGROK_CLIENT_ID, code,
      redirect_uri: item.redirectUri, code_verifier: item.verifier,
      code_challenge: item.challenge, code_challenge_method: 'S256',
    }, 'exchange', item.controller.signal)
    const session = superGrokSessionFromTokens(tokens, { now })
    let wrote = false, conflict = false
    const service = credentials()
    if (!service) throw failure('unavailable')
    const stored = await service.modifyRecord(key(), async current => {
      if (!live(item)) return undefined
      if (sessionFromRecord(current)) { conflict = true; return undefined }
      wrote = true
      return grantRecord(session)
    })
    if (!live(item)) {
      if (wrote) await tombstoneIfMatch(session, { requireAccess: true })
      throw failure('cancelled')
    }
    if (conflict) throw failure('conflict')
    const committed = sessionFromRecord(stored)
    if (!wrote || committed?.access !== session.access || committed.refresh !== session.refresh) throw failure('storage')
    lastError = ''
    finish(item)
    changed()
    return session
  }

  async function begin() {
    if (!credentials()) { lastError = 'unavailable'; return }
    if (disposed || attempt) return
    const epoch = generation
    const stored = await load()
    if (disposed || attempt || generation !== epoch) return
    if (stored) { lastError = ''; return }
    generation++
    const item = {
      generation, status: 'discovery', controller: new AbortController(),
      servers: [], authorizeUrl: '', redirectUri: '',
    }
    attempt = item
    lastError = ''
    try {
      const endpoints = await discover(item.controller.signal)
      if (!live(item)) throw failure('cancelled')
      await bindAttempt(item, endpoints)
      item.done = completeLogin(item, endpoints).catch(error => {
        if (live(item)) finish(item, loginError(error))
        else if (attempt === item) finish(item)
        changed()
        throw error
      })
      // A background login rejection is consumed by status/manual/dispose paths.
      item.done.catch(() => {})
    } catch (error) {
      if (live(item)) finish(item, loginError(error))
      changed()
    }
  }

  async function logout() {
    cancel('')
    const target = await load()
    if (target) await tombstoneIfMatch(target, { requireAccess: true })
    lastError = ''
    changed()
  }

  async function saveRefresh(attempted, next, epoch) {
    const service = credentials()
    if (!service) throw failure('unavailable')
    let wrote = false
    const stored = await service.modifyRecord(key(), async current => {
      if (disposed || epoch !== generation) return undefined
      const existing = sessionFromRecord(current)
      if (!existing || existing.refresh !== attempted.refresh || existing.access !== attempted.access) return undefined
      wrote = true
      return grantRecord(next)
    })
    if (disposed || epoch !== generation) throw failure('aborted')
    const committed = sessionFromRecord(stored)
    if (wrote && committed?.access === next.access && committed.refresh === next.refresh) {
      changed()
      return next
    }
    // Another process may have completed a newer login/refresh, including a
    // provider that rotates only the access token. Never overwrite that grant.
    if (!wrote && committed) return committed
    throw failure('conflict')
  }

  async function permanentRefreshFailure(attempted, epoch) {
    if (epoch !== generation) throw failure('aborted')
    const service = credentials()
    const stored = await service.readRecord(key())
    const current = sessionFromRecord(stored)
    if (current && (current.refresh !== attempted.refresh || current.access !== attempted.access)) return current
    await tombstoneIfMatch(attempted, { requireAccess: true })
    lastError = 'expired'
    changed()
    throw failure('expired', { stage: 'refresh' })
  }

  async function doRefresh(initial, force, epoch) {
    const current = await load()
    if (!current) throw failure('disconnected')
    if (current.access !== initial.access && current.expires > now()) return current
    if (!force && current.expires - now() > SUPERGROK_PREEMPT_MS) return current
    const endpoints = await discover(lifecycle.signal)
    let tokens
    try {
      tokens = await tokenRequest(endpoints.tokenEndpoint, {
        grant_type: 'refresh_token', client_id: SUPERGROK_CLIENT_ID, refresh_token: current.refresh,
      }, 'refresh', lifecycle.signal)
    } catch (error) {
      if (error instanceof SuperGrokError && error.oauthCode === 'invalid_grant') return permanentRefreshFailure(current, epoch)
      throw error
    }
    const next = superGrokSessionFromTokens(tokens, { now, fallback: current })
    return saveRefresh(current, next, epoch)
  }

  async function session(force, signal) {
    const initial = await load()
    if (!initial) throw failure('disconnected')
    if (!force && initial.expires - now() > SUPERGROK_PREEMPT_MS) return initial
    const epoch = generation
    // A forced read (billing 401) must not merely join a routine refresh: once that
    // settles, re-read the stored grant so the retry always uses the newest access token.
    if (!refreshInflight || force && !refreshForced) {
      const prior = refreshInflight?.catch(() => {})
      refreshForced = force
      const next = prior ? prior.then(() => doRefresh(initial, force, epoch)) : doRefresh(initial, force, epoch)
      refreshInflight = next
      void next.finally(() => { if (refreshInflight === next) refreshInflight = null }).catch(() => {})
    }
    try { return await withSignal(refreshInflight, signal) }
    catch (error) {
      if (epoch !== generation || disposed) throw failure('aborted')
      if (!force && !(error instanceof SuperGrokError && ['expired', 'disconnected', 'conflict'].includes(error.code))
        && initial.expires > now()) return initial
      if (error instanceof SuperGrokError && ['expired', 'disconnected', 'conflict', 'aborted'].includes(error.code)) throw error
      throw failure('refresh', { stage: 'refresh', retryAfterMs: error?.retryAfterMs ?? 0 })
    }
  }

  async function billingOnce(access, signal) {
    let response
    try {
      response = await fetchWithRetry(GROK_BILLING_URL, {
        headers: {
          authorization: 'Bearer ' + access,
          'x-xai-token-auth': 'xai-grok-cli',
          accept: 'application/json',
          'user-agent': 'dsh-cost-meter (DeepSeek Harness plugin)',
        },
        redirect: 'error', cache: 'no-store', signal,
      }, { attempts: 1, timeoutMs: requestTimeoutMs, fetchImpl })
    } catch (error) {
      if (signal?.aborted || lifecycle.signal.aborted) throw abortReason(signal ?? lifecycle.signal)
      throw failure('transport', { stage: 'billing' })
    }
    if (!response.ok) throw await endpointFailure(response, 'billing', now, signal)
    let payload
    try { payload = await readJsonBounded(response, 262144, { signal, timeoutMs: requestTimeoutMs }) }
    catch { throw failure('invalid', { stage: 'billing' }) }
    return parseSuperGrokBilling(payload, access)
  }

  async function readQuota({ signal, forceRefresh = false } = {}) {
    if (disposed || !credentials()) return { status: 'off', code: 'unavailable', message: '', windows: [], unknown: true }
    if (quotaInflight) return withSignal(quotaInflight, signal)
    const operation = (async () => {
      const epoch = generation
      try {
        let current = await session(forceRefresh, lifecycle.signal)
        let usage
        try { usage = await billingOnce(current.access, lifecycle.signal) }
        catch (error) {
          if (!(error instanceof SuperGrokError) || error.status !== 401) throw error
          current = await session(true, lifecycle.signal)
          usage = await billingOnce(current.access, lifecycle.signal)
        }
        if (epoch !== generation) return { status: 'off', code: 'disconnected', message: '', windows: [], unknown: true, fetchedAt: now() }
        return {
          status: usage.unknown ? 'unknown' : 'ok',
          code: usage.unknown ? 'unknown' : '',
          message: '',
          account: current.account ?? '',
          expiresAt: current.expires,
          plan: usage.plan,
          windows: usage.windows,
          unknown: usage.unknown,
          fetchedAt: now(),
        }
      } catch (error) {
        if (disposed) return { status: 'off', code: 'aborted', message: '', windows: [], unknown: true }
        const code = error instanceof SuperGrokError && error.stage === 'billing' && [401, 403].includes(error.status)
          ? 'billingAuth'
          : error instanceof SuperGrokError ? reasonCode(error.code) : 'storage'
        const normalized = code === 'disconnected' ? 'off' : 'error'
        return {
          status: normalized, code,
          message: '',
          windows: [], unknown: true,
          ...(error?.retryAfterMs > 0 ? { retryAt: now() + error.retryAfterMs } : {}),
          fetchedAt: now(),
        }
      }
    })()
    quotaInflight = operation
    void operation.finally(() => { if (quotaInflight === operation) quotaInflight = null }).catch(() => {})
    return withSignal(operation, signal)
  }

  return {
    status,
    async rpc(payload = {}) {
      try {
        const action = payload.action
        if (action === 'status') return status()
        if (action === 'login') { await begin(); return status() }
        if (action === 'cancel') { cancel(); changed(); return status() }
        if (action === 'logout') { await logout(); return status() }
        if (action === 'manual') {
          if (!attempt) { lastError = 'manual'; return status() }
          try { feedManual(attempt, payload.input) }
          catch { lastError = 'manual'; return status() }
          try { await attempt.done } catch { /* status exposes only the sanitized error. */ }
          return status()
        }
        lastError = 'invalid'
        return status()
      } catch (error) {
        lastError = loginError(error)
        return status()
      }
    },
    readQuota,
    dispose() {
      if (disposed) return
      disposed = true
      generation++
      const current = attempt
      attempt = null
      if (current) finish(current)
      lifecycle.abort(failure('aborted'))
    },
  }
}
