import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'
import { DEFAULT_PRICE_TABLE, DEFAULT_PRICE_TABLE_CNY, providerPriceEntryFor } from '../lib/pricing.js'
import { applyConfigPatch, Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'

const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort().map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
let factory, now
vm.runInNewContext(source.replace('exports.apply = apply', 'exports.test = { parseConfig, resolveClientPrice, usageSplit }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } },
  navigator: { language: 'en' },
  Date: class extends Date { static now() { return now } },
})
const ui = factory(() => ({})).test
const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }
const rate = n => ({ cacheMiss: n, cacheHit: n, output: n })
const tiers = { ...rate(3), billingMode: 'deepseek-peak', peak: rate(8), offPeak: rate(2) }
const flash = 'deepseek-v4.1-flash'
const router = 'qwen/qwen3.8-flash'
const peakTime = Date.parse('2026-12-23T03:30:00Z'), offTime = Date.parse('2026-12-23T04:30:00Z')

for (const [currency, table] of [['CNY', DEFAULT_PRICE_TABLE_CNY], ['USD', DEFAULT_PRICE_TABLE]]) {
  const base = sanitizeConfig({ prices: { ...table, currency }, peakEnabled: true, exchangeRate: 7, exchangeRateAuto: false })
  const prices = structuredClone(base.prices)
  Object.assign(prices.providers.openai.models['gpt-5.4'], tiers)
  Object.assign(prices.providers.openrouter.models[router], tiers)
  prices.providers.openrouter.models['vendor/utc'] = { ...tiers, billingMode: 'utc-peak' }
  prices.providers.openrouter.models['vendor/flat'] = { ...tiers, billingMode: 'flat' }
  prices.custom = { 'relay:usd': { ...tiers, currency: 'USD' }, 'relay:cny': { ...tiers, currency: 'CNY' } }
  const saved = applyConfigPatch(base, { prices, priceOverrides: {
    'relay:usd': '__custom__', 'relay:cny': '__custom__', 'relay:mapped': 'openai:gpt-5.4',
    'relay:default': 'deepseek:__default__', 'relay:official': 'deepseek:' + flash, 'openrouter:legacy': flash,
  } })
  assert.deepEqual(saved.errors, [])
  const config = sanitizeConfig(saved.config)
  const client = ui.parseConfig(config, 'config')
  function check(provider, model, unit, high, low, mode = 'deepseek-peak') {
    const key = provider + ':' + model
    const hostQuote = providerPriceEntryFor(provider, model, config.prices, { overrides: config.priceOverrides })
    const uiQuote = ui.resolveClientPrice(provider, model, client)
    for (const quote of [hostQuote, uiQuote]) {
      assert.equal(quote.currency, unit, key)
      assert.equal(quote.billingMode, mode, key)
    }
    for (const [time, amount] of [[peakTime, high], [offTime, low]]) {
      now = time
      const ledger = new Ledger(config, {}, null)
      ledger.scheduleWrite = () => {}
      ledger.account(tokens, model, 'session', now, provider)
      const expected = amount / (unit === 'CNY' ? config.fxRates.CNY : 1)
      const preview = ui.usageSplit({ byProviderModel: { [key]: tokens } }, client)
      for (const actual of [ledger.days[localDayKey(now)].cost, preview.total]) {
        assert.ok(Math.abs(actual - expected) < 1e-9, key + ' ' + actual + ' != ' + expected)
      }
    }
  }
  for (const provider of ['openai', 'llm-openai', 'relay']) check(provider, 'gpt-5.4', 'USD', 8, 2)
  check('relay', 'mapped', 'USD', 8, 2)
  check('relay', 'usd', 'USD', 8, 2)
  check('relay', 'cny', 'CNY', 8, 2)
  check('openrouter', router, 'USD', 8, 2)
  check('openrouter', 'vendor/utc', 'USD', 8, 2, 'utc-peak')
  check('openrouter', 'vendor/flat', 'USD', 3, 3, 'flat')
  for (const variant of [router + ':free', router + ':online', router.toUpperCase()]) {
    assert.equal(providerPriceEntryFor('openrouter', variant, config.prices).priced, false)
    assert.equal(ui.resolveClientPrice('openrouter', variant, client).priced, false)
  }
  for (const [provider, model] of [
    ['deepseek', flash], ['deepseek-official', flash], ['deepseek-account', flash], ['relay', flash],
    ['relay', 'default'], ['relay', 'official'], ['openrouter', 'legacy'],
  ]) check(provider, model, currency, table.models[flash].peak.cacheMiss, table.models[flash].offPeak.cacheMiss)
  check('ark', 'deepseek-v4-1-flash-261214', 'CNY', 2, 1)
  const dual = config.prices.providers.alibaba.models['deepseek-v4.1-flash-1214']
  const regional = currency === 'CNY' ? dual.cny : dual
  check('alibaba', 'deepseek-v4.1-flash-1214', currency, regional.peak.cacheMiss, regional.offPeak.cacheMiss)
  client.peakEnabled = config.peakEnabled = false
  check('openrouter', router, 'USD', 3, 3)
}
console.log('[ok] peak schedules preserve catalog currency and exact OpenRouter variants in ledger and preview')
