import assert from 'node:assert/strict'
import { CURRENCY_CODES } from '../lib/currency-catalog.js'
import { displayUsd } from '../lib/exchange-rates.js'
import { currencyLedger } from '../lib/currency-view.js'
import { pricingHistoryOf } from '../lib/billing-history.js'
import { Ledger, sanitizeConfig } from '../lib/store.js'

// The two frozen currencies may have only one of their two saved amounts.
const bucket = { cost: 3, apiCost: 1, costCny: 16, apiCostCny: 0, costEur: 2, apiCostEur: 0.5 }
for (const currency of CURRENCY_CODES) {
  for (const row of [bucket, { cost: 2, costCny: 0, costEur: NaN, apiCostEur: 1 }, { cost: '2', apiCost: null }, undefined]) {
    for (const api of [true, false]) {
      const field = api ? 'apiCost' : 'cost'
      const saved = currency === 'CNY' || currency === 'EUR' ? row?.[field + (currency === 'CNY' ? 'Cny' : 'Eur')] : undefined
      const expected = Number.isFinite(saved) ? saved / 8 : Number(row?.[field] ?? row?.cost) || 0
      assert.equal(displayUsd(row, { currency, exchangeRate: 8 }, api), expected)
    }
  }
}

const session = { ...bucket, id: 's', byProviderModel: { ['__proto__']: { ...bucket } },
  attempts: { unknown: 1, failed: { ...bucket }, retried: { ...bucket } } }
const source = { config: { currency: 'USD', exchangeRate: 1, fxRates: { CNY: 8, EUR: 1 } },
  days: { day: { ...bucket, byProviderModel: { model: { ...bucket } }, sessions: [session] } } }
const view = currencyLedger(source, 'CNY')
const snapshot = view.days
assert.equal(view.config.currency, 'CNY')
assert.equal(source.config.currency, 'USD')
assert.equal(snapshot.day.cost, 2)
assert.equal(snapshot.day.byProviderModel.model.apiCost, 0)
assert.equal(snapshot.day.sessions[0].byProviderModel.__proto__.cost, 2)
assert.equal(Object.getPrototypeOf(snapshot.day.sessions[0].byProviderModel), Object.prototype)
assert.equal(snapshot.day.sessions[0].attempts.retried.cost, 2)
assert.equal(snapshot.day.sessions[0].attempts.failed.apiCost, 0)

// Backfill may update nested values in place without replacing the day.
session.byProviderModel.__proto__.costCny = 24
session.attempts.failed.apiCostCny = 8
source.config.fxRates.CNY = 4
assert.equal(currencyLedger(source, 'CNY'), view)
assert.equal(view.days.day.sessions[0].byProviderModel.__proto__.cost, 6)
assert.equal(view.days.day.sessions[0].attempts.failed.apiCost, 2)
assert.equal(snapshot.day.sessions[0].byProviderModel.__proto__.cost, 2)
assert.equal(snapshot.day.sessions[0].attempts.failed.apiCost, 0)
const eur = currencyLedger(source, 'EUR')
assert.equal(eur.days.day.apiCost, 0.5)
assert.equal(currencyLedger(source, 'CNY'), view)
assert.equal(currencyLedger(source, 'JPY').days.day.cost, bucket.cost)
assert.equal(currencyLedger(source, 'CNY'), view)
assert.notEqual(currencyLedger(source, 'EUR'), eur, 'only the two recently used currencies retain full views')
assert.equal(currencyLedger(source, 'USD'), source)
assert.equal(currencyLedger(source, 'XYZ'), source)

// Use the real account() path in memory. Keep the old snapshot across another
// usage write, as trajectory and detail calculations do while awaiting I/O.
const ledger = new Ledger(sanitizeConfig({ currency: 'CNY', exchangeRate: 8 }), {}, null)
try {
  const account = () => ledger.account({ input: 100 }, 'deepseek-v4-flash', 's', 1800000000000, 'deepseek')
  account()
  const first = currencyLedger(ledger, 'CNY')
  const [oldDay] = Object.values(first.days)
  assert.equal(pricingHistoryOf(first.config), ledger.pricingHistory)
  account()
  assert.equal(currencyLedger(ledger, 'CNY'), first)
  assert.equal(Object.values(first.days)[0].sessions[0].calls, 2)
  assert.equal(oldDay.sessions[0].calls, 1)
  ledger.config = { ...ledger.config, exchangeRate: 4 }
  assert.notEqual(currencyLedger(ledger, 'CNY'), first)
  ledger.resetHistory()
  assert.deepEqual(currencyLedger(ledger, 'CNY').days, {})
} finally { clearTimeout(ledger.writeTimer) }
console.log('[ok] bounded currency views retain exact amounts and isolated day snapshots through repairs, writes and rate changes')
