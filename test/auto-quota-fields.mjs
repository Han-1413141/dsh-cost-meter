import assert from 'node:assert/strict'
import { extractByRule, queryCustomBalance } from '../lib/custom-balance.js'

const auto = { op: 'auto-balance' }
const read = data => extractByRule(data, auto)
assert.equal(read({ balance: '0', spent: 32, total: 32 }), 0)
assert.equal(read({ data: { available_balance: ' 12.50 ', cash_balance: 3 } }), 12.5)
assert.equal(read({ result: { remaining: 7, used: 11 } }), 7)
assert.equal(read({ data: { result: { remainingBalance: '1e-2' } } }), 0.01)
assert.equal(read({ credit_grants: { total_available: '5.25', total_granted: 30 } }), 5.25)
assert.equal(read({ balance: 5, data: { availableBalance: '5.0' } }), 5)
for (const value of [null, false, '', {}, [], Infinity, '1e999', '9.2 USD', '1,234']) {
  assert.equal(read({ balance: value }), null)
}
for (const data of [
  { data: { quota: 2500000, used_quota: 13, total: 42, total_used: 30, total_granted: 42 } },
  { data: { unlimited_quota: false, total_available: 750000 } },
  { success: false, balance: 0 }, { code: 401, data: { balance: 0 } },
  { balance: 9, available_balance: 0 }, { data: { remaining: 2 }, result: { balance: 3 } },
  { balance: 4, currency: 'USD', data: { balance: 4, currency: 'CNY' } },
  { data: [{ balance: 5 }, { balance: 2 }] }, { history: { balance: 12 } },
  Object.create({ balance: 1 }),
]) assert.equal(read(data), null)

const originalFetch = globalThis.fetch
try {
  let payload = { data: { available_balance: 0, used: 2 } }
  globalThis.fetch = async () => Response.json(payload)
  const run = (locale, remaining = auto, path = '/balance') => queryCustomBalance({ get: () => undefined }, {
    locale, customBalance: { enabled: true, unit: 'CNY', request: { url: 'https://example.invalid' + path },
      extract: { remaining, spend: 'data.used' } },
  })
  const value = await run('zh')
  assert.equal(value.remaining, 0)
  assert.equal(value.spend, 2)
  assert.equal(value.unit, 'CNY')
  payload = { currency: 'USD', data: { balance: 9.8 } }
  await assert.rejects(run('zh'), /USD/)
  payload = { currency: 'RMB', data: { balance: 9.8 } }
  assert.equal((await run('zh')).remaining, 9.8)
  payload = { balance: 12, data: { remaining: 5 }, message: 'private-response' }
  for (const [locale, phrase] of [['zh', '余额字段路径'], ['en', 'field path']]) {
    await assert.rejects(run(locale), error => error.message.includes(phrase) && !error.message.includes('private-response'))
  }
  assert.equal((await run('zh', 'data.remaining')).remaining, 5)
  payload = { data: { total_available: 750000 } }
  await assert.rejects(run('en', auto, '/api/usage/token/'), /conversion rule/)
  assert.equal((await run('en', { op: 'divide', path: 'data.total_available', by: 500000 }, '/api/usage/token')).remaining, 1.5)
} finally { globalThis.fetch = originalFetch }
console.log('[ok] custom quota fields: zero, conflicting amounts, raw counters and explicit extraction')
