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

test('prefer an observed grant to a pending announcement at the same time in either order', () => {
  const pending = { ...banked, source: 'live', banked_state: 'announced', confidence: 'medium' }
  for (const events of [[pending, banked], [banked, pending]]) {
    assert.deepEqual(parseResetFeed({ ...feed, events }, now).events, [{ kind: 'banked', at: now - 20000 }])
  }
})

test('publisher expiry bounds host and client, including forecast-only polling and cooldown', async () => {
  let t = now, calls = 0
  const service = createForecast({ enabled: () => true, version: 'test', now: () => t,
    fetchImpl: async () => {
      calls++
      return Response.json({ updated_at: iso(t), last_reset_at: iso(t - 1) },
        { headers: { 'x-published-expires-at': iso(t + 5000) } })
    } })
  const snapshot = rpc.parse(await service.read())
  assert.equal(snapshot.expiresAt, now + 5000)
  assert.equal(adviceEvents(snapshot).length, 1)
  t += 5000
  assert.deepEqual(adviceEvents(snapshot, {}, t), [])
  assert.equal(await service.read(), null)
  assert.equal(calls, 1)
  t = now + minute
  assert.ok(await service.read())
  assert.equal(calls, 2, 'refreshes before ten minutes if the publisher sets a shorter lifetime')
  assert.equal(decodeForecast({ ...snapshot, expiresAt: now }), null)
  assert.equal(decodeForecast({ ...snapshot, expiresAt: now + 30 * minute + 1 }), null)
})

test('an expired feed report disappears without reviving it or losing a fresh model', async () => {
  let t = now
  const service = createForecast({ enabled: () => true, alerts: () => true, version: 'test', now: () => t,
    fetchImpl: async url => url.endsWith('/feed')
      ? Response.json({ ...feed, fetched_at: iso(t) }, { headers: { 'x-published-expires-at': iso(t + 5000) } })
      : Response.json({ updated_at: iso(t), probabilities: { rounded_24h: 2, rounded_48h: 10 } }) })
  await service.read()
  t += 2 * minute
  const merged = rpc.parse(await service.read())
  assert.equal(merged.expiresAt, t + 5000)
  assert.equal(adviceEvents(merged, {}, t)[0].kind, 'banked')
  t += 5000
  assert.deepEqual(adviceEvents(merged, {}, t), [])
  const model = await service.read()
  assert.deepEqual(model.events, [])
  assert.equal(model.probability.p24, 2)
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

test('short-lived forecasts never starve grant checks or revive expired odds', async () => {
  for (const ttl of [105000, 45000]) {
    let t = now, calls = 0
    const slots = []
    const service = createForecast({ enabled: () => true, alerts: () => true, version: 'test', now: () => t,
      fetchImpl: async url => {
        calls++
        if (url.endsWith('/feed')) {
          slots.push((t - now) / minute)
          return Response.json({ ...feed, fetched_at: iso(t), events: [{ ...banked, announced_at: iso(t - 5) }] })
        }
        return Response.json({ updated_at: iso(t), probabilities: { rounded_24h: 20, rounded_48h: 35 } },
          { headers: { 'x-published-expires-at': iso(t + ttl) } })
      } })
    for (let i = 0; i < 32; i++, t += minute) {
      const value = rpc.parse(await service.read())
      assert.equal(calls, i + 1)
      if (slots.at(-1) === i) {
        assert.equal(adviceEvents(value, {}, t)[0].kind, 'banked')
        assert.equal(value.probability === null, ttl <= minute)
      }
      assert.deepEqual(await service.read(), value)
    }
    assert.deepEqual(slots, [2, 12, 22])
    t += 30 * minute
    assert.equal((await service.read()).probability.p24, 20, 'global forecast comes first on resume')
    assert.deepEqual(slots, [2, 12, 22])
    service.dispose()
  }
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
