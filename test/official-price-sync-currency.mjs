import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { apply } from '../lib/index.js'
import { Ledger, sanitizeConfig, applyConfigPatch } from '../lib/store.js'
import { commitBeforeReply } from './fixtures/delayed-ledger-reply.mjs'
import { DEFAULT_PRICE_TABLE, DEFAULT_PRICE_TABLE_CNY, parsePricingHtml, providerPriceEntryFor, costOf, usdFromCost } from '../lib/pricing.js'
import { pricingConfigAt } from '../lib/billing-history.js'
import { decideInitialPricing } from '../lib/official-price-sync.js'

// Synthetic public rates only. No account, conversation or exported billing data.
const at = Date.parse('2026-10-20T16:00:00Z'), fx = 6.7
const root = mkdtempSync(join(tmpdir(), 'cm-official-currency-'))
const oldFetch = globalThis.fetch, oldOpen = Ledger.open, oldHome = process.env.DSH_HOME
const oldBalanceKey = process.env.DEEPSEEK_BALANCE_API_KEY
const table = currency => structuredClone(currency === 'CNY' ? DEFAULT_PRICE_TABLE_CNY : DEFAULT_PRICE_TABLE)
const quote = (config, model = 'deepseek-v4-pro') => {
  const resolved = providerPriceEntryFor('deepseek-account', model, config.prices)
  return usdFromCost(costOf({ input: 1e6 }, resolved.entry, at), resolved.currency, fx) * fx
}
const html = (currency, complete) => {
  const models = ['deepseek-flash', ...(complete ? ['deepseek-v4-pro'] : [])], prices = table(currency)
  const money = value => currency === 'CNY' ? `${value}元` : `$${value}`
  return '<table><tr><th>MODEL</th>' + models.map(id => `<th>${id}</th>`).join('') + '</tr>'
    + [['CACHE HIT', 'cacheHit'], ['CACHE MISS', 'cacheMiss'], ['OUTPUT TOKENS', 'output']].map(([label, key]) =>
      ['offPeak', 'peak'].map((tier, index) => `<tr><td>${label}</td><td>${index ? 'PEAK' : 'OFF-PEAK'}</td>`
        + models.map(id => `<td>${money(prices.models[id][tier][key])}</td>`).join('') + '</tr>').join('')).join('')
    + '</table><!--' + 'synthetic pricing fixture '.repeat(30) + '-->'
}

try {
  delete process.env.DEEPSEEK_BALANCE_API_KEY
  const zh = html('CNY', true) + '<p>北京时间周一至周五（不含中国法定节假日）9:00 - 12:00、14:00 - 18:00 为高峰时段。</p>'
  assert.deepEqual(parsePricingHtml(zh).peakWindows, [{ start: 1, end: 4 }, { start: 6, end: 10 }])
  assert.throws(() => parsePricingHtml(zh.replace('0.02元', '$0.003')), { code: 'ERR_MIXED_PRICE_CURRENCY' })
  assert.throws(() => parsePricingHtml(html('USD', false).replace('$0.6', '4元')), { code: 'ERR_MIXED_PRICE_CURRENCY' })

  for (const [from, to] of [['CNY', 'USD'], ['USD', 'CNY']]) {
    const config = sanitizeConfig({ exchangeRate: fx, exchangeRateAuto: false, prices: { ...table(from), currency: from } })
    const original = JSON.stringify(config)
    for (const patch of [
      { currency: to }, { currency: to, models: table(to).models },
      { currency: to, default: table(to).default },
      { ...table(from), currency: to },
      { ...table(to), models: { ...table(to).models, 'deepseek-flash': table(from).models['deepseek-flash'] }, currency: to },
      { currency: to, models: table(to).models, default: { input: 1 } },
    ]) {
      const result = applyConfigPatch(config, { prices: patch })
      assert.ok(result.errors.length, 'a currency-only or incomplete patch must not relabel existing prices')
      assert.equal(result.config, config)
      assert.equal(JSON.stringify(config), original, 'rejection cannot mutate caller configuration')
    }
    const explicit = applyConfigPatch(config, { prices: { ...table(to), currency: to } })
    assert.deepEqual(explicit.errors, [], 'a complete explicit replacement table is allowed')
    assert.equal(quote(explicit.config), to === 'CNY' ? 4.5 : .66 * fx)
    const custom = applyConfigPatch(config, { prices: { currency: to, models: { 'deepseek-v4-pro': { cacheMiss: 3, cacheHit: .1, output: 9 } }, default: { cacheMiss: 2, cacheHit: .1, output: 8 } } })
    assert.deepEqual(custom.errors, [], 'explicit custom rates and intended model removals remain supported')
    assert.deepEqual(Object.keys(custom.config.prices.models), ['deepseek-v4-pro'])
    assert.equal(quote(custom.config), to === 'CNY' ? 3 : 3 * fx)
    const preference = applyConfigPatch(config, { pricingCurrency: to })
    assert.deepEqual(preference.errors, [], 'desired official-sync currency is independent of current price units')
    assert.equal(quote(preference.config), quote(config))
  }
  // Two hosts can start with the same unpriced USD default. A manual edit in
  // one must never acquire the label or other numbers from the other's wallet.
  for (const first of ['wallet', 'manual']) {
    const path = join(root, 'concurrent-' + first + '.json')
    const wallet = Ledger.load(path), manual = Ledger.load(path)
    decideInitialPricing(wallet, 'CNY')
    assert.equal(pricingConfigAt(wallet.config, at).prices.currency, 'CNY', 'the first table covers pre-install log entries in a new ledger')
    manual.config = applyConfigPatch(manual.config, { prices: { default: { output: 9 } } }).config
    decideInitialPricing(manual)
    const writers = first === 'wallet' ? [wallet, manual] : [manual, wallet]
    for (const writer of writers) writer.flush(5000)
    const saved = Ledger.load(path)
    for (const instance of [writers[1], saved]) {
      assert.equal(instance.config.prices.currency ?? 'USD', 'USD')
      assert.equal(instance.config.pricingCurrency, 'USD')
      assert.equal(instance.config.prices.default.output, 9)
      assert.deepEqual(instance.config.prices.models, table('USD').models)
      assert.equal(pricingConfigAt(instance.config, Date.now()).prices.default.output, 9)
    }
    for (const instance of [wallet, manual, saved]) await instance.close()
  }
  // Concurrent sessions can make different initial choices before either writes.
  for (const first of ['CNY', 'USD']) for (const explicit of [true, false]) {
    const path = join(root, 'wallet-race-' + first + '-' + explicit + '.json')
    const cny = Ledger.load(path), usd = Ledger.load(path)
    decideInitialPricing(cny, 'CNY')
    if (explicit) {
      usd.config = applyConfigPatch(usd.config, { pricingCurrency: 'USD' }).config
      decideInitialPricing(usd, undefined, { manual: true })
    } else decideInitialPricing(usd, 'USD')
    const writers = first === 'CNY' ? [cny, usd] : [usd, cny]
    for (const writer of writers) writer.flush(5000)
    const saved = Ledger.load(path)
    const expected = explicit ? 'USD' : first
    for (const instance of [writers[1], saved]) {
      assert.equal(instance.config.pricingCurrency, expected)
      for (const cfg of [instance.config, pricingConfigAt(instance.config, at), pricingConfigAt(instance.config, Date.now())]) {
        assert.equal(cfg.prices.currency ?? 'USD', expected, 'currency label matches the chosen table')
        assert.deepEqual(cfg.prices.default, table(expected).default)
        assert.deepEqual(cfg.prices.models, table(expected).models)
      }
    }
    for (const instance of [cny, usd, saved]) await instance.close()
  }
  for (const first of ['CNY', 'USD']) for (const scenario of ['billed-before', 'manual-after', 'billed-after']) {
    const path = join(root, 'wallet-' + scenario + '-' + first + '.json')
    const cny = Ledger.load(path), usd = Ledger.load(path)
    const charge = () => cny.account({ input: 1e6 }, 'deepseek-v4-pro', 'concurrent', at, 'deepseek-account')
    if (scenario === 'billed-before') charge()
    decideInitialPricing(cny, 'CNY')
    if (scenario === 'billed-after') {
      charge()
      decideInitialPricing(usd, undefined, { manual: true })
    } else {
      decideInitialPricing(usd, 'USD')
      if (scenario === 'manual-after') {
        usd.config = applyConfigPatch(usd.config, { prices: { default: { output: 9 } } }).config
        decideInitialPricing(usd, undefined, { manual: true })
      }
    }
    const writers = first === 'CNY' ? [cny, usd] : [usd, cny]
    const original = structuredClone(cny.days)
    for (const writer of writers) writer.flush(5000)
    const saved = Ledger.load(path)
    const expected = scenario === 'billed-before' ? first : 'USD'
    for (const instance of [writers[1], saved]) {
      assert.deepEqual(instance.days, original)
      for (const cfg of [instance.config, pricingConfigAt(instance.config, Date.now())]) {
        assert.equal(cfg.prices.currency ?? 'USD', expected, scenario)
        assert.equal(cfg.prices.default.output, scenario === 'manual-after' ? 9 : table(expected).default.output, scenario)
        assert.deepEqual(cfg.prices.models, table(expected).models)
      }
      if (scenario !== 'manual-after') {
        const historical = pricingConfigAt(instance.config, at).prices
        assert.equal(historical.currency ?? 'USD', scenario === 'billed-after' ? 'CNY' : 'USD', scenario)
      }
    }
    for (const instance of [cny, usd, saved]) await instance.close()
  }
  for (const first of ['wallet', 'usage']) {
    const path = join(root, 'simultaneous-usage-' + first + '.json')
    const wallet = Ledger.load(path), usage = Ledger.load(path)
    usage.account({ input: 1e6 }, 'deepseek-v4-pro', 'pre-wallet', at, 'deepseek-account')
    const original = structuredClone(usage.days)
    decideInitialPricing(wallet, 'CNY')
    const writers = first === 'wallet' ? [wallet, usage] : [usage, wallet]
    for (const writer of writers) writer.flush(5000)
    const saved = Ledger.load(path)
    assert.deepEqual(saved.days, original)
    assert.equal(pricingConfigAt(saved.config, at).prices.currency ?? 'USD', 'USD', 'preserve another host’s already billed period')
    assert.equal(pricingConfigAt(saved.config, Date.now()).prices.currency, 'CNY')
    for (const instance of [wallet, usage, saved]) await instance.close()
  }
  // Reopen a ledger from before the currency guard. Only an exact built-in
  // template may be replaced. Pre-upgrade calls keep the original price version.
  {
    const path = join(root, 'legacy-cny.json')
    const prices = { ...table('CNY'), currency: 'CNY' }
    const usd = table('USD')
    prices.models['deepseek-flash'] = usd.models['deepseek-flash']
    prices.models['deepseek-v4.1-flash'] = { ...usd.models['deepseek-v4.1-flash'], multiplier: 0.8, peakHolidays: [] }
    prices.models['deepseek-v4-flash'] = { ...usd.models['deepseek-v4-flash'], output: 0.75 }
    prices.models['deepseek-v4-pro'] = { ...usd.models['deepseek-v4-pro'], billingMode: 'flat' }
    prices.providers = { relay: { models: { 'deepseek-flash': usd.models['deepseek-flash'] } } }
    const config = sanitizeConfig({ prices, exchangeRate: fx, exchangeRateAuto: false, codexQuotaEnabled: true })
    const legacy = new Ledger(config, {}, path)
    const usage = { cacheRead: 100e6, input: 1e6, output: 0.5e6 }
    legacy.account(usage, 'deepseek-flash', 'before', at, 'deepseek-account')
    const oldDays = structuredClone(legacy.days)
    assert.ok(Math.abs(Object.values(oldDays)[0].apiCostCny - 0.75) < 1e-10)
    await legacy.close()
    const originalNow = Date.now
    let ledger
    try {
      Date.now = () => at + 86400000
      ledger = Ledger.load(path)
    } finally {
      Date.now = originalNow
    }
    assert.deepEqual(ledger.days, oldDays)
    assert.equal(quote(pricingConfigAt(ledger.config, at), 'deepseek-flash'), 0.15)
    const repaired = ledger.config.prices
    assert.equal(repaired.models['deepseek-flash'].cacheMiss, 1)
    assert.equal(repaired.models['deepseek-v4.1-flash'].multiplier, 0.8)
    assert.deepEqual(repaired.models['deepseek-v4.1-flash'].peakHolidays, [])
    assert.equal(repaired.models['deepseek-v4.1-flash'].peak.cacheHit, 0.04)
    for (const id of ['deepseek-v4-flash', 'deepseek-v4-pro']) assert.deepEqual(repaired.models[id], prices.models[id])
    assert.deepEqual(repaired.providers.relay, prices.providers.relay)
    const now = at + 2 * 86400000
    ledger.account(usage, 'deepseek-flash', 'after', now, 'deepseek-account')
    ledger.account({ input: 1e6 }, 'gpt-6.2-astra', 'after', now + 1000, 'openai-codex')
    const day = Object.values(ledger.days).find(row => row.sessions.some(s => s.id === 'after'))
    const row = day.byProviderModel['deepseek-account:deepseek-flash']
    assert.ok(Math.abs(row.apiCostCny - 5) < 1e-10, '100M cache hits + 1M misses + 0.5M output cost CNY 5 off-peak')
    assert.equal(row.cacheRead, usage.cacheRead)
    assert.ok(day.costCny > day.apiCostCny, 'subscription equivalent is tracked separately')
    assert.equal(day.apiCostCny, row.apiCostCny)
    assert.equal(day.sessions[0].apiCostCny, row.apiCostCny)
    await ledger.close()
    const reopened = Ledger.load(path)
    assert.equal(reopened.config.prices.models['deepseek-flash'].cacheMiss, 1)
    assert.equal(reopened.migrations.filter(id => id === 'deepseek-official-currency-v1').length, 1)
    assert.equal(quote(pricingConfigAt(reopened.config, at), 'deepseek-flash'), 0.15)
    await reopened.close()
  }
  for (const automatic of [false, true]) {
    const path = join(root, 'rate-' + automatic + '.json')
    const config = { currency: 'CNY', exchangeRate: 1, exchangeRateAuto: automatic, fxRates: { CNY: fx } }
    const switched = applyConfigPatch(sanitizeConfig({ currency: 'USD', exchangeRate: 1, fxRates: { CNY: fx } }),
      { currency: 'CNY', exchangeRateAuto: automatic })
    assert.deepEqual(switched.errors, [])
    assert.equal(switched.config.exchangeRate, automatic ? fx : 1)
    writeFileSync(path, JSON.stringify({ version: 1, days: {}, config }))
    const ledger = Ledger.load(path)
    assert.equal(ledger.config.exchangeRate, automatic ? fx : 1)
    await ledger.close()
  }
  for (const [from, to] of [['USD', 'CNY'], ['CNY', 'USD']]) {
    const path = join(root, 'wallet-' + from, 'ledger.json'), cleanups = []
    const ledger = new Ledger(sanitizeConfig({ locale: 'en', legacyAutoImportedAt: 1, exchangeRateAuto: false,
      balance: { source: 'account', display: 'both', reconcile: false }, goQuota: { enabled: false },
      pricingCurrency: from, prices: { ...table(from), currency: from } }), {}, path)
    ledger.account({ input: 1e6 }, 'deepseek-v4-pro', 'synthetic-session', at, 'deepseek-account')
    Ledger.open = () => ledger
    process.env.DSH_HOME = join(root, 'home')
    const wallet = { getBalance: () => ({ status: 'ready', value: [{ currency: to, balance: '10' }], bonusWallets: [] }) }
    const requests = []
    let api, response
    globalThis.fetch = async url => {
      if (new URL(url).origin !== 'https://api-docs.deepseek.com') return Response.json({ data: [] })
      requests.push(String(url))
      return response()
    }
    try {
      apply({ on: () => () => {}, inject() {}, get: key => key === 'deepseekAccount' ? wallet : undefined,
        effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
        provide: (key, value) => { if (key === 'costMeter') api = value } })
      const state = await api.getState()
      assert.equal(state.balancePricing, to)
      const choice = { currency: to, pricesRev: state.pricesRev, preference: from, sync: true }
      const days = structuredClone(ledger.days), before = structuredClone(ledger.config.prices), history = JSON.stringify(ledger.pricingHistory)
      assert.equal((await api.resolveBalancePricing({ ...choice, pricesRev: 'outdated' })).ok, false)
      assert.equal(requests.length, 0)
      for (const result of [() => new Response('', { status: 404 }), () => new Response(html(from, true)), () => new Response(html(to, false))]) {
        response = result
        assert.equal((await api.resolveBalancePricing(choice)).ok, false)
        assert.equal(ledger.config.pricingCurrency, from)
        assert.deepEqual(ledger.config.prices, before)
        assert.equal(JSON.stringify(ledger.pricingHistory), history)
      }
      response = async () => {
        await api.updateConfig({ pricingCurrency: to })
        return new Response(html(to, true))
      }
      assert.equal((await api.resolveBalancePricing(choice)).ok, false, 'a preference change during a sync wins over the pending request')
      assert.deepEqual(ledger.config.prices, before)
      await api.updateConfig({ pricingCurrency: from })
      let release, started
      const outstanding = new Promise(resolve => { started = resolve })
      response = () => new Promise(resolve => { release = resolve; started() })
      const older = api.fetchPrices()
      await outstanding
      assert.equal(requests.pop().includes('/zh-cn/'), from === 'CNY')
      response = () => new Response(html(to, true))
      assert.equal((await api.resolveBalancePricing(choice)).ok, true)
      release(new Response(html(from, true)))
      assert.equal((await older).ok, false, 'an earlier refresh must not undo the confirmed price sync')
      assert.ok(requests.every(url => url.includes('/zh-cn/') === (to === 'CNY')), 'confirmed sync never falls back to a different currency')
      assert.equal(ledger.config.prices.currency, to)
      assert.equal(ledger.config.pricingCurrency, to)
      assert.equal(quote(ledger.config), to === 'CNY' ? 4.5 : .66 * fx)
      assert.deepEqual(ledger.days, days)
      assert.equal((await api.getState()).balancePricing, undefined)
      // A sibling edits the same prices after a save but before its receipt.
      // A late official response must not silently overwrite the manual edit.
      response = async () => {
        await commitBeforeReply(ledger)
        const peer = Ledger.load(path)
        const prices = structuredClone(peer.config.prices)
        prices.default.multiplier = 3.25
        peer.config = { ...peer.config, prices }
        peer.scheduleWrite()
        await peer.close()
        assert.ok(ledger.backgroundWrite)
        return new Response(html(to, true))
      }
      assert.equal((await api.fetchPrices()).ok, false, 'a sibling changed prices during the official request')
      assert.equal(ledger.config.prices.default.multiplier, 3.25)
    } finally {
      for (const cleanup of cleanups.reverse()) await cleanup()
      await ledger.close()
    }
  }
  for (const [from, to, complete, fallback] of [
    ['CNY', 'USD', false, false], ['USD', 'CNY', false, false],
    ['CNY', 'USD', true, false], ['USD', 'CNY', true, false],
    ['CNY', 'CNY', false, false], ['USD', 'USD', false, false],
    ['CNY', 'USD', false, true],
  ]) {
    const cleanups = [], path = join(root, `${from}-${to}-${complete}-${fallback}`, 'ledger.json')
    process.env.DSH_HOME = join(root, 'home')
    const prices = { ...table(from), currency: from }
    prices.models['deepseek-flash'].multiplier = 1.5
    prices.default.multiplier = 2
    const ledger = new Ledger(sanitizeConfig({ locale: 'en', legacyAutoImportedAt: 1,
      currency: 'CNY', exchangeRate: fx, exchangeRateAuto: false,
      hideOfficialBalance: true, balance: { display: 'off' }, goQuota: { enabled: false },
      pricingCurrency: fallback ? from : to, prices }), {}, path)
    ledger.account({ input: 1e6 }, 'deepseek-v4-pro', 'synthetic-session', at, 'deepseek-account')
    Ledger.open = () => ledger
    globalThis.fetch = async url => {
      if (new URL(url).origin === 'https://api-docs.deepseek.com') {
        if (fallback && String(url).includes('/zh-cn/')) return new Response('', { status: 503 })
        return new Response(html(to, complete))
      }
      // Additional catalog refreshes remain independent and cannot mutate this fixture.
      return Response.json({ data: [] })
    }
    let api
    try {
      apply({ on: () => () => {}, inject() {}, get: () => undefined,
        effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
        provide: (key, value) => { if (key === 'costMeter') api = value } })
      await api.getState()
      const before = structuredClone(ledger.config), days = structuredClone(ledger.days)
      const history = JSON.stringify(ledger.pricingHistory), oldQuote = quote(pricingConfigAt(ledger.config, at))
      await assert.rejects(api.updateConfig({ prices: { currency: from === 'CNY' ? 'USD' : 'CNY' } }), /currency|币种/i)
      assert.deepEqual(ledger.config, before)
      assert.equal(JSON.stringify(ledger.pricingHistory), history, 'a rejected currency-only RPC publishes no price version')
      const result = await api.fetchPrices(), rejected = from !== to && !complete
      assert.equal(result.ok, !rejected, `${from}->${to}, complete=${complete}, fallback=${fallback}: ${result.message}`)
      assert.deepEqual(ledger.days, days, 'a price sync never rewrites recorded usage or money')
      assert.equal(quote(pricingConfigAt(ledger.config, at)), oldQuote, 'historical pricing remains unchanged')
      if (rejected) {
        assert.deepEqual(ledger.config, before, 'rejected currency switch is atomic')
        assert.equal(JSON.stringify(ledger.pricingHistory), history, 'no rejected price version is published')
        assert.match(result.message, /currency|币种/i)
        assert.equal(quote(ledger.config), from === 'CNY' ? 4.5 : .66 * fx)
      } else {
        assert.equal(ledger.config.prices.currency, to)
        assert.equal(quote(ledger.config), to === 'CNY' ? 4.5 : .66 * fx)
        assert.equal(ledger.config.prices.models['deepseek-flash'].multiplier, 1.5)
        assert.equal(ledger.config.prices.default.multiplier, 2)
        if (!complete) assert.deepEqual(ledger.config.prices.models['deepseek-v4-pro'], before.prices.models['deepseek-v4-pro'], 'same-currency partial sync retains absent models')
      }
    } finally {
      for (const cleanup of cleanups.reverse()) await cleanup()
      ledger.close()
    }
  }
} finally {
  if (oldBalanceKey !== undefined) process.env.DEEPSEEK_BALANCE_API_KEY = oldBalanceKey
  Ledger.open = oldOpen; globalThis.fetch = oldFetch
  if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] official price currency sync: partial-page rejection, complete switches, fallback, multipliers and immutable history')
