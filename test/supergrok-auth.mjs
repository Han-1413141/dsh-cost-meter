import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
// Sequential plain assertions: runs directly and through test/verify.mjs.
const test = async (name, body) => {
  const cleanups = []
  try { await body({ after: fn => cleanups.push(fn) }) }
  finally { for (const fn of cleanups.reverse()) await fn() }
  console.log('[ok] ' + name)
}
import {
  createSuperGrokAuth,
  SUPERGROK_CLIENT_ID,
  SUPERGROK_DISCOVERY_URL,
  SUPERGROK_PREEMPT_MS,
} from '../lib/supergrok-auth.js'
import { GROK_BILLING_URL } from '../lib/supergrok-billing.js'

// Every credential, authorization code, and identity in this file is synthetic.
// The only real sockets are explicitly requested 127.0.0.1 loopback callbacks.
const NOW = 1_800_000_000_000
const KEY = 'cost-meter/supergrok'
const AUTHORIZATION_URL = 'https://auth.x.ai/authorize'
const TOKEN_URL = 'https://auth.x.ai/oauth/token'
const DISCOVERY = {
  authorization_endpoint: AUTHORIZATION_URL,
  token_endpoint: TOKEN_URL,
}

const clone = value => value === undefined ? undefined : structuredClone(value)

/** Serialized, compare-before-write in-memory credentials service. */
function memoryCredentials(initial = null) {
  let record = clone(initial)
  let tail = Promise.resolve()
  const service = {
    async readRecord(key) {
      assert.equal(key, KEY)
      return clone(record)
    },
    modifyRecord(key, modifier) {
      assert.equal(key, KEY)
      const operation = tail.then(async () => {
        // Pass the current record at execution time, not invocation time.
        const next = await modifier(clone(record))
        if (next !== undefined) record = clone(next)
        return clone(record)
      })
      tail = operation.catch(() => {})
      return operation
    },
  }
  return {
    service,
    snapshot: () => clone(record),
    replace: next => service.modifyRecord(KEY, () => clone(next)),
  }
}

function createAuth(t, service, fetchImpl, options = {}) {
  const ctx = {
    get(name) {
      return name === 'credentials' ? service : undefined
    },
  }
  const auth = createSuperGrokAuth(ctx, {
    locale: () => 'en',
    now: () => NOW,
    fetchImpl,
    listenHost: '127.0.0.1',
    listenPort: 0,
    flowTimeoutMs: 1_000,
    requestTimeoutMs: 500,
    ...options,
  })
  t.after(() => auth.dispose())
  return auth
}

function syntheticJwt(claims) {
  return [
    Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify(claims)).toString('base64url'),
    'synthetic-signature',
  ].join('.')
}

function tokenPayload({
  access = 'SYNTHETIC_ACCESS',
  refresh = 'SYNTHETIC_REFRESH',
  expiresIn = 3_600,
  account = 'synthetic@example.invalid',
  includeRefresh = true,
  includeIdToken = true,
} = {}) {
  return {
    access_token: access,
    ...(includeRefresh ? { refresh_token: refresh } : {}),
    expires_in: expiresIn,
    scope: 'openid profile offline_access',
    ...(includeIdToken ? { id_token: syntheticJwt({ email: account }) } : {}),
  }
}

function sessionRecord({
  access = 'SYNTHETIC_STORED_ACCESS',
  refresh = 'SYNTHETIC_STORED_REFRESH',
  expires = NOW + 3_600_000,
  account = 'synthetic@example.invalid',
} = {}) {
  return {
    kind: 'grant',
    payload: {
      type: 'oauth',
      access,
      refresh,
      expires,
      account,
      scopes: 'openid profile offline_access',
    },
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function form(init) {
  return new URLSearchParams(init.body)
}

/** Route only the three synthetic upstream endpoints; never fall through to fetch. */
function fetchStub({ discovery, token, billing } = {}) {
  return async (url, init = {}) => {
    const href = String(url)
    if (href === SUPERGROK_DISCOVERY_URL) {
      return discovery ? discovery(init) : jsonResponse(DISCOVERY)
    }
    if (href === TOKEN_URL) {
      if (!token) throw new Error('Unexpected synthetic token request')
      return token(init)
    }
    if (href === GROK_BILLING_URL) {
      if (!billing) throw new Error('Unexpected synthetic billing request')
      return billing(init)
    }
    throw new Error(`Unexpected request; live network is forbidden: ${href}`)
  }
}

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function callbackUrl(login, code, state) {
  const authorize = new URL(login.authorizeUrl)
  const callback = new URL(authorize.searchParams.get('redirect_uri'))
  callback.searchParams.set('code', code)
  callback.searchParams.set('state', state ?? authorize.searchParams.get('state'))
  return callback
}

function modernBilling(percent = 37.5) {
  return {
    subscriptionTier: 'Synthetic SuperGrok',
    config: {
      ...(percent === undefined ? {} : { creditUsagePercent: percent }),
      currentPeriod: {
        type: 'USAGE_PERIOD_TYPE_WEEKLY',
        label: 'Synthetic week',
        start: new Date(NOW - 3_600_000).toISOString(),
        end: new Date(NOW + 6 * 86_400_000).toISOString(),
      },
    },
  }
}

function expectedModernWindow(percent = 37.5) {
  return {
    kind: 'weekly',
    label: 'Synthetic week',
    usedPercent: percent,
    durationMs: NOW + 6 * 86_400_000 - (NOW - 3_600_000),
    resetsAt: NOW + 6 * 86_400_000,
  }
}

function assertNoSecrets(value, secrets) {
  const json = JSON.stringify(value)
  for (const secret of secrets.filter(item => typeof item === 'string' && item)) {
    assert.equal(json.includes(secret), false, `public result leaked ${secret}`)
  }
}

async function waitFor(predicate, message, timeoutMs = 1_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await predicate()
    if (result) return result
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  assert.fail(message)
}

async function assertListenerClosed(callback) {
  await assert.rejects(
    fetch(callback, { cache: 'no-store', signal: AbortSignal.timeout(300) }),
    'loopback listener still accepted callbacks after cleanup',
  )
}

await test('login builds PKCE authorization, persists a manual exchange, and logout leaves a tombstone', async t => {
  const store = memoryCredentials()
  const code = 'SYNTHETIC_MANUAL_CODE'
  const access = 'SYNTHETIC_MANUAL_ACCESS'
  const refresh = 'SYNTHETIC_MANUAL_REFRESH'
  let exchange
  const auth = createAuth(t, store.service, fetchStub({
    token(init) {
      exchange = form(init)
      return jsonResponse(tokenPayload({ access, refresh }))
    },
  }))

  const initial = await auth.rpc({ action: 'status' })
  assert.equal(initial.available, true)
  assert.equal(initial.connected, false)
  assert.equal(initial.busy, false)
  assert.equal(initial.phase, 'idle')
  assert.equal(initial.message, '')
  assert.equal(initial.code, 'disconnected')

  const login = await auth.rpc({ action: 'login' })
  assert.equal(login.busy, true)
  assert.equal(login.phase, 'waiting')
  const authorize = new URL(login.authorizeUrl)
  assert.equal(authorize.href.startsWith(`${AUTHORIZATION_URL}?`), true)
  assert.equal(authorize.searchParams.get('response_type'), 'code')
  assert.equal(authorize.searchParams.get('client_id'), SUPERGROK_CLIENT_ID)
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256')
  assert.match(authorize.searchParams.get('code_challenge'), /^[A-Za-z0-9_-]{43}$/)
  assert.match(authorize.searchParams.get('state'), /^[A-Za-z0-9_-]{43}$/)
  assert.match(authorize.searchParams.get('nonce'), /^[0-9a-f]{16}$/)
  assert.equal(authorize.searchParams.get('plan'), 'generic')
  assert.equal(authorize.searchParams.get('referrer'), 'dsh-cost-meter')
  for (const scope of ['openid', 'profile', 'email', 'offline_access', 'grok-cli:access', 'api:access']) {
    assert.equal(authorize.searchParams.get('scope').split(' ').includes(scope), true)
  }
  const redirect = new URL(authorize.searchParams.get('redirect_uri'))
  assert.equal(redirect.protocol, 'http:')
  assert.equal(redirect.hostname, '127.0.0.1')
  assert.ok(Number(redirect.port) > 0)
  assert.equal(redirect.pathname, '/callback')

  const completed = await auth.rpc({ action: 'manual', input: callbackUrl(login, code).href })
  assert.equal(completed.connected, true)
  assert.equal(completed.busy, false)
  assert.equal(completed.phase, 'idle')
  assert.equal(completed.account, 'synthetic@example.invalid')
  assert.equal(completed.expiresAt, NOW + 3_600_000)
  assert.equal(completed.authorizeUrl, '')

  assert.ok(exchange)
  assert.equal(exchange.get('grant_type'), 'authorization_code')
  assert.equal(exchange.get('client_id'), SUPERGROK_CLIENT_ID)
  assert.equal(exchange.get('code'), code)
  assert.equal(exchange.get('redirect_uri'), redirect.href)
  assert.equal(exchange.get('code_challenge'), authorize.searchParams.get('code_challenge'))
  assert.equal(exchange.get('code_challenge_method'), 'S256')
  assert.equal(
    createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'),
    authorize.searchParams.get('code_challenge'),
  )

  assert.deepEqual(store.snapshot(), {
    kind: 'grant',
    payload: {
      type: 'oauth',
      access,
      refresh,
      expires: NOW + 3_600_000,
      account: 'synthetic@example.invalid',
      scopes: 'openid profile offline_access',
    },
  })
  assertNoSecrets(completed, [access, refresh, code, exchange.get('code_verifier')])

  const loggedOut = await auth.rpc({ action: 'logout' })
  assert.equal(loggedOut.connected, false)
  assert.equal(loggedOut.phase, 'idle')
  assert.equal(loggedOut.code, 'disconnected')
  assert.deepEqual(store.snapshot(), {
    kind: 'grant',
    payload: { type: 'logged-out', at: NOW },
  })
  assertNoSecrets(loggedOut, [access, refresh, code])
  assertNoSecrets(store.snapshot(), [access, refresh, code])
})

await test('manual callbacks reject bare codes, wrong targets/state, and duplicates without settling', async t => {
  const store = memoryCredentials()
  let tokenCalls = 0
  let acceptedBody
  const auth = createAuth(t, store.service, fetchStub({
    token(init) {
      tokenCalls++
      acceptedBody = form(init)
      return jsonResponse(tokenPayload({ access: 'SYNTHETIC_ACCEPTED_ACCESS' }))
    },
  }))
  const login = await auth.rpc({ action: 'login' })
  const authorize = new URL(login.authorizeUrl)
  const state = authorize.searchParams.get('state')
  const rejectedCode = 'SYNTHETIC_REJECTED_CODE'

  const wrongOrigin = callbackUrl(login, rejectedCode)
  wrongOrigin.protocol = 'https:'
  wrongOrigin.hostname = 'example.invalid'
  wrongOrigin.port = ''
  const wrongPath = callbackUrl(login, rejectedCode)
  wrongPath.pathname = '/not-the-callback'
  const wrongState = callbackUrl(login, rejectedCode, 'SYNTHETIC_WRONG_STATE')
  const duplicateState = callbackUrl(login, rejectedCode)
  duplicateState.searchParams.append('state', state)
  const duplicateCode = callbackUrl(login, rejectedCode)
  duplicateCode.searchParams.append('code', 'SYNTHETIC_SECOND_CODE')

  const invalidInputs = [
    '  SYNTHETIC_BARE_CODE  ',
    wrongOrigin.href,
    wrongPath.href,
    wrongState.href,
    duplicateState.href,
    duplicateCode.href,
  ]
  for (const input of invalidInputs) {
    const status = await auth.rpc({ action: 'manual', input })
    assert.equal(status.connected, false)
    assert.equal(status.busy, true)
    assert.equal(status.phase, 'waiting')
    assert.equal(status.authorizeUrl, login.authorizeUrl)
    assert.equal(status.message, '')
    assert.equal(status.code, 'manual')
    assert.equal(tokenCalls, 0)
    assert.equal(store.snapshot(), null)
  }

  const acceptedCode = 'SYNTHETIC_ACCEPTED_CODE'
  const completed = await auth.rpc({ action: 'manual', input: callbackUrl(login, acceptedCode).href })
  assert.equal(completed.connected, true)
  assert.equal(completed.busy, false)
  assert.equal(tokenCalls, 1)
  assert.equal(acceptedBody.get('code'), acceptedCode)
  assert.equal(store.snapshot().payload.access, 'SYNTHETIC_ACCEPTED_ACCESS')
})

await test('actual loopback ignores wrong state, completes the correct callback, and closes its listener', async t => {
  const store = memoryCredentials()
  let tokenCalls = 0
  let exchange
  const auth = createAuth(t, store.service, fetchStub({
    token(init) {
      tokenCalls++
      exchange = form(init)
      return jsonResponse(tokenPayload({ access: 'SYNTHETIC_LOOPBACK_ACCESS' }))
    },
  }))
  const login = await auth.rpc({ action: 'login' })
  const wrong = callbackUrl(login, 'SYNTHETIC_WRONG_STATE_CODE', 'SYNTHETIC_BAD_STATE')
  const wrongResponse = await fetch(wrong)
  assert.equal(wrongResponse.status, 400)
  assert.equal(await wrongResponse.text(), 'state mismatch')
  const pending = await auth.rpc({ action: 'status' })
  assert.equal(pending.busy, true)
  assert.equal(pending.phase, 'waiting')
  assert.equal(tokenCalls, 0)
  assert.equal(store.snapshot(), null)

  const code = 'SYNTHETIC_LOOPBACK_CODE'
  const correct = callbackUrl(login, code)
  const response = await fetch(correct)
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Login successful/)
  const connected = await waitFor(async () => {
    const status = await auth.rpc({ action: 'status' })
    return status.connected ? status : null
  }, 'loopback login did not finish')
  assert.equal(connected.busy, false)
  assert.equal(tokenCalls, 1)
  assert.equal(exchange.get('code'), code)
  assert.equal(store.snapshot().payload.access, 'SYNTHETIC_LOOPBACK_ACCESS')
  await assertListenerClosed(correct)
})

await test('concurrent login requests share one attempt and one callback', async t => {
  const auth = createAuth(t, memoryCredentials().service, fetchStub({ token: () => Response.json(tokenPayload()) }))
  await Promise.all([auth.rpc({ action: 'login' }), auth.rpc({ action: 'login' })])
  const waiting = await auth.rpc({ action: 'status' })
  assert.equal(waiting.phase, 'waiting')
  const completed = await auth.rpc({ action: 'manual', input: callbackUrl(waiting, 'SHARED_ATTEMPT').href })
  assert.equal(completed.connected, true)
})

await test('cancel, timeout, and dispose each clean up a waiting loopback attempt', async t => {
  const cancelledStore = memoryCredentials()
  const cancelled = createAuth(t, cancelledStore.service, fetchStub())
  const cancellingLogin = await cancelled.rpc({ action: 'login' })
  const cancellingCallback = callbackUrl(cancellingLogin, 'SYNTHETIC_CANCELLED_CODE')
  const cancelledStatus = await cancelled.rpc({ action: 'cancel' })
  assert.equal(cancelledStatus.busy, false)
  assert.equal(cancelledStatus.phase, 'idle')
  assert.equal(cancelledStatus.code, 'cancelled')
  await assertListenerClosed(cancellingCallback)
  assert.equal(cancelledStore.snapshot(), null)

  const timeoutStore = memoryCredentials()
  const timedOut = createAuth(t, timeoutStore.service, fetchStub(), { flowTimeoutMs: 25 })
  const timeoutLogin = await timedOut.rpc({ action: 'login' })
  const timeoutCallback = callbackUrl(timeoutLogin, 'SYNTHETIC_TIMEOUT_CODE')
  const timeoutStatus = await waitFor(async () => {
    const status = await timedOut.rpc({ action: 'status' })
    return !status.busy ? status : null
  }, 'login did not time out')
  assert.equal(timeoutStatus.connected, false)
  assert.equal(timeoutStatus.phase, 'idle')
  assert.equal(timeoutStatus.code, 'timeout')
  await assertListenerClosed(timeoutCallback)
  assert.equal(timeoutStore.snapshot(), null)

  const disposedStore = memoryCredentials()
  const disposed = createAuth(t, disposedStore.service, fetchStub())
  const disposedLogin = await disposed.rpc({ action: 'login' })
  const disposedCallback = callbackUrl(disposedLogin, 'SYNTHETIC_DISPOSED_CODE')
  disposed.dispose()
  const disposedStatus = await disposed.rpc({ action: 'status' })
  assert.equal(disposedStatus.busy, false)
  assert.equal(disposedStatus.phase, 'idle')
  await assertListenerClosed(disposedCallback)
  assert.equal(disposedStore.snapshot(), null)
})

await test('exchange 403 maps to entitlement, stores no grant, and hides raw provider secrets', async t => {
  const store = memoryCredentials()
  const code = 'SYNTHETIC_ENTITLEMENT_CODE'
  const rawSecret = 'SYNTHETIC_RAW_PROVIDER_ERROR_SECRET'
  const auth = createAuth(t, store.service, fetchStub({
    token() {
      return jsonResponse({
        error: 'access_denied',
        error_description: `provider detail ${rawSecret}`,
        diagnostic: rawSecret,
      }, 403)
    },
  }))
  const login = await auth.rpc({ action: 'login' })
  const result = await auth.rpc({ action: 'manual', input: callbackUrl(login, code).href })
  assert.equal(result.connected, false)
  assert.equal(result.busy, false)
  assert.equal(result.phase, 'idle')
  assert.equal(result.code, 'entitlement')
  assert.equal(store.snapshot(), null)
  assertNoSecrets(result, [rawSecret, code])
})

await test('near-expiry quota refreshes proactively and coalesces callers; omitted refresh preserves the old secret', async t => {
  const oldAccess = 'SYNTHETIC_NEAR_EXPIRY_ACCESS'
  const oldRefresh = 'SYNTHETIC_PRESERVED_REFRESH'
  const newAccess = 'SYNTHETIC_REFRESHED_ACCESS'
  const store = memoryCredentials(sessionRecord({
    access: oldAccess,
    refresh: oldRefresh,
    expires: NOW + SUPERGROK_PREEMPT_MS - 1_000,
  }))
  const refreshStarted = deferred()
  const releaseRefresh = deferred()
  let refreshCalls = 0
  let billingCalls = 0
  const auth = createAuth(t, store.service, fetchStub({
    async token(init) {
      refreshCalls++
      const body = form(init)
      assert.equal(body.get('grant_type'), 'refresh_token')
      assert.equal(body.get('refresh_token'), oldRefresh)
      refreshStarted.resolve()
      await releaseRefresh.promise
      return jsonResponse(tokenPayload({
        access: newAccess,
        includeRefresh: false,
        includeIdToken: false,
      }))
    },
    billing(init) {
      billingCalls++
      assert.equal(init.headers.authorization, `Bearer ${newAccess}`)
      return jsonResponse(modernBilling(41.25))
    },
  }))

  const first = auth.readQuota()
  const second = auth.readQuota({ forceRefresh: true })
  await refreshStarted.promise
  assert.equal(refreshCalls, 1)
  releaseRefresh.resolve()
  const [firstResult, secondResult] = await Promise.all([first, second])
  assert.deepEqual(firstResult, secondResult)
  assert.equal(firstResult.status, 'ok')
  assert.equal(firstResult.code, '')
  assert.equal(firstResult.unknown, false)
  assert.equal(firstResult.account, 'synthetic@example.invalid')
  assert.equal(firstResult.expiresAt, NOW + 3_600_000)
  assert.equal(firstResult.plan, 'Synthetic SuperGrok')
  assert.deepEqual(firstResult.windows, [expectedModernWindow(41.25)])
  assert.equal(refreshCalls, 1, 'concurrent callers started more than one refresh')
  assert.equal(billingCalls, 1, 'concurrent quota callers did not share the operation')
  assert.equal(store.snapshot().payload.access, newAccess)
  assert.equal(store.snapshot().payload.refresh, oldRefresh)
  assert.equal(store.snapshot().payload.account, 'synthetic@example.invalid')
  assertNoSecrets(firstResult, [oldAccess, oldRefresh, newAccess])
})

await test('first billing 401 forces one refresh and retries billing once with the replacement access token', async t => {
  const oldAccess = 'SYNTHETIC_BILLING_OLD_ACCESS'
  const newAccess = 'SYNTHETIC_BILLING_NEW_ACCESS'
  const newRefresh = 'SYNTHETIC_BILLING_NEW_REFRESH'
  const store = memoryCredentials(sessionRecord({ access: oldAccess }))
  const billingAccesses = []
  let refreshCalls = 0
  const auth = createAuth(t, store.service, fetchStub({
    token(init) {
      refreshCalls++
      assert.equal(form(init).get('grant_type'), 'refresh_token')
      return jsonResponse(tokenPayload({ access: newAccess, refresh: newRefresh }))
    },
    billing(init) {
      billingAccesses.push(init.headers.authorization)
      if (billingAccesses.length === 1) return jsonResponse({ error: 'unauthorized' }, 401)
      return jsonResponse(modernBilling(12))
    },
  }))

  const quota = await auth.readQuota()
  assert.equal(quota.status, 'ok')
  assert.equal(quota.unknown, false)
  assert.deepEqual(quota.windows, [expectedModernWindow(12)])
  assert.equal(refreshCalls, 1)
  assert.deepEqual(billingAccesses, [`Bearer ${oldAccess}`, `Bearer ${newAccess}`])
  assert.equal(store.snapshot().payload.access, newAccess)
  assert.equal(store.snapshot().payload.refresh, newRefresh)
  assertNoSecrets(quota, [oldAccess, newAccess, newRefresh])
})

await test('repeated billing 401 returns billingAuth after exactly one retry, with no retry loop', async t => {
  const oldAccess = 'SYNTHETIC_REPEAT_401_OLD_ACCESS'
  const newAccess = 'SYNTHETIC_REPEAT_401_NEW_ACCESS'
  const store = memoryCredentials(sessionRecord({ access: oldAccess }))
  const billingAccesses = []
  let refreshCalls = 0
  const auth = createAuth(t, store.service, fetchStub({
    token() {
      refreshCalls++
      return jsonResponse(tokenPayload({ access: newAccess, refresh: 'SYNTHETIC_REPEAT_401_REFRESH' }))
    },
    billing(init) {
      billingAccesses.push(init.headers.authorization)
      return jsonResponse({ error: 'still_unauthorized' }, 401)
    },
  }))

  const quota = await auth.readQuota()
  assert.equal(quota.status, 'error')
  assert.equal(quota.code, 'billingAuth')
  assert.equal(quota.message, '')
  assert.equal(quota.unknown, true)
  assert.deepEqual(quota.windows, [])
  assert.equal(refreshCalls, 1)
  assert.deepEqual(billingAccesses, [`Bearer ${oldAccess}`, `Bearer ${newAccess}`])
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(refreshCalls, 1)
  assert.equal(billingAccesses.length, 2)
  assert.equal(store.snapshot().payload.access, newAccess)
  assertNoSecrets(quota, [oldAccess, newAccess, 'SYNTHETIC_REPEAT_401_REFRESH'])
})

await test('invalid_grant tombstones only the attempted grant and leaves disconnected status', async t => {
  const access = 'SYNTHETIC_REVOKED_ACCESS'
  const refresh = 'SYNTHETIC_REVOKED_REFRESH'
  const rawSecret = 'SYNTHETIC_INVALID_GRANT_RAW_SECRET'
  const store = memoryCredentials(sessionRecord({
    access,
    refresh,
    expires: NOW + SUPERGROK_PREEMPT_MS - 1_000,
  }))
  let billingCalls = 0
  const auth = createAuth(t, store.service, fetchStub({
    token() {
      return jsonResponse({ error: 'invalid_grant', error_description: rawSecret }, 400)
    },
    billing() {
      billingCalls++
      return jsonResponse(modernBilling())
    },
  }))

  const quota = await auth.readQuota()
  assert.equal(quota.status, 'error')
  assert.equal(quota.code, 'expired')
  assert.equal(quota.message, '')
  assert.equal(billingCalls, 0)
  assert.deepEqual(store.snapshot(), {
    kind: 'grant',
    payload: { type: 'logged-out', at: NOW },
  })
  const status = await auth.rpc({ action: 'status' })
  assert.equal(status.connected, false)
  assert.equal(status.expiresAt, 0)
  assert.equal(status.account, '')
  assertNoSecrets([quota, status, store.snapshot()], [access, refresh, rawSecret])
})

await test('invalid_grant preserves a newer access token even when its refresh token is identical', async t => {
  const oldAccess = 'SYNTHETIC_COMPARE_OLD_ACCESS'
  const newAccess = 'SYNTHETIC_COMPARE_NEWER_ACCESS'
  const sharedRefresh = 'SYNTHETIC_COMPARE_SHARED_REFRESH'
  const store = memoryCredentials(sessionRecord({
    access: oldAccess,
    refresh: sharedRefresh,
    expires: NOW + SUPERGROK_PREEMPT_MS - 1_000,
  }))
  const replacement = sessionRecord({
    access: newAccess,
    refresh: sharedRefresh,
    expires: NOW + 7_200_000,
    account: 'newer@example.invalid',
  })
  const refreshStarted = deferred()
  const releaseRefresh = deferred()
  let billingCalls = 0
  const auth = createAuth(t, store.service, fetchStub({
    async token(init) {
      assert.equal(form(init).get('refresh_token'), sharedRefresh)
      refreshStarted.resolve()
      await releaseRefresh.promise
      return jsonResponse({ error: 'invalid_grant' }, 400)
    },
    billing(init) {
      billingCalls++
      assert.equal(init.headers.authorization, `Bearer ${newAccess}`)
      return jsonResponse(modernBilling(7))
    },
  }))

  const pending = auth.readQuota()
  await refreshStarted.promise
  await store.replace(replacement)
  releaseRefresh.resolve()
  const quota = await pending
  assert.equal(quota.status, 'ok')
  assert.equal(quota.account, 'newer@example.invalid')
  assert.equal(quota.expiresAt, replacement.payload.expires)
  assert.equal(billingCalls, 1)
  assert.deepEqual(store.snapshot(), replacement, 'compare-before-delete removed a newer access token')
  const status = await auth.rpc({ action: 'status' })
  assert.equal(status.connected, true)
  assert.equal(status.account, 'newer@example.invalid')
  assertNoSecrets([quota, status], [oldAccess, newAccess, sharedRefresh])
})

await test('cancel during a delayed token exchange cannot persist a late grant', async t => {
  const store = memoryCredentials()
  const code = 'SYNTHETIC_LATE_CANCEL_CODE'
  const access = 'SYNTHETIC_LATE_CANCEL_ACCESS'
  const refresh = 'SYNTHETIC_LATE_CANCEL_REFRESH'
  const exchangeStarted = deferred()
  const releaseExchange = deferred()
  const auth = createAuth(t, store.service, fetchStub({
    async token() {
      exchangeStarted.resolve()
      await releaseExchange.promise
      return jsonResponse(tokenPayload({ access, refresh }))
    },
  }))
  const login = await auth.rpc({ action: 'login' })
  const pendingManual = auth.rpc({ action: 'manual', input: callbackUrl(login, code).href })
  await exchangeStarted.promise
  const cancelled = await auth.rpc({ action: 'cancel' })
  assert.equal(cancelled.busy, false)
  assert.equal(cancelled.connected, false)
  releaseExchange.resolve()
  const final = await pendingManual
  assert.equal(final.connected, false)
  assert.equal(final.busy, false)
  assert.equal(store.snapshot(), null)
  assertNoSecrets(final, [code, access, refresh])
})

await test('logout during delayed exchange cannot persist late tokens or overwrite a newer login', async t => {
  const store = memoryCredentials()
  const oldCode = 'SYNTHETIC_OLD_LOGIN_CODE'
  const newCode = 'SYNTHETIC_NEW_LOGIN_CODE'
  const oldAccess = 'SYNTHETIC_OLD_LOGIN_ACCESS'
  const oldRefresh = 'SYNTHETIC_OLD_LOGIN_REFRESH'
  const newAccess = 'SYNTHETIC_NEWER_LOGIN_ACCESS'
  const newRefresh = 'SYNTHETIC_NEWER_LOGIN_REFRESH'
  const oldExchangeStarted = deferred()
  const releaseOldExchange = deferred()
  const auth = createAuth(t, store.service, fetchStub({
    async token(init) {
      const code = form(init).get('code')
      if (code === oldCode) {
        oldExchangeStarted.resolve()
        await releaseOldExchange.promise
        return jsonResponse(tokenPayload({ access: oldAccess, refresh: oldRefresh }))
      }
      assert.equal(code, newCode)
      return jsonResponse(tokenPayload({ access: newAccess, refresh: newRefresh }))
    },
  }))

  const oldLogin = await auth.rpc({ action: 'login' })
  const oldManual = auth.rpc({ action: 'manual', input: callbackUrl(oldLogin, oldCode).href })
  await oldExchangeStarted.promise
  const loggedOut = await auth.rpc({ action: 'logout' })
  assert.equal(loggedOut.connected, false)
  assert.equal(store.snapshot(), null)

  const newLogin = await auth.rpc({ action: 'login' })
  assert.notEqual(newLogin.authorizeUrl, oldLogin.authorizeUrl)
  const newCompleted = await auth.rpc({ action: 'manual', input: callbackUrl(newLogin, newCode).href })
  assert.equal(newCompleted.connected, true)
  assert.equal(store.snapshot().payload.access, newAccess)

  releaseOldExchange.resolve()
  await oldManual
  assert.equal(store.snapshot().payload.access, newAccess)
  assert.equal(store.snapshot().payload.refresh, newRefresh)
  assert.equal(store.snapshot().payload.type, 'oauth')
  const final = await auth.rpc({ action: 'status' })
  assert.equal(final.connected, true)
  assertNoSecrets(final, [oldCode, newCode, oldAccess, oldRefresh, newAccess, newRefresh])
})

await test('unsupported credentials storage is unavailable/off and never falls back to plaintext grants', async t => {
  const access = 'SYNTHETIC_UNSUPPORTED_PLAINTEXT_ACCESS'
  const refresh = 'SYNTHETIC_UNSUPPORTED_PLAINTEXT_REFRESH'
  let reads = 0
  // A readable grant without modifyRecord is deliberately not a supported service.
  const service = {
    async readRecord() {
      reads++
      return sessionRecord({ access, refresh })
    },
    plaintext: { access, refresh },
  }
  const auth = createAuth(t, service, () => assert.fail('unsupported storage must not make requests'))
  const status = await auth.rpc({ action: 'status' })
  assert.equal(status.available, false)
  assert.equal(status.connected, false)
  assert.equal(status.message, '')
  const login = await auth.rpc({ action: 'login' })
  assert.equal(login.available, false)
  assert.equal(login.connected, false)
  const quota = await auth.readQuota()
  assert.deepEqual(quota, {
    status: 'off',
    code: 'unavailable',
    message: '',
    windows: [],
    unknown: true,
  })
  assert.equal(reads, 0, 'unsupported service was used as a plaintext/read-only fallback')
  assertNoSecrets([status, login, quota], [access, refresh])
})

await test('missing modern billing percentage is unknown, not ok and never synthesized as zero', async t => {
  const access = 'SYNTHETIC_UNKNOWN_PERCENT_ACCESS'
  const refresh = 'SYNTHETIC_UNKNOWN_PERCENT_REFRESH'
  const store = memoryCredentials(sessionRecord({ access, refresh }))
  const payload = modernBilling()
  delete payload.config.creditUsagePercent
  // Legacy values must not turn a selected modern shape with missing percent into zero/known usage.
  payload.config.monthlyLimit = { val: 1_000 }
  payload.config.used = { val: 500 }
  const auth = createAuth(t, store.service, fetchStub({
    billing() {
      return jsonResponse(payload)
    },
  }))
  const quota = await auth.readQuota()
  assert.equal(quota.status, 'unknown')
  assert.equal(quota.code, 'unknown')
  assert.equal(quota.message, '')
  assert.equal(quota.unknown, true)
  assert.deepEqual(quota.windows, [])
  assert.equal(JSON.stringify(quota).includes('usedPercent'), false)
  assertNoSecrets(quota, [access, refresh])
})

await test('dispose during pending billing returns off without leaking public secrets', async t => {
  const access = 'SYNTHETIC_PENDING_DISPOSE_ACCESS'
  const refresh = 'SYNTHETIC_PENDING_DISPOSE_REFRESH'
  const store = memoryCredentials(sessionRecord({ access, refresh }))
  const billingStarted = deferred()
  const auth = createAuth(t, store.service, fetchStub({
    billing(init) {
      return new Promise((_, reject) => {
        const abort = () => reject(init.signal.reason)
        if (init.signal.aborted) abort()
        else init.signal.addEventListener('abort', abort, { once: true })
        billingStarted.resolve()
      })
    },
  }))

  const pending = auth.readQuota()
  await billingStarted.promise
  auth.dispose()
  const quota = await pending
  assert.deepEqual(quota, {
    status: 'off',
    code: 'aborted',
    message: '',
    windows: [],
    unknown: true,
  })
  const status = await auth.rpc({ action: 'status' })
  assertNoSecrets([quota, status], [access, refresh])
})
