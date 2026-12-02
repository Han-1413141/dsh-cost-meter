import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { queryCustomBalance } from '../lib/custom-balance.js'
import { RELOGIN_COOLDOWN_MS, acquireReloginSession, normalizeRelogin, reloginCredentialVars, resetReloginState, resolveRelogin } from '../lib/balance-relogin.js'
import { balanceLoginSite } from '../lib/balance-login-sites.js'
import { sanitizeConfig } from '../lib/store.js'

// 声明式自动重登(v1.9.100):凭据失效后按配置登录一次、换新会话重放余额请求,
// 并把新会话写回凭据库。全部走真实 HTTP,断言的是实际发出的请求头与次数。

const requests = []
let loginMode = 'ok'
const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks).toString('utf8')
  requests.push({ url: req.url, method: req.method, headers: req.headers, body })
  if (req.url === '/api/user/login') {
    if (loginMode === 'reject') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end('{"success":false}')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['other=1; Path=/', 'session=fresh-session; Path=/; HttpOnly'] })
    res.end('{"success":true}')
    return
  }
  // 只有携带新会话的请求才算成功:旧 Cookie 一律 401。
  if (String(req.headers.cookie ?? '').includes('session=fresh-session')) {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{"data":{"quota":5000000,"used_quota":1000000},"info":{"max_budget":10}}')
    return
  }
  res.writeHead(401, { 'content-type': 'application/json' })
  res.end('{"message":"not logged in","success":false}')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`

const credentials = new Map([['EXAMPLE_COOKIE_HEADER', 'session=stale'], ['EXAMPLE_ACCOUNT', 'me@example.com'], ['EXAMPLE_PASSWORD', 'quotes" and \\slashes']])
const written = []
const ctx = {
  get: name => name === 'credentials'
    ? {
      resolve: async ref => (credentials.has(ref) ? { value: credentials.get(ref) } : null),
      set: async (ref, value) => { written.push({ key: ref, value }); credentials.set(ref, value) },
    }
    : undefined,
}
const entry = {
  enabled: true,
  label: 'Example',
  unit: 'CNY',
  request: { url: `${origin}/api/user/self`, method: 'GET', headers: { cookie: '{{EXAMPLE_COOKIE_HEADER}}' } },
  extract: { remaining: { op: 'divide', path: 'data.quota', by: 500000 }, spend: { op: 'divide', path: 'data.used_quota', by: 500000 }, maxBudget: 'info.max_budget', unit: 'CNY' },
  relogin: {
    url: `${origin}/api/user/login`,
    method: 'POST',
    body: '{"identifier":"{{EXAMPLE_ACCOUNT}}","password":"{{EXAMPLE_PASSWORD}}"}',
    sessionCookie: 'session',
    applyVar: 'EXAMPLE_COOKIE_HEADER',
    applyPrefix: 'session=',
  },
}

const run = async custom => queryCustomBalance(ctx, { customBalance: custom, locale: 'en' })

// 1. 401 → 登录一次 → 用新会话重放成功,并写回凭据库。
resetReloginState(ctx); requests.length = 0; written.length = 0
let result = await run(entry)
assert.equal(result.remaining, 10, 'the replayed request returns the real balance')
assert.equal(result.spend, 2)
assert.equal(requests.filter(r => r.url === '/api/user/login').length, 1, 'exactly one sign-in')
const login = requests.find(r => r.url === '/api/user/login')
assert.equal(login.method, 'POST')
assert.equal(login.headers.origin, origin, 'sign-in carries the same origin')
assert.deepEqual(JSON.parse(login.body), { identifier: 'me@example.com', password: 'quotes" and \\slashes' }, 'account and password come from the credential store')
assert.equal(requests.at(-1).headers.cookie, 'session=fresh-session', 'the replay uses the renewed session')
assert.deepEqual(written, [{ key: 'EXAMPLE_COOKIE_HEADER', value: 'session=fresh-session' }], 'the renewed session is persisted with its prefix')
console.log('[ok] 401 → sign in once → replay with the new session → persist')

// 2. 冷却期内不重复登录:再次失效时只用已缓存的会话,不发第二次登录。
resetReloginState(ctx); requests.length = 0; credentials.set('EXAMPLE_COOKIE_HEADER', 'session=stale')
await run(entry)
credentials.set('EXAMPLE_COOKIE_HEADER', 'session=stale')
await run(entry)
assert.equal(requests.filter(r => r.url === '/api/user/login').length, 1, 'cooldown suppresses the second sign-in')
assert.ok(RELOGIN_COOLDOWN_MS >= 1000)
console.log('[ok] cooldown suppresses repeated sign-ins')

// 3. 登录被拒 → 报明确错误,且不写回凭据、不重放。
resetReloginState(ctx); requests.length = 0; written.length = 0; loginMode = 'reject'
credentials.set('EXAMPLE_COOKIE_HEADER', 'session=stale')
await assert.rejects(() => run(entry), /refused/i)
assert.equal(requests.filter(r => r.url === '/api/user/self').length, 1, 'no replay after a rejected sign-in')
assert.equal(written.length, 0, 'nothing persisted when the sign-in fails')
loginMode = 'ok'
console.log('[ok] rejected sign-in surfaces an error without replaying')

// 4. 无绑定:账号占位符没有值时不发登录请求。
resetReloginState(ctx); requests.length = 0
credentials.delete('EXAMPLE_PASSWORD')
await assert.rejects(() => run(entry), /not configured/i)
assert.equal(requests.filter(r => r.url === '/api/user/login').length, 0, 'never sign in without a bound account')
credentials.set('EXAMPLE_PASSWORD', 'secret')
console.log('[ok] unbound account never triggers a sign-in')

// 5. 没配 relogin 时保持旧行为:401 直接报错,不打登录。
resetReloginState(ctx); requests.length = 0
const plain = { ...entry }; delete plain.relogin
await assert.rejects(() => run(plain), /401/)
assert.equal(requests.filter(r => r.url === '/api/user/login').length, 0)
console.log('[ok] entries without relogin keep the previous 401 behaviour')

// 6. 安全边界:跨主机、非 HTTPS(非回环)、缺会话来源一律拒绝。
const balanceUrl = new URL('https://tierflow.cn/api/user/self')
for (const [bad, pattern] of [
  [{ url: 'https://evil.example.com/login', sessionCookie: 'session' }, /same host/i],
  [{ url: 'http://tierflow.cn/api/user/login', sessionCookie: 'session' }, /HTTPS/i],
  [{ url: 'https://tierflow.cn/api/user/login' }, /no session/i],
  [{ url: 'https://user:pass@tierflow.cn/api/user/login', sessionCookie: 'session' }, /HTTPS/i],
]) assert.throws(() => normalizeRelogin(bad, balanceUrl, 'en'), pattern)
assert.equal(normalizeRelogin({ url: 'https://tierflow.cn/api/user/login', sessionCookie: 'session' }, balanceUrl, 'en').method, 'POST')
console.log('[ok] sign-in URL must be HTTPS on the balance host, with a session source')

// 7. 配置层:relogin 能通过校验与清洗,非法结构被拒。
const clean = sanitizeConfig({ customBalances: [{ ...entry, relogin: { ...entry.relogin, junk: 'x' } }] }).customBalances[0]
assert.equal(clean.relogin.url, entry.relogin.url)
assert.equal(clean.relogin.junk, undefined, 'unknown fields are dropped')
assert.equal(clean.relogin.sessionCookie, 'session')
assert.equal(sanitizeConfig({ customBalances: [{ ...entry, relogin: undefined }] }).customBalances[0].relogin, undefined)
console.log('[ok] relogin survives sanitizeConfig and drops unknown fields')

// 8. 内置站点模板:空 relogin({})表示「用模板」,登录地址与会话来源由代码提供,
//    用户只填账号密码;写了 url 的手填描述仍然优先,未知站点退回「没有登录方式」。
const templateEntry = {
  enabled: true,
  unit: 'CNY',
  request: { url: 'https://tierflow.cn/api/user/self', headers: { cookie: '{{TIERFLOW_COOKIE_HEADER}}' } },
  relogin: {},
}
assert.equal(balanceLoginSite('https://tierflow.cn/api/user/self').id, 'tierflow')
assert.equal(balanceLoginSite('https://www.tierflow.cn/api/user/self').id, 'tierflow')
assert.equal(balanceLoginSite('https://example.com/api/user/self'), null)
const templated = resolveRelogin(templateEntry, new URL(templateEntry.request.url), 'en')
assert.equal(templated.spec.url, 'https://tierflow.cn/api/user/login')
assert.equal(templated.spec.sessionCookie, 'session')
assert.equal(templated.spec.applyVar, 'TIERFLOW_COOKIE_HEADER', 'writes the session back into the header the balance request already uses')
assert.equal(templated.spec.applyPrefix, 'session=')
assert.equal(templated.site.id, 'tierflow')
assert.deepEqual(reloginCredentialVars(templateEntry).sort(), ['TIERFLOW_ACCOUNT', 'TIERFLOW_PASSWORD'])
const handWritten = { ...templateEntry, relogin: { body: entry.relogin.body, url: 'https://tierflow.cn/api/user/login', sessionCookie: 'session', applyVar: 'TIERFLOW_COOKIE_HEADER', applyPrefix: 'session=' } }
assert.equal(resolveRelogin(handWritten, new URL(handWritten.request.url), 'en').site, null, 'a hand-written URL is never overridden by a template')
assert.equal(resolveRelogin({ ...templateEntry, request: { url: 'https://unknown.example.com/x', headers: {} } }, new URL('https://unknown.example.com/x'), 'en'), null)
assert.equal(resolveRelogin({ ...templateEntry, relogin: undefined }, new URL(templateEntry.request.url), 'en'), null, 'templates only apply once the user opts in')
assert.deepEqual(sanitizeConfig({ customBalances: [templateEntry] }).customBalances[0].relogin, {}, 'the empty marker survives sanitizeConfig')
console.log('[ok] built-in site templates: empty marker resolves to the site, hand-written wins, opt-in required')

// Concurrent cards share only an identical account's login.
resetReloginState(ctx)
credentials.set('SECOND_ACCOUNT', 'second@example.com')
const other = { ...entry, relogin: { ...entry.relogin, body: entry.relogin.body.replace('EXAMPLE_ACCOUNT', 'SECOND_ACCOUNT') } }
let loginCalls = 0
const byAccount = async (_url, { body }) => {
  loginCalls++
  const { identifier } = JSON.parse(body)
  await new Promise(resolve => setTimeout(resolve, 5))
  return new Response('{}', { headers: { 'Set-Cookie': 'session=' + identifier } })
}
const renew = card => acquireReloginSession(ctx, card, new URL(card.request.url), { fetchImpl: byAccount })
assert.deepEqual(await Promise.all([renew(entry), renew(other), renew(entry)]), ['me@example.com', 'second@example.com', 'me@example.com'])
assert.equal(loginCalls, 2)

server.close()
await once(server, 'close')
console.log('[ok] declarative relogin: replay, cooldown, rejection, binding, opt-out and boundaries')
