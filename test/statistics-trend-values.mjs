import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

let factory
const source = readFileSync(new URL('../lib/client.statistics.js', import.meta.url), 'utf8')
runInNewContext(source, { window: { __ModuleLoader__: { load: chunk => { factory = chunk.factory } } } })
const { dailyChartRows } = factory(name => { assert.equal(name, 'react'); return {} })

const date = i => new Date(Date.UTC(2026, 7, 14 + i)).toISOString().slice(0, 10)
const empty = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 }
const bases = ['api', 'plan', 'total']
// Binary fractions keep these amounts exact, even when the API portion is smaller than a cent.
const tiny = 2 ** -32
assert.equal(dailyChartRows([], 'api').length, 0)
for (const [length, width, count] of [[1, 1, 1], [60, 1, 60], [61, 2, 31], [140, 3, 47], [3660, 61, 60]]) {
  const days = Array.from({ length }, (_, i) => {
    const n = i + 1
    return Object.freeze({ date: date(i), calls: n, input: 2 * n, output: 5 * n, cacheRead: 11 * n,
      cacheWrite: n, reasoning: 2 * n, apiCost: n * tiny, cost: n * tiny + n / 16 })
  })
  const charts = bases.map(basis => dailyChartRows(days, basis))
  for (const rows of charts) assert.equal(rows.length, count)
  for (let i = 0; i < count; i++) {
    const start = i * width, end = Math.min(start + width, length) - 1
    const calls = (start + end + 2) * (end - start + 1) / 2
    const [api, plan, total] = charts.map(rows => rows[i])
    for (const bar of [api, plan, total]) {
      assert.equal(bar.from, date(start))
      assert.equal(bar.to, date(end))
      assert.equal(bar.size, end - start + 1)
      assert.ok(bar.label.includes(bar.from) && bar.label.includes(bar.to))
      assert.equal(bar.calls, calls)
      assert.equal(bar.tokens, 19 * calls, 'reasoning is already included in output')
    }
    assert.equal(api.value, calls * tiny)
    assert.equal(plan.value, calls / 16)
    assert.equal(total.value, api.value + plan.value)
  }
}

// Missing receipts have no reported calls. Failed and retried calls already contribute
// to their day's recorded totals. Combining days must retain both kinds of uncertainty.
const missing = { attempts: { unknown: 3 } }
const planOnly = { calls: 1, cost: 5, output: 12 }
const unpriced = { calls: 1, input: 7, attempts: { failed: { calls: 1, unpriced: 1, cost: 0, apiCost: 0 } } }
const partial = {
  calls: 2, input: 50, cost: 2, apiCost: 2,
  attempts: { unknown: 4, retried: { calls: 1, unpriced: 1, cost: 0, apiCost: 0 } },
}
const sample = [missing, planOnly, unpriced, partial, {}, { calls: 1, output: 20 }]
const days = sample.map((row, i) => ({ ...empty, date: date(i), ...row }))
const [unknown, plan, failed, retried, unused, free] = dailyChartRows(days, 'api')
assert.equal(unknown.unknown, 3)
assert.equal(unknown.calls, 0)
assert.equal(unknown.recorded, false)
assert.equal(plan.value, 0)
assert.equal(plan.recorded, true, 'a Plan-only day has a known zero API cost')
assert.equal(plan.unrated, false)
assert.equal(failed.unpriced, true)
assert.equal(retried.unpriced, true)
assert.equal(retried.value, 2)
assert.equal(unused.unknown, 0)
assert.equal(unused.unpriced, false)
assert.equal(unused.unrated, false)
assert.equal(free.unpriced, false)
assert.equal(free.unrated, true, 'a zero-cost call needs the rate context to distinguish free from unpriced')

const groupedDays = Array.from({ length: 140 }, (_, i) => days[i] ?? { ...empty, date: date(i) })
groupedDays[4] = { ...groupedDays[4], attempts: { unknown: 2 } }
for (const basis of bases) {
  const [first, second] = dailyChartRows(groupedDays, basis)
  assert.equal(first.value, basis === 'api' ? 0 : 5)
  assert.equal(first.unknown, 3)
  assert.equal(first.unpriced, true)
  assert.equal(first.recorded, true)
  assert.equal(first.calls, 2)
  assert.equal(first.tokens, 19)
  assert.equal(second.value, basis === 'plan' ? 0 : 2)
  assert.equal(second.unknown, 6)
  assert.equal(second.unpriced, true)
  assert.equal(second.calls, 3)
  assert.equal(second.tokens, 70)
}
console.log('[ok] trend intervals, tiny costs, API/Plan, reported usage, missing receipts and unpriced attempts')
