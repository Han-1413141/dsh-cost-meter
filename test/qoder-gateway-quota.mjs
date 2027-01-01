// Qoder 网关快照（qoder2api-hub）单测：sanitize 放行、key 前缀、面板登录
// （POST /panel/login → X-Panel-Token）、realm=all、只读 /accounts 的积分构成
// （合计额度 + 基础额度/资源包/SOTA 池）、状态矩阵、host schema、脱敏。
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { managementKeyVarOf, queryGatewayQuota, resetQoderPanelSessions, validateGatewaySource } from '../lib/gateway-quotas.js'
import { qoderWindows } from '../lib/qoder-quotas.js'
import { sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const source = sanitizeConfig({ gatewayQuotas: { sources: [{
  type: 'qoder', id: 'qoder', label: 'Qoder2API', baseURL: 'http://127.0.0.1:8790', enabled: true, includeProviders: [],
}] } }).gatewayQuotas.sources[0]
assert.deepEqual(source.includeProviders, [])
const qoderKey = managementKeyVarOf(source)
assert.ok(qoderKey.startsWith('QODER_GATEWAY_KEY_'), qoderKey)
assert.notEqual(qoderKey, managementKeyVarOf({ ...source, type: 'cliproxyapi' }))
assert.notEqual(qoderKey, managementKeyVarOf({ ...source, type: 'magpie' }))

// 真实 hub 快照：totalUsagePercentage 是 0..1 的小数（0.55 = 55%），不能当百分比直用；
// 窗口 percent 约定为 0..100 的已用百分比，按 used/size 自洽计算（6872/12500 = 55%）。
{
  const [w] = qoderWindows({ remain: 5628, remain_effective: 5628, used: 6872, size: 12500, usage_pct: 0.55 })
  assert.equal(w.percent, 55)
  assert.equal(w.creditRemaining, 5628)
  assert.equal(w.creditLimit, 12500)
  assert.equal(w.reading, '5628 / 12500')
  const [noUsed] = qoderWindows({ remain: 300, size: 1000 })
  assert.equal(noUsed.percent, 70)
  assert.equal(qoderWindows({ remain: 10, size: 10, used: 0 }).length, 1)
}

// 积分构成：composition 的个人池之和是个人总额，优先于
// 只列积分包的 packages；旧 hub 无 composition 时退回 packages；available:false 的池不展示。
{
  const ws = qoderWindows({
    remain: 3995, remain_effective: 3995, used: 8705, size: 12700, expires_at: 1800979200,
    packages: [{ name: '基础额度', remain: 6000, used: 0, size: 6000 }],
    composition: [
      { name: '套餐内 Credits', kind: 'plan', remain: 3404, used: 2596, size: 6000 },
      { name: '资源包', kind: 'pack', remain: 500, used: 200, size: 700 },
      { name: 'Qwen 专属积分', kind: 'sota', remain: 91, used: 5909, size: 6000, available: true, expires_at: 1800877382 },
      { name: '停用池', kind: 'pack', remain: 9, used: 0, size: 9, available: false },
    ],
  })
  assert.deepEqual(ws.map(w => w.label), ['合计额度', '基础额度', '资源包', 'SOTA'])
  assert.deepEqual(ws.map(w => w.id), ['qoder-credits', 'qoder-pool-plan-1', 'qoder-pool-pack-2', 'qoder-pool-sota-3'])
  assert.deepEqual(ws.map(w => w.percent), [68.5, 43.3, 28.6, 98.5])
  assert.deepEqual(ws.map(w => [w.creditRemaining, w.creditLimit]), [[3995, 12700], [3404, 6000], [500, 700], [91, 6000]])
  assert.equal(ws[0].resetsAt, '2027-01-26T16:00:00.000Z')
  assert.equal(ws[3].resetsAt, '2027-01-25T11:43:02.000Z')
  // 同类池重名时追加序号，保留第 5 个以后的池
  const many = qoderWindows({ remain: 10, size: 10, used: 0, composition: [1, 2, 3, 4, 5].map(i => ({ name: `池${i}`, kind: 'pack', remain: 2, used: 0, size: 2 })) })
  assert.equal(many.length, 6)
  assert.deepEqual(many.map(w => w.label), ['合计额度', '资源包', '资源包 2', '资源包 3', '资源包 4', '资源包 5'])
}

const panelPassword = ' 中文面板口令  '
const ctx = { get: () => ({ resolve: async ref => String(ref) === qoderKey ? { value: panelPassword, source: 'store' } : null }) }

const accounts = () => ({
  accounts: [
    {
      uid: 'uid-a', nickname: '小明同学', realm: 'cn', enabled: true, source: 'pat', plan: 'PRO',
      credits: {
        remain: 300, remain_effective: 800, used: 200, size: 500, usage_pct: 40, exceeded: false,
        expires_at: '2026-03-01T00:00:00Z',
        shared: { remain: 500, used: 100, size: 600 },
        packages: [{ name: 'p1', remain: 300, used: 200, size: 500, kind: 'plan', expires_at: null, available: true }],
      },
    },
    { uid: 'uid-b', nickname: '停用号', realm: 'intl', enabled: false, credits: { remain: 0, used: 0, size: 0 } },
  ],
  storage: {}, usable: true,
})

const PANEL_LOGIN = 'http://127.0.0.1:8790/panel/login'
let tokenSeq = 0
function freshToken() {
  // 与 hub PanelSessions.create 同形：`<expiry 秒>.<token_urlsafe(12)>.<hmac hex>`
  return `${Math.floor(Date.now() / 1000) + 3600}.nonce${String(++tokenSeq).padStart(8, '0')}.${'a'.repeat(64)}`
}

async function read(response, { login, keepSession = false, signal } = {}) {
  if (!keepSession) resetQoderPanelSessions()
  const calls = { logins: 0, gets: [], urls: [] }
  const loginHandler = login ?? (() => Response.json({ ok: true, token: freshToken() }))
  let result
  try {
    result = await queryGatewayQuota(ctx, source, { now: 1700000000000, signal, fetchImpl: async (url, init) => {
      const u = String(url)
      calls.urls.push(u)
      const headers = new Headers(init.headers)
      assert.equal(init.redirect, 'manual')
      if (u === PANEL_LOGIN) {
        calls.logins += 1
        assert.equal(init.method, 'POST')
        assert.equal(headers.get('content-type'), 'application/json')
        assert.deepEqual(JSON.parse(String(init.body)), { password: panelPassword })
        return loginHandler(u, init, calls)
      }
      calls.gets.push({ url: u, method: init.method, token: headers.get('x-panel-token') })
      assert.equal(init.method, 'GET')
      assert.equal(headers.has('authorization'), false)
      assert.equal(init.body, undefined)
      assert.equal(headers.has('x-management-key'), false)
      assert.match(headers.get('x-panel-token') ?? '', /^[0-9]+\.[A-Za-z0-9_-]{8,64}\.[0-9a-f]{64}$/)
      return response(u, init, calls)
    } })
  } finally {
    if (!keepSession) resetQoderPanelSessions()
  }
  stateSchema.shape.gatewayQuotas.parse([result])
  return { result, calls }
}

const routed = response => url => url.includes('/accounts')
  ? response ? response() : Response.json(accounts())
  : new Response(null, { status: 404 })

{
  const { result, calls } = await read(routed())
  // 只请求 /accounts（不再抓 /usage 拉请求数与参考费用）；面板登录只做一次。
  assert.equal(calls.logins, 1)
  assert.deepEqual(calls.gets.map(g => g.url), ['http://127.0.0.1:8790/accounts?realm=all'])
  assert.ok(calls.gets.every(g => /^[0-9]+\.[A-Za-z0-9_-]{8,64}\.[0-9a-f]{64}$/.test(g.token)))
  assert.equal(result.type, 'qoder')
  assert.equal(result.status, 'partial') // 停用号 → error，混合 partial
  assert.equal(result.keyConfigured, true)
  assert.equal(result.fetchedAt, 1700000000000)
  // 只有真实账号，没有用量汇总伪账号
  assert.equal(result.accounts.length, 2)
  const [rowA, rowB] = result.accounts
  assert.equal(rowA.label, '小明同学')
  assert.equal(rowB.label, '停用号')
  assert.equal(rowA.status, 'ok')
  assert.equal(rowA.plan, 'PRO')
  assert.equal(rowA.realm, 'cn')
  assert.deepEqual(rowA.windows.map(w => w.id), ['qoder-credits', 'qoder-pool-plan-1', 'qoder-shared'])
  assert.deepEqual(rowA.windows.map(w => w.label), ['合计额度', '基础额度', '共享池'])
  assert.deepEqual(rowA.windows.map(w => [w.creditRemaining, w.creditLimit, w.percent]), [
    [300, 500, 40], [300, 500, 40], [500, 600, 16.7],
  ])
  assert.equal(rowA.windows[0].resetsAt, '2026-03-01T00:00:00Z')
  assert.equal(rowB.status, 'error')
  assert.equal(rowB.windows.length, 0)
  assert.match(rowB.message, /停用/)
  assert.ok(result.accounts.every(a => /^[a-f0-9]{16}$/.test(a.id)))
  const dump = JSON.stringify(result)
  assert.doesNotMatch(dump, /中文面板口令|uid-a|uid-b|packages/)
}

// 面板登录：错误密码 401 → 明确报错且绝不重试（hub 按 IP 限流 5 次/60 秒）
{
  const { result, calls } = await read(routed(), { login: () => Response.json({ ok: false, error: 'bad password' }, { status: 401 }) })
  assert.equal(calls.logins, 1)
  assert.equal(calls.gets.length, 0)
  assert.equal(result.status, 'error')
  assert.match(result.message, /CPA_AUTH_FAILED: qoder panel password rejected/)
}

// 面板登录：429 限流 → 报 throttled，不重试；响应不回显密码/错误细节
{
  const { result, calls } = await read(routed(), { login: () => new Response('{"detail":"slow down"}', { status: 429 }) })
  assert.equal(calls.logins, 1)
  assert.equal(result.status, 'error')
  assert.match(result.message, /CPA_AUTH_FAILED: qoder panel login throttled/)
  assert.doesNotMatch(JSON.stringify(result), /中文面板口令|slow down/)
}

// 面板登录：hub 未配置面板密码（403）→ 提示先设密码
{
  const { result, calls } = await read(routed(), { login: () => new Response('forbidden', { status: 403 }) })
  assert.equal(calls.logins, 1)
  assert.match(result.message, /CPA_AUTH_FAILED: qoder panel is locked/)
}

// 面板登录：200 但没有合法 token → CPA_RESPONSE_INVALID
{
  const { result, calls } = await read(routed(), { login: () => Response.json({ ok: true, token: '' }) })
  assert.equal(calls.logins, 1)
  assert.match(result.message, /CPA_RESPONSE_INVALID: qoder panel login returned no session token/)
}

// 登录会话复用：同密码同 baseURL 的第二次刷新不再登录，直接带缓存 token 走 /accounts
{
  resetQoderPanelSessions()
  let logins = 0
  const login = () => { logins += 1; return Response.json({ ok: true, token: freshToken() }) }
  const first = await read(routed(), { login, keepSession: true })
  const second = await read(routed(), { login, keepSession: true })
  assert.equal(first.calls.logins, 1)
  assert.equal(second.calls.logins, 0)
  assert.equal(logins, 1)
  // 两次刷新 GET 带的都是同一 token
  const firstToken = first.calls.gets[0].token
  assert.ok(second.calls.gets.every(g => g.token === firstToken))
  // resetQoderPanelSessions（改密/显式失效）后必须重新登录
  resetQoderPanelSessions()
  const third = await read(routed(), { login, keepSession: true })
  assert.equal(third.calls.logins, 1)
  assert.equal(logins, 2)
  assert.notEqual(third.calls.gets[0].token, firstToken)
  resetQoderPanelSessions()
}

// GET 401（hub 重启/会话过期）→ 丢弃缓存、强制重登一次后重放成功
{
  let firstToken = ''
  let loginCount = 0
  const { result, calls } = await read((url, init) => {
    const token = new Headers(init.headers).get('x-panel-token')
    if (token === firstToken) return new Response('expired', { status: 401 })
    return Response.json(accounts())
  }, {
    login: () => {
      loginCount += 1
      const token = freshToken()
      if (!firstToken) firstToken = token
      return Response.json({ ok: true, token })
    },
  })
  assert.equal(calls.logins, 2)
  assert.equal(loginCount, 2)
  assert.equal(result.type, 'qoder')
  assert.equal(result.status, 'partial') // 同首测：停用号 error → 整体 partial
  assert.equal(result.accounts.length, 2)
  assert.equal(calls.gets.length, 2)
  assert.equal(calls.gets[0].token, firstToken)
  assert.notEqual(calls.gets[1].token, firstToken)
}

// GET 仍 401（重登后 token 也不被接受）→ 只重登一次，不死循环
{
  const { result, calls } = await read((url) => new Response('denied', { status: 401 }))
  assert.equal(calls.logins, 2) // 初次 + 一次重登，不再多
  assert.equal(result.status, 'error')
  assert.match(result.message, /CPA_AUTH_FAILED/)
}

// accounts 形状非法 → CPA_RESPONSE_INVALID
{
  const { result } = await read(() => Response.json({ nope: 1 }))
  assert.equal(result.status, 'error')
  assert.match(result.message, /CPA_RESPONSE_INVALID/)
}

// 空账号列表 → 无账号，状态 ok
{
  const { result } = await read(() => Response.json({ accounts: [] }))
  assert.equal(result.status, 'ok')
  assert.equal(result.accounts.length, 0)
}

// 全部有额度 → ok
{
  const { result } = await read(() => Response.json({
    accounts: [{ uid: 'u1', nickname: 'only', realm: 'cn', enabled: true, credits: { remain: 1, used: 0, size: 10 } }],
  }))
  assert.equal(result.status, 'ok')
}

// 与 qoder_accounts.py 的 public()/credits 快照同形。旧版 packages 也会重复列共享池。
{
  const shared = { kind: 'shared', remain: 952, size: 2500, used: 1548, available: true }
  const pack = { kind: 'pack', remain: 0, size: 1000, used: 1000 }
  for (const detail of [
    { composition: [pack, shared] },
    { packages: [pack, { ...shared, kind: undefined, name: '共享额度' }] },
  ]) {
    const rows = qoderWindows({ ...pack, remain_effective: 952, ...detail, shared })
    assert.deepEqual(rows.map(w => [w.id, w.creditRemaining]), [
      ['qoder-credits', 0], ['qoder-pool-pack-1', 0], ['qoder-shared', 952],
    ])
  }
  assert.deepEqual(qoderWindows({ composition: [shared] }).map(w => w.id), ['qoder-shared'])
  assert.deepEqual(qoderWindows({ shared: { ...shared, available: false } }), [])
  assert.deepEqual(qoderWindows({ size: 100, remain_effective: 100 }), [])
  assert.equal(qoderWindows({ size: 100, used: 15, remain_effective: 200 })[0].creditRemaining, 85)
  const [unlimited] = qoderWindows({ shared: { ...shared, size: -1, unlimited: true } })
  assert.equal(unlimited.reading, '∞')
  assert.equal(unlimited.creditRemaining, undefined)
  assert.equal(unlimited.percent, undefined)
  const [total] = qoderWindows({ composition: [pack, shared, { ...pack, size: 500, used: 400, remain: 100 }] })
  assert.deepEqual([total.creditLimit, total.creditUsed, total.creditRemaining], [1500, 1400, 100])
}

// 同 UID 跨区域、无 UID 的重名账号都能分页。错误细节和旧余额不能被当成当前数据。
{
  const credits = { size: 50, remain: 15 }
  const account = { nickname: '同名账号', realm: 'cn', uid: 'same-id', credits }
  const { result } = await read(() => Response.json({ accounts: [
    account, { ...account, realm: 'intl' },
    { ...account, uid: '', creditsRefreshState: 'failed', creditsRefreshError: 'private-detail' },
    { ...account, uid: '', creditsDegraded: { reason: 'private-detail' } },
    { ...account, credits: null, creditsRefreshState: 'failed' },
    { ...account, credits: { size: 50 } },
    { ...account, credits: { packages: [{ kind: 'constructor', name: '中文包', size: 10, used: 1 }] } },
    { ...account, credits: { shared: { size: -1, used: 0 } } },
  ] }))
  assert.equal(result.status, 'partial')
  assert.equal(new Set(result.accounts.map(a => a.id)).size, 8)
  assert.deepEqual(result.accounts.map(a => a.status), ['ok', 'ok', 'stale', 'stale', 'error', 'unknown', 'ok', 'ok'])
  assert.equal(result.accounts[2].windows[0].creditRemaining, 15)
  assert.equal(result.accounts[5].windows.length, 0)
  assert.equal(result.accounts[6].windows[1].label, '中文包')
  assert.doesNotMatch(JSON.stringify(result), /constructor|private-detail|same-id/)
}

// 上限仅用于防止超大快照，汇总包括全部有效个人池，超出后必须明示。
{
  const many = count => Array.from({ length: count }, (_, i) => ({
    uid: String(i), credits: { size: 20, remain: 10 },
  }))
  const { result: full } = await read(() => Response.json({ accounts: many(128) }))
  assert.equal(full.accounts.length, 128)
  assert.equal(full.status, 'ok')
  const { result: limited } = await read(() => Response.json({ accounts: many(129) }))
  assert.equal(limited.accounts.length, 128)
  assert.equal(limited.status, 'partial')
  assert.match(limited.message, /128/)
  const composition = Array.from({ length: 33 }, () => ({ kind: 'pack', size: 5, used: 2 }))
  composition.push({ kind: 'shared', size: 1000, used: 10 })
  const { result } = await read(() => Response.json({ accounts: [{ uid: 'x', credits: { composition } }] }))
  assert.equal(result.status, 'partial')
  assert.match(result.message, /32/)
  const [account] = result.accounts
  assert.equal(account.status, 'partial')
  assert.match(account.message, /32/)
  assert.equal(account.windows.length, 34)
  assert.equal(account.windows[0].creditLimit, 33 * 5)
  assert.equal(account.windows.at(-1).id, 'qoder-shared')
}

// 无效、已过期的 token 不能用于查询，也不能进入缓存。
for (const token of ['bad', freshToken().replace(/^\d+/, '1000000000'), freshToken().replace(/^\d+/, '9'.repeat(400))]) {
  const { result, calls } = await read(routed(), { login: () => Response.json({ ok: true, token }) })
  assert.equal(calls.logins, 1)
  assert.equal(calls.gets.length, 0)
  assert.match(result.message, /CPA_RESPONSE_INVALID/)
}

// 暂态重试和一次重登各有独立预算，最终拒绝的会话也必须清掉。
for (const statuses of [[401, 503], [503, 401]]) {
  const { result, calls } = await read(() => statuses.length
    ? new Response(null, { status: statuses.shift(), headers: { 'retry-after': '0.001' } })
    : Response.json({ accounts: [] }))
  assert.equal(calls.logins, 2)
  assert.equal(calls.gets.length, 3)
  assert.equal(result.status, 'ok')
}
{
  const rejected = await read(() => new Response(null, { status: 401 }), { keepSession: true })
  assert.equal(rejected.calls.logins, 2)
  assert.equal((await read(routed(), { keepSession: true })).calls.logins, 1)
  resetQoderPanelSessions()
}

// 不同凭据不能共享同一网关的登录任务或已缓存会话。
{
  resetQoderPanelSessions()
  let logins = 0
  const issued = new Map()
  const query = value => queryGatewayQuota({ get: () => ({ resolve: async () => ({ value, source: 'store' }) }) }, source, {
    fetchImpl: async (url, init) => {
      if (String(url) === PANEL_LOGIN) {
        const token = freshToken()
        logins++
        issued.set(JSON.parse(init.body).password, token)
        return Response.json({ ok: true, token })
      }
      assert.equal(new Headers(init.headers).get('x-panel-token'), issued.get(value))
      return Response.json({ accounts: [] })
    },
  })
  for (let round = 0; round < 2; round++) {
    const results = await Promise.all([query(panelPassword), query(panelPassword.trim())])
    assert.ok(results.every(result => result.status === 'ok'))
    assert.equal(logins, 2)
    assert.equal(issued.size, 2)
  }
  resetQoderPanelSessions()
}

// 并发初次登录和并发 401 均只登录一次。
{
  const expired = freshToken()
  let count = 0
  const login = () => Response.json({ ok: true, token: ++count === 1 ? expired : freshToken() })
  const get = (_, init) => new Headers(init.headers).get('x-panel-token') === expired
    ? new Response(null, { status: 401 }) : Response.json({ accounts: [] })
  const results = await Promise.all([read(get, { keepSession: true, login }), read(get, { keepSession: true, login })])
  assert.equal(count, 2)
  assert.ok(results.every(({ result, calls }) => result.status === 'ok' && calls.gets.length === 2))
  resetQoderPanelSessions()
}

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

// 首位等待者取消不连带中断其他刷新。改密清缓存则必须阻止迟到的登录写回。
{
  const first = new AbortController()
  const gate = deferred()
  const started = deferred()
  const login = () => { started.resolve(); return gate.promise }
  const a = read(routed(), { keepSession: true, login, signal: first.signal })
  const b = read(routed(), { keepSession: true, login })
  await started.promise
  first.abort()
  await assert.rejects(a, { name: 'AbortError' })
  gate.resolve(Response.json({ ok: true, token: freshToken() }))
  const { result, calls } = await b
  assert.equal(result.status, 'partial')
  assert.equal(calls.logins, 0)
  resetQoderPanelSessions()
}
{
  const gate = deferred()
  const started = deferred()
  const late = read(routed(), { keepSession: true, login: () => { started.resolve(); return gate.promise } })
  await started.promise
  resetQoderPanelSessions(source.baseURL + '/')
  const fresh = await read(routed(), { keepSession: true })
  assert.equal(fresh.calls.logins, 1)
  gate.resolve(Response.json({ ok: true, token: freshToken() }))
  assert.equal((await late).calls.gets.length, 0)
  const hit = await read(routed(), { keepSession: true })
  assert.equal(hit.calls.gets[0].token, fresh.calls.gets[0].token)
  resetQoderPanelSessions()
}

// 在异步派生索引时清除凭据，旧请求不得继续发送登录请求。
{
  const pending = read(routed(), { keepSession: true })
  // 等凭据读取的微任务完成，在工作线程回传结果前失效。
  await new Promise(resolve => process.nextTick(resolve))
  resetQoderPanelSessions(source.baseURL)
  const { result, calls } = await pending
  assert.equal(result.status, 'error')
  assert.equal(calls.logins, 0)
  assert.equal(calls.gets.length, 0)
  assert.equal((await read(routed(), { keepSession: true })).calls.logins, 1)
  resetQoderPanelSessions()
}

// 走发布端的真实凭据写入与状态查询路径，仅替换凭据库和网络，隔离宿主目录。
{
  const home = mkdtempSync(join(tmpdir(), 'cm-qoder-'))
  const previous = { home: process.env.DSH_HOME, fetch: globalThis.fetch }
  const cleanup = [], logins = [], events = new Map(), store = new Map()
  let api
  try {
    process.env.DSH_HOME = home
    const dir = join(home, 'storages', 'cost-meter')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ version: 1, days: {}, config: {
      balance: { display: 'off' }, exchangeRateAuto: false, gatewayQuotas: { sources: [source] },
    } }))
    globalThis.fetch = async (url, init) => {
      if (String(url) === PANEL_LOGIN) {
        logins.push(JSON.parse(init.body).password)
        return Response.json({ ok: true, token: freshToken() })
      }
      assert.equal(String(url), source.baseURL + '/accounts?realm=all')
      return Response.json(accounts())
    }
    apply({
      on(name, handler) { events.set(name, handler); return () => {} },
      inject() {}, logger: { info() {}, warn() {}, error() {} },
      get: name => name === 'credentials' ? {
        describe: ref => ({ configured: store.has(String(ref)), source: 'store' }),
        resolve: ref => ({ value: store.get(String(ref)), source: 'store' }),
        set: (ref, value) => store.set(String(ref), value),
        unset: ref => store.delete(String(ref)),
      } : undefined,
      effect(fn) { const off = fn(); if (typeof off === 'function') cleanup.push(off) },
      provide(name, service) { if (name === 'costMeter') api = service },
    })
    const target = 'customVar:' + qoderKey
    assert.ok((await api.setCredential(target, panelPassword)).ok)
    assert.equal(store.get(qoderKey), panelPassword)
    const state = (await api.refreshGatewayQuota(source.id)).state
    stateSchema.parse(state)
    assert.equal(state.gatewayQuotas[0].accounts.length, 2)
    assert.deepEqual(logins, [panelPassword])
    assert.doesNotMatch(JSON.stringify(state), /中文面板口令|uid-a|uid-b/)
    events.get('credentials/reference-updated')(qoderKey)
    await api.refreshGatewayQuota(source.id)
    assert.equal(logins.length, 2)
    assert.ok((await api.clearCredential(target)).ok)
    assert.equal((await api.getLocalState()).gatewayQuotas[0].accounts.length, 0)
    assert.ok((await api.setCredential(target, panelPassword)).ok)
    await api.refreshGatewayQuota(source.id)
    assert.equal(logins.length, 3)
    assert.ok((await api.setCredential('customVar:OTHER_TEST_KEY', '  other  ')).ok)
    assert.equal(store.get('OTHER_TEST_KEY'), 'other')
  } finally {
    for (const off of cleanup.reverse()) await off()
    globalThis.fetch = previous.fetch
    if (previous.home === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous.home
    rmSync(home, { recursive: true, force: true })
  }
}

// 传输策略沿用：非回环 http 需 allowInsecureHttp
assert.throws(() => validateGatewaySource({ ...source, baseURL: 'http://10.9.8.7:8790' }), { code: 'SOURCE_BLOCKED_BY_POLICY' })

console.log('[ok] Qoder gateway: /accounts credit snapshot, panel login + session reuse/relogin, realm=all, status matrix, masking')
