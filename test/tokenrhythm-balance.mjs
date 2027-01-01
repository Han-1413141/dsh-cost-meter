import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TOKENRHYTHM_BALANCE_URL as endpoint, TOKENRHYTHM_LOGIN_URL as loginUrl, TOKENRHYTHM_BALANCE_CREDENTIAL_VARS as vars, parseTokenRhythmCookie, parseTokenRhythmAccount, parseTokenRhythmPassword, parseTokenRhythmBalance, queryTokenRhythmBalance } from '../lib/tokenrhythm-balance.js'
import { queryCustomBalance, customBalanceCredentialVars } from '../lib/custom-balance.js'
import { sanitizeConfig, applyConfigPatch } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

// 当前官网账户页使用 wallet/summary 的 availableBalanceCny，不是 total / frozen / cost。
const fixture = { code: 0, data: { availableBalanceCny: '68.1250', balanceCny: '98.1250', frozenBalanceCny: '30', totalCostCny: '999', currency: 'CNY' } }
const entry = { adapter: 'tokenrhythm', enabled: true, label: 'Token Rhythm', labelEn: 'Token Rhythm', display: 'both', unit: 'USD', refreshMinutes: 15, request: { url: endpoint, method: 'GET', headers: {} }, extract: {} }
const cfg = { locale: 'en', customBalance: entry, customBalances: [entry] }
const secret = 'sess_tokenrhythm_test_only'
const account = 'user@example.com'
const password = 'pa ss-word'
// 凭据按引用名分发：Cookie / 账号 / 密码互不串值。
const credentialsOf = (values = {}) => ({ resolve: async ref => ({ value: values[String(ref)] ?? '' }) })
const ctxWith = (values = {}) => ({ get: key => key === 'credentials' ? credentialsOf(values) : undefined })
const ctx = ctxWith({ TOKENRHYTHM_COOKIE: 'unrelated=private; tr_session=' + secret + '; tr_csrf=also-private' })
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers })
const CRLF = String.fromCharCode(13, 10), NUL = String.fromCharCode(0)
assert.deepEqual(vars, ['TOKENRHYTHM_COOKIE', 'TOKENRHYTHM_ACCOUNT', 'TOKENRHYTHM_PASSWORD'])
for (const text of [secret, 'tr_session=' + secret, 'Cookie: other=x; tr_session=' + secret + '; tr_csrf=y']) assert.equal(parseTokenRhythmCookie(text), secret)
for (const text of ['', ' ', 'other=x', 'evil_tr_session=' + secret, 'tr_session=', 'tr_session=x; tr_session=y', 'tr_session=x' + CRLF + 'X-Test:y', 'tr_session=x y', 'a'.repeat(16385)]) assert.throws(() => parseTokenRhythmCookie(text), /cookie|Cookie/i)
assert.equal(parseTokenRhythmAccount(' user@example.com '), 'user@example.com')
assert.equal(parseTokenRhythmAccount('+86 138-0000-0000'), '+86 138-0000-0000')
for (const value of [undefined, null, '', ' ', 'a'.repeat(257), 'user' + CRLF + 'name', 'user' + NUL]) assert.throws(() => parseTokenRhythmAccount(value), /account|账号/i)
assert.equal(parseTokenRhythmPassword(password), password, '密码里的空格原样保留')
assert.equal(parseTokenRhythmPassword('   spaced   '), '   spaced   ')
for (const value of [undefined, null, '', '   ', 'a'.repeat(257), 'pw' + CRLF + 'X-Test: 1']) assert.throws(() => parseTokenRhythmPassword(value), /password|密码/i)
assert.deepEqual(parseTokenRhythmBalance(fixture), { remaining: 68.125, unit: 'CNY', spend: null, maxBudget: null })
for (const code of [undefined, 0, '0', 200, '200']) assert.equal(parseTokenRhythmBalance({ ...fixture, code }).remaining, 68.125)
for (const value of [0, '0', '-1.25', ' 99.5 ']) assert.equal(parseTokenRhythmBalance({ availableBalanceCny: value }).remaining, Number(value))
assert.equal(parseTokenRhythmBalance({ data: { available_balance_cny: '9.75' } }).remaining, 9.75)
for (const value of [undefined, null, false, '', ' ', [], {}, 'invalid', Infinity, '1e999']) assert.throws(() => parseTokenRhythmBalance({ availableBalanceCny: value, balanceCny: 900 }), /可用余额/)
for (const payload of [null, [], {}, { data: null }, { ...fixture, code: 'UNAUTHORIZED' }, { ...fixture, success: false }, { availableBalanceCny: 10, currency: 'USD' }]) assert.throws(() => parseTokenRhythmBalance(payload))

const previousCookie = process.env.TOKENRHYTHM_COOKIE
const previousFetch = globalThis.fetch
delete process.env.TOKENRHYTHM_COOKIE
try {
  const sent = []
  const transport = async (url, init) => { sent.push({ url, init }); return json(fixture) }
  const result = await queryTokenRhythmBalance(ctx, cfg, { fetchImpl: transport })
  assert.equal(result.remaining, 68.125)
  assert.equal(result.unit, 'CNY')
  assert.equal(sent[0].url, endpoint)
  assert.equal(sent[0].init.method, 'GET')
  assert.equal(sent[0].init.body, undefined)
  assert.equal(sent[0].init.redirect, 'manual')
  assert.equal(sent[0].init.headers.Cookie, 'tr_session=' + secret, '仅发送 tr_session，不转发其他 Cookie')
  assert.ok(!JSON.stringify(result).includes(secret))
  globalThis.fetch = transport
  await queryCustomBalance(ctx, { ...cfg, customBalance: { ...entry, request: { url: 'https://untrusted.example/', method: 'POST', headers: { Cookie: 'injected' } }, extract: { remaining: 99999 } } })
  assert.equal(sent.at(-1).url, endpoint, '专用适配器不接受自定义地址、请求头和解析规则')
  assert.equal(sent.at(-1).init.method, 'GET')
  assert.equal(sent.at(-1).init.headers.Cookie, 'tr_session=' + secret)
  // 未绑定账号密码时，任何非 2xx 都只请求一次：不重试、不跟随跳转、不提交登录。
  for (const status of [302, 401, 403, 429, 500]) {
    let calls = 0
    await assert.rejects(() => queryTokenRhythmBalance(ctx, cfg, { fetchImpl: async () => { calls++; return json({ message: secret }, status) } }), error => !error.message.includes(secret))
    assert.equal(calls, 1, `HTTP ${status} 不重试或跟随跳转`)
  }
  for (const response of [json({ ...fixture, code: 'UNAUTHORIZED', message: secret }), new Response('{invalid'), new Response('x'.repeat(262145)), json(fixture, 200, { 'content-length': '262145' })]) await assert.rejects(() => queryTokenRhythmBalance(ctx, cfg, { fetchImpl: async () => response }), error => !error.message.includes(secret))
  let networkCalls = 0
  await queryTokenRhythmBalance(ctx, cfg, { fetchImpl: async () => {
    if (++networkCalls === 1) throw Object.assign(new Error('network'), { code: 'ECONNRESET' })
    return json(fixture)
  } })
  assert.equal(networkCalls, 2)
  let missingCalls = 0
  await assert.rejects(() => queryTokenRhythmBalance({}, cfg, { fetchImpl: async () => { missingCalls++ } }), error => error.soft === true)
  assert.equal(missingCalls, 0)
  await assert.rejects(() => queryTokenRhythmBalance(ctxWith({ TOKENRHYTHM_COOKIE: 'invalid=cookie' }), cfg, { fetchImpl: async () => { missingCalls++ } }), /Cookie/)
  assert.equal(missingCalls, 0, 'Cookie 格式错误不发起请求')
  process.env.TOKENRHYTHM_COOKIE = secret
  assert.equal((await queryTokenRhythmBalance({}, cfg, { fetchImpl: transport })).remaining, 68.125)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(() => queryTokenRhythmBalance(ctx, cfg, { signal: controller.signal, fetchImpl: transport }), error => error.name === 'AbortError')
  const active = new AbortController()
  await assert.rejects(() => queryTokenRhythmBalance(ctx, cfg, { signal: active.signal, fetchImpl: async (_url, init) => {
    assert.equal(init.signal.aborted, false)
    active.abort()
    throw active.signal.reason
  } }), error => error.name === 'AbortError')
} finally {
  globalThis.fetch = previousFetch
  if (previousCookie === undefined) delete process.env.TOKENRHYTHM_COOKIE; else process.env.TOKENRHYTHM_COOKIE = previousCookie
}

// 401 自动重登：Cookie 失效 → POST /api/auth/login 换新会话 → 重放余额请求一次并写回 Cookie。
{
  const store = { TOKENRHYTHM_COOKIE: 'stale_session', TOKENRHYTHM_ACCOUNT: account, TOKENRHYTHM_PASSWORD: password }
  const writes = []
  const reloginCtx = { get: key => key === 'credentials' ? {
    resolve: async ref => ({ value: store[String(ref)] ?? '' }),
    set: async (ref, value) => { writes.push([String(ref), value]); store[String(ref)] = value },
  } : undefined }
  const calls = []
  const transport = async (url, init) => {
    calls.push({ url, init })
    if (url === loginUrl) return json({ code: 0 }, 200, { 'set-cookie': 'tr_csrf=fresh_csrf; tr_session=fresh_session; Path=/; HttpOnly' })
    return String(init.headers.Cookie).includes('fresh_session') ? json(fixture) : json({ message: 'expired' }, 401)
  }
  const renewed = await queryTokenRhythmBalance(reloginCtx, cfg, { fetchImpl: transport })
  assert.equal(renewed.remaining, 68.125)
  assert.deepEqual(calls.map(call => call.url), [endpoint, loginUrl, endpoint], '先查余额，失效后登录，再用新会话重放一次')
  assert.equal(calls[1].init.method, 'POST')
  assert.equal(calls[1].init.redirect, 'manual', '登录不跟随重定向，密码不外转')
  assert.deepEqual(JSON.parse(calls[1].init.body), { account, password })
  assert.equal(calls[2].init.headers.Cookie, 'tr_session=fresh_session')
  assert.deepEqual(writes, [['TOKENRHYTHM_COOKIE', 'fresh_session']], '新会话写回凭据库')
  assert.ok(!JSON.stringify(renewed).includes(password))
  // 同一凭据来源下复用登录得到的会话，不重复登录。
  const again = await queryTokenRhythmBalance(reloginCtx, cfg, { fetchImpl: transport })
  assert.equal(again.remaining, 68.125)
  assert.equal(calls.filter(call => call.url === loginUrl).length, 1)
  // 用户改写 Cookie 后立即改用新来源，旧会话作废。
  store.TOKENRHYTHM_COOKIE = 'fresh_session'
  assert.equal((await queryTokenRhythmBalance(reloginCtx, cfg, { fetchImpl: async (_url, init) => String(init.headers.Cookie).includes('stale_session') ? json({}, 401) : json(fixture) })).remaining, 68.125)
}

// 无绑定、登录被拒、登录无会话、冷却期：都不重放余额，也不泄露密码。
{
  const cases = [
    ['只填账号不重登', { TOKENRHYTHM_COOKIE: 'stale', TOKENRHYTHM_ACCOUNT: account }, /session expired|登录已失效/],
    ['只填密码不重登', { TOKENRHYTHM_COOKIE: 'stale', TOKENRHYTHM_PASSWORD: password }, /session expired|登录已失效/],
  ]
  for (const [name, values, expected] of cases) {
    const calls = []
    await assert.rejects(() => queryTokenRhythmBalance(ctxWith(values), cfg, { fetchImpl: async (url) => { calls.push(url); return json({}, 401) } }), expected, name)
    assert.deepEqual(calls, [endpoint], name + '：不提交登录')
  }
  const bound = { TOKENRHYTHM_COOKIE: 'stale', TOKENRHYTHM_ACCOUNT: account, TOKENRHYTHM_PASSWORD: password }
  for (const [name, loginResponse, expected] of [
    ['账号或密码错误', json({ message: 'bad credentials' }, 401), /refused the automatic sign-in|自动登录被拒绝/],
    ['登录成功但无会话', json({ code: 0 }, 200), /returned no session|没有返回会话/],
    ['登录接口异常', json({}, 502), /sign-in failed \(HTTP 502\)|自动登录失败（HTTP 502）/],
  ]) {
    const calls = []
    await assert.rejects(() => queryTokenRhythmBalance(ctxWith(bound), cfg, { fetchImpl: async url => {
      calls.push(url)
      return url === loginUrl ? loginResponse : json({}, 401)
    } }), error => expected.test(error.message) && !error.message.includes(password), name)
    assert.deepEqual(calls, [endpoint, loginUrl], name + '：登录失败后不再重放余额')
  }
  let logins = 0
  const cooldown = async url => {
    if (url === loginUrl) { logins++; return json({ code: 0 }, 200, { 'set-cookie': 'tr_session=still_stale' }) }
    return json({}, 401)
  }
  const cooldownCtx = ctxWith(bound)
  await assert.rejects(() => queryTokenRhythmBalance(cooldownCtx, cfg, { fetchImpl: cooldown }), /session expired|登录已失效/)
  await assert.rejects(() => queryTokenRhythmBalance(cooldownCtx, cfg, { fetchImpl: cooldown }), /session expired|登录已失效/)
  assert.equal(logins, 1, '30 秒冷却内不重复提交登录')
  // 环境变量托管的 Cookie 不被写回覆盖，避免遮蔽用户自己的同步脚本。
  process.env.TOKENRHYTHM_COOKIE = 'stale_env'
  const writes = []
  try {
    const envCtx = { get: () => ({ resolve: async ref => ({ value: ref === undefined ? '' : String(ref) === 'TOKENRHYTHM_ACCOUNT' ? account : String(ref) === 'TOKENRHYTHM_PASSWORD' ? password : '' }), set: async (ref, value) => { writes.push([String(ref), value]) } }) }
    const renewed = await queryTokenRhythmBalance(envCtx, cfg, { fetchImpl: async (url, init) => {
      if (url === loginUrl) return json({ code: 0 }, 200, { 'set-cookie': 'tr_session=fresh_env' })
      return String(init.headers.Cookie).includes('fresh_env') ? json(fixture) : json({}, 401)
    } })
    assert.equal(renewed.remaining, 68.125)
    assert.deepEqual(writes, [], '环境变量托管时不写凭据库')
  } finally {
    if (previousCookie === undefined) delete process.env.TOKENRHYTHM_COOKIE; else process.env.TOKENRHYTHM_COOKIE = previousCookie
  }
}

const clean = sanitizeConfig(cfg)
assert.equal(clean.customBalances[0].adapter, 'tokenrhythm')
assert.equal(clean.customBalances[0].unit, 'CNY', '人民币接口不接受错误币种覆盖')
assert.deepEqual(customBalanceCredentialVars(entry), vars)
assert.deepEqual(applyConfigPatch(sanitizeConfig({}), { customBalances: [entry] }).errors, [])
assert.equal(stateSchema.shape.config.safeParse(clean).success, true)

// 宿主真实 RPC：写入凭据、余额缓存、改凭据作废旧值、删除条目；网络全部为假响应。
const root = mkdtempSync(join(tmpdir(), 'cm-tokenrhythm-290-'))
const oldHome = process.env.DSH_HOME
const storage = {}, provided = {}, disposers = []
let hostCalls = 0
try {
  delete process.env.TOKENRHYTHM_COOKIE
  process.env.DSH_HOME = root
  mkdirSync(join(root, 'storages', 'cost-meter'), { recursive: true })
  const ledgerPath = join(root, 'storages', 'cost-meter', 'ledger.json')
  writeFileSync(ledgerPath, JSON.stringify({ version: 1, config: { customBalances: [entry] }, days: {} }))
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), endpoint)
    assert.equal(init.headers.Cookie, 'tr_session=' + storage.TOKENRHYTHM_COOKIE)
    hostCalls++
    return json(fixture)
  }
  const credentials = {
    resolve: async ref => ({ value: storage[String(ref)] ?? '' }),
    describe: async ref => ({ configured: !!storage[String(ref)], source: 'store', writable: true }),
    set: async (ref, value) => { storage[String(ref)] = value },
    unset: async ref => { delete storage[String(ref)] },
  }
  const { apply } = await import('../lib/index.js')
  apply({ on: () => () => {}, effect: callback => { const dispose = callback(); if (typeof dispose === 'function') disposers.push(dispose) }, inject: () => {}, provide: (key, value) => { provided[key] = value }, logger: { info() {}, warn() {}, error() {} }, get: key => key === 'credentials' ? credentials : key === 'settings' ? { get: () => ({}) } : undefined })
  const svc = provided.costMeter
  let snapshot = await svc.getState()
  assert.equal(snapshot.config.customBalances[0].adapter, 'tokenrhythm')
  assert.equal(snapshot.customVarStatus.TOKENRHYTHM_COOKIE.configured, false)
  assert.equal(snapshot.customVarStatus.TOKENRHYTHM_ACCOUNT.configured, false)
  assert.equal(snapshot.customVarStatus.TOKENRHYTHM_PASSWORD.configured, false)
  assert.equal((await svc.setCredential('customVar:TOKENRHYTHM_COOKIE', secret)).ok, true)
  assert.equal((await svc.setCredential('customVar:TOKENRHYTHM_ACCOUNT', account)).ok, true)
  assert.equal((await svc.setCredential('customVar:TOKENRHYTHM_PASSWORD', password)).ok, true)
  const refreshed = await svc.refreshCustomBalance(0)
  assert.equal(refreshed.ok, true)
  assert.ok(hostCalls > 0)
  snapshot = refreshed.state
  assert.equal(snapshot.customBalances[0].remaining, 68.125)
  assert.equal(snapshot.customBalances[0].unit, 'CNY')
  assert.equal(stateSchema.safeParse(snapshot).success, true)
  const afterRefresh = hostCalls
  await svc.getState(); await svc.getState()
  assert.equal(hostCalls, afterRefresh, '重复读取设置状态不重复查询未过期余额')
  for (const value of [secret, account, password]) {
    assert.ok(!JSON.stringify(snapshot).includes(value))
    assert.ok(!readFileSync(ledgerPath, 'utf8').includes(value))
  }
  const removed = await svc.clearCredential('customVar:TOKENRHYTHM_COOKIE')
  assert.equal(removed.state.customVarStatus.TOKENRHYTHM_COOKIE.configured, false)
  assert.notEqual(removed.state.customBalances[0].status, 'ok')
  const deleted = await svc.updateConfig({ customBalances: [], customBalance: { ...clean.customBalance, enabled: false, request: { url: '', headers: {} } } })
  assert.deepEqual(deleted.config.customBalances, [])
} finally {
  for (const dispose of disposers) await dispose()
  globalThis.fetch = previousFetch
  if (previousCookie === undefined) delete process.env.TOKENRHYTHM_COOKIE; else process.env.TOKENRHYTHM_COOKIE = previousCookie
  if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] Token Rhythm：官网可用余额、Cookie、账号密码自动重登、错误边界、配置、缓存与宿主 RPC 通过')
