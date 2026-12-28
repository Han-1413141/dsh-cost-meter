import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createDeepSeekProjects, parseProjectCosts, readProjectPage } from '../lib/deepseek-projects.js'
import { stateSchema } from '../lib/typert.host.js'

const day = 86400
const today = Date.parse('2026-12-28T00:00:00+08:00') / 1000
const now = (today + 12345) * 1000
const endpoint = 'https://platform.deepseek.com/api/v0/usage/by_api_key/cost'
const url = endpoint + '?start=' + (today - day) + '&end=' + (today + day) + '&tz=28800'
const row = (project, id, cost, model = 'deepseek-v4-pro') => ({
  api_key: { project_id: project, project_name: project === 'p1' ? '默认项目' : 'Research',
    tracking_id: id, sensitive_id: 'private-fragment', name: 'Production' },
  model, buckets: [{ time: today - day, cost: '500' }, { time: today, cost }],
})
const sample = () => ({ code: 0, data: { biz_code: 0, biz_data: {
  start: today - day, end: today + day, bucket: day,
  data: [
    { currency: 'CNY', series: [row('p1', 'id-one', '1'), row('p2', 'id-two', 2), row('p2', 'id-three', '0.125')],
      function_series: [row('p2', 'id-two', '0.25', 'search')] },
    { currency: 'USD', series: [row('p2', 'id-three', '0.00000001')], function_series: [] },
  ],
} } })
const parse = (payload = sample(), address = url) => parseProjectCosts(payload, address, now)
const expected = parse()
assert.equal(expected.date, '2026-12-28')
assert.equal(expected.validUntil, (today + day) * 1000)
assert.deepEqual(expected.bills.map(b => b.amount), [3.375, 1e-8])
assert.deepEqual(expected.bills[0].projects.map(p => p.amount), [1, 2.375])
assert.deepEqual(expected.bills[0].projects[1].keys, [
  { name: 'Production', amount: 2.25 }, { name: 'Production', amount: 0.125 },
], 'same-named keys stay separate and tools are included only once')
assert.doesNotMatch(JSON.stringify(expected), /private-fragment|id-one|id-two/)
const raw = sample()
const privateKey = raw.data.biz_data.data[0].series[0].api_key
privateKey.project_name = 'task-prod'
privateKey.name = 'desk_api'
const normal = parse(raw).bills[0].projects[0]
assert.equal(normal.name, 'task-prod')
assert.equal(normal.keys[0].name, 'desk_api')
privateKey.name = 'Test s\u200bk-' + 'test-only'
assert.equal(parse(raw).bills[0].projects[0].keys[0].name, '')
privateKey.name = 'sk-' + 'test-only'
privateKey.project_name = 'Bearer ' + 'test-only'
assert.doesNotMatch(JSON.stringify(parse(raw)), /test-only/)
const retired = row('archived', null, '0.5')
retired.api_key.project_status = 'ARCHIVED'
raw.data.biz_data.data[0].series.push(retired)
assert.equal(parse(raw).bills[0].amount, 3.875)
assert.equal(parse(raw).bills[0].projects.length, 3, 'same project names with different IDs stay separate')
for (const filter of ['&project_id=default', '&api_key_tracking_id=one', '&api_key_tracking_id%5B%5D=x']) {
  assert.equal(parse(sample(), url + filter).error, 'filters')
}
assert.equal(parseProjectCosts(sample(), url, expected.validUntil).error, 'filters')
for (const change of [v => { v.code = 1 }, v => { v.data.biz_code = 1 }, v => { v.data.biz_data.bucket = 0 },
  v => { v.data.biz_data.data[1].currency = 'CNY' }, v => { v.data.biz_data.data[0].series[1].buckets.push({ time: today, cost: 1 }) },
  v => { delete v.data.biz_data.data[1].function_series }, v => { v.data.biz_data.data[0].series[1].buckets[1].time++ }]) {
  const payload = sample()
  change(payload)
  assert.equal(parse(payload).error, 'unavailable')
}
for (const bad of [null, undefined, true, NaN, Infinity, {}, -1, '', '0x1', 'NaN', '1.2.3']) {
  const payload = sample()
  payload.data.biz_data.data[1].series[0].buckets[1].cost = bad
  assert.equal(parse(payload).error, 'unavailable', 'never serve partial totals')
}
const hourly = sample()
hourly.data.biz_data.bucket = 3600
hourly.data.biz_data.data[0].series[0].buckets.push({ time: today + 3600, cost: '1.5' })
assert.equal(parse(hourly).bills[0].amount, 4.875)
const empty = sample()
empty.data.biz_data.data = []
assert.deepEqual(parse(empty).bills, [])

const root = mkdtempSync(join(tmpdir(), 'cm-project-costs-'))
try {
  const calls = []
  const browser = async (path, interactive) => {
    calls.push(interactive)
    if (calls.length === 3) return { error: 'unavailable' }
    return { ...expected, fetchedAt: Date.now(), validUntil: Date.now() + 60000 }
  }
  const projects = createDeepSeekProjects(root, 'desktop', browser)
  await projects.refreshIfDue()
  await projects.action('status')
  await projects.action('refresh')
  assert.equal(projects.snapshot().status, 'idle')
  assert.deepEqual(calls, [], 'no browser until explicit login')
  await projects.action('login')
  await tick()
  const visible = stateSchema.shape.deepseekProjects.parse(projects.snapshot())
  assert.equal(visible.reading.bills[0].amount, 3.375)
  assert.equal(projects.snapshot(true).reading, undefined)
  await projects.refreshIfDue()
  await projects.action('refresh')
  await tick()
  assert.deepEqual(calls, [true, false])
  assert.equal(projects.snapshot().reading.bills[0].amount, 3.375, 'refresh replaces the reading')
  await projects.action('refresh')
  await tick()
  assert.equal(projects.snapshot().status, 'failed')
  const clock = Date.now
  try {
    Date.now = () => clock() + 120000
    await projects.refreshIfDue()
    assert.equal(calls.length, 3, 'a failed read must not start a browser every minute')
    Date.now = () => clock() + 16 * 60000
    await projects.refreshIfDue()
    await tick()
    assert.equal(calls.length, 4)
  } finally { Date.now = clock }
  await projects.action('disconnect')
  assert.deepEqual(readdirSync(root), [])
  assert.deepEqual(projects.snapshot(), { status: 'idle' })
} finally { await rm(root, { recursive: true, force: true }) }

// Feed the dedicated browser only synthetic responses, including a real
// refresh date, an adjacent origin, a filtered query and an embedded frame.
const start = Math.floor(Date.now() / 1000 / day) * day
const address = endpoint + '?start=' + start + '&end=' + (start + day) + '&tz=0'
const current = sample()
Object.assign(current.data.biz_data, { start, end: start + day })
for (const bill of current.data.biz_data.data) for (const entry of [...bill.series, ...bill.function_series]) {
  entry.buckets = [{ time: start, cost: entry.buckets[1].cost }]
}
const page = 'https://platform.deepseek.com/usage'
const response = (target, child = false) => ({
  url: () => target, request: () => ({ method: () => 'GET' }), status: () => 200, headers: () => ({}),
  frame: () => ({ url: () => page, parentFrame: () => child }), body: async () => Buffer.from(JSON.stringify(current)),
})
const ctx = new EventEmitter()
ctx.pages = () => [{ goto: async destination => assert.equal(destination, page), url: () => page }]
const read = interactive => readProjectPage(ctx, interactive, AbortSignal.timeout(1000))
const waiting = read(true)
for (const res of [response(address.replace('platform.deepseek.com', 'example.invalid')), response(address, true)]) {
  ctx.emit('response', { ...res, body: async () => Buffer.from('invalid') })
}
ctx.emit('response', response(address + '&project_id=one'))
await tick()
ctx.emit('response', response(address))
assert.equal((await waiting).bills[0].amount, 3.375)
assert.equal(ctx.listenerCount('response'), 0)
for (const [overrides, reason] of [[{ status: () => 401 }, 'login'], [{ headers: () => ({ 'content-length': '99999999' }) }, 'unavailable'],
  [{ body: async () => Buffer.from('{') }, 'unavailable'], [{ url: () => address + '&project_id=x' }, 'filters']]) {
  const pending = read(false)
  ctx.emit('response', { ...response(address), ...overrides })
  assert.equal((await pending).error, reason)
}
console.log('[ok] #764: DeepSeek project and key costs, native currencies, date coverage, read boundaries and session lifecycle')
