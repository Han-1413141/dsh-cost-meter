import assert from 'node:assert/strict'
import { parseScnetSubscription } from '../lib/scnet-subscription.js'

const now = Date.parse('2026-12-26T00:00:00Z')
const next = Date.parse('2027-01-03T00:00:00+08:00')
const active = {
  status: 'enable', totalDays: '8天',
  minValidTime: '2026-12-02 10:00:00', maxExpireTime: '2027-01-02 23:59:59',
  currentTime: '2026-12-26 08:00:00', totalAmount: '60,000', usedAmount: '24,338.72',
}
const unavailable = { error: 'unavailable' }
const inactive = { error: 'inactive' }
const expected = (used = 24338.72, total = 60000, resetAt = null) => ({ used, total, fetchedAt: now, resetAt, validUntil: next - 1000 })
const parse = body => parseScnetSubscription(body, now)
const rows = (...data) => parse({ code: '0', data })
const one = fields => rows({ ...active, ...fields })

for (const code of ['401', 401, '403', 403]) {
  assert.deepEqual(parse({ code, data: [active], msg: 'private' }), { error: 'login' })
}
for (const bad of [null, [], {}, { code: '0' }, { code: false, data: [active] }, { code: '200', data: [active] },
  { code: '0', data: {} }, { code: '0', data: [null] }, { code: '500', msg: 'private' }]) {
  assert.deepEqual(parse(bad), unavailable)
}
assert.deepEqual(rows(), inactive)
assert.deepEqual(parse({ code: 0, date: [active] }), expected())
assert.deepEqual(one({ accountId: 'private', name: 'private', orderId: 'private', detail: { secret: 1 } }), expected())
assert.deepEqual(one({ usedAmount: '0', usedCredits: 900, totalCredits: 2 }), expected(0))
assert.deepEqual(one({ usedAmount: 60001 }), expected(60001))
assert.deepEqual(one({ usedAmount: null, totalAmount: '', All: '120,000.50', consumeCredits: '1.25' }), expected(1.25, 120000.5))
assert.deepEqual(one({ usedAmount: undefined, remainingCredits: '55,000' }), expected(5000))
assert.deepEqual(one({ totalAmount: null, usedAmount: 3, remainCredits: '7' }), expected(3, 10))
assert.deepEqual(one({ totalAmount: 9, remainingCredits: 0, usedAmount: 12 }), expected(12, 9))
for (const usedAmount of [null, undefined, ' ', false, {}, [], '2%', -1, '-3', '3,42', Infinity, NaN]) {
  assert.deepEqual(one({ usedAmount, percent: 0, usagePercent: 0.5 }), unavailable)
}
for (const totalAmount of [0, -1, null, 'na', false, [], Infinity]) assert.deepEqual(one({ totalAmount }), unavailable)
for (const remain of [0, -1, 70000]) assert.deepEqual(one({ usedAmount: null, remain }), unavailable)

for (const totalDays of [1, '1', '12 days', '1 day', ' 2 天 ']) assert.deepEqual(one({ totalDays }), expected())
for (const totalDays of [0, -1, '-1 day', '0 天']) assert.deepEqual(one({ totalDays }), inactive)
assert.deepEqual(one({ totalDays: undefined }), expected())
assert.deepEqual(one({ totalDays: null, minValidTime: null }), unavailable)
assert.deepEqual(one({ status: ' DISABLE ' }), inactive)
assert.deepEqual(one({ maxExpireTime: now }), inactive)
assert.deepEqual(one({ resetAt: now - 1 }), inactive)
assert.deepEqual(one({ minValidTime: now + 1 }), inactive)
assert.deepEqual(one({ currentTime: '2026-12-02 09:59:59' }), inactive)
assert.deepEqual(one({ currentTime: null, minValidTime: '2026-12-26 08:00:00' }), expected())
for (const minValidTime of ['2026-02-29 01:00:00', '2026-13-01 01:00:00', '2026-12-02', '12/02/26', 1234, true]) {
  assert.deepEqual(one({ minValidTime }), unavailable)
}
assert.deepEqual(one({ resetTime: '2027-01-03 00:00:00' }), expected(24338.72, 60000, next))
assert.deepEqual(one({ monthResetTime: '2027-01-02T16:00:00.000000Z' }), expected(24338.72, 60000, next))
assert.deepEqual(one({ nextResetTime: next }), expected(24338.72, 60000, next))
assert.deepEqual(one({ minValidTime: null, maxExpireTime: null }), { used: 24338.72, total: 60000, fetchedAt: now, resetAt: null })
assert.deepEqual(parse({ code: '0', data: { data: [active] } }), expected())
assert.deepEqual(one({ currentTime: '—', resetAt: '—' }), expected())
assert.deepEqual(one({ currentTime: String(now), maxExpireTime: '2027-01-02T23:59:59+0800' }), expected())
const future = { ...active, minValidTime: '2027-01-03 00:00:00', maxExpireTime: '2027-02-02 23:59:59', usedAmount: 0 }
const later = { ...active, minValidTime: '2026-12-14 12:00:00', usedAmount: 7 }
const historical = { ...active, totalDays: 0, usedAmount: 99 }
assert.deepEqual(rows(future, historical), inactive)
assert.deepEqual(rows(future, historical, active, active), expected())
assert.deepEqual(rows(active, later), expected(7))
assert.deepEqual(rows(later, active), expected(7))
assert.deepEqual(rows(active, { ...later, status: '' }), expected())
assert.deepEqual(rows(active, { ...later, usedAmount: 60000 }), expected())
assert.deepEqual(rows({ ...active, usedAmount: 60000 }, { ...later, usedAmount: 70000 }), expected(70000))
assert.deepEqual(rows(active, { ...later, usedAmount: null }), unavailable)
assert.deepEqual(rows(active, { ...active, usedAmount: 99 }), expected())
assert.deepEqual(rows({ ...active, minValidTime: null }, { ...later, minValidTime: null }), unavailable)
console.log('SCNet subscription parsing passed.')
