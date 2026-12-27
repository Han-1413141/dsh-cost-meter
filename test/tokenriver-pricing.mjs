import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PEAK_HOLIDAYS, costOf, peakPhaseAt, providerPriceEntryFor, tierFor, upgradePeakHolidays2027, upgradeProviderPriceDefaults } from '../lib/pricing.js'
import { applyConfigPatch, defaultConfig, Ledger, resolveAccountBilling } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { pricingSnapshot } from '../lib/billing-history.js'

const model = 'deepseek-v4.1-flash-1214'
const cfg = stateSchema.shape.config.parse(defaultConfig())
const source = readFileSync(new URL('../src/client/02-validators-helpers-sidebar.js', import.meta.url), 'utf8')
const client = new Function(source.slice(source.indexOf('function priceEntryFor(modelId, table)'), source.indexOf('function makeStore(initial,'))
  + '\nreturn { normalizeClientPrice, tierFor, resolveClientPrice }')()
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, actual + ' != ' + expected)
const peak = { enabled: true, effectiveAtMs: Date.parse(cfg.peakEffectiveAt), windows: cfg.peakWindows, holidays: cfg.peakHolidays }
const weekday = Date.parse('2026-12-28T00:00:00+08:00')
const atHour = hour => weekday + hour * 3600000
const times = [
  [atHour(9) - 1, 1], [atHour(9), 2], [atHour(12) - 1, 2], [atHour(12), 1],
  [atHour(14), 2], [atHour(18) - 1, 2], [atHour(18), 1],
  [Date.parse('2026-12-27T09:00:00+08:00'), 1], [Date.parse('2027-01-01T09:00:00+08:00'), 1],
  [Date.parse('2027-02-12T15:00:00+08:00'), 1], [Date.parse('2027-02-14T15:00:00+08:00'), 1],
]
assert.equal(peakPhaseAt(Date.parse('2027-02-05T03:00Z'), peak.windows).nextAtMs, Date.parse('2027-02-15T01:00Z'))
const retail = cfg.prices.providers.tokenriver.models[model]
assert.equal(retail.multiplier, .35)
const patch = applyConfigPatch(cfg, { prices: { providers: { tokenriver: { models: { [model]: { ...retail, multiplier: .32 } } } } } })
assert.deepEqual(patch.errors, [])
for (const [config, rates] of [[cfg, [.35, .007, 1.4]], [patch.config, [.32, .0064, 1.28]]]) {
  for (const mode of ['auto', 'exact']) for (const provider of ['tokenriver', 'llm-TokenRiver', 'api.tokenriver.cn']) {
    const back = providerPriceEntryFor(provider, model, config.prices, { mode })
    const front = client.resolveClientPrice(provider, model, { ...config, priceMatch: mode })
    for (const result of [front, back]) {
      assert.equal(result.currency, 'CNY')
      assert.equal(result.billingMode, 'deepseek-peak')
    }
    for (const [at, factor] of times) {
      const a = tierFor(back.entry, at, peak), b = client.tierFor(client.normalizeClientPrice(front.entry), at, peak)
      for (const tier of [a, b]) {
        near(tier.cacheMiss, rates[0] * factor)
        near(tier.cacheHit, rates[1] * factor)
        near(tier.output, rates[2] * factor)
      }
      near(costOf({ input: 1e6, cacheRead: 1e6, output: 1e6 }, back.entry, at, peak), (rates[0] + rates[1] + rates[2]) * factor)
    }
    near(tierFor(back.entry, atHour(9), { ...peak, enabled: false }).output, rates[2])
  }
}

const quote = (provider, id, prices = cfg.prices) => providerPriceEntryFor(provider, id, prices)
for (const provider of ['deepseek', 'api.tokenriver.cn.example', 'other', 'opendesign']) {
  assert.notEqual(quote(provider, model).entry?.multiplier, .35, provider)
}
assert.notEqual(quote('tokenriver', model + ':batch').entry?.multiplier, .35)
const onlyRiver = { providers: { tokenriver: cfg.prices.providers.tokenriver } }
assert.equal(quote('other', model, onlyRiver).priced, false)
assert.equal(client.resolveClientPrice('other', model, { ...cfg, prices: onlyRiver }).priced, false)
const own = { cacheMiss: 9, cacheHit: 1, output: 10, currency: 'CNY' }
const key = 'tokenriver:' + model
assert.equal(providerPriceEntryFor('tokenriver', model, { ...cfg.prices, custom: { [key]: own } },
  { overrides: { [key]: '__custom__' } }).entry.cacheMiss, 9)
const routed = providerPriceEntryFor('my-gateway', 'alias', cfg.prices, { overrides: { 'my-gateway:alias': key } })
near(tierFor(routed.entry, atHour(9), peak).output, 2.8)
const disabled = quote('tokenriver', model, { providers: { tokenriver: { ...onlyRiver.providers.tokenriver, peakWindows: [] } } })
near(tierFor(disabled.entry, atHour(9), peak).output, 1.4)
for (const alias of ['ark', 'ollama-cloud']) {
  const config = { ...cfg, priceOverrides: { [alias + ':alias']: key } }
  const chosen = providerPriceEntryFor(alias, 'alias', config.prices, { overrides: config.priceOverrides })
  const front = client.resolveClientPrice(alias, 'alias', config)
  const holiday = Date.parse('2027-01-01T09:00:00+08:00')
  for (const selected of [chosen, front]) {
    near(tierFor(selected.entry, holiday, peak).cacheMiss, .35)
    near(tierFor(selected.entry, atHour(9), peak).cacheMiss, .70)
  }
}

// A previous release understood other host aliases but not this one.
const frozen = pricingSnapshot(cfg)
delete frozen.prices.tokenRiverAlias
frozen.prices.providers.tokenriver.models = { 'gpt-4o': own, [model]: { ...own, providerOnly: true } }
const historic = pricingSnapshot(frozen, true)
assert.equal(historic.prices.channelAliases, true)
assert.equal(historic.prices.tokenRiverAlias, false)
for (const saved of [frozen, historic]) for (const mode of ['auto', 'exact']) for (const id of [model, 'gpt-4o']) {
  const host = 'api.tokenriver.cn'
  const previous = providerPriceEntryFor(host, id, saved.prices, { mode })
  const front = client.resolveClientPrice(host, id, { ...saved, priceMatch: mode })
  for (const result of [previous, front]) assert.notEqual(result.entry?.cacheMiss, 9)
}
assert.equal(quote('api.tokenriver.cn', 'gpt-4o', { ...historic.prices, tokenRiverAlias: true }).priced, false)
assert.equal(pricingSnapshot(frozen).prices.tokenRiverAlias, false, 'handwritten quote has no host alias')
assert.equal(quote('api.tokenriver.cn', model, pricingSnapshot(pricingSnapshot(cfg), true).prices).entry.multiplier, .35)
const customAlias = { prices: { providers: { tokenriver: { models: { 'deepseek-v4.1-flash': own } } } } }
upgradeProviderPriceDefaults(customAlias, {}, onlyRiver.providers)
assert.equal(quote('tokenriver', model, customAlias.prices).entry.cacheMiss, 9)

// Upgrade a previously saved ledger. Old calls keep their original quote, and
// the one-time migration must neither replace edits nor remount a removed row.
const dir = mkdtempSync(join(tmpdir(), 'cm-tokenriver-'))
try {
  const path = join(dir, 'ledger.json')
  const initial = Ledger.load(path)
  const migrated = initial.migrations.filter(id => !['peak-holidays-2027', 'tokenriver-2026-12-27'].includes(id))
  initial.close()
  const previous = defaultConfig()
  delete previous.prices.providers.tokenriver
  previous.peakHolidays = DEFAULT_PEAK_HOLIDAYS.filter(date => date.startsWith('2026-'))
  const old = new Ledger(previous, {}, path, migrated)
  const at = Date.now() - 60000
  const usage = { input: 1e6 }
  old.account(usage, model, 'prior', at, 'tokenriver')
  old.close()
  const legacy = JSON.parse(readFileSync(path, 'utf8'))
  delete legacy.pricingHistory
  const noTimeline = join(dir, 'no-timeline.json')
  writeFileSync(noTimeline, JSON.stringify(legacy))
  const seeded = Ledger.load(noTimeline)
  assert.equal(resolveAccountBilling(seeded, 'tokenriver', model, '', usage, at, 'prior').resolved.entry?.multiplier, undefined)
  assert.equal(resolveAccountBilling(seeded, 'tokenriver', model, '', usage, Date.now(), 'prior').resolved.entry.multiplier, .35)
  seeded.close()
  const updated = Ledger.load(path)
  assert.deepEqual(updated.config.peakHolidays, DEFAULT_PEAK_HOLIDAYS)
  const rateAt = time => resolveAccountBilling(updated, 'tokenriver', model, '', usage, time, 'prior').resolved
  assert.equal(rateAt(at).currency, 'USD')
  assert.equal(rateAt(Date.now()).entry.multiplier, .35)
  assert.equal(updated.sumDays().cost, old.sumDays().cost)
  delete updated.config.prices.providers.tokenriver.models[model]
  updated.scheduleWrite()
  updated.close()
  const reopened = Ledger.load(path)
  assert.equal(reopened.config.prices.providers.tokenriver.models[model], undefined)
  reopened.close()
  const manual = new Ledger({ ...defaultConfig(), peakHolidays: [], prices: {
    ...previous.prices, providers: { tokenriver: { models: { [model]: own } } },
  } }, {}, join(dir, 'manual.json'), migrated)
  manual.scheduleWrite()
  manual.close()
  const preserved = Ledger.load(join(dir, 'manual.json'))
  assert.deepEqual(preserved.config.prices.providers.tokenriver.models[model], own)
  assert.deepEqual(preserved.config.peakHolidays, [])
  preserved.close()
} finally { rmSync(dir, { recursive: true, force: true }) }
const custom = { peakHolidays: ['2027-01-02'] }
upgradePeakHolidays2027(custom)
assert.deepEqual(custom.peakHolidays, ['2027-01-02'])
console.log('[ok] TokenRiver retail and negotiated rates, peak calendar, channel scope, client parity and ledger migration')
