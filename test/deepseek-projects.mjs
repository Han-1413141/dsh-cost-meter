import assert from 'node:assert/strict'
import { aggregatePeriod, createDeepSeekProjects, reportingPeriod } from '../lib/deepseek-projects.js'
import { TYPERT } from '../lib/typert.host.js'

const day = 86400, origin = 'https://platform.deepseek.com'
const oldFetch = globalThis.fetch, clock = Date.now
const originalTZ = process.env.TZ
const originalZone = Intl.DateTimeFormat().resolvedOptions().timeZone
try {
  process.env.TZ = 'America/New_York'
  const spring = reportingPeriod(Date.parse('2026-03-08T14:00:00-04:00'))
  assert.equal(spring.start, Date.parse('2026-03-01T05:00Z') / 1000)
  assert.equal(spring.today, Date.parse('2026-03-08T05:00Z') / 1000)
  assert.equal(spring.end - spring.today, 23 * 3600)
  const fall = reportingPeriod(Date.parse('2026-11-01T14:00:00-05:00'))
  assert.equal(fall.end - fall.today, 25 * 3600)
} finally {
  // Windows keeps the previous zone after deleting TZ. Restore it explicitly.
  process.env.TZ = originalTZ ?? originalZone
  if (originalTZ === undefined) delete process.env.TZ
}
const date = '2026-08-28'
Date.now = () => Date.parse(date + 'T14:03:00')
const now = reportingPeriod()
const entry = (id, value) => ({
  api_key: { project_id: id, project_name: 'desk_api', name: 'do-not-show', tracking_id: 'not-public' },
  buckets: [value],
})
const usage = (time, n) => ({ time, usage: { REQUEST: n, PROMPT_CACHE_HIT_TOKEN: n * 2,
  PROMPT_CACHE_MISS_TOKEN: n * 3, RESPONSE_TOKEN: n * 4 } })
function sample(start, end) {
  const time = end - day
  const range = { start, end, bucket: day }
  const fees = { ...range, data: [
    { currency: 'CNY', series: [entry('id-a', { time, cost: '1.25' }), entry('id-b', { time, cost: '2' })],
      function_series: [entry('id-b', { time, cost: '0.25' })] },
    { currency: 'USD', series: [entry('id-a', { time, cost: '0.015' }), entry(null, { time, cost: '0.01' })], function_series: [] },
  ] }
  const amounts = { ...range, series: [entry('id-a', usage(time, 1)), entry('id-b', usage(time, 2))],
    function_series: [entry('id-a', { time, usage: { FUNCTION_CALL: 11 } })] }
  return { fees, amounts }
}
const { fees, amounts } = sample(now.start, now.end)
const periods = aggregatePeriod(fees, amounts, now)
assert.deepEqual(periods.rows.get('id-b').today, { CNY: 2.25, USD: 0, calls: 2, input: 6, cache: 4, output: 8 })
assert.equal(periods.rows.get('id-a').sum.calls, 1)
assert.equal(periods.rows.get(null).sum.USD, 0.01)
for (const change of [
  a => a.start++,
  a => a.data[0].series[0].buckets[0].time++,
  a => a.data[0].series[0].buckets.push(a.data[0].series[0].buckets[0]),
  a => { a.data[0].series[0].buckets[0].cost = 'bad' },
  a => { a.data[0].function_series = undefined },
]) {
  const raw = structuredClone(fees)
  change(raw)
  assert.throws(() => aggregatePeriod(raw, amounts, now))
}
const requests = []
let grant = { origin, token: 'unit-test-value', userId: 'user-a' }
const account = { getPlatformSession: async () => grant }
const service = createDeepSeekProjects({ get: () => account })
const resultCodec = TYPERT.invocations.find(d => d.method === 'deepseekProjects').result.create()
let rejectHistory = false
function envelope(data) {
  return Response.json({ code: 0, data: { biz_code: 0, biz_data: data } })
}
globalThis.fetch = async (url, init) => {
  const u = new URL(url)
  assert.equal(u.origin, origin)
  assert.equal(init.redirect, 'error')
  assert.equal(init.headers['x-dsh-auth-token'], grant.token)
  requests.push(u)
  if (u.pathname === '/api/v0/project/list') {
    assert.equal(u.search, '?status=ALL')
    return envelope({ projects: [
      { project_id: 'id-a', name: 'task-prod', created_at: now.start - 32 * day },
      { project_id: 'id-b', name: 'task-prod' }, { project_id: 'id-unused', name: 'sk-never-display' },
    ] })
  }
  assert.deepEqual([...u.searchParams.keys()], ['start', 'end', 'tz'])
  const start = Number(u.searchParams.get('start')), end = Number(u.searchParams.get('end'))
  assert.ok(end > start && end - start <= 31 * day)
  if (rejectHistory && end <= now.start) return new Response('private failure', { status: 503 })
  const data = sample(start, end)
  return envelope(u.pathname.endsWith('/cost') ? data.fees : data.amounts)
}
try {
  const [a, b] = await Promise.all([service.read(), service.read()])
  assert.deepEqual(a, b)
  assert.equal(requests.length, 7)
  assert.equal(a.status, 'ready')
  assert.deepEqual(resultCodec.parse(a), a)
  assert.equal(a.rows.length, 5)
  const [all, one, two, unused] = a.rows
  assert.notEqual(one.id, two.id)
  assert.equal(one.name, 'task-prod')
  assert.equal(unused.today.calls, 0)
  assert.equal(unused.name, '')
  assert.equal(a.complete, true)
  assert.equal(all.today.CNY, 3.5)
  assert.equal(all.month.calls, 3)
  assert.equal(all.total.calls, 9)
  assert.equal(all.total.CNY, 10.5)
  assert.equal(one.total.CNY + two.total.CNY, all.total.CNY)
  assert.doesNotMatch(JSON.stringify(a), /unit-test-value|do-not-show|not-public|id-a|id-b|never-display|user-a/)
  assert.deepEqual(await service.read(), a)
  assert.equal(requests.length, 7)
  const ranges = requests.filter(r => r.pathname.endsWith('/cost')).map(u =>
    ['start', 'end'].map(key => Number(u.searchParams.get(key))))
  assert.deepEqual(ranges, [[now.start, now.end], [now.start - 31 * day, now.start], [now.start - 32 * day, now.start - 31 * day]])
  Date.now = () => Date.parse(date + 'T14:08:00')
  assert.equal((await service.read()).rows[1].id, one.id)
  assert.equal(requests.length, 10, 'only this month and the catalog are refreshed')
  const restarted = createDeepSeekProjects({ get: () => account })
  grant = { ...grant, token: 'refreshed-test-session' }
  const next = await restarted.read()
  assert.equal(next.rows[1].id, one.id, 'a restart and token rotation preserve the same project')
  assert.doesNotMatch(JSON.stringify(next), /refreshed-test-session|user-a|id-a|id-b/)
  restarted.invalidate()
  grant = { ...grant, userId: 'user-b' }
  const other = createDeepSeekProjects({ get: () => account })
  assert.notEqual((await other.read()).rows[1].id, one.id, 'a fresh host must not reuse a project preference from another account')
  other.invalidate()
  rejectHistory = true
  const incomplete = await service.read()
  assert.equal(incomplete.complete, false)
  assert.equal(incomplete.rows[0].today.CNY, 3.5)
  assert.notEqual(incomplete.rows[1].id, one.id)
  const size = requests.length
  grant = { ...grant, userId: null }
  assert.deepEqual(await service.read(), { status: 'local' }, 'an unidentified account cannot reuse a snapshot')
  grant = { ...grant, userId: '' }
  assert.deepEqual(await service.read(), { status: 'local' })
  assert.equal(requests.length, size)
  grant = { ...grant, origin: 'https://example.invalid' }
  assert.equal((await service.read()).status, 'local')
  grant = null
  assert.equal((await service.read()).status, 'local')
  assert.equal(requests.length, size)
  grant = { origin, token: 'unit-test-value', userId: 'user-b' }
  rejectHistory = false
  for (const replaceOn of [1, 2]) {
    let visits = 0
    let active = { getPlatformSession: async () => {
      if (++visits === replaceOn) active = account
      return grant
    } }
    const changing = createDeepSeekProjects({ get: () => active })
    assert.deepEqual(await changing.read(), { status: 'local' }, 'the account service changed while reading')
    changing.invalidate()
  }
  grant = { ...grant, userId: null }
  const freshAccount = { ...account, getProfile: async () => { grant = { ...grant, userId: 'signed-in' } } }
  const fresh = createDeepSeekProjects({ get: () => freshAccount })
  assert.equal((await fresh.read()).status, 'ready', 'newly started hosts populate the session after profile lookup')
  fresh.invalidate()
  globalThis.fetch = async () => { throw new Error('private failure') }
  assert.deepEqual(await service.read(), { status: 'unavailable' })
  service.invalidate()
  globalThis.fetch = async () => { service.invalidate(); throw new Error('cancelled') }
  assert.deepEqual(await service.read(), { status: 'local' })
} finally {
  globalThis.fetch = oldFetch
  Date.now = clock
  service.invalidate()
}
console.log('[ok] #764 project totals, cost, counts, currencies, scope boundaries, cache and account changes')
