import assert from 'node:assert/strict'
import {
  parseAnthropicUsage, parseCommandCodeCredits, parseCommandCodeMonthly, parseKimiCodingUsage,
  parseMimoBalance, parseMiniMaxRemains, parseOllamaBalance, parseOpenKodoUsage,
  parseOpenRouterCredits, parseSiliconFlowInfo, parseVolcengineUsage, parseZaiUsage,
} from '../lib/coding-plans.js'

// Percentages and ratios coexist. Only convert ratios to percentage points.
const resetsAt = '2026-12-31T00:00:00.000Z'
for (const percent of [0, 0.5, 1, '1', '0.4', 100]) {
  const result = parseAnthropicUsage({
    five_hour: { utilization: percent, resets_at: resetsAt },
    seven_day: { used_percentage: percent },
  })
  assert.deepEqual(result.five_hour, { percent: Number(percent), resetsAt })
  assert.equal(result.seven_day.percent, Number(percent))
}
assert.equal(parseZaiUsage({ five_hour: { utilization: 0.5 } }).five_hour.percent, 50)
assert.equal(parseKimiCodingUsage({ usages: { limit_5h: { usedRatio: 0.5 } } })['5h'].percent, 50)
assert.equal(parseKimiCodingUsage({ limits: [{ window: { duration: 300, timeUnit: 'minutes' },
  detail: { used: 1, limit: 4 } }] })['5h'].percent, 25)

const ark = row => parseVolcengineUsage({ Result: { QuotaUsage: [{ Level: 'session', ...row }] } })
for (const value of [null, undefined, false, true, '', ' ', [], [1], {}, NaN, Infinity, '0x10', 'invalid']) {
  assert.equal(parseAnthropicUsage({ five_hour: { utilization: value } }), null)
  assert.equal(parseZaiUsage({ plans: [{ total_units: 5, used_units: value }] }), null)
  assert.equal(parseMiniMaxRemains({ current_interval_remaining_percent: value }), null)
  assert.equal(parseMiniMaxRemains({ model_remains: [{ total: 50, used: value }] }), null)
  assert.equal(parseKimiCodingUsage({ usage: { limit: 5, used: value } }), null)
  assert.equal(parseMimoBalance({ balance: value }), null)
  assert.equal(parseOpenRouterCredits({ data: { total_credits: '50', total_usage: value } }), null)
  assert.equal(parseSiliconFlowInfo({ data: { balance: value } }), null)
  assert.equal(parseCommandCodeCredits({ credits: { monthlyCredits: value },
    windowLimits: { fiveHour: { used: value, cap: 5 } } }), null)
  assert.equal(parseCommandCodeMonthly({ credits: { monthlyCredits: value, freeCredits: 0, purchasedCredits: 0 } },
    { totalCost: 5, periodBasis: 'billing-period' }), null)
  assert.equal(ark({ Percent: value, Used: 2, Total: 4 }).fiveHour.percent, 50)
  assert.equal(parseVolcengineUsage({ items: [{ periods: [{ label: 'weekly', percent: value }] }] }), null)
  assert.equal(parseVolcengineUsage({ weekly: { percent: value } }), null)
}
assert.equal(ark({ usedPercent: '0.5' }).fiveHour.percent, 0.5)
assert.equal(ark({ UsedPercent: 1 }).fiveHour.percent, 1)
assert.equal(parseAnthropicUsage({ five_hour: { utilization: -1 } }), null)
assert.equal(parseOpenRouterCredits({ total_credits: 50, total_usage: -1 }), null)
assert.equal(parseOpenRouterCredits({ total_credits: 50, total_usage: '0' }).credits.percent, 0)
assert.equal(parseSiliconFlowInfo({ balance: '0' }).balance.text, '余额 ¥0.00')
assert.deepEqual(parseSiliconFlowInfo({ balance: '1.005' }).balance.amounts, [1.005])
assert.equal(parseCommandCodeCredits({ credits: { monthlyCredits: 0 } }).monthly.text, '余额 $0.00')
assert.deepEqual(parseCommandCodeCredits({ credits: { monthlyCredits: '1.441375044575' } }).monthly.amounts,
  [1.441375044575])
assert.equal(parseCommandCodeCredits({ credits: { monthlyCredits: null },
  windowLimits: { weekly: { used: '0', cap: 2 } } }).weekly.percent, 0)
assert.deepEqual(parseOllamaBalance({ purchased: { balance_usd: -0.055 } }).purchased_balance.amounts, [-0.055])
assert.deepEqual(parseOpenKodoUsage({ api_version: 1, credits_remaining_micros: -1 }).balance.amounts, [-0.000001])
console.log('[ok] Provider quota numbers, percentage units and signed balances')
