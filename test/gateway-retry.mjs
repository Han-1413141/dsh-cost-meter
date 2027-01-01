import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { queryGatewayQuota, GATEWAY_MANAGEMENT_PATHS, managementKeyVarOf } from '../lib/gateway-quotas.js'
import { apply } from '../lib/index.js'
import { stateSchema } from '../lib/typert.host.js'

const source = { id: 'retry-test', type: 'cliproxyapi', baseURL: 'http://127.0.0.1:8317', enabled: true, display: 'both', includeProviders: ['claude'] }
const ctx = { get: () => ({ resolve: async () => ({ value: 'mock-management-key' }) }) }
const auth = { auth_files: [{ auth_index: 'test-auth', provider: 'claude' }] }
const envelope = { status_code: 200, body: JSON.stringify({ five_hour: { utilization: 42 } }) }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })

for (const status of [408, 429, 500, 502, 503, 504]) {
  let calls = 0
  let discarded = 0
  const result = await queryGatewayQuota(ctx, source, { fetchImpl: async url => {
    if (new URL(url).pathname === GATEWAY_MANAGEMENT_PATHS.authFiles) return json(auth)
    calls++
    if (calls === 1) return new Response(new ReadableStream({ cancel() { discarded++ } }), { status })
    assert.equal(discarded, 1, '重试前已取消错误响应体')
    return json(envelope)
  } })
  assert.equal(calls, 2)
  assert.equal(result.accounts[0].windows[0].percent, 42)
}

for (const hop of ['management', 'api-outer', 'api-inner']) {
  for (const status of [401, 403, 503]) {
    let calls = 0
    const result = await queryGatewayQuota(ctx, source, { fetchImpl: async url => {
      if (hop !== 'management' && new URL(url).pathname === GATEWAY_MANAGEMENT_PATHS.authFiles) return json(auth)
      calls++
      return hop === 'api-inner' ? json({ status_code: status, body: '{}' }) : json({}, status)
    } })
    assert.equal(calls, status === 503 ? 2 : 1, `${hop} / ${status} 有界重试或立即拒绝`)
    assert.notEqual(result.status, 'ok')
  }
}
let malformedCalls = 0
const malformed = await queryGatewayQuota(ctx, source, { fetchImpl: async url => {
  if (new URL(url).pathname === GATEWAY_MANAGEMENT_PATHS.authFiles) return json(auth)
  malformedCalls++
  return json({ status_code: 200, body: 'invalid JSON' })
} })
assert.equal(malformedCalls, 1, '解析失败不重试')
assert.notEqual(malformed.status, 'ok')
console.log('[ok] 网关重试：暂态状态、耗尽、鉴权、畸形响应与连接释放回归通过')

// Verify the per-source cooldown above the transport's own bounded retries.
const home = mkdtempSync(join(tmpdir(), 'cm-gateway-retry-'))
const previous = { home: process.env.DSH_HOME, fetch: globalThis.fetch, now: Date.now }
const cleanups = [], requests = []
let api, failed = true, gate, release
let now = Date.now()
try {
  const dir = join(home, 'storages', 'cost-meter')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ version: 1, days: {}, config: {
    locale: 'en', balance: { display: 'off' }, exchangeRateAuto: false, gatewayQuotas: { sources: [{ ...source, refreshMinutes: 15 }] },
  } }))
  process.env.DSH_HOME = home
  Date.now = () => now
  globalThis.fetch = async url => {
    const { pathname, port } = new URL(url)
    if (pathname === GATEWAY_MANAGEMENT_PATHS.apiCall) {
      return json(envelope)
    }
    requests.push(port)
    await gate
    return failed ? json({}, 401) : json(auth)
  }
  apply({ on: () => () => {}, inject() {}, logger: { info() {}, warn() {}, error() {} },
    get: name => name === 'credentials' ? {
      describe: async () => ({ configured: true, source: 'store' }),
      resolve: async () => ({ value: 'TEST_KEY' }), set: async () => {},
    } : undefined,
    effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    provide: (name, service) => { if (name === 'costMeter') api = service },
  })
  const read = async () => (await api.getState()).gatewayQuotas[0]
  for (let i = 0; i < 5; i++) assert.equal((await read()).status, 'error')
  for (let decimals = 1; decimals <= 3; decimals++) await api.updateConfig({ decimals })
  assert.equal(requests.length, 1, '轮询和无关设置保存共用首次失败结果')
  now += 59_999
  assert.equal((await read()).status, 'error')
  assert.equal(requests.length, 1)

  // Keep the retry pending until both state reads have returned.
  now++
  failed = false
  gate = new Promise(resolve => { release = resolve })
  const timeout = setTimeout(release, 3000)
  try {
    const results = await Promise.all([read(), read()])
    assert.equal(requests.length, 2, '到期并发读取共享一次重试')
    for (const result of results) assert.equal(result.status, 'loading', '失败后自动重试不阻塞本地状态')
  } finally {
    clearTimeout(timeout)
    release()
    await tick()
  }
  const good = await read()
  assert.equal(good.status, 'ok')
  assert.equal(good.accounts.length, 1)
  now += 60_000
  await read()
  assert.equal(requests.length, 2, '恢复后重新遵守 15 分钟成功缓存')

  failed = true
  const stale = (await api.refreshGatewayQuota(source.id)).state.gatewayQuotas[0]
  assert.equal(stale.status, 'stale')
  assert.deepEqual(stale.accounts, good.accounts)
  assert.equal(stale.fetchedAt, good.fetchedAt)
  now += 59_999
  await read()
  assert.equal(requests.length, 3)
  now++
  await read()
  await tick()
  assert.equal(requests.length, 4, '短冷却到期后，即使上次成功未满 15 分钟也应重试')
  await read()
  assert.equal(requests.length, 4, '再次失败会重新开始冷却')

  assert.equal((await api.setCredential('customVar:' + managementKeyVarOf(source), 'TEST_REPLACEMENT')).ok, true)
  assert.equal((await read()).status, 'error', '更换凭据不能沿用旧额度')
  assert.equal(requests.length, 5)
  const configured = (await api.getLocalState()).config.gatewayQuotas.sources[0]
  await api.updateConfig({ gatewayQuotas: { sources: [{ ...configured, baseURL: 'http://127.0.0.1:8318' }] } })
  assert.equal((await read()).status, 'error')
  assert.equal(requests[5], '8318', '同 ID 切换来源不会继承旧冷却')
  failed = false
  const forced = await api.refreshGatewayQuota(source.id)
  assert.equal(forced.ok, true, '手动刷新随时可以绕过冷却')
  assert.equal(requests.length, 7)
  stateSchema.parse(forced.state)

  // First let the preceding explicit save finish. A concurrent local change
  // to the same field legitimately wins the three-way merge.
  const file = join(dir, 'ledger.json')
  const persisted = () => JSON.parse(readFileSync(file, 'utf8')).config.gatewayQuotas.sources[0]
  for (let i = 0; i < 200 && !persisted().baseURL.endsWith(':8318'); i++) {
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.equal(persisted().baseURL, 'http://127.0.0.1:8318')
  // A sibling host edits the same source ID, without notifying this service.
  const moveSource = patch => {
    const disk = JSON.parse(readFileSync(file, 'utf8'))
    Object.assign(disk.config.gatewayQuotas.sources[0], patch)
    writeFileSync(file, JSON.stringify(disk))
  }
  moveSource({ baseURL: 'http://127.0.0.1:18203' })
  const switched = await api.refreshGatewayQuota(source.id)
  assert.equal(requests.at(-1), '18203', 'manual refresh reads the new endpoint before sending a request')
  assert.equal(switched.state.gatewayQuotas[0].status, 'ok')
  const previousRequests = requests.length
  moveSource({ enabled: false })
  const disabled = await api.refreshGatewayQuota(source.id)
  assert.equal(disabled.ok, false)
  assert.equal(requests.length, previousRequests, 'a disabled source cannot be queried')
  assert.equal(disabled.state.gatewayQuotas[0].accounts.length, 0, 'discard the previous account readings')

  console.log('[ok] 网关失败冷却、后台重试、旧额度保留、配置切换和手动恢复')
} finally {
  for (const cleanup of cleanups.reverse()) await cleanup()
  Date.now = previous.now
  globalThis.fetch = previous.fetch
  if (previous.home === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previous.home
  rmSync(home, { recursive: true, force: true })
}
