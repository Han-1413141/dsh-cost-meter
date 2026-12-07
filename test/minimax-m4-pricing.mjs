import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PROVIDER_PRICE_TABLE, providerPriceEntryFor, costOf, buildPriceCatalog } from '../lib/pricing.js'

const at = Date.parse('2026-12-07T07:00:00Z')
const tokens = { input: 1_000_000, cacheRead: 2_000_000, output: 3_000_000 }
for (const [currency, rates, expected] of [['USD', [.8, .05, 3.1], 10.2], ['CNY', [5, .3, 20], 65.6]]) {
  const prices = { currency, providers: structuredClone(DEFAULT_PROVIDER_PRICE_TABLE) }
  for (const [provider, model] of [['minimax', 'MiniMax-M4'], ['minimax', 'minimax-m4'], ['minmax', 'MiniMax-M4'], ['Trae', 'MiniMax-M4']]) {
    const result = providerPriceEntryFor(provider, model, prices)
    assert.equal(result.priced, true, `${provider}:${model} must have an official reference quote`)
    assert.equal(result.currency, currency)
    assert.deepEqual([result.entry.cacheMiss, result.entry.cacheHit, result.entry.output], rates)
    assert.ok(Math.abs(costOf(tokens, result.entry, at, { enabled: false }) - expected) < 1e-9)
  }
  assert.ok(Object.values(buildPriceCatalog(currency).minimax).some(models => models['minimax-m4']))
  assert.equal(providerPriceEntryFor('minimax', 'MiniMax-M4-unknown', prices).priced, false)
  assert.equal(providerPriceEntryFor('opencode-zen', 'MiniMax-M4', prices).priced, false, 'channel-specific quotes remain isolated')
}
const raw = DEFAULT_PROVIDER_PRICE_TABLE.minimax.models['minimax-m4']
assert.equal(raw.checkedAt, '2026-12-07')
assert.equal(raw.sourceUrl, 'https://platform.minimax.io/docs/pricing/overview')
assert.equal(Object.hasOwn(raw, 'cacheWrite'), false, 'no separately published cache write price')
assert.deepEqual(JSON.parse(readFileSync(new URL('../docs/provider-pricing.json', import.meta.url))).providers, DEFAULT_PROVIDER_PRICE_TABLE)

// Load storage only after testing the missing-price failure, so baseline red is unambiguous.
const { Ledger, sanitizeConfig } = await import('../lib/store.js')
const dir = mkdtempSync(join(tmpdir(), 'cm-minimax-m4-'))
try {
  const path = join(dir, 'ledger.json')
  const cfg = sanitizeConfig({})
  delete cfg.prices.providers.minimax.models['minimax-m4']
  const ledger = new Ledger(cfg, {}, path, ['provider-catalog-2026-10-03', 'provider-catalog-2026-10-15', 'provider-catalog-2026-10-28', 'provider-catalog-2026-11-05', 'stepfun-catalog-2026-10-16', 'openai-gpt-6.2-prices-2026-11-25', 'provider-catalog-2026-11-25'])
  ledger.scheduleWrite(); ledger.flush(); ledger.close()
  const first = Ledger.load(path)
  assert.equal(first.config.prices.providers.minimax.models['minimax-m4'].input, .8, 'existing installations receive the new quote')
  delete first.config.prices.providers.minimax.models['minimax-m4']
  first.scheduleWrite(); first.flush(); first.close()
  const second = Ledger.load(path)
  assert.equal(second.config.prices.providers.minimax.models['minimax-m4'], undefined, 'intentional removal is not undone on next load')
  second.close()
  const { upgradeMiniMaxM4Prices } = await import('../lib/pricing.js')
  for (const entry of [{ input: 9, output: 90, notes: 'manual' }, { unpriced: true }]) {
    for (const id of ['minimax-m4', 'MiniMax-M4']) {
      const custom = { prices: { providers: { minimax: { models: { [id]: structuredClone(entry) } } } } }
      const before = providerPriceEntryFor('minimax', 'minimax-m4', custom.prices)
      upgradeMiniMaxM4Prices(custom)
      assert.deepEqual(Object.keys(custom.prices.providers.minimax.models), [id], 'do not shadow existing aliases')
      assert.deepEqual(custom.prices.providers.minimax.models[id], entry)
      assert.deepEqual(providerPriceEntryFor('minimax', 'minimax-m4', custom.prices), before)
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('[ok] MiniMax M4: USD/CNY quotes, Trae fallback, arithmetic, catalog, persisted upgrade and user overrides')
