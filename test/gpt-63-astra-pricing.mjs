import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PROVIDER_PRICE_TABLE, buildPriceCatalog, costOf, providerPriceEntryFor, tierFor, upgradeOpenAIGpt63Prices } from '../lib/pricing.js'
import { OPENAI_GPT_6_3_PRICES } from '../lib/provider-prices.js'
import { defaultConfig, sanitizeConfig, Ledger, resolveAccountBilling } from '../lib/store.js'
import { billingClassOf, enabledPlanSetOf } from '../lib/plan-billing.js'

const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label}: ${actual} != ${expected}`)
const now = Date.parse('2026-12-16T04:00:00Z')
const raw = OPENAI_GPT_6_3_PRICES['gpt-6.3-astra']
const longRange = { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, cacheWrite: 20, output: 60 }

assert.deepEqual(Object.keys(OPENAI_GPT_6_3_PRICES), ['gpt-6.3-astra'])
assert.deepEqual(DEFAULT_PROVIDER_PRICE_TABLE.openai.models['gpt-6.3-astra'], raw)
assert.equal(raw.billingMode, 'flat')
assert.equal(raw.sourceUrl, 'https://developers.openai.com/api/docs/models/gpt-6.3-astra')
assert.equal(raw.checkedAt, '2026-12-16')
assert.match(raw.notes, /30-minute cache writes/)
assert.match(raw.notes, /https:\/\/developers\.openai\.com\/api\/docs\/pricing/)
assert.deepEqual(raw.longContext, longRange)

const config = defaultConfig()
const resolved = providerPriceEntryFor('openai', 'gpt-6.3-astra', config.prices)
assert.equal(resolved.priced, true)
assert.equal(resolved.billingMode, 'flat')
assert.equal(resolved.entry.checkedAt, '2026-12-16')
assert.deepEqual([resolved.entry.cacheMiss, resolved.entry.cacheHit, resolved.entry.cacheWrite, resolved.entry.output], [8, 0.4, 10, 40])
assert.deepEqual(resolved.entry.longContext, longRange)
const entry = resolved.entry

// Short-context four-bucket prices; every request stays at or below 272K input tokens.
near(costOf({ input: 100000 }, entry, now), 0.8, 'short input')
near(costOf({ cacheRead: 100000 }, entry, now), 0.04, 'short cached input')
near(costOf({ cacheWrite: 100000 }, entry, now), 1, 'short cache write')
near(costOf({ output: 100000 }, entry, now), 4, 'short output')
near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72000, output: 1000 }, entry, now), 1.6, 'short boundary is inclusive')

// Crossing 272K input tokens switches the entire request to long-context prices.
near(costOf({ input: 272001 }, entry, now), 16 * 0.272001, 'long input')
near(costOf({ cacheRead: 272001 }, entry, now), 0.8 * 0.272001, 'long cached input')
near(costOf({ cacheWrite: 272001 }, entry, now), 20 * 0.272001, 'long cache write')
near(costOf({ input: 272001, output: 1000000 }, entry, now), 16 * 0.272001 + 60, 'long output')
near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72001, output: 1000 }, entry, now), 3.18002, 'long four-bucket total')
near(costOf({ input: 272000, output: 1000000 }, entry, now), 8 * 0.272 + 40, 'output does not push the input threshold')
assert.equal(tierFor(entry, now, { enabled: false }).cacheWrite, 10)
assert.equal(tierFor(entry, now, { enabled: false }).longContext.cacheWrite, 20)
const catalog = buildPriceCatalog()
assert.equal(catalog.openai['GPT-6.3']['gpt-6.3-astra'].checkedAt, '2026-12-16')
assert.equal(catalog.openai['GPT-6.3']['gpt-6.3-astra'].sourceUrl, raw.sourceUrl)

// A fresh default config has no model override; openai-codex must hit the OpenAI entry automatically.
for (const provider of ['openai-codex', 'codex', 'openai']) {
  const quote = providerPriceEntryFor(provider, 'gpt-6.3-astra', defaultConfig().prices)
  assert.equal(quote.priced, true, provider)
  assert.equal(quote.billingMode, 'flat', provider)
  assert.deepEqual([quote.entry.cacheMiss, quote.entry.cacheHit, quote.entry.cacheWrite, quote.entry.output], [8, 0.4, 10, 40], provider)
  near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72000, output: 1000 }, quote.entry, now), 1.6, `${provider} short cost`)
  near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72001, output: 1000 }, quote.entry, now), 3.18002, `${provider} long cost`)
}

// The helper mounts only missing entries.
const missing = { prices: { providers: { openai: { models: {} } } } }
upgradeOpenAIGpt63Prices(missing)
assert.deepEqual(missing.prices.providers.openai.models['gpt-6.3-astra'], raw)
missing.prices.providers.openai.models['gpt-6.3-astra'].input = 123
upgradeOpenAIGpt63Prices(missing)
assert.equal(missing.prices.providers.openai.models['gpt-6.3-astra'].input, 123, 'existing row is not replaced')
for (const stored of [
  { unpriced: true, notes: 'disabled' },
  { input: 5, cachedInput: 1, cacheWrite: 6, output: 20, billingMode: 'flat', notes: 'manual' },
]) {
  const preserved = { prices: { providers: { openai: { models: { 'gpt-6.3-astra': structuredClone(stored) } } } } }
  upgradeOpenAIGpt63Prices(preserved)
  assert.deepEqual(preserved.prices.providers.openai.models['gpt-6.3-astra'], stored)
}
for (const invalid of [null, { prices: 1 }, { prices: { providers: [] } }]) assert.doesNotThrow(() => upgradeOpenAIGpt63Prices(invalid))

const migration = 'openai-gpt-6.3-prices-2026-12-16'
const dir = mkdtempSync(join(tmpdir(), 'cm-gpt-63-'))
try {
  const seedPath = join(dir, 'seed.json')
  const seed = new Ledger(defaultConfig(), {}, seedPath)
  seed.scheduleWrite()
  seed.flush()
  seed.close()
  const seeded = Ledger.load(seedPath)
  const previousMigrations = seeded.migrations.filter(id => id !== migration)
  seeded.close()

  // A real ledger reload applies the one-time migration once and mounts the missing entry.
  const manual = { input: 9, output: 90, notes: 'manual no-discount price' }
  const oldConfig = sanitizeConfig({ prices: { providers: { openai: { models: { 'gpt-6.1-sol': manual } } } } })
  const mountPath = join(dir, 'mount.json')
  const old = new Ledger(oldConfig, {}, mountPath, previousMigrations)
  old.scheduleWrite()
  old.flush()
  old.close()
  const upgraded = Ledger.load(mountPath)
  assert.ok(upgraded.migrations.includes(migration))
  const mounted = upgraded.config.prices.providers.openai.models
  assert.deepEqual(mounted['gpt-6.3-astra'], raw)
  assert.deepEqual(mounted['gpt-6.1-sol'], manual)
  assert.equal(mounted['gpt-6.2-sol'], undefined, 'migration does not restore other removed entries')
  assert.equal(resolveAccountBilling(upgraded, 'openai-codex', 'gpt-6.3-astra', '', { input: 1000 }, Date.now(), 'gpt-6.3-history').resolved.priced, true)
  upgraded.close()

  // Existing manual rows survive a real reload and continue to price from their own rates.
  const custom = { input: 7, cachedInput: 0.7, cacheWrite: 9, output: 33, billingMode: 'flat', notes: 'manual GPT-6.3 override' }
  const preservePath = join(dir, 'preserve.json')
  const customized = sanitizeConfig({ prices: { providers: { openai: { models: { 'gpt-6.3-astra': custom } } } } })
  const keep = new Ledger(customized, {}, preservePath, previousMigrations)
  keep.scheduleWrite()
  keep.flush()
  keep.close()
  const preserved = Ledger.load(preservePath)
  assert.ok(preserved.migrations.includes(migration))
  assert.deepEqual(preserved.config.prices.providers.openai.models['gpt-6.3-astra'], custom)
  assert.equal(resolveAccountBilling(preserved, 'openai-codex', 'gpt-6.3-astra', '', { input: 1000 }, Date.now(), 'gpt-6.3-history').resolved.entry.cacheMiss, 7)
  preserved.close()
} finally { rmSync(dir, { recursive: true, force: true }) }

// Real Plan usage: 90292 input, 1876979 cacheRead, 11704 output across 36 short-context calls.
// Each individual call stays below 272K input tokens, so no request enters the long-context tier.
const planConfig = sanitizeConfig({ ...defaultConfig(), codexQuotaEnabled: true })
assert.equal(billingClassOf('openai-codex', 'gpt-6.3-astra', planConfig.planBilling, enabledPlanSetOf(planConfig), planConfig.prices), 'plan')
const ledger = new Ledger(planConfig, {}, '')
ledger.scheduleWrite = () => {}
const totals = { input: 90292, cacheRead: 1876979, output: 11704 }
const split = total => { const base = Math.floor(total / 36), remainder = total % 36; return Array.from({ length: 36 }, (_, index) => base + (index < remainder ? 1 : 0)) }
const parts = Object.fromEntries(Object.entries(totals).map(([key, total]) => [key, split(total)]))
for (let index = 0; index < 36; index++) {
  const tokens = { input: parts.input[index], cacheRead: parts.cacheRead[index], output: parts.output[index] }
  assert.ok(tokens.input + tokens.cacheRead <= 272000, `call ${index} stays in the short-context tier`)
  ledger.account(tokens, 'gpt-6.3-astra', 'gpt-6.3-plan', now + index, 'openai-codex')
}
const day = Object.values(ledger.days)[0]
assert.equal(day.calls, 36)
assert.equal(day.input, totals.input)
assert.equal(day.cacheRead, totals.cacheRead)
assert.equal(day.output, totals.output)
assert.equal(day.apiCost, 0, 'Plan calls are not API spend')
near(day.cost, 1.9412876, 'Plan equivalent for the real 36-call totals')
console.log('[ok] GPT-6.3 Astra: short/long four-bucket prices, openai-codex auto-match, one-time migration, and 36-call Plan equivalent $1.9412876')
