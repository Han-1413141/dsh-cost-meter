import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { decodeForecast, resetEvents } from '../src/codex/reset-events.js'
import { parseResetFeed, createForecast } from '../src/codex-reset-forecast.js'
import { TYPERT } from '../lib/typert.host.js'

const now = Date.parse('2030-01-02T02:00:00Z')
const minute = 60000
const iso = ms => new Date(ms).toISOString()
const announcement = { kind: 'global', at: now - 5 * minute, deadline: now + 60 * minute, strong: true, score: 93 }
const projection = { updatedAt: now, expiresAt: now + 30 * minute, deadline: announcement.deadline, announcement,
  probability: { p24: 91, p48: 96, combined: true }, events: [] }
const adviceEvents = (data, opts = {}, clock = now) => resetEvents(opts, decodeForecast(data), now + 10 * minute, clock)
const rpc = TYPERT.invocations.find(method => method.method === 'getCodexResetForecast').result.create()

test('no popup from ordinary odds, weak or inconsistent signals, expired or superseded announcements', () => {
  for (const patch of [{ kind: 'unknown' }, { strong: false }, { score: 84 }, { score: '93' }, { deadline: now + 1 }, { at: now + 1 }]) {
    assert.deepEqual(adviceEvents({ ...projection, announcement: { ...announcement, ...patch } }), [])
  }
  assert.deepEqual(adviceEvents({ ...projection, announcement: null }), [])
  assert.deepEqual(adviceEvents(projection, {}, projection.expiresAt), [])
  assert.deepEqual(adviceEvents(projection, { codexResetAlerts: false, codexResetForecast: true }), [])
  assert.deepEqual(adviceEvents({ ...projection, events: [{ kind: 'global', at: now - 1 }] }).map(v => v.phase), ['reported'])
  const events = adviceEvents({ ...projection, events: [{kind:'banked', at: now}] }, { codexResetExpiryAlerts: true })
  assert.deepEqual(events.map(v => v.kind), ['global','banked','expiry'])
  const deadline = projection.deadline + minute
  assert.equal(adviceEvents({ ...projection, deadline, announcement: { ...announcement, deadline } })[0].id, events[0].id)
})

test('unknown dates and expired credits never trigger the local alert', () => {
  const config = { codexResetExpiryAlerts: true }
  for (const expiry of [NaN, undefined, now, now + 1440 * minute + 1]) assert.deepEqual(resetEvents(config, null, expiry, now), [])
  assert.equal(resetEvents(config, null, now + 1440 * minute, now)[0].phase, 'local')
})

const banked = { group: 'credits', reset_kind: 'banked', banked_state: 'available', source: 'observed',
  announced_at: iso(now - 20000), preview: false, confidence: 'high', banked_grant: false }
const feed = { fetched_at: iso(now), stale: false, events: [banked] }
test('the public feed distinguishes a grant announcement from observation, never implying personal receipt', () => {
  const check = patch => parseResetFeed({ ...feed, events: [{ ...banked, ...patch }] }, now).events
  assert.deepEqual(check({}), [{kind:'banked', at: now - 20000}])
  assert.deepEqual(check({source:'live', banked_state:'announced', confidence:'medium'}), [{kind:'banked', at: now - 20000, announced:true}])
  for (const patch of [{source:'live'}, {banked_state:'unknown'}, {preview:true}, {withdrawn:true}, {confirmed:false},
    {announced_at:iso(now - 120 * minute)}, {announced_at:iso(now + 1)}, {reset_kind:null}, {confidence:'low'}]) {
    assert.deepEqual(check(patch), [])
  }
  assert.equal(parseResetFeed({ ...feed, stale: true }, now), null)
  assert.equal(parseResetFeed({ ...feed, fetched_at: iso(now - 30 * minute) }, now), null)
})

test('one live-feed slot replaces a forecast read without adding requests or extending model freshness', async () => {
  let t = now, alerts = true
  const calls = []
  const service = createForecast({ enabled: () => true, alerts: () => alerts, version: 'test', now: () => t,
    fetchImpl: async (url, init) => {
      assert.equal(init.credentials, 'omit')
      assert.equal(init.redirect, 'error')
      assert.deepEqual(Object.keys(init.headers).sort(), ['accept','user-agent'])
      assert.equal(init.body, undefined)
      calls.push(url)
      if (url.endsWith('/feed')) return Response.json({ ...feed, fetched_at: iso(t), events: [{...banked, announced_at: iso(t - 1)}] })
      return Response.json({ updated_at: iso(t), probabilities: { rounded_24h: 20, rounded_48h: 35 } })
    } })
  let previous
  for (let step = 0; step <= 12; step++, t += minute) {
    const snapshot = rpc.parse(await service.read())
    assert.equal(calls.length, step + 1)
    if (step === 2 || step === 12) {
      assert.equal(snapshot.updatedAt, previous.updatedAt)
      assert.deepEqual(adviceEvents(snapshot, {}, t).map(e => e.kind), ['banked'])
    }
    assert.deepEqual(snapshot, await service.read())
    previous = snapshot
  }
  assert.equal(calls.filter(url => url === 'https://codex-reset.com/api/feed').length, 2)
  alerts = false
  t += 10 * minute
  assert.deepEqual((await service.read()).events, [])
  assert.equal(calls.at(-1), 'https://codex-reset.com/api/forecast')
})

test('independent roots renegotiate a single polling clock and discard late replies', async () => {
  const timers = new Map(), listeners = new Set()
  let calls = 0, notifications = 0
  const doc = { hidden:false, addEventListener: (name, fn) => listeners.add(fn), removeEventListener:(name, fn) => listeners.delete(fn) }
  const source = readFileSync(new URL('../src/codex/alerts.js', import.meta.url),'utf8')
  const watch = vm.runInNewContext('let forecast; const hour=3600000;\n' + source + '\nwatchForecast', {
    document: doc, decodeForecast, setTimeout: (fn, delay) => { timers.set(fn, delay); return fn }, clearTimeout: fn => timers.delete(fn),
  })
  const read = async () => { calls++; return null }
  const subscribe = interval => watch(read, () => notifications++, () => {}, interval)
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const a = subscribe(0), b = subscribe(0)
  a()
  const c = subscribe(10 * minute)
  await settle()
  assert.deepEqual([...timers.values()], [10 * minute])
  b()
  const d = subscribe(minute)
  await settle()
  assert.deepEqual([...timers.values()], [minute])
  assert.equal(calls, 2)
  assert.equal(listeners.size, 1)
  d()
  c()
  await settle()
  assert.equal(notifications, 2)
  assert.equal(timers.size, 0)
  assert.equal(listeners.size, 0)
})
