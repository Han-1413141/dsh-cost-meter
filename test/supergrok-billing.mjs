import assert from 'node:assert/strict'
// Sequential plain assertions: runs directly and through test/verify.mjs.
const test = async (name, body) => { await body(); console.log('[ok] ' + name) }
import {
  GROK_BILLING_URL,
  grokTierName,
  parseSuperGrokBilling,
} from '../lib/supergrok-billing.js'

// Every token and payload in this file is synthetic; no credential or network access.
function syntheticJwt(claims) {
  return [
    Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url'),
    Buffer.from(JSON.stringify(claims)).toString('base64url'),
    'synthetic-signature',
  ].join('.')
}

const START = '2030-01-01T00:00:00Z'
const END = '2030-01-08T00:00:00Z'

await test('exports the fixed billing URL and parses a modern weekly window', () => {
  assert.equal(GROK_BILLING_URL, 'https://cli-chat-proxy.grok.com/v1/billing?format=credits')
  const result = parseSuperGrokBilling({
    subscriptionTier: ' \u0000SuperGrok Heavy\u0007 ',
    config: {
      creditUsagePercent: 37.25,
      currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', label: ' \u0000Weekly quota\n ', start: START, end: END },
    },
  })
  assert.deepEqual(result, {
    windows: [{
      kind: 'weekly',
      label: 'Weekly quota',
      usedPercent: 37.25,
      durationMs: 7 * 24 * 60 * 60 * 1000,
      resetsAt: Date.parse(END),
    }],
    unknown: false,
    plan: 'SuperGrok Heavy',
  })
})

await test('modern percentages remain unclamped and only valid positive spans get durations', () => {
  const result = parseSuperGrokBilling({ config: {
    creditUsagePercent: 125.5,
    currentPeriod: { type: 'USAGE_PERIOD_TYPE_MONTHLY', start: END, end: START },
  } })
  assert.deepEqual(result.windows, [{
    kind: 'other',
    usedPercent: 125.5,
    resetsAt: Date.parse(START),
  }])
  assert.equal(result.unknown, false)
  assert.deepEqual(parseSuperGrokBilling({ config: { creditUsagePercent: 0 } }).windows,
    [{ kind: 'other', usedPercent: 0 }])
  assert.deepEqual(parseSuperGrokBilling({ config: {
    creditUsagePercent: 4,
    currentPeriod: { start: 'not-a-date', end: '' },
  } }).windows, [{ kind: 'other', usedPercent: 4 }])
})

await test('a current period without a usable percentage is unknown, never invented zero usage', () => {
  for (const creditUsagePercent of [undefined, null, '12', NaN, Infinity, -Infinity]) {
    const result = parseSuperGrokBilling({ config: {
      creditUsagePercent,
      currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: START, end: END },
      monthlyLimit: { val: 1000 },
      used: { val: 100 },
    } })
    assert.deepEqual(result.windows, [])
    assert.equal(result.unknown, true)
    assert.equal(result.windows[0]?.usedPercent, undefined)
  }
})

await test('negative and nonfinite modern percentages are invalid', () => {
  for (const creditUsagePercent of [-1, NaN, Infinity, -Infinity]) {
    const result = parseSuperGrokBilling({ config: { creditUsagePercent } })
    assert.deepEqual(result, { windows: [], unknown: true })
  }
})

await test('null or malformed payloads/configs stay unknown while JWT plan fallback remains available', () => {
  const accessToken = syntheticJwt({ tier: 3 })
  for (const payload of [null, undefined, 42, 'bad', [], { config: null }, { config: 'bad' }]) {
    assert.deepEqual(parseSuperGrokBilling(payload, accessToken), {
      windows: [], unknown: true, plan: 'X Premium',
    })
  }
  assert.deepEqual(parseSuperGrokBilling({ config: null }), { windows: [], unknown: true })
})

await test('legacy cents derive monthly usage, reset, and missing-used is unknown', () => {
  const billingPeriodEnd = '2030-02-01T00:00:00Z'
  assert.deepEqual(parseSuperGrokBilling({ config: {
    monthlyLimit: { val: 10000 }, used: { val: 1250 }, billingPeriodEnd,
  } }), {
    windows: [{ kind: 'other', label: 'monthly', usedPercent: 12.5, resetsAt: Date.parse(billingPeriodEnd) }],
    unknown: false,
  })
  // A limit without a usage counter is unknown usage, never "0% used".
  for (const config of [{ monthlyLimit: { val: 10000 } }, { monthlyLimit: { val: 10000 }, used: null }]) {
    assert.deepEqual(parseSuperGrokBilling({ config }), { windows: [], unknown: true })
  }
  assert.equal(parseSuperGrokBilling({ config: {
    monthlyLimit: { val: 100 }, used: { val: 250 },
  } }).windows[0].usedPercent, 250, 'legacy percentage is not display-clamped either')
})

await test('legacy windows require a positive finite limit and finite nonnegative used cents', () => {
  for (const val of [undefined, null, 0, -1, NaN, Infinity, '100']) {
    assert.deepEqual(parseSuperGrokBilling({ config: { monthlyLimit: { val }, used: { val: 1 } } }),
      { windows: [], unknown: true })
  }
  for (const val of [-1, null, NaN, Infinity, '1']) {
    assert.deepEqual(parseSuperGrokBilling({ config: { monthlyLimit: { val: 100 }, used: { val } } }),
      { windows: [], unknown: true })
  }
  assert.deepEqual(parseSuperGrokBilling({ config: { used: { val: 0 } } }), { windows: [], unknown: true })
})

await test('all numeric JWT tiers, unknown integers, and malformed claims follow display-only mapping', () => {
  const names = ['Free', 'SuperGrok', 'X Basic', 'X Premium', 'X Premium+',
    'SuperGrok Heavy', 'SuperGrok Lite', 'SuperGrok Plus']
  for (const [tier, name] of names.entries()) assert.equal(grokTierName(syntheticJwt({ tier })), name)
  assert.equal(grokTierName(syntheticJwt({ tier: 42 })), '42')
  assert.equal(grokTierName(syntheticJwt({ tier: -8 })), '-8')
  for (const claims of [{}, { tier: '1' }, { tier: 1.5 }, { tier: null }, [], null]) {
    assert.equal(grokTierName(syntheticJwt(claims)), undefined)
  }
  for (const token of [undefined, null, '', 'not-a-jwt', 'a.b', 'a..c', 'a.b.c', 'a.b.c.d']) {
    assert.equal(grokTierName(token), undefined)
  }
})

await test('response plan wins after sanitization; blank response plans fall back to the JWT tier', () => {
  const accessToken = syntheticJwt({ tier: 5 })
  assert.equal(parseSuperGrokBilling(null, accessToken).plan, 'SuperGrok Heavy')
  assert.equal(parseSuperGrokBilling({ subscriptionTier: '  X Premium+\n  ' }, accessToken).plan, 'X Premium+')
  for (const subscriptionTier of ['', ' \u0000\n ', 42, null]) {
    assert.equal(parseSuperGrokBilling({ subscriptionTier }, accessToken).plan, 'SuperGrok Heavy')
  }
  assert.equal(parseSuperGrokBilling({ subscriptionTier: 'X'.repeat(160) }).plan, 'X'.repeat(80))
  assert.equal(parseSuperGrokBilling(null, syntheticJwt({ tier: 99 })).plan, '99')
})

await test('JSON output contains neither the access token nor unrelated JWT/payload secrets', () => {
  const secret = 'SYNTHETIC_JWT_SECRET_DO_NOT_LEAK'
  const accessToken = syntheticJwt({ tier: 5, secret, sub: 'synthetic-private-subject' })
  const result = parseSuperGrokBilling({
    privateNote: secret,
    config: { creditUsagePercent: 12 },
  }, accessToken)
  const json = JSON.stringify(result)
  for (const sensitive of [secret, accessToken, accessToken.split('.')[1], 'synthetic-private-subject']) {
    assert.equal(json.includes(sensitive), false)
  }
  assert.deepEqual(result, {
    windows: [{ kind: 'other', usedPercent: 12 }], unknown: false, plan: 'SuperGrok Heavy',
  })
})
