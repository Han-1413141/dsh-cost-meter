import assert from 'node:assert/strict'
import { CODING_PLAN_PROVIDERS, parseOllamaBalance, queryCodingPlan } from '../lib/coding-plans.js'
import { sanitizeConfig, secretRefOf } from '../lib/store.js'

const id = 'ollama-cloud'
const until = '2026-10-15T09:30:00Z'
const current = { included: { balance_usd: 72.5, allowance_usd: 100, period: { until } }, purchased: { balance_usd: 25 } }
const windows = parseOllamaBalance(current)
assert.deepEqual(windows.monthly, { percent: 27.5, resetsAt: '2026-10-15T09:30:00.000Z' })
assert.equal(windows.included_balance.text, '$72.50 / $100.00')
assert.equal(windows.purchased_balance.text, '$25.00')
const legacy = parseOllamaBalance({ included: { session: { remaining_percent: 1 }, weekly: { remaining_percent: 99, resets_at: until } } })
assert.equal(legacy.session.percent, 99); assert.equal(legacy.weekly.percent, 1)
assert.equal(legacy.weekly.resetsAt, windows.monthly.resetsAt)
assert.equal(parseOllamaBalance({ included: { allowance_usd: 0, balance_usd: 0 } }).monthly, undefined)
assert.equal(parseOllamaBalance({ purchased: { balance_usd: 0 } }).purchased_balance.text, '$0.00')
assert.equal(parseOllamaBalance({ included: { balance_usd: null, session: { remaining_percent: 101 } } }), null)
assert.deepEqual(CODING_PLAN_PROVIDERS[id].credentialEnvs, ['OLLAMA_API_KEY'])
assert.equal(secretRefOf('codingPlans.' + id), 'OLLAMA_API_KEY')
assert.equal(sanitizeConfig({}).codingPlans[id].enabled, false)
const previous = globalThis.fetch
try {
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://ollama.com/api/balance')
    assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.redirect, 'error')
    assert.equal(init.headers.authorization, 'Bearer example')
    return Response.json(current)
  }
  const t = (_, key) => key
  assert.deepEqual((await queryCodingPlan(id, 'example', 'en', t)).windows, windows)
  globalThis.fetch = async () => new Response(null, { status: 429, headers: { 'retry-after': '90' } })
  const start = Date.now()
  await assert.rejects(queryCodingPlan(id, 'example', 'en', t), e => e.retryAfterUntil >= start + 90000)
  globalThis.fetch = async () => new Response(null, { status: 401 })
  await assert.rejects(queryCodingPlan(id, 'example', 'en', t), e => e.soft && e.message === 'codingPlanUnauthorized')
} finally { globalThis.fetch = previous }
console.log('[ok] Ollama Cloud current and legacy credits, zero balances, credentials and rate limits')
