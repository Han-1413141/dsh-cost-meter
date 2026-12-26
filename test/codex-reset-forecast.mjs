import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createForecast, parseForecast } from '../src/codex-reset-forecast.js'
import { defaultConfig, sanitizeConfig, applyConfigPatch } from '../lib/store.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'

const start = Date.parse('2030-04-01T12:00:00Z')
const iso = ms => new Date(ms).toISOString()
const window = { target_kind: 'deadline', target_at: iso(start + 3600000) }
const signal = {
  tweet_id: '123', at: iso(start), kind: 'signal', signal_type: 'dated_commitment', window,
  score: { value: 93 }, summary: 'untrusted', url: 'https://example.org/',
}
const data = {
  updated_at: iso(start), mode: 'announced', confidence: 'medium',
  official_signal: signal,
  probabilities: { rounded_24h: 10, rounded_48h: 19, signal_percent: 93 },
  reset_outlook: { scope: 'global_or_new_banked', mode: 'announced', probabilities: { model_24h: 18, model_48h: 33 },
    display_signal: { ...signal, reset_type: 'global' } },
  latest_alert: { id: '123', kind: 'watch', state: 'active', corrected: false, score: 93, source_at: iso(start), window },
}
const parse = patch => parseForecast({ ...data, ...patch }, start)
const create = (fetchImpl, options) => createForecast({ enabled: () => true, now: () => start, version: 'test', fetchImpl, ...options })

test('alerts default on only for enabled Codex, details and local expiry are opt-in', async () => {
  let config = defaultConfig()
  assert.equal(config.codexQuotaEnabled, false)
  assert.equal(config.codexResetAlerts, true)
  assert.equal(sanitizeConfig({ codexQuotaEnabled: true }).codexResetAlerts, true)
  assert.equal(config.codexResetExpiryAlerts, false)
  assert.equal(config.codexResetForecast, false)
  for (const key of ['codexResetAlerts', 'codexResetForecast', 'codexResetExpiryAlerts']) {
    assert.equal(sanitizeConfig({ [key]: 'true' })[key], false)
    assert.ok(applyConfigPatch(config, { [key]: 1 }).errors.length)
  }
  let calls = 0
  const service = create(async () => { calls++; return Response.json(data) },
    { enabled: () => config.codexQuotaEnabled && config.codexResetForecast })
  for (const [patch, expected] of [[{ codexQuotaEnabled: true }, 0], [{ codexResetForecast: true }, 1], [{ codexResetForecast: false }, 1]]) {
    const result = applyConfigPatch(config, patch)
    assert.deepEqual(result.errors, [])
    config = sanitizeConfig(stateSchema.shape.config.parse(JSON.parse(JSON.stringify(result.config))))
    assert.equal(Boolean(await service.read()), config.codexResetForecast)
    assert.equal(calls, expected)
  }
})

test('deadline and combined probabilities are separate from commitment and confidence', () => {
  const codec = TYPERT.invocations.find(d => d.method === 'getCodexResetForecast').result.create()
  assert.deepEqual(codec.parse(parse({})), {
    deadline: start + 3600000, updatedAt: start, expiresAt: start + 1800000,
    probability: { p24: 18, p48: 33, combined: true },
    global: { p24: 10, p48: 19 },
    announcement: { at: start, deadline: start + 3600000, kind: 'global', score: 93, strong: true }, events: [],
  })
  assert.equal(codec.parse(null), null)
})
test('never combine partial model pairs or fall back to signal scores', () => {
  for (const bad of [undefined, null, -1, 110, '18', NaN]) {
    const reset_outlook = { ...data.reset_outlook, probabilities: { model_24h: bad, model_48h: 33 } }
    assert.deepEqual(parse({ reset_outlook }).probability, { p24: 10, p48: 19, combined: false })
    assert.equal(parse({ reset_outlook, probabilities: { rounded_24h: 10, signal_percent: 93 } }).probability, null)
  }
  for (const override of [{ scope: 'global' }, { updated_at: iso(start - 1) }, { probabilities: { model_24h: 40, model_48h: 39 } }]) {
    assert.deepEqual(parse({ reset_outlook: { ...data.reset_outlook, ...override } }).probability, { p24: 10, p48: 19, combined: false })
  }
  assert.equal(parse({ reset_outlook: null, probabilities: { rounded_24h: 0, rounded_48h: 100 } }).probability.p24, 0)
})
test('closed, withdrawn, corrected or expired signals never revive from latest_alert', () => {
  for (const patch of [{ state: 'expired' }, { withdrawn: true }, { corrected: true }, { corrected: undefined }, { kind: 'reset' },
    { id: 'other' }, { window: { target_at: iso(start), target_kind: 'deadline' } },
    { window: { target_kind: 'estimate', target_at: iso(start + 500) } }, { window: null }]) {
    assert.equal(parse({ latest_alert: { ...data.latest_alert, ...patch } }).deadline, null)
  }
  assert.equal(parse({ latest_alert: { ...data.latest_alert, window: { target_kind: 'deadline', target_at: '2031-02-30T12:00:00Z' } } }).deadline, null)
  for (const signal of [null, { active: false }, { active: 'true' }, { withdrawn: true }, { corrected: true }]) {
    assert.equal(parse({ official_signal: signal && { ...data.official_signal, ...signal } }).deadline, null)
  }
  assert.equal(parse({ latest_alert: null }).probability.p48, 33)
  assert.equal(parse({ latest_alert: null, reset_outlook: null, probabilities: null }), null)
})
test('reject stale, future and malformed clocks', () => {
  for (const updated_at of [null, 'bad', iso(start - 1800000), iso(start + 600000)]) assert.equal(parse({ updated_at }), null)
})
test('only explicit corroborated dated commitments reach the alert threshold', () => {
  const display = data.reset_outlook.display_signal
  const withDisplay = patch => parse({ reset_outlook: { ...data.reset_outlook, display_signal: { ...display, ...patch } } })
  for (const patch of [{ corrected: true }, { tweet_id: 'other' }, { kind: 'tease' },
    { signal_type: 'tease' }, { signal_tier: 'tease' }, { score: { value: 93, band: 'tease' } },
    { at: iso(start - 1) }, { window: { ...window, target_at: iso(start + 2000) } }]) {
    assert.equal(withDisplay(patch).announcement, null)
  }
  for (const score of [0, 84.99, 85, 93, '98', 101, null]) {
    const result = parse({
      latest_alert: { ...data.latest_alert, score },
      official_signal: { ...signal, score: { value: score } },
      reset_outlook: { ...data.reset_outlook, display_signal: { ...display, score: { value: score }, reset_type: 'banked' } },
    })
    assert.equal(result.announcement.strong, [85, 93].includes(score))
    assert.equal(result.announcement.kind, 'banked')
    assert.deepEqual(result.events, [])
  }
  assert.equal(withDisplay({ score: { value: 82 } }).announcement.strong, false)
  assert.equal(parse({ signal_score: { value: 12 } }).announcement.strong, false)
  assert.equal(withDisplay({ reset_type: 'other' }).announcement.kind, 'unknown')
  assert.equal(withDisplay({ reset_type: 'other' }).announcement.strong, false)
  assert.equal(parse({ mode: 'teased' }).announcement, null)
  assert.equal(parse({ mode: 'teased', probabilities: { rounded_24h: 97, rounded_48h: 99 } }).deadline, null)
  assert.equal(parse({ reset_outlook: null }).announcement.strong, false)
  assert.equal(parse({ probabilities: null }).global, null)
  assert.deepEqual(parse({ probabilities: null }).probability, { p24: 18, p48: 33, combined: true })
})

test('completed events are recent, observed, and independent of the model and account', () => {
  const at = start - 10 * 60000
  const last = { types: ['banked'], at: iso(at), known_at: iso(at), evidence: 'observed_banked' }
  const events = (patch, extra = {}) => parse({
    reset_outlook: { scope: 'global_or_new_banked', last_opportunity: { ...last, ...patch }, history_times_utc: [iso(at)] },
    probabilities: null, latest_alert: null, ...extra,
  })?.events ?? []
  const banked = { kind: 'banked', at }, global = { kind: 'global', at: at - 1 }
  assert.deepEqual(events({}, { last_reset_at: iso(at - 1) }), [global, banked])
  assert.deepEqual(events({ types: ['global'], evidence: 'accepted_global' }), [{ kind: 'global', at }])
  assert.deepEqual(events({ types: ['global'], evidence: 'accepted_global' }, { last_reset_at: iso(at) }), [{ kind: 'global', at }])
  assert.deepEqual(events({ evidence: 'accepted_banked' }), [banked])
  for (const patch of [{ types: ['credits'] }, { active: false }, { confirmed: false }, { evidence: 'pending' }, { known_at: iso(start + 1) }, { known_at: 'invalid' },
    { at: iso(start + 1) }, { at: iso(start - 7200000) }, { corrected: true }, { withdrawn: true },
    ...['announced', 'unknown', 'arriving'].map(banked_state => ({ banked_state }))]) {
    assert.deepEqual(events(patch), [])
  }
  for (const time of [start + 1, start - 7200000]) assert.deepEqual(events({}, { last_reset_at: iso(time) }), [banked])
})

test('alert polling observes the one-minute floor, exponential backoff and recovery', async () => {
  let calls = 0, clock = start, alerts = false
  const service = create(async () => {
    calls++
    return [2, 3].includes(calls) ? new Response(null, { status: 503 }) : Response.json(data)
  }, { now: () => clock, alerts: () => alerts })
  assert.ok(await service.read())
  alerts = true
  clock += 59999
  assert.ok(await service.read())
  clock++
  assert.equal(await service.read(), null)
  clock += 60000
  assert.equal(await service.read(), null)
  clock += 119999
  assert.equal(await service.read(), null)
  assert.equal(calls, 3)
  clock++
  assert.ok(await service.read())
  assert.equal(calls, 4)
})

test('expiry removes cached deadlines and events independently of the probability snapshot', async () => {
  let clock = start
  const service = create(async () => Response.json({ ...data, last_reset_at: iso(start - 7199999) }), { now: () => clock })
  assert.equal((await service.read()).events.length, 1)
  clock++
  assert.deepEqual((await service.read()).events, [])
  const early = { ...window, target_at: iso(start + 2) }
  const expiring = create(async () => Response.json({
    ...data, latest_alert: { ...data.latest_alert, window: early }, official_signal: { ...signal, window: early },
    reset_outlook: null,
  }), { now: () => clock })
  assert.ok((await expiring.read()).deadline)
  clock++
  assert.equal((await expiring.read()).deadline, null)
  assert.equal((await expiring.read()).announcement, null)
  assert.ok((await expiring.read()).probability)
})
test('only a fixed anonymous GET, coalescing and cached refresh', async () => {
  const requests = []
  let clock = start
  const service = create(async (url, init) => {
    requests.push({ url, init })
    return Response.json(data)
  }, { now: () => clock })
  const [a, b] = await Promise.all([service.read(), service.read()])
  assert.deepEqual(a, b)
  assert.ok(a.deadline)
  clock += 599999
  await service.read()
  assert.equal(requests.length, 1)
  const { url, init } = requests[0]
  assert.equal(url, 'https://codex-reset.com/api/forecast')
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
  assert.ok(manifest.dshhub.permissions.network.includes(new URL(url).origin))
  assert.deepEqual(init, { method: 'GET', credentials: 'omit', redirect: 'error', signal: init.signal,
    headers: { accept: 'application/json', 'user-agent': 'dsh-cost-meter/test (+https://github.com/Han-1413141/dsh-cost-meter)' } })
  clock++
  await service.read()
  assert.equal(requests.length, 2)
})
test('429 honors both Retry-After formats beyond normal cache', async () => {
  for (const retry of ['1200', new Date(start + 1200000).toUTCString()]) {
    let calls = 0, clock = start
    const service = create(async () => { calls++; return new Response(null, { status: 429, headers: { 'retry-after': retry } }) }, { now: () => clock })
    assert.equal(await service.read(), null)
    clock += 1199999
    await service.read()
    assert.equal(calls, 1)
    clock++
    await service.read()
    assert.equal(calls, 2)
  }
})
test('HTTP, oversized response, JSON and network failures are quiet and throttled', async () => {
  for (const reply of [() => new Response(null, { status: 500 }), () => new Response('!'),
    () => Response.json(data, { headers: { 'x-published-expires-at': iso(start - 1) } }),
    () => Response.json(data, { headers: { 'content-length': '300000' } }),
    () => Response.json({ ...data, extra: 'x'.repeat(270000) }), () => { throw Error('offline') }]) {
    let calls = 0
    const service = create(async () => { calls++; return reply() })
    assert.equal(await service.read(), null)
    assert.equal(await service.read(), null)
    assert.equal(calls, 1)
  }
})
test('timeout aborts request', async () => {
  const service = create((_, { signal }) => new Promise((resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason))), { timeoutMs: 5 })
  assert.equal(await service.read(), null)
})
test('timeout settles even if a transport ignores abort', async () => {
  assert.equal(await create(() => new Promise(() => {}), { timeoutMs: 5 }).read(), null)
})
test('quick re-enable drops the snapshot without bypassing the rate limit', async () => {
  let enabled = true, calls = 0
  const service = create(async () => { calls++; return Response.json(data) }, { enabled: () => enabled })
  assert.ok(await service.read())
  enabled = false
  service.cancel()
  assert.equal(await service.read(), null)
  enabled = true
  assert.equal(await service.read(), null)
  assert.equal(calls, 1)
})
test('a cancelled request cannot replace the next snapshot or impose its old Retry-After', async () => {
  let clock = start, calls = 0, finish
  const service = create(async () => ++calls === 1 ? new Promise(resolve => { finish = resolve })
    : Response.json({ ...data, updated_at: iso(clock) }), { now: () => clock, alerts: () => true })
  const reading = service.read()
  service.cancel()
  clock += 60000
  assert.equal((await service.read()).updatedAt, clock)
  finish(new Response(null, { status: 429, headers: { 'retry-after': '3600' } }))
  assert.equal(await reading, null)
  assert.equal((await service.read()).updatedAt, clock)
  clock += 60000
  assert.equal((await service.read()).updatedAt, clock)
  assert.equal(calls, 3)
})
test('disable and unload abort and ignore late success', async () => {
  for (const stop of ['cancel', 'dispose']) {
    let signal, finish, calls = 0
    const service = create((_, init) => new Promise(resolve => { signal = init.signal; finish = resolve; calls++ }))
    const reading = service.read()
    service[stop]()
    assert.ok(signal.aborted)
    finish(Response.json(data))
    assert.equal(await reading, null)
    assert.equal(await service.read(), null)
    assert.equal(calls, 1)
  }
})

test('real host service gates its RPC on saved settings and cancels an in-flight request', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const home = mkdtempSync(join(tmpdir(), 'forecast-host-'))
  const dir = join(home, 'storages', 'cost-meter')
  const originalHome = process.env.DSH_HOME, originalFetch = globalThis.fetch
  const effects = [], services = {}
  let calls = 0, signal
  try {
    process.env.DSH_HOME = home
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'ledger.json')
    writeFileSync(path, JSON.stringify({ version: 1, days: {}, config: { codexQuotaEnabled: true, exchangeRateAuto: false } }))
    globalThis.fetch = async (url, init) => {
      if (url !== 'https://codex-reset.com/api/forecast') throw Error('offline')
      calls++
      signal = init.signal
      return new Promise(() => {})
    }
    const { apply } = await import('../lib/index.js')
    apply({ get() {}, inject() {}, on: () => () => {}, provide(name, value) { services[name] = value },
      effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') effects.push(cleanup) },
      logger: { info() {}, warn() {}, error() {} } })
    const meter = services.costMeter
    assert.equal(await meter.getCodexResetForecast('unexpected'), null)
    const config = (await meter.getLocalState()).config
    assert.equal(config.codexResetAlerts, true)
    assert.equal(config.codexResetForecast, false)
    await meter.updateConfig({ codexResetAlerts: false, codexResetExpiryAlerts: true })
    assert.equal(await meter.getCodexResetForecast(), null)
    assert.equal(calls, 0)
    assert.equal((await meter.updateConfig({ codexResetForecast: true })).config.codexResetForecast, true)
    for (const patch of [{ codexQuotaEnabled: false }, { codexQuotaEnabled: true, codexQuotaSidebar: false, codexQuotaStrip: false },
      { codexQuotaStrip: true, quotaStrip: { enabled: false } }]) {
      await meter.updateConfig(patch)
      assert.equal(await meter.getCodexResetForecast(), null)
      assert.equal(calls, 0)
    }
    await meter.updateConfig({ codexQuotaSidebar: true, codexResetAlerts: true, codexResetForecast: false })
    const reading = meter.getCodexResetForecast()
    assert.equal(calls, 1)
    await meter.updateConfig({ codexResetAlerts: false })
    assert.equal(signal.aborted, true)
    assert.equal(await reading, null)
    assert.equal(await meter.getCodexResetForecast(), null)
    assert.equal(calls, 1)
    for (const cleanup of effects.splice(0).reverse()) await cleanup()
    const stored = JSON.parse(readFileSync(path, 'utf8')).config
    assert.equal(stored.codexResetForecast, false)
    assert.equal(stored.codexResetAlerts, false)
    assert.equal(stored.codexResetExpiryAlerts, true)
  } finally {
    for (const cleanup of effects.reverse()) await cleanup()
    globalThis.fetch = originalFetch
    if (originalHome == null) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
    rmSync(home, { recursive: true, force: true })
  }
})
