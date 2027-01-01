// Qoder 网关快照（qoder2api-hub）单测：sanitize 放行、key 前缀、面板登录
// （POST /panel/login → X-Panel-Token）、realm=all、只读 /accounts 的积分构成
// （合计额度 + 基础额度/资源包/SOTA 池）、状态矩阵、host schema、脱敏。
import assert from 'node:assert/strict'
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

// 积分构成：composition 是总 size 的完整构成（各池之和 = 总 size），优先于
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
  // 池数上限：合计 + 最多 4 个池；同类池重名时追加序号区分
  const many = qoderWindows({ remain: 10, size: 10, used: 0, composition: [1, 2, 3, 4, 5].map(i => ({ name: `池${i}`, kind: 'pack', remain: 2, used: 0, size: 2 })) })
  assert.equal(many.length, 5)
  assert.deepEqual(many.map(w => w.label), ['合计额度', '资源包', '资源包 2', '资源包 3', '资源包 4'])
}

const ctx = { get: () => ({ resolve: async ref => String(ref) === qoderKey ? { value: 'test-qoder', source: 'store' } : null }) }

const accounts = () => ({
      accounts: [
        {
          uid: 'uid-a', nickname: '小明同学', realm: 'cn', enabled: true, source: 'pat', plan: 'PRO',
      credits: {
        remain: 300, remain_effective: 800, used: 200, size: 1000, usage_pct: 20, exceeded: false,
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

async function read(response, { login, keepSession = false } = {}) {
  if (!keepSession) resetQoderPanelSessions()
  const calls = { logins: 0, gets: [], urls: [] }
  const loginHandler = login ?? (() => Response.json({ ok: true, token: freshToken() }))
  let result
  try {
    result = await queryGatewayQuota(ctx, source, { now: 1700000000000, fetchImpl: async (url, init) => {
      const u = String(url)
      calls.urls.push(u)
      const headers = new Headers(init.headers)
      if (u === PANEL_LOGIN) {
        calls.logins += 1
        assert.equal(init.method, 'POST')
        assert.equal(headers.get('content-type'), 'application/json')
        assert.deepEqual(JSON.parse(String(init.body)), { password: 'test-qoder' })
        return loginHandler(u, init, calls)
      }
      calls.gets.push({ url: u, method: init.method, token: headers.get('x-panel-token') })
      assert.equal(init.method, 'GET')
      assert.equal(headers.get('authorization'), 'Bearer test-qoder')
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
  assert.equal(rowA.plan, 'cn·PRO')
  assert.equal(rowA.realm, 'cn')
  assert.deepEqual(rowA.windows.map(w => w.id), ['qoder-credits', 'qoder-pool-plan-1', 'qoder-shared'])
  assert.deepEqual(rowA.windows.map(w => w.label), ['合计额度', '基础额度', '共享池'])
  assert.deepEqual(rowA.windows.map(w => [w.creditRemaining, w.creditLimit, w.percent]), [
    [800, 1000, 20], [300, 500, 40], [500, 600, 16.7],
  ])
  assert.equal(rowA.windows[0].resetsAt, '2026-03-01T00:00:00Z')
  assert.equal(rowB.status, 'error')
  assert.equal(rowB.windows.length, 0)
  assert.match(rowB.message, /停用/)
  assert.ok(result.accounts.every(a => /^[a-f0-9]{16}$/.test(a.id)))
  const dump = JSON.stringify(result)
  assert.doesNotMatch(dump, /test-qoder|uid-a|uid-b|packages/)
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
  assert.doesNotMatch(JSON.stringify(result), /test-qoder|slow down/)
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

// 登录会话复用：同密码同 baseURL 的第二次刷新不再登录，直接带缓存 token 走 /usage /accounts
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

// 传输策略沿用：非回环 http 需 allowInsecureHttp
assert.throws(() => validateGatewaySource({ ...source, baseURL: 'http://10.9.8.7:8790' }), { code: 'SOURCE_BLOCKED_BY_POLICY' })

console.log('[ok] Qoder gateway: /accounts credit snapshot, panel login + session reuse/relogin, realm=all, status matrix, masking')
