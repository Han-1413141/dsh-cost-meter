import assert from 'node:assert/strict'
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DEFAULT_PROVIDER_PRICE_TABLE, normalizePrice, providerPriceEntryFor, buildPriceCatalog, tierFor, costOf, upgradeProviderPriceDefaults } from '../lib/pricing.js'
import { NOVEMBER_PROVIDER_PRICES } from '../lib/provider-prices-2026-11-25.js'
import { upgradeNovemberProviderPrices, upgradeDecemberProviderPrices, parseOpenRouterModels } from '../lib/pricing.js'
import { VERIFIED_PROVIDER_PRICES, PROVIDER_PRICES_BEFORE_2026_12_07 } from '../lib/provider-prices.js'
import { billingClassOf, enabledPlanSetOf, planProviderIdOf } from '../lib/plan-billing.js'
import { defaultConfig, sanitizeConfig, applyConfigPatch, Ledger, resolveAccountBilling } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const config = defaultConfig()
assert.equal(planProviderIdOf('zen'), 'go', 'legacy host routing kept')
assert.equal(planProviderIdOf('opencode'), 'go', 'legacy host routing kept')
assert.equal(planProviderIdOf('opencode-zen'), null, 'explicit PAYG route')
assert.equal(billingClassOf('opencode-zen', 'gpt-6.1-sol', config.planBilling, new Set(['go']), config.prices), 'api')
assert.equal(billingClassOf('opencode-zen', 'gpt-6.1-sol', { ...config.planBilling, models: { 'opencode-zen:gpt-6.1-sol': 'plan' } }, new Set(), config.prices), 'plan', 'manual override remains authoritative')
assert.equal(billingClassOf('deepseek', 'qwen3.8-flash', config.planBilling, new Set(['go']), config.prices), 'api', 'catalog additions never infer a new subscription')

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`)
const modelsOf = p => VERIFIED_PROVIDER_PRICES[p].models
assert.equal(Object.keys(PROVIDER_PRICES_BEFORE_2026_12_07['opencode-zen'].models).length, 96 + Object.keys(NOVEMBER_PROVIDER_PRICES['opencode-zen'].models).length, 'October Zen routes and November additions')
assert.equal(Object.keys(PROVIDER_PRICES_BEFORE_2026_12_07['opencode-go'].models).length, 41 + Object.keys(NOVEMBER_PROVIDER_PRICES['opencode-go'].models).length, 'October Go routes and November additions')
const shipped = JSON.parse(readFileSync(new URL('../docs/provider-pricing.json', import.meta.url)))
assert.deepEqual(shipped.providers, DEFAULT_PROVIDER_PRICE_TABLE, 'shipped catalog and executable prices agree')
for (const [provider, table] of Object.entries(VERIFIED_PROVIDER_PRICES)) {
  for (const [id, raw] of Object.entries(table.models)) {
    const normalized = normalizePrice(raw)
    assert.ok(normalized, `${provider}:${id} has a valid catalog row`)
    assert.equal(providerPriceEntryFor(provider, id, config.prices, { mode: 'exact' }).priced, raw.unpriced !== true, `${provider}:${id} exact mounted price`)
    assert.match(raw.sourceUrl, /^https:\/\//)
    assert.ok(['2026-10-03', '2026-10-15', '2026-10-16', '2026-10-28', '2026-11-05', '2026-11-25', '2026-12-07', '2026-12-16', '2026-12-23', '2026-12-27'].includes(raw.checkedAt))
    if (raw.unpriced !== true) for (const value of [normalized.cacheHit, normalized.cacheMiss, normalized.output]) assert.ok(Number.isFinite(value) && value >= 0)
  }
}
const catalog = buildPriceCatalog()
assert.ok(Object.values(catalog).flatMap(f => Object.values(f).flatMap(Object.keys)).length >= 206)

// New issue #224 models and official cache-write/full-input context tiers.
const expected = [
  ['openai', 'gpt-6.3-astra', 8, 0.4, 10, 40],
  ['openai', 'gpt-6.2-sol', 2, 0.1, 2.5, 10],
  ['openai', 'gpt-6.2-astra', 8, 0.4, 10, 40],
  ['openai', 'gpt-6-sol', 2, 0.2, 2.5, 10],
  ['openai', 'gpt-6.1-sol', 2, 0.1, 2.5, 10],
  ['openai', 'gpt-6-luna', 0.1, 0.01, 0.125, 0.5],
  ['anthropic', 'claude-fable-5.1', 10, 0.25, 12.5, 50],
  ['anthropic', 'claude-opus-5.5', 4, 0.2, 5, 20],
  ['anthropic', 'claude-sonnet-5.5', 2, 0.1, 2.5, 10],
  ['anthropic', 'claude-haiku-5-5', .1, .01, .125, .5],
]
const now = Date.parse('2026-10-03T02:00:00Z')
for (const [provider, id, input, read, write, output] of expected) {
  const result = providerPriceEntryFor(provider, id, config.prices)
  assert.equal(result.priced, true, `${provider}:${id}`)
  assert.equal(result.billingMode, 'flat')
  assert.deepEqual([result.entry.cacheMiss, result.entry.cacheHit, result.entry.cacheWrite, result.entry.output], [input, read, write, output])
  near(costOf({ input: 1000, cacheRead: 2000, cacheWrite: 3000, output: 4000 }, result.entry, now), (input + 2*read + 3*write + 4*output)/1000)
}
const sol = providerPriceEntryFor('openai', 'gpt-6.1-sol', config.prices).entry
near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72000, output: 1000 }, sol, now), 0.4)
near(costOf({ input: 100000, cacheRead: 100000, cacheWrite: 72001, output: 1000 }, sol, now), 0.795005)
near(costOf({ input: 272000, output: 1000000 }, sol, now), 10.544, 'output does not affect OpenAI input threshold')

for (const [id, shortCost, longCost, family] of [
  ['gpt-6.2-sol', 0.4, 0.795005, 'GPT-6.2'],
  ['gpt-6.2-astra', 1.6, 3.18002, 'GPT-6.2'],
  ['gpt-6.3-astra', 1.6, 3.18002, 'GPT-6.3'],
]) {
  const { entry } = providerPriceEntryFor('openai', id, config.prices)
  const tokens = { input: 100000, cacheRead: 100000, cacheWrite: 72000, output: 1000 }
  near(costOf(tokens, entry, now), shortCost)
  near(costOf({ ...tokens, cacheWrite: 72001 }, entry, now), longCost)
  assert.equal(entry.longContext.aboveInputTokens, 272000)
  assert.equal(catalog.openai[family][id].sourceUrl, `https://developers.openai.com/api/docs/models/${id}`)
}

// Same model, separate direct/Zen/Go routes; hourly cache storage is not cache writes.
const directGemini = providerPriceEntryFor('google', 'gemini-3.8-flash', config.prices)
const zenGemini = providerPriceEntryFor('opencode-zen', 'google/gemini-3.8-flash', config.prices)
assert.equal(tierFor(directGemini.entry, now).cacheMiss, 0.75)
assert.equal(tierFor(directGemini.entry, now).output, 3.75)
assert.equal(directGemini.entry.cacheWrite, undefined, 'Gemini storage USD/M/hour is excluded from per-request token prices')
assert.equal(zenGemini.entry.cacheMiss, 1.5)
assert.equal(zenGemini.entry.output, 7.5)
assert.equal(providerPriceEntryFor('opencode-zen', 'deepseek-v4-pro', config.prices).entry.cacheMiss, 1.74)
const go = providerPriceEntryFor('opencode-go', 'deepseek-v4-pro', { ...config.prices, currency: 'CNY' })
assert.equal(go.billingMode, 'utc-peak')
assert.equal(go.currency, 'USD', 'Go reference prices are USD even when direct prices are CNY')
const peak = { enabled: true, effectiveAtMs: 0, holidays: ['2026-10-01'] }
assert.equal(tierFor(go.entry, Date.parse('2026-10-01T02:00:00Z'), peak).cacheMiss, 1.32, 'UTC Go weekday peak ignores direct Beijing holiday discount')
assert.equal(tierFor(go.entry, Date.parse('2026-10-03T02:00:00Z'), peak).cacheMiss, 0.66)
assert.equal(tierFor(go.entry, Date.parse('2026-10-01T04:00:00Z'), peak).cacheMiss, 0.66)
assert.equal(tierFor(go.entry, Date.parse('2026-10-01T02:00:00Z'), { enabled: false }).cacheMiss, 0.66)
assert.equal(providerPriceEntryFor('opencode-zen', 'mimo-v2.6-flash-free', config.prices).priced, true)
assert.equal(providerPriceEntryFor('custom-route', 'mimo-v2.6-flash-free', config.prices).priced, false, 'Zen free offer does not leak to another route')

// Older user-configured rows stay whole while newly missing defaults are mounted.
const manual = { input: 9, output: 90, notes: 'manual no-discount price' }
const stored = sanitizeConfig({ prices: { providers: { openai: { models: { 'gpt-6.1-sol': manual } } } } })
assert.deepEqual(stored.prices.providers.openai.models['gpt-6.1-sol'], manual)
assert.equal(providerPriceEntryFor('openai', 'gpt-6.1-sol', stored.prices).entry.cacheHit, 9)
assert.equal(providerPriceEntryFor('openai', 'gpt-6.1-sol', stored.prices).entry.longContext, undefined)
assert.equal(stored.prices.providers.openai.models['gpt-6-luna'], undefined, 'sanitize does not remount deliberately absent models')
const legacySol = { input: 2, cachedInput: 0.2, output: 10, billingMode: 'flat', sourceUrl: 'https://opencode.ai/docs/zen', checkedAt: '2026-08-25', notes: '≤272K 档;超过 272K 按 $4/$15 计(缓存读 $0.40、写入 $5);缓存写入 $2.50;目录标注 2026-09-18 前为五折促销价(issue #58)' }
const upgrade = { prices: { providers: { openai: { models: { 'gpt-5.6-sol': legacySol, 'gpt-6.1-sol': manual } } } } }
upgradeProviderPriceDefaults(upgrade)
assert.deepEqual(upgrade.prices.providers.openai.models['gpt-6.1-sol'], manual)
for (const value of [{ prices: 1 }, { prices: { providers: [] } }, null]) assert.doesNotThrow(() => upgradeProviderPriceDefaults(value))
const ttl = { input: 5, cachedInput: 0.5, output: 25, billingMode: 'flat', sourceUrl: 'https://opencode.ai/docs/zen', checkedAt: '2026-08-17', notes: '缓存写入 $6.25', cacheCreation1h: 99 }
const customized = { prices: { providers: { anthropic: { models: { 'claude-opus-4-8': ttl } } } } }
upgradeProviderPriceDefaults(customized)
assert.deepEqual(customized.prices.providers.anthropic.models['claude-opus-4-8'], ttl, 'schema-supported custom TTL fields are not discarded by normalized equality')
const patched = applyConfigPatch(config, { prices: { providers: { 'opencode-go': { models: modelsOf('opencode-go') } } } })
assert.deepEqual(patched.errors, [])
stateSchema.shape.config.parse(patched.config)
const path = mkdtempSync(join(tmpdir(), 'cm-pricing-coverage-'))
try {
  const ledgerPath = join(path, 'ledger.json')
  const ledger = new Ledger(stored, {}, ledgerPath)
  ledger.scheduleWrite(); ledger.flush(); ledger.close()
  const reopened = Ledger.load(ledgerPath)
  assert.deepEqual(reopened.config.prices.providers.openai.models['gpt-6.1-sol'], manual)
  assert.ok(reopened.config.prices.providers.openai.models['gpt-6-luna'], 'one-time upgrade adds new IDs to old ledgers')
  assert.equal(reopened.config.prices.providers.openai.models['gpt-5.6-sol'], undefined, 'old unmounted ID is not restored')
  delete reopened.config.prices.providers.openai.models['gpt-6-luna']
  reopened.config.prices.providers.google.models['gemini-3.8-flash'] = { unpriced: true, notes: 'disabled' }
  reopened.scheduleWrite(); reopened.flush(); reopened.close()
  const twice = Ledger.load(ledgerPath)
  assert.equal(twice.config.prices.providers.openai.models['gpt-6-luna'], undefined, 'unmount survives reload after catalog migration')
  assert.deepEqual(twice.config.prices.providers.google.models['gemini-3.8-flash'], { unpriced: true, notes: 'disabled' })
  twice.close()

  const upgradePath = join(path, 'gpt-6.2-upgrade.json')
  const migration = 'openai-gpt-6.2-prices-2026-11-25'
  const oldConfig = sanitizeConfig({ prices: { providers: { openai: { models: {
    'gpt-6.1-sol': manual,
    'gpt-6.2-astra': { unpriced: true, notes: 'disabled' },
  } } } } })
  const old = new Ledger(oldConfig, {}, upgradePath, twice.migrations.filter(id => id !== migration))
  const before = Date.now() - 60_000
  const usage = { input: 1000 }
  old.account(usage, 'gpt-6.2-sol', 'gpt-6.2-history', before, 'openai')
  old.flush()
  old.close()

  const upgraded = Ledger.load(upgradePath)
  assert.ok(upgraded.migrations.includes(migration))
  const openaiModels = upgraded.config.prices.providers.openai.models
  assert.deepEqual(openaiModels['gpt-6.2-sol'], config.prices.providers.openai.models['gpt-6.2-sol'])
  assert.deepEqual(openaiModels['gpt-6.2-astra'], { unpriced: true, notes: 'disabled' })
  assert.equal(openaiModels['gpt-6-luna'], undefined, 'upgrade does not restore other removed entries')
  assert.equal(Object.values(upgraded.days)[0].apiCost, 0)
  assert.equal(resolveAccountBilling(upgraded, 'openai', 'gpt-6.2-sol', '', usage, before, 'gpt-6.2-history').resolved.priced, false)
  assert.equal(resolveAccountBilling(upgraded, 'openai', 'gpt-6.2-sol', '', usage, Date.now(), 'gpt-6.2-history').resolved.priced, true)
  upgraded.close()
} finally { rmSync(path, { recursive: true, force: true }) }

// Exercise emitted browser codecs and token arithmetic, including the separate UTC calendar.
const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(n => n.endsWith('.js')).sort().map(n => readFileSync(new URL(n, dir), 'utf8')).join('')
let factory
vm.runInNewContext(source.replace('exports.apply = apply', 'exports.coverage = { resolveClientPrice, normalizeClientPrice, tierFor, costOfBuckets, parseConfig }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } }, navigator: { language: 'en' },
})
const client = factory(() => ({})).coverage
for (const [provider, id] of expected) {
  const back = providerPriceEntryFor(provider, id, config.prices)
  const front = client.resolveClientPrice(provider, id, config)
  assert.equal(front.priced, back.priced)
  near(client.costOfBuckets({ input: 1000, cacheRead: 2000, cacheWrite: 3000, output: 4000 }, client.tierFor(client.normalizeClientPrice(front.entry), now, { enabled: false })), costOf({ input: 1000, cacheRead: 2000, cacheWrite: 3000, output: 4000 }, back.entry, now))
}
const parsedConfig = client.parseConfig(JSON.parse(JSON.stringify(config)), 'config')
const frontGo = client.resolveClientPrice('opencode-go', 'deepseek-v4-pro', { ...parsedConfig, prices: { ...parsedConfig.prices, currency: 'CNY' } })
assert.equal(frontGo.currency, 'USD')
assert.equal(frontGo.billingMode, 'utc-peak')
assert.equal(client.tierFor(client.normalizeClientPrice(frontGo.entry), Date.parse('2026-10-01T02:00:00Z'), peak).cacheMiss, 1.32)
console.log('[ok] #224 provider catalogs: complete Zen/Go coverage, verified new API rates, cache/context tiers, scoped prices, UTC Go calendar, codecs and manual-price persistence')

const promoCases = [
  ['google', 'gemini-4-carbon', '2026-11-30T23:59:59Z', 2, 'USD'],
  ['opencode-zen', 'gemini-4-carbon', '2026-12-01T00:00:00Z', 4, 'USD'],
  ['tencent', 'hy4-flash', '2026-11-30T03:59:59Z', .035, 'USD'],
  ['tencent', 'hy4-flash', '2026-11-30T04:00:00Z', .07, 'USD'],
  ['baidu', 'ernie-5.5-flash-preview', '2026-11-25T02:00:00Z', 1, 'CNY'],
  ['baidu', 'ernie-5.5-flash-preview', '2026-12-01T02:00:00Z', 2, 'CNY'],
  ['baidu', 'ernie-5.5-flash-preview', '2026-12-01T15:00:00Z', 1, 'CNY'],
]
for (const [provider, model, time, expected, currency] of promoCases) {
  const back = providerPriceEntryFor(provider, model, config.prices)
  const front = client.resolveClientPrice(provider, model, parsedConfig)
  assert.equal(back.currency, currency)
  assert.equal(front.currency, currency)
  const at = Date.parse(time)
  near(tierFor(back.entry, at, peak).cacheMiss, expected)
  near(client.tierFor(client.normalizeClientPrice(front.entry), at, peak).cacheMiss, expected)
}
for (const [model, at, usd, cny] of [
  ['hy4', '2026-12-31T15:59:59Z', .417, 3], ['hy4', '2026-12-31T16:00:00Z', .834, 6],
  ['hy4-flash', '2026-11-30T03:59:59Z', .035, .25], ['hy4-flash', '2026-11-30T04:00:00Z', .07, .5],
]) {
  for (const [currency, expected] of [['USD', usd], ['CNY', cny]]) {
    const prices = { ...config.prices, currency }
    const back = providerPriceEntryFor('tencent', model, prices)
    const front = client.resolveClientPrice('tencent', model, { ...parsedConfig, prices })
    near(tierFor(back.entry, Date.parse(at), peak).cacheMiss, expected)
    near(client.tierFor(client.normalizeClientPrice(front.entry), Date.parse(at), peak).cacheMiss, expected)
  }
}
// December catalog: preserve the route, denomination, tier and effective date in both runtimes.
const dec7 = Date.parse('2026-12-07T12:00:00Z')
for (const [provider, model, currency, expected] of [
  ['minmax', 'MiniMax-M4', 'CNY', [5, .3, 20]], ['trae', 'MiniMax-M4', 'USD', [.8, .05, 3.1]],
  ['opencode-go', 'minimax-m4', 'USD', [.8, .05, 3.1]], ['stepfun', 'step-5', 'CNY', [7, .7, 20]],
  ['z-ai', 'glm-5.4', 'USD', [1.4, .26, 4.4]], ['alibaba', 'glm-5.4', 'USD', [1.4, .28, 4.4]],
  ['mistral', 'zai-glm-5-4', 'USD', [1.4, .18, 4.4]], ['trae', 'glm-5.4', 'USD', [1.4, .26, 4.4]],
  ['alibaba', 'qwen4-35b-a3b', 'CNY', [.4, .02, 2.4]], ['volcengine', 'glm-5-4-261123', 'CNY', [8, 2, 28]],
  ['amazon-bedrock', 'global.amazon.ergo-1.0', 'USD', [1, .03, 3]], ['amazon-bedrock', 'us.amazon.ergo-1.0', 'USD', [1.1, .033, 3.3]],
  ['opencode-go', 'subq-savant-1.4-free', 'USD', [0, 0, 0]], ['subq', 'subq-savant-1.4', 'USD', [.1, .01, .5]],
  ['openrouter', 'qwen/qwen4-35b-a3b', 'USD', [.06, .003, .36]],
]) {
  const prices = { ...config.prices, currency }
  const host = providerPriceEntryFor(provider, model, prices)
  const front = client.resolveClientPrice(provider, model, { ...parsedConfig, prices })
  for (const quote of [host, front]) {
    assert.equal(quote.priced, true, provider + ':' + model)
    assert.equal(quote.currency, currency)
    const entry = tierFor(normalizePrice(quote.entry), dec7, { enabled: false })
    assert.deepEqual([entry.cacheMiss, entry.cacheHit, entry.output], expected)
    near(costOf({ input: 10000, cacheRead: 10000, output: 10000 }, entry, dec7), expected.reduce((a, b) => a + b) / 100)
  }
}
for (const [provider, model] of [['google', 'gemini-4-live'], ['minimax', 'asr-1.0'], ['openai', 'gpt-image-2.6-flare']]) {
  assert.equal(providerPriceEntryFor(provider, model, config.prices).priced, false)
}
for (const [provider, model, currency, date, expectedBase, expectedLong] of [
  ['openai', 'gpt-5.6-sol', 'USD', '2026-11-30T23:59:59Z', 4, 8],
  ['openai', 'gpt-5.6-sol', 'USD', '2026-12-01T00:00:00Z', 5, 10],
  ['google', 'gemini-2.5-pro', 'USD', '2026-11-30T23:59:59Z', 1.25, 2.5],
  ['google', 'gemini-2.5-pro', 'USD', '2026-12-01T00:00:00Z', .75, undefined],
  ['google', 'gemini-2.5-pro', 'USD', '2027-01-01T00:00:00Z', 1.5, undefined],
  ['google', 'gemini-3.5-flash', 'USD', '2026-12-07T00:00:00Z', .75, undefined],
  ['minimax', 'minimax-m3', 'CNY', '2026-12-07T00:00:00Z', 2.1, 4.2],
]) {
  const prices = { ...config.prices, currency }, at = Date.parse(date)
  const host = tierFor(providerPriceEntryFor(provider, model, prices).entry, at)
  const frontend = client.resolveClientPrice(provider, model, { ...parsedConfig, prices })
  const front = client.tierFor(client.normalizeClientPrice(frontend.entry), at)
  for (const tier of [host, front]) {
    assert.equal(tier.cacheMiss, expectedBase)
    assert.equal(tier.longContext?.cacheMiss, expectedLong)
  }
}
const decemberUpgrade = { prices: { providers: {
  openai: { models: { 'gpt-5.6-sol': structuredClone(PROVIDER_PRICES_BEFORE_2026_12_07.openai.models['gpt-5.6-sol']) } },
  stepfun: { models: { 'Step-5': { unpriced: true }, 'step-5-preview': manual } },
} } }
upgradeDecemberProviderPrices(decemberUpgrade)
assert.equal(decemberUpgrade.prices.providers.openai.models['gpt-5.6-sol'].input, 5)
assert.equal(decemberUpgrade.prices.providers.openai.models['gpt-6.2-astra'], undefined)
assert.equal(decemberUpgrade.prices.providers.openai.models['gpt-6.3-astra'], undefined, 'GPT-6.3 entry requires its own one-time migration')
assert.deepEqual(decemberUpgrade.prices.providers.stepfun.models, { 'Step-5': { unpriced: true }, 'step-5-preview': manual })
const routerCarbon = parseOpenRouterModels({ data: [{ id: 'google/gemini-4-carbon', pricing: {
  prompt: '0.000004', input_cache_read: '0.0000002', input_cache_write: '0.000000375', completion: '0.00002',
} }] }).models['google/gemini-4-carbon']
assert.equal(tierFor(normalizePrice(routerCarbon), Date.parse('2026-11-30T23:59:59Z')).cacheMiss, 2)

const novConfig = { prices: { providers: { google: { models: { 'gemini-4-carbon': manual, 'gemini-4-neon': { unpriced: true } } } } } }
upgradeNovemberProviderPrices(novConfig)
assert.deepEqual(novConfig.prices.providers.google.models['gemini-4-carbon'], manual)
assert.deepEqual(novConfig.prices.providers.google.models['gemini-4-neon'], { unpriced: true })
assert.equal(novConfig.prices.providers.baidu.models['ernie-light-dt-1.0'].currency, 'CNY')

const sourceAudit = spawnSync(process.execPath, [fileURLToPath(new URL('./check-opencode-catalog.mjs', import.meta.url)), '--fixture=' + fileURLToPath(new URL('./fixtures/opencode-pricing-2026-10-28.json', import.meta.url))], { encoding: 'utf8' })
assert.equal(sourceAudit.status, 0, sourceAudit.stdout + sourceAudit.stderr)
console.log(sourceAudit.stdout.trim())

await import('./catalog-october-15.mjs')
