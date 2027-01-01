import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { Ledger, localDayKey, secretRefOf, zeroDay } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { codexUsageOf } from '../lib/codex-subscription-compat.js'

const home = mkdtempSync(join(tmpdir(), 'cm-state-loading-'))
const oldHome = process.env.DSH_HOME, oldFetch = globalThis.fetch
const disposers = []
const adapterListeners = []
const openLedger = Ledger.open
const model = 'fixture:one'
const bucket = { calls: 1, input: 100, output: 5, cacheRead: 2, cacheWrite: 0, reasoning: 0, cost: 2, apiCost: 2 }
const day = localDayKey(Date.now())
const byProviderModel = { [model]: bucket }
const today = { ...zeroDay(day), ...bucket, byProviderModel, sessions: [{ id: 'one', ...bucket, byProviderModel }] }
const refs = ['ak', 'sk'].map(part => secretRefOf('codingPlans.volcengine.' + part))
const descriptions = new Map()
let pending = 0, peak = 0, configured = true, network = 0
const credentials = {
  resolve: async () => undefined,
  async describe(ref) {
    descriptions.set(ref, (descriptions.get(ref) ?? 0) + 1)
    peak = Math.max(peak, ++pending)
    await new Promise(resolve => setImmediate(resolve))
    pending--
    return { configured: configured && refs.includes(ref), source: 'store' }
  },
}

let releaseSessions, startedModels, startedSessions, service, timer, activeLedger
let modelName = 'Model one'
const sessionsGate = new Promise(resolve => { releaseSessions = resolve })
const sessionsReady = new Promise(resolve => { startedSessions = resolve })
const modelsReady = new Promise(resolve => { startedModels = resolve })
const sessionQuery = {
  async listSessions() {
    startedSessions()
    await sessionsGate
    return [{ id: 'one', title: 'Current title' }]
  },
}
const llm = {
  listProviders: () => [{ id: 'fixture', name: 'Fixture' }],
  listModels() { startedModels(); return [{ id: 'one', name: modelName }] },
}

try {
  process.env.DSH_HOME = home
  globalThis.fetch = async () => { network++; throw Error('unexpected network read') }
  const dir = join(home, 'storages', 'cost-meter')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify({
    version: 1, days: { [day]: today },
    config: { currency: 'USD', balance: { display: 'off' }, goQuota: { enabled: false },
      budget: { period: 'all' }, modelStatistics: { [model]: { summary: false } },
      planBilling: { modelPlans: { [model]: 'codex' } } },
  }))
  Ledger.open = (...args) => (activeLedger = openLedger(...args))
  apply({
    on(name, handler) {
      if (name === 'llm/adapters-updated') adapterListeners.push(handler)
      return () => {}
    },
    inject() {},
    get: name => ({ credentials, sessionQuery, llm })[name],
    provide: (name, value) => { if (name === 'costMeter') service = value },
    effect(fn) { const stop = fn(); if (typeof stop === 'function') disposers.push(stop) },
  })
  Ledger.open = openLedger

  const loading = service.getLocalState()
  // Use a barrier instead of a wall-clock speed threshold. Model metadata
  // must begin while the independent session directory is still blocked.
  await Promise.race([Promise.all([sessionsReady, modelsReady]), new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error('metadata reads did not overlap')), 2000)
  })])
  clearTimeout(timer)
  // Let the first directory finish, then swap adapters and add a call while
  // titles are still blocked. Old model labels must not survive the swap.
  await new Promise(resolve => setImmediate(resolve))
  modelName = 'New name'
  for (const notify of adapterListeners) notify()
  activeLedger.commitAccount({ date: day, atMs: Date.now(), sessionId: 'one', providerKey: model, values: bucket, planId: null })
  releaseSessions()
  const first = stateSchema.parse(await loading)
  assert.equal(first.today.sessions[0].title, 'Current title')
  assert.equal(first.modelLabels[model], 'Fixture:New name')
  for (const row of [first.today, first.today.sessions[0], first.history[0]]) {
    assert.equal(row.cost, 2)
    assert.equal(row.byProviderModel[model].cost, row.cost, 'amounts and model buckets use the same cutoff')
  }
  assert.equal(first.codexCompat.usage.calls, 1)
  assert.equal(first.month.cost, 0)
  assert.equal(first.total.cost, 0)
  assert.equal(first.budgetUsed, 2, 'budget exclusions stay independent when totals are shared')
  assert.ok(peak > 1 && peak <= 5, 'at most four independent groups plus the second AK/SK read')
  for (const ref of refs) assert.equal(descriptions.get(ref), 1, 'two Volcengine cards share one owner')
  for (const id of ['volcengine', 'volcengine-agent']) assert.equal(first.codingPlans[id].keyConfigured, true)
  configured = false
  const next = await service.getStateSince(first.pricesRev)
  assert.equal(next.today.cost, 4)
  assert.equal(next.codexCompat.usage.calls, 2)
  for (const id of ['volcengine', 'volcengine-agent']) assert.equal(next.codingPlans[id].keyConfigured, false)

  const models = first.config.prices.providers.openrouter.models
  const id = Object.keys(models).find(key => Number.isFinite(models[key].input))
  assert.ok(id)
  const changed = await service.updateConfig({ prices: { providers: { openrouter: { models: {
    [id]: { ...models[id], input: models[id].input + 7 },
  } } } } })
  assert.ok(changed.priceLockIds.includes(id))
  changed.priceLockIds.length = 0
  assert.ok((await service.getStateSince(changed.pricesRev)).priceLockIds.includes(id))
  const released = await service.releasePriceLock(id)
  assert.ok(released.ok)
  assert.ok(!released.state.priceLockIds?.includes(id), 'changing only the lock baseline invalidates the cache')
  assert.equal(network, 0)

  const ledger = { days: { a: today, b: today }, config: { planBilling: { modelPlans: { [model]: 'codex' } } } }
  assert.deepEqual(codexUsageOf(ledger), { days: 2, calls: 2, tokens: 214, cost: 4, providers: ['fixture'] })
  ledger.config.planBilling.modelPlans[model] = 'qwen'
  assert.equal(codexUsageOf(ledger).calls, 0, 'in-place edits apply on the next read')
  console.log('[ok] independent snapshot reads overlap, bounded credential groups, live pricing and model scopes')
} finally {
  Ledger.open = openLedger
  clearTimeout(timer)
  releaseSessions()
  for (const dispose of disposers.reverse()) await dispose()
  globalThis.fetch = oldFetch
  if (oldHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = oldHome
  rmSync(home, { recursive: true, force: true })
}
