// The fixture contains model IDs from the upstream feeds, never from the plugin catalog.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { DECEMBER_23_PROVIDER_PRICES } from '../lib/provider-prices-2026-12-23.js'
import { DEFAULT_PROVIDER_PRICE_TABLE as tables, providerPriceEntryFor, normalizePrice,
  costOf, parseOpenRouterModels, tierFor, upgradeDecember23ProviderPrices } from '../lib/pricing.js'
import { createOpenDesignPriceRefresh } from '../lib/opendesign-pricing.js'
import { createOpenRouterPriceRefresh, lockedOpenRouterIds } from '../lib/openrouter-pricing.js'
import { PROVIDER_PRICES_BEFORE_2026_12_23 as previousTables } from '../lib/provider-prices.js'
import { providerPriceFingerprint } from '../lib/pricing.js'
import { defaultConfig, sanitizeConfig, resolveAccountBilling, Ledger } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { pricingSnapshot } from '../lib/billing-history.js'

const ids = JSON.parse(readFileSync(new URL('./fixtures/model-ids-2026-12-23.json', import.meta.url)))
const clientDir = new URL('../src/client/', import.meta.url)
const source = readdirSync(clientDir).filter(f => f.endsWith('.js')).sort().map(f => readFileSync(new URL(f, clientDir), 'utf8')).join('')
let factory
vm.runInNewContext(source.replace('exports.apply = apply', 'exports.probe = { parseConfig, resolveClientPrice, normalizeClientPrice, tierFor }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: module => { factory = module.factory } }, localStorage: { getItem: () => null } },
  navigator: { language: 'en' },
})
const ui = factory(() => ({})).probe
const items = table => Object.entries(table).flatMap(([p, models]) => models.map(id => [p, id]))
assert.equal(items(ids.pi111).length, 142)
assert.equal(items(ids.piLive).length, 22)
assert.equal(items(ids.providerFeeds).length, 451)
for (const [p, id] of items(ids.providerFeeds)) {
  assert.ok(Object.hasOwn(tables[p].models, id), p + '/' + id)
}

const when = Date.parse('2026-12-23T02:00:00Z')
const peak = { enabled: true, effectiveAtMs: 0, holidays: [], windows: [{ start: 1, end: 4 }, { start: 6, end: 10 }] }
const keys = ['cacheMiss', 'cacheHit', 'cacheWrite', 'output']
const wire = stateSchema.shape.config.parse(sanitizeConfig(defaultConfig()))
const quote = (provider, model, currency = 'USD') => providerPriceEntryFor(provider, model, { ...wire.prices, currency })
for (const currency of ['USD', 'CNY']) {
  const cfg = { ...wire, prices: { ...wire.prices, currency } }
  const parsed = ui.parseConfig(JSON.parse(JSON.stringify(cfg)), 'config')
  for (const mode of ['auto', 'exact']) {
    for (const [provider, id] of [...items(ids.pi111), ...items(ids.piLive), ...items(ids.providerFeeds)]) {
      const label = [provider, id, mode, currency].join(' ')
      const back = providerPriceEntryFor(provider, id, cfg.prices, { mode })
      const front = ui.resolveClientPrice(provider, id, { ...parsed, priceMatch: mode })
      assert.equal(front.priced, back.priced, label)
      if (!back.priced) {
        assert.ok(back.entry?.unpriced && back.entry.notes && front.entry?.unpriced, label)
        continue
      }
      assert.equal(front.currency, back.currency, label)
      for (const at of [when, when + 10 * 3600000]) {
        const a = tierFor(back.entry, at, peak)
        const b = ui.tierFor(ui.normalizeClientPrice(front.entry), at, peak)
        assert.deepEqual(keys.map(k => b[k]), keys.map(k => a[k]), label)
      }
    }
  }
}

// Gateways that acquired a partial catalog still use the vendor quote for older models.
const oldRoutes = [['azure', 'gpt-4.1', 2, 8], ['vercel-ai-gateway', 'openai/gpt-5.4', 2.5, 15],
  ['cloudflare-ai-gateway', 'claude-opus-4-8', 5, 25]]
for (const [provider, id, input, output] of oldRoutes) {
  const old = structuredClone(wire)
  delete old.prices.providers[provider]
  for (const cfg of [old, wire]) {
    const back = providerPriceEntryFor(provider, id, cfg.prices)
    const front = ui.resolveClientPrice(provider, id, cfg)
    for (const result of [back, front]) {
      assert.ok(result.priced, provider + '/' + id)
      assert.deepEqual([result.entry.cacheMiss ?? result.entry.input, result.entry.output], [input, output])
    }
  }
}

const buckets = { input: 100000, cacheRead: 200000, cacheWrite: 300000, output: 400000 }
for (const [channel, model] of [['moonshot', 'kimi-k3.2-flash'], ['moonshot', 'Kimi K3.2Flash'],
  ['moonshotai', 'moonshotai/kimi-k3.2-flash'], ['kimi-code', 'k3.2-flash'], ['kimi-coding', 'k3.2-flash']]) {
  for (const [currency, amounts, cost] of [['USD', [.3, .006, .3, 1.2], .6012], ['CNY', [2, .04, 2, 8], 4.008]]) {
    const result = quote(channel, model, currency)
    assert.equal(result.currency, currency)
    assert.deepEqual(keys.map(k => result.entry[k]), amounts)
    assert.ok(Math.abs(costOf(buckets, result.entry, when) - cost) < 1e-10)
  }
}
assert.equal(quote('opencode-go', 'kimi-k3.2-flash', 'CNY').currency, 'USD')
assert.equal(quote('opendesign', 'kimi-k3.2-flash').entry.cacheWrite, undefined)
assert.equal(quote('opencode-zen', 'kimi-k3.2-flash').priced, false)
assert.equal(quote('moonshot', 'kimi-k3.2-flash-highspeed').priced, false)
assert.equal(quote('nvidia', 'qwen/qwen4-35b-a3b').entry.cacheMiss, 0)
assert.notEqual(quote('other', 'qwen/qwen4-35b-a3b').entry?.cacheMiss, 0)
assert.equal(quote('alibaba', 'minimax/minimax-m4').currency, 'CNY')
assert.equal(quote('trae', 'deepseek-v4-pro-0813').entry.cacheHit, .022)
assert.equal(quote('alibaba', 'deepseek-v4-pro-0813').entry.cacheHit, .066)
assert.equal(quote('deepseek', 'deepseek-v4.1-flash-1214').entry.cacheMiss, .15)
assert.equal(quote('ark', 'deepseek-v4-1-flash-economy-261214').entry.cacheMiss, .8)
assert.equal(quote('radius', 'mistral-5-flash').entry.cacheMiss, .105)
assert.equal(quote('mistral', 'mistral-5-flash').entry.cacheMiss, .21)
const fast = 'deepseek-v4.1-flash-fast'
assert.equal(quote('opencode', fast).entry.cacheMiss, .6)
assert.equal(quote('opencode-go', fast).entry.cacheMiss, .3)
const detached = structuredClone(wire)
delete detached.prices.providers.opencode.models[fast]
assert.equal(providerPriceEntryFor('opencode', fast, detached.prices).priced, false)
assert.equal(ui.resolveClientPrice('opencode', fast, detached).priced, false)
const holiday = { ...peak, holidays: ['2026-12-23'] }
for (const id of ['fish-audio/s3-pro', 'fish-audio/transcribe-2-pro']) {
  assert.equal(quote('vercel-ai-gateway', id).entry.cacheMiss, 0)
  assert.equal(quote('other', id).priced, false)
}
const historical = pricingSnapshot(wire)
delete historical.prices.channelAliases
const frozen = pricingSnapshot(historical, true)
assert.equal(frozen.prices.channelAliases, false)
assert.equal(pricingSnapshot(wire).prices.channelAliases, true)
assert.equal(providerPriceEntryFor('baseten', 'moonshotai/Kimi-K3', frozen.prices).priced, false)
assert.equal(providerPriceEntryFor('moonshotai', 'moonshotai/kimi-k3.2-flash', frozen.prices).priced, false)
const oldStyle = pricingSnapshot(wire, true)
assert.equal(providerPriceEntryFor('volcengine', 'deepseek-v4.1-flash', oldStyle.prices).entry.cacheMiss, .15)
for (const [p, price] of [['alibaba', 1], ['tencent-tokenhub', 2]]) {
  const selected = quote(p, 'deepseek-v4.1-flash-1214', 'CNY')
  assert.equal(tierFor(selected.entry, when, peak).cacheMiss, 2)
  assert.equal(tierFor(selected.entry, when, holiday).cacheMiss, price)
}
const regional = normalizePrice({ ...tables.minimax.models['DeepSeek-Flash'], separateMultipliers: true, multipliers: { 'cny.peak.output': .5 } })
const edited = { ...wire.prices, currency: 'CNY', providers: { minimax: { models: { flash: regional } } } }
const billed = providerPriceEntryFor('minimax', 'flash', edited)
assert.equal(tierFor(billed.entry, when, peak).output, 4)
assert.equal(tierFor(billed.entry, when + 10 * 3600000, peak).output, 4)
assert.equal(normalizePrice({ input: 1, output: 2, cny: { cacheMiss: 1, cacheHit: .1, output: 3, peak: { output: -1 } } }), null)
assert.equal(tierFor(quote('openrouter', 'qwen/qwen4-35b-a3b').entry, Date.parse('2026-12-07')).cacheMiss, .06)
assert.equal(tierFor(quote('openrouter', 'qwen/qwen4-35b-a3b').entry, when).cacheMiss, .02)

// A song or image is never a zero-cost text completion, even on automatic refresh.
const sync = parseOpenRouterModels({ data: ['google/lyria-4', 'google/gemini-nano-banana-3', 'particle-ai/particle-1:free']
  .map(id => ({ id, pricing: { prompt: '0', completion: '0' } })) })
assert.deepEqual(Object.keys(sync.models), ['particle-ai/particle-1:free'])

const migration = 'provider-catalog-2026-12-23'
const dir = mkdtempSync(join(tmpdir(), 'cm-dec23-'))
try {
  const path = join(dir, 'ledger.json')
  const initial = Ledger.load(path)
  const applied = initial.migrations.filter(id => id !== migration)
  initial.close()
  const overrides = { 'kimi-k3.1-pro': { input: 77, output: 88, notes: 'manual' } }
  const sol = 'gpt-5.6-sol', qwen = 'qwen/qwen4-35b-a3b', removed = 'google/lyria-4'
  const previous = sanitizeConfig({ prices: { providers: {
    moonshot: { models: overrides },
    opendesign: { models: { [sol]: structuredClone(previousTables.opendesign.models[sol]) } },
    openrouter: { models: { [qwen]: structuredClone(previousTables.openrouter.models[qwen]) } },
  } } })
  const old = new Ledger(previous, {}, path, applied)
  old.providerPriceHashes = { ['opendesign:' + sol]: providerPriceFingerprint(previous.prices.providers.opendesign.models[sol]) }
  old.openrouterPriceHashes = { [qwen]: providerPriceFingerprint(previous.prices.providers.openrouter.models[qwen]), [removed]: providerPriceFingerprint({ input: 0, output: 0 }) }
  const at = Date.now() - 60000
  old.account({ input: 10000 }, 'kimi-k3.2-flash', 'recorded', at, 'moonshot')
  old.flush()
  old.close()
  const updated = Ledger.load(path)
  assert.ok(updated.migrations.includes(migration))
  const mounted = updated.config.prices.providers.moonshot.models
  assert.equal(mounted['kimi-k3.2-flash'].input, .3)
  assert.equal(mounted['kimi-k3.1-pro'].input, 77)
  assert.equal(mounted['kimi-k3'], undefined)
  assert.equal(resolveAccountBilling(updated, 'moonshot', 'kimi-k3.2-flash', '', { input: 10000 }, at, 'recorded').resolved.priced, false)
  assert.equal(resolveAccountBilling(updated, 'moonshot', 'kimi-k3.2-flash', '', { input: 10000 }, Date.now(), 'recorded').resolved.priced, true)
  assert.equal(updated.config.prices.providers.openrouter.models[removed], undefined, 'previously synced and removed')
  assert.equal(lockedOpenRouterIds(updated).includes(qwen), false, 'migration must not lock managed prices')
  delete mounted['kimi-k3.2-flash']
  updated.scheduleWrite()
  updated.flush()
  updated.close()
  const reopened = Ledger.load(path)
  assert.equal(reopened.config.prices.providers.moonshot.models['kimi-k3.2-flash'], undefined)
  let rate = 6
  const od = createOpenDesignPriceRefresh(reopened, { fetchImpl: async () => Response.json({
    data: [{ model: sol, pricing: { currency: 'USD', unit: '1m_tokens', input: rate, output: 30 } }],
  }) })
  const or = createOpenRouterPriceRefresh(reopened, { fetchImpl: async () => Response.json({
    data: [{ id: qwen, pricing: { prompt: String(rate / 1e6), completion: '0.00001' } }],
  }) })
  try {
    for (rate of [6, 7]) {
      await od.refresh()
      await or.refresh()
      for (const [channel, name, before] of [['opendesign', sol, 4], ['openrouter', qwen, .06]]) {
        const item = reopened.config.prices.providers[channel].models[name]
        assert.equal(item.cacheMiss, rate, 'managed quote still refreshes')
        assert.equal(tierFor(normalizePrice(item), Date.parse('2026-12-07')).cacheMiss, before, 'historical rate survives refresh')
      }
    }
  } finally { od.dispose(); or.dispose(); reopened.close() }
} finally { rmSync(dir, { recursive: true, force: true }) }
const manual = { prices: { providers: { moonshot: { models: { 'Kimi K3.2Flash': { input: 9, output: 12 } } } } } }
upgradeDecember23ProviderPrices(manual)
assert.equal(manual.prices.providers.moonshot.models['kimi-k3.2-flash'], undefined)
assert.equal(manual.prices.providers.moonshot.models['Kimi K3.2Flash'].input, 9)
assert.ok(Object.values(DECEMBER_23_PROVIDER_PRICES).every(t => Object.keys(t.models).length > 0))
console.log('[ok] December provider feeds, Pi additions, Kimi K3.2 Flash, regional tiers, channel scope, ledger upgrade and history')
