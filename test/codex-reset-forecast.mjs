import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createForecast, parseForecast } from '../src/codex-reset-forecast.js'
import { defaultConfig, sanitizeConfig, applyConfigPatch } from '../lib/store.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'

const start = Date.parse('2030-04-01T12:00:00Z')
const iso = ms => new Date(ms).toISOString()
const data = {
  updated_at: iso(start), mode: 'announced', confidence: 'medium',
  official_signal: { tweet_id: '123', score: { value: 93 } },
  probabilities: { rounded_24h: 10, rounded_48h: 19, signal_percent: 93 },
  reset_outlook: { scope: 'global_or_new_banked', probabilities: { model_24h: 18, model_48h: 33 } },
  latest_alert: { id: '123', kind: 'watch', state: 'active', corrected: false, score: 93,
    window: { target_kind: 'deadline', target_at: iso(start + 3600000) } },
}
const parse = patch => parseForecast({ ...data, ...patch }, start)
const create = (fetchImpl, options) => createForecast({ enabled: () => true, now: () => start, version: 'test', fetchImpl, ...options })

test('missing and invalid choices fail closed, boolean choices survive patch, wire and reload', async () => {
  let config = defaultConfig()
  assert.equal(config.codexResetForecast, false)
  assert.equal(sanitizeConfig({ codexResetForecast: 'true' }).codexResetForecast, false)
  assert.ok(applyConfigPatch(config, { codexResetForecast: 1 }).errors.length)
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
test('quick re-enable uses the last public snapshot, never bypassing the rate limit', async () => {
  let enabled = true, calls = 0
  const service = create(async () => { calls++; return Response.json(data) }, { enabled: () => enabled })
  const snapshot = await service.read()
  enabled = false
  service.cancel()
  assert.equal(await service.read(), null)
  enabled = true
  assert.deepEqual(await service.read(), snapshot)
  assert.equal(calls, 1)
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
    assert.equal(await meter.getCodexResetForecast(), null)
    assert.equal(calls, 0)
    assert.equal((await meter.updateConfig({ codexResetForecast: true })).config.codexResetForecast, true)
    for (const patch of [{ codexQuotaEnabled: false }, { codexQuotaEnabled: true, codexQuotaSidebar: false, codexQuotaStrip: false },
      { codexQuotaStrip: true, quotaStrip: { enabled: false } }]) {
      await meter.updateConfig(patch)
      assert.equal(await meter.getCodexResetForecast(), null)
      assert.equal(calls, 0)
    }
    await meter.updateConfig({ codexQuotaSidebar: true })
    const reading = meter.getCodexResetForecast()
    assert.equal(calls, 1)
    await meter.updateConfig({ codexResetForecast: false })
    assert.equal(signal.aborted, true)
    assert.equal(await reading, null)
    assert.equal(await meter.getCodexResetForecast(), null)
    assert.equal(calls, 1)
    for (const cleanup of effects.splice(0).reverse()) await cleanup()
    assert.equal(JSON.parse(readFileSync(path, 'utf8')).config.codexResetForecast, false)
  } finally {
    for (const cleanup of effects.reverse()) await cleanup()
    globalThis.fetch = originalFetch
    if (originalHome == null) delete process.env.DSH_HOME
    else process.env.DSH_HOME = originalHome
    rmSync(home, { recursive: true, force: true })
  }
})
