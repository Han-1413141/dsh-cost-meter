import assert from 'node:assert/strict'
import { parseOpenKodoUsage, queryCodingPlan } from '../lib/coding-plans.js'
import { sanitizeConfig, secretRefOf } from '../lib/store.js'

const sample = {
  api_version: 1, plan: 'Lite', plan_used_pct: 0.26, window_5h_used_pct: 1.06, window_7d_used_pct: 0.53,
  resets_5h_at: '2026-12-07T03:16:28.380918Z', resets_7d_at: '2026-12-13T12:16:28.380918Z',
  period_end: '2027-01-05T12:16:28.380918Z', credits_remaining_micros: 12345678,
}
const expected = {
  fiveHour: { percent: 1.06, resetsAt: '2026-12-07T03:16:28.380Z' },
  weekly: { percent: 0.53, resetsAt: '2026-12-13T12:16:28.380Z' },
  monthly: { percent: 0.26, resetsAt: '2027-01-05T12:16:28.380Z' },
  balance: { text: '$12.35', amounts: [12.345678], resetsAt: '' },
}
assert.deepEqual(parseOpenKodoUsage(sample), expected)
assert.deepEqual(parseOpenKodoUsage({ api_version: 1, window_5h_used_pct: 0, plan_used_pct: null }), { fiveHour: { percent: 0, resetsAt: '' } })
assert.deepEqual(parseOpenKodoUsage({ api_version: 1, credits_remaining_micros: 0 }), { balance: { text: '$0.00', amounts: [0], resetsAt: '' } })
assert.deepEqual(parseOpenKodoUsage({ api_version: 1, credits_remaining_micros: null }), null)
assert.equal(parseOpenKodoUsage({ ...sample, api_version: 2 }), null)
assert.equal(parseOpenKodoUsage({ api_version: 1 }), null)
assert.equal(secretRefOf('codingPlans.openkodo'), 'OPENKODO_API_KEY')
assert.equal(sanitizeConfig({}).codingPlans.openkodo.enabled, false)
const original = globalThis.fetch
try {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://api.openkodo.dev/api/plugin/usage')
    assert.equal(init.method ?? 'GET', 'GET')
    assert.equal(init.redirect, 'error')
    assert.equal(init.headers.authorization, 'Bearer fixture')
    return Response.json(sample)
  }
  assert.deepEqual((await queryCodingPlan('openkodo', 'fixture', 'en', (_, key) => key)).windows, expected)
  globalThis.fetch = async () => new Response(null, { status: 401 })
  await assert.rejects(queryCodingPlan('openkodo', 'fixture', 'en', (_, key) => key), error => error.soft && error.message === 'codingPlanUnauthorized')
} finally { globalThis.fetch = original }
console.log('[ok] OpenKodo credentials and monthly, five-hour and weekly quota windows')
