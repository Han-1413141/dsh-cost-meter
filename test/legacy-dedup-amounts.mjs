import assert from 'node:assert/strict'
import { Ledger, defaultConfig, dedupeWrapperProviderDays, splitLedgerApiCost } from '../lib/store.js'
import { repairProviderDupes } from '../lib/backfill.js'
import { billingStatistics } from '../lib/billing-statistics.js'
import { currencyLedger } from '../lib/currency-view.js'

const date = '2026-12-25'
const upstream = 'deepseek-official:deepseek-v4-flash'
const wrapper = 'deepseek-modlens:deepseek-v4-flash'
const direct = 'deepseek-account:deepseek-v4-flash'
const row = (calls, cost, costCny, costEur) => ({
  calls, input: calls * 100, output: calls * 20, reasoning: 0, cacheRead: 0, cacheWrite: 0,
  cost, apiCost: cost, costCny, apiCostCny: costCny, costEur, apiCostEur: costEur,
})

// The two buckets have identical usage but different recorded costs and FX.
// Today's exchange rate must never be used to price a subtraction.
function fixture(other = wrapper, separate = false) {
  const a = row(1, 1, 6.5, 0.9), b = row(1, 2, 15, 1.7)
  const day = { date, ...row(2, 3, 21.5, 2.6), byProviderModel: { [upstream]: a, [other]: b } }
  day.sessions = separate
    ? Object.entries(day.byProviderModel).map(([key, values], i) => ({
      id: 'session-' + i, ...values, byProviderModel: { [key]: { ...values } },
    }))
    : [{ id: 'session', ...structuredClone(day) }]
  const config = { ...defaultConfig(), currency: 'CNY', exchangeRate: 8, fxRates: { CNY: 8, EUR: 0.8 } }
  const ledger = new Ledger(config, { [date]: day }, 'unused')
  ledger.scheduleWrite = () => {}
  return ledger
}

function checkTotals(ledger, calls, expected) {
  splitLedgerApiCost(ledger)
  for (const [code, rate] of Object.entries({ USD: 1, CNY: 8, EUR: 0.8 })) {
    const view = currencyLedger(ledger, code)
    const stats = billingStatistics(view, { from: date, to: date, basis: 'total' })
    for (const rows of [[stats.totals], stats.models, stats.sessions]) {
      assert.equal(rows.reduce((sum, r) => sum + r.calls, 0), calls)
      for (const field of ['cost', 'apiCost']) {
        const value = rows.reduce((sum, r) => sum + r[field], 0) * rate
        assert.ok(Math.abs(value - expected[code]) < 1e-10, code + ' ' + field + ' = ' + value)
      }
    }
  }
}

for (const repair of [repairProviderDupes, ledger => dedupeWrapperProviderDays(ledger.days)]) {
  const ledger = fixture()
  await repair(ledger)
  checkTotals(ledger, 1, { USD: 1, CNY: 6.5, EUR: 0.9 })
  const first = structuredClone(ledger.days)
  await repair(ledger)
  assert.deepEqual(ledger.days, first)

  const damaged = fixture()
  const day = damaged.days[date]
  day.costCny = 2
  day.apiCostCny = 1
  day.byProviderModel[wrapper].apiCostEur = 0
  await repair(damaged)
  assert.equal(day.costCny, 0)
  assert.equal(day.apiCostCny, 0)
  assert.equal(day.apiCostEur, day.costEur)
}

for (const other of [direct, wrapper]) {
  const ledger = fixture(other, true)
  assert.equal((await repairProviderDupes(ledger)).groups, 0)
  dedupeWrapperProviderDays(ledger.days)
  checkTotals(ledger, 2, { USD: 3, CNY: 21.5, EUR: 2.6 })
  assert.equal(Object.keys(ledger.days[date].byProviderModel).length, other === wrapper ? 1 : 2)
}

// One mirrored pair in a session cannot absorb another conversation's
// independent call, even when all three fingerprints are identical.
{
  const ledger = fixture(), day = ledger.days[date]
  const independent = row(1, 3, 24, 2.4)
  day.byProviderModel[direct] = independent
  day.sessions.push({ id: 'independent', ...independent, byProviderModel: { [direct]: { ...independent } } })
  Object.assign(day, row(3, 6, 45.5, 5))
  assert.equal((await repairProviderDupes(ledger)).groups, 2, 'one mirror pair at day and session level')
  assert.deepEqual(Object.keys(day.byProviderModel).sort(), [direct, upstream])
  checkTotals(ledger, 2, { USD: 4, CNY: 30.5, EUR: 3.3 })
  assert.equal((await repairProviderDupes(ledger)).groups, 0)
}

// Two matching daily buckets overlap in just one conversation. The other
// two calls have no twin. Neither a whole-day deletion nor skipping is safe.
for (const other of [wrapper, direct]) {
  for (const wrapperOnly of other === wrapper ? [false, true] : [false]) {
    const ledger = fixture(other), day = ledger.days[date]
    const b = row(1, 3, 24, 2.4), c = row(1, 4, 28, 3.6)
    day.sessions.push({ id: 'b', ...b, byProviderModel: { [other]: { ...b } } },
      { id: 'c', ...c, byProviderModel: { [upstream]: { ...c } } })
    day.byProviderModel[upstream] = row(2, 5, 34.5, 4.5)
    day.byProviderModel[other] = row(2, 5, 39, 4.1)
    Object.assign(day, row(4, 10, 73.5, 8.6))
    if (!wrapperOnly) await repairProviderDupes(ledger)
    dedupeWrapperProviderDays(ledger.days)
    checkTotals(ledger, 3, other === wrapper
      ? { USD: 8, CNY: 58.5, EUR: 6.9 }
      : { USD: 9, CNY: 67, EUR: 7.7 })
    assert.equal(day.byProviderModel[upstream].calls, other === wrapper ? 3 : 1)
    assert.equal(day.byProviderModel[other]?.calls ?? 0, other === wrapper ? 0 : 2)
    const saved = structuredClone(ledger.days)
    await repairProviderDupes(ledger)
    dedupeWrapperProviderDays(ledger.days)
    assert.deepEqual(ledger.days, saved)
  }
}

// No session owns the extra use of the same route. Keep its original FX
// and the independent cost that has no model breakdown at all.
{
  const ledger = fixture(direct), day = ledger.days[date]
  day.byProviderModel[upstream] = row(2, 5, 34.5, 4.5)
  Object.assign(day, row(4, 10, 73.5, 8.6))
  await repairProviderDupes(ledger)
  assert.equal(day.calls, 3)
  assert.equal(day.cost, 9)
  assert.equal(day.costCny, 67)
  assert.equal(day.byProviderModel[upstream].costCny, 28)
  assert.equal(day.byProviderModel[direct].costCny, 15)
  assert.equal(day.sessions[0].costCny, 15)
  assert.equal((await repairProviderDupes(ledger)).groups, 0)
}

// In-memory fixtures may share a bucket. A daily deduction must not zero
// the session's source before the session itself has been corrected.
{
  const ledger = fixture(), day = ledger.days[date]
  day.byProviderModel[wrapper] = day.sessions[0].byProviderModel[wrapper]
  await repairProviderDupes(ledger)
  checkTotals(ledger, 1, { USD: 1, CNY: 6.5, EUR: 0.9 })
}

// This old daily bucket can only cover one of the two session rows. We
// cannot safely decide which row it represents, so do not subtract from it.
{
  const ledger = fixture(), day = ledger.days[date]
  const extra = row(1, 2, 15, 1.7)
  day.sessions.push({ id: 'extra', ...extra, byProviderModel: { [wrapper]: { ...extra } } })
  const before = structuredClone(day.byProviderModel)
  await repairProviderDupes(ledger)
  assert.deepEqual(day.byProviderModel, before)
  assert.equal(day.calls, 2)
  assert.equal(day.sessions[0].calls, 1)
}

// If the retained route was never recorded at day level, deducting the
// only recorded route would erase the day's sole bill.
for (const repair of [repairProviderDupes, ledger => dedupeWrapperProviderDays(ledger.days)]) {
  const ledger = fixture(), day = ledger.days[date]
  delete day.byProviderModel[upstream]
  Object.assign(day, row(1, 2, 15, 1.7))
  const before = structuredClone(day.byProviderModel)
  await repair(ledger)
  assert.equal(day.calls, 1)
  assert.equal(day.cost, 2)
  assert.equal(day.costCny, 15)
  assert.deepEqual(day.byProviderModel, before)
  assert.equal(day.sessions[0].calls, 1)
}

// With no session evidence, retain the original migration's choice of key.
const legacy = fixture(direct)
legacy.days[date].sessions = []
assert.equal((await repairProviderDupes(legacy)).groups, 1)
assert.deepEqual(Object.keys(legacy.days[date].byProviderModel), [direct])
console.log('[ok] historical provider deduplication preserves frozen amounts and independent sessions')
