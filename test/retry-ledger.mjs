import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ledger, localDayKey, sanitizeDays, splitLedgerApiCost } from '../lib/store.js'
import { addAttempts } from '../lib/attempt-totals.js'
import { registerPriceCalculator } from '../lib/dynamic-pricing.js'
import { billingStatistics } from '../lib/billing-statistics.js'
import { aggregateSessionCost, conversationRows, groupTaskRows } from '../lib/session-tree.js'
import { currencyLedger } from '../lib/currency-view.js'
import { mergeLedger } from '../lib/ledger-persistence.js'
import { billingStatisticsSchema, sessionCostSchema } from '../lib/typert.host.js'

const root = mkdtempSync(join(tmpdir(), 'cm-retry-ledger-'))
const ledgers = []
const open = name => {
  const ledger = Ledger.load(join(root, name))
  ledgers.push(ledger)
  return ledger
}
const now = Date.now(), date = localDayKey(now)
const source = randomUUID() + ':' + 'a'.repeat(64)
const log = (ledger, input, attempt, id = 'main', provider = 'test', seq) =>
  ledger.account({ input }, 'unknown-model', id, now, provider, seq ? { source, seq } : undefined, undefined, undefined, attempt)
const price = (ledger, provider = 'test') => registerPriceCalculator(ledger, {
  provider, model: 'unknown-model', calculate: ({ usage }) => ({ total: usage.input || 99, currency: 'USD' }),
})
try {
  const ledger = open('ledger.json')
  price(ledger)
  log(ledger, 1)
  assert.equal('attempts' in ledger.today(), false)
  log(ledger, 2, { failed: true })
  log(ledger, 3, { failed: true, retry: true })
  log(ledger, 4, { retry: true })
  log(ledger, 0, { unknown: true }, 'no-usage')
  log(ledger, 7, { failed: true }, 'child', 'unpriced')
  const day = ledger.today(), route = 'test:unknown-model'
  assert.equal(day.cost, 10)
  assert.equal(day.input, 17)
  assert.equal(day.calls, 5)
  assert.equal(day.attempts.failed.calls, 3)
  assert.equal(day.attempts.failed.cost, 5)
  assert.equal(day.attempts.failed.unpriced, 1)
  assert.equal(day.attempts.retried.calls, 1)
  assert.equal(day.attempts.retried.apiCost, 4)
  assert.equal(day.attempts.unknown, 1)
  assert.equal(day.byProviderModel[route].attempts.failed.calls, 2)
  assert.equal(day.sessions[0].byProviderModel[route].attempts.retried.cost, 4)
  for (const row of [ledger.history()[0], ledger.sumDays(), ledger.sumDays(date.slice(0, 7)), ledger.sumRange(date, date)]) {
    assert.deepEqual(row.attempts, day.attempts)
    assert.deepEqual(row.byProviderModel[route].attempts, day.byProviderModel[route].attempts)
  }
  const headers = [{ id: 'child', origin: 'subagent', parentSession: 'main' }]
  const tree = aggregateSessionCost(ledger.days, 'main', headers, true)
  assert.deepEqual(sessionCostSchema.parse(tree).own.attempts, tree.own.attempts)
  assert.equal(tree.own.attempts.failed.calls, 2)
  assert.equal(tree.subagents.attempts.failed.unpriced, 1)
  const rows = conversationRows(ledger.days, headers, true)
  assert.equal(rows.find(row => row.id === 'main').attempts.failed.calls, 3)
  const [group] = groupTaskRows(rows, { byId: new Map(), tasks: new Map(rows.map(row => [row.id, { id: row.id, prefix: 'task' }])) })
  assert.deepEqual(group.attempts, day.attempts)
  assert.equal(group.runs.find(run => run.id === 'no-usage').attempts.unknown, 1)
  const stats = billingStatistics(ledger, { provider: 'test', from: date, to: date })
  assert.deepEqual(billingStatisticsSchema.parse(stats).totals.attempts, stats.totals.attempts)
  assert.deepEqual(stats.models[0].attempts, day.byProviderModel[route].attempts)
  assert.deepEqual(stats.days[0].attempts, stats.totals.attempts)
  assert.deepEqual(stats.sessions.find(row => row.id === 'no-usage').attempts, { unknown: 1 })
  ledger.config.exchangeRate = 9
  const cny = currencyLedger(ledger, 'CNY')
  const converted = billingStatistics(cny, { sessionId: 'main', from: date, to: date })
  assert.equal(converted.totals.attempts.failed.cost, day.attempts.failed.costCny / 9)
  assert.equal(converted.models[0].attempts.retried.apiCost, day.attempts.retried.apiCostCny / 9)
  assert.equal(ledger.today().attempts.failed.cost, 5)
  await ledger.flushAsync()
  assert.deepEqual(open('ledger.json').today().attempts, day.attempts)

  const plan = open('plan.json')
  plan.config.planBilling.providers.go = 'plan'
  price(plan, 'opencode-go')
  log(plan, 0, { unknown: true }, 'main', 'opencode-go')
  assert.deepEqual(plan.planHourBuckets, {})
  assert.equal(plan.today().calls, 0)
  assert.equal(plan.today().cost, 0)
  assert.equal(plan.days[date].dynamicQuotes, undefined)
  log(plan, 3, { failed: true }, 'main', 'opencode-go')
  assert.equal(plan.today().attempts.failed.apiCost, 0)
  assert.equal(plan.today().attempts.failed.cost, 3)
  assert.deepEqual(Object.values(plan.planHourBuckets.go), [{ tokens: 3, cost: 3 }])
  plan.config.planBilling.providers.go = 'api'
  splitLedgerApiCost(plan)
  assert.equal(plan.today().attempts.failed.apiCost, 3)
  assert.equal(plan.today().sessions[0].attempts.failed.apiCostCny, plan.today().costCny)

  const a = open('shared.json'), b = open('shared.json')
  for (const writer of [a, b]) {
    price(writer)
    log(writer, 2, { failed: true }, 'same', 'test', 1)
    log(writer, 0, { unknown: true }, 'same', 'test', 2)
    assert.equal(log(writer, 0, { unknown: true }, 'same', 'test', 2), false)
  }
  log(b, 3, { retry: true }, 'same', 'test', 3)
  a.flush()
  b.flush()
  a.refresh()
  const shared = a.today()
  assert.equal(shared.cost, 5)
  assert.equal(shared.calls, 2)
  assert.equal(shared.attempts.failed.calls, 1)
  assert.equal(shared.attempts.retried.calls, 1)
  assert.equal(shared.attempts.unknown, 1)
  assert.deepEqual(open('shared.json').today().attempts, shared.attempts)

  // Different imported sessions can have identical numerical deltas.
  const base = open('imports.json').snapshot()
  const left = open('left.json'), right = open('right.json')
  for (const [writer, id] of [[left, 'left'], [right, 'right']]) {
    price(writer)
    log(writer, 2, { failed: true }, id)
    log(writer, 0, { unknown: true }, id)
    log(writer, 1, { retry: true }, 'overlap')
  }
  const joined = mergeLedger(base, left.snapshot(), right.snapshot(), []).days[date]
  assert.equal(joined.attempts.failed.calls, 2)
  assert.equal(joined.attempts.unknown, 2)
  assert.equal(joined.attempts.retried.calls, 1)
  assert.deepEqual(joined.byProviderModel[route].attempts, joined.attempts)
  // Moving an old session must leave a sibling's new unknown failure in place.
  const prior = left.snapshot()
  const moved = left.snapshot()
  moved.days[date] = { ...moved.days[date].sessions[1], date, sessions: [moved.days[date].sessions[1]] }
  log(left, 0, { unknown: true }, 'left')
  const after = mergeLedger(prior, moved, left.snapshot(), []).days[date]
  const remaining = after.sessions.find(row => row.id === 'left')
  assert.deepEqual(remaining.attempts, { unknown: 1 })
  assert.deepEqual(remaining.byProviderModel[route].attempts, { unknown: 1 })
  assert.equal(after.attempts.unknown, 1)
  assert.equal(after.attempts.failed, undefined)

  const copy = addAttempts({}, joined)
  addAttempts(copy, joined, -1)
  assert.deepEqual(copy, {})
  const dirty = sanitizeDays({ x: { attempts: { unknown: -2, junk: 99,
    failed: { calls: 2, cost: -1, apiCost: 8, costCny: Infinity, unpriced: 3 }, retried: { calls: -9 } } } })
  assert.deepEqual(dirty.x.attempts, { failed: { calls: 2, cost: 0, apiCost: 0, unpriced: 2 } })
  console.log('ok - retry ledger, Plan attribution, frozen FX, statistics and concurrent receipts')
} finally {
  for (const ledger of ledgers) await ledger.close()
  rmSync(root, { recursive: true, force: true })
}
