import assert from 'node:assert/strict'
import { queryAntigravityAcpQuota, parseAntigravityAcpGroups, maskAccountLabel, visibleAntigravityAcpQuota } from '../lib/antigravity-acp-quota.js'
import { gatewaySourceFingerprint, gatewaySourceUsesVar } from '../lib/gateway-quotas.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const source = sanitizeConfig({
  gatewayQuotas: {
    sources: [{
      type: 'antigravity-acp',
      id: 'antigravity-acp',
      label: 'Antigravity ACP',
      baseURL: '',
      enabled: true,
      display: 'both',
      refreshMinutes: 15,
      includeProviders: ['antigravity'],
      allowedHosts: [],
      allowInsecureHttp: false,
    }],
  },
}).gatewayQuotas.sources[0]

assert.equal(source.type, 'antigravity-acp')
assert.equal(source.baseURL, '')
assert.deepEqual(source.includeProviders, ['antigravity'])
assert.equal(gatewaySourceUsesVar(source, 'ANY_VAR'), false)
assert.equal(
  gatewaySourceFingerprint(source, false),
  gatewaySourceFingerprint({ ...source, antigravityOnlyGemini: true }, false),
  'toggling antigravityOnlyGemini on antigravity-acp should keep the cached snapshot valid',
)
const patched = applyConfigPatch(sanitizeConfig({}), { gatewayQuotas: { sources: [source] } })
assert.deepEqual(patched.errors ?? [], [])
assert.equal((patched.config ?? patched).gatewayQuotas.sources[0].type, 'antigravity-acp')

const base = {
  id: source.id,
  type: source.type,
  label: source.label,
  status: 'loading',
  message: '',
  fetchedAt: 0,
  attemptedAt: 0,
  serverVersion: '',
  keyConfigured: false,
  keySource: 'none',
  accounts: [],
  unsupportedProviders: [],
}

// 1. Missing plugin service
{
  const res = await queryAntigravityAcpQuota({ get: () => undefined }, base, { source, locale: 'zh', now: () => 1700000000000 })
  assert.equal(res.status, 'error')
  assert.match(res.message, /dsh-bundle-antigravity-acp/)
  stateSchema.shape.gatewayQuotas.parse([res])
}

// 2. Missing official agy CLI
{
  const res = await queryAntigravityAcpQuota({
    get: name => name === 'antigravity' ? {
      listAccounts: async () => ({ activeAccountId: 'primary', accounts: [], cliInstalled: false }),
      readQuota: async () => { throw new Error('should not call readQuota') },
    } : undefined,
  }, base, { source, locale: 'en', now: () => 1700000000000 })
  assert.equal(res.status, 'error')
  assert.match(res.message, /agy CLI/)
  stateSchema.shape.gatewayQuotas.parse([res])
}

// An empty account list carries the sign-in instructions, even with the filter enabled.
{
  const service = { listAccounts: async () => ({ accounts: [], cliInstalled: true }), readQuota: assert.fail }
  const snapshot = await queryAntigravityAcpQuota({ get: () => service }, base, { source, locale: 'zh' })
  const filtered = visibleAntigravityAcpQuota(snapshot, { ...source, antigravityOnlyGemini: true })
  assert.match(filtered.message, /登录账号/)
}

// 3. Multi-account ordering, masking, percentage + count buckets, unready account skip, Gemini-only filter
{
  const reset = '2026-12-13T08:00:00Z'
  const quotaCalls = []
  const service = {
    listAccounts: async () => ({
      activeAccountId: 'acc-active',
      cliInstalled: true,
      accounts: [
        { id: 'acc-unready', alias: '', email: 'unready@example.invalid', system: false, active: false, ready: false },
        { id: 'acc-active', alias: '', email: 'ruta@example.invalid', system: true, active: true, ready: true },
        { id: 'acc-work', alias: 'Work Account', email: 'work@example.invalid', system: false, active: false, ready: true },
      ],
    }),
    readQuota: async req => {
      quotaCalls.push(req)
      if (req.accountId === 'acc-active') {
        return {
          status: 'ok',
          updatedAt: '2026-12-13T00:00:00Z',
          plan: 'Google AI Pro',
          groups: [
            {
              name: 'Gemini Models',
              models: ['gemini-4-neon', 'gemini-4-argon'],
              buckets: [
                { name: '5h', window: '5h', remainingFraction: 0.75, resetTime: reset, disabled: false },
                { name: 'Weekly', window: 'weekly', remainingPct: 60, resetTime: reset, disabled: false },
              ],
            },
            {
              name: 'Claude / GPT',
              models: ['claude-sonnet-4'],
              buckets: [
                { name: 'Daily Calls', window: 'daily', remainingAmount: 12, resetTime: reset, disabled: false },
                { name: 'Disabled', window: '5h', remainingFraction: 0, disabled: true },
              ],
            },
          ],
        }
      }
      return {
        status: 'ok',
        updatedAt: '2026-12-13T00:01:00Z',
        groups: [],
      }
    },
  }

  const ctx = { get: name => name === 'antigravity' ? service : undefined }
  const snap = await queryAntigravityAcpQuota(ctx, base, { source, force: true, locale: 'zh', now: () => 1700000000000 })
  stateSchema.shape.gatewayQuotas.parse([snap])

  // Active account first, unready skipped from readQuota
  assert.equal(quotaCalls.length, 2)
  assert.deepEqual(quotaCalls.map(c => c.accountId), ['acc-active', 'acc-work'])
  assert.equal(quotaCalls[0].force, true)
  assert.equal(snap.status, 'partial')
  assert.equal(snap.accounts.length, 3)

  const [active, unready, work] = snap.accounts
  assert.equal(active.provider, 'antigravity')
  assert.equal(active.label, 'r***@example.invalid')
  assert.equal(active.plan, 'Google AI Pro')
  assert.equal(active.status, 'ok')
  assert.equal(active.windows.length, 3)
  assert.deepEqual(active.windows.map(w => w.label), ['Gemini · 5h', 'Gemini · 7d', 'Claude/GPT · 24h'])
  assert.deepEqual(active.windows.slice(0, 2).map(w => [w.percent, w.periodHours]), [[25, 5], [40, 168]])
  assert.equal(active.windows[2].reading, '剩余 12')
  assert.equal(active.windows[2].percent, undefined)
  assert.equal(unready.status, 'error')
  assert.equal(unready.label, 'u***@example.invalid')
  assert.equal(work.label, 'Work Account')
  assert.equal(work.status, 'unknown')

  // Never leak raw emails or raw account IDs
  const serialized = JSON.stringify(snap)
  assert.doesNotMatch(serialized, /ruta@example|unready@example|work@example|acc-active|acc-unready|acc-work/)

  // Gemini-only filtering
  const geminiOnly = await queryAntigravityAcpQuota(ctx, base, {
    source: { ...source, antigravityOnlyGemini: true },
    locale: 'en',
    now: () => 1700000000000,
  })
  assert.equal(geminiOnly.accounts[0].windows.length, 2)
  assert.ok(geminiOnly.accounts[0].windows.every(w => w.scope === 'gemini'))

  // Deferred Gemini-only filtering projects cached windows in memory without re-querying
  const deferred = await queryAntigravityAcpQuota(ctx, base, {
    source: { ...source, antigravityOnlyGemini: true },
    locale: 'zh',
    deferGeminiFilter: true,
    now: () => 1700000000000,
  })
  assert.equal(deferred.accounts[0].windows.length, 3)
  const filteredView = visibleAntigravityAcpQuota(deferred, { ...source, antigravityOnlyGemini: true }, 'zh')
  stateSchema.shape.gatewayQuotas.parse([filteredView])
  assert.deepEqual(filteredView.accounts[0].windows.map(w => w.label), ['Gemini · 5h', 'Gemini · 7d'])
  const restoredView = visibleAntigravityAcpQuota(deferred, { ...source, antigravityOnlyGemini: false }, 'zh')
  assert.equal(restoredView, deferred)

  // Stale fallback when readQuota fails transiently
  const failingCtx = {
    get: name => name === 'antigravity' ? {
      listAccounts: async () => ({
        activeAccountId: 'acc-active',
        cliInstalled: true,
        accounts: [{ id: 'acc-active', alias: '', email: 'ruta@example.invalid', system: true, active: true, ready: true }],
      }),
      readQuota: async () => ({ status: 'error', updatedAt: '2026-12-13T00:05:00Z', groups: [], error: { code: 'request-failed', message: 'timeout' } }),
    } : undefined,
  }
  const stale = await queryAntigravityAcpQuota(failingCtx, base, {
    source,
    locale: 'zh',
    previousAccounts: snap.accounts,
    now: () => 1700000005000,
  })
  stateSchema.shape.gatewayQuotas.parse([stale])
  assert.equal(stale.status, 'stale')
  assert.equal(stale.accounts[0].status, 'stale')
  assert.equal(stale.accounts[0].windows.length, 3)
  const staleFiltered = visibleAntigravityAcpQuota(stale, { ...source, antigravityOnlyGemini: true }, 'zh')
  assert.equal(staleFiltered.status, 'stale')
  assert.deepEqual(staleFiltered.accounts[0].windows.map(w => w.label), ['Gemini · 5h', 'Gemini · 7d'])
}

// Upstream diagnostics may include identifiers or login URLs. Only local
// messages should reach the browser, including when account discovery fails.
{
  const diagnostic = 'private-id user@example.invalid https://example.invalid/verify'
  const reject = async () => { throw new Error(diagnostic) }
  const listAccounts = async () => ({
    accounts: [{ id: 'private-id', alias: 'private-id', ready: true }],
    cliInstalled: true,
  })
  for (const service of [
    { listAccounts: reject, readQuota: reject },
    { listAccounts, readQuota: reject },
    { listAccounts, readQuota: async () => ({
      status: 'error', error: { code: 'verification-required', message: diagnostic },
    }) },
  ]) {
    const result = await queryAntigravityAcpQuota({ get: () => service }, base, { source })
    assert.equal(result.status, 'error')
    assert.ok(result.message)
    assert.doesNotMatch(JSON.stringify(result), /private-id|example\.invalid/)
  }
}

// Unit checks for helpers
assert.equal(maskAccountLabel('alice@gmail.com', 'Account 1'), 'a***@gmail.com')
assert.equal(maskAccountLabel('Main Profile', 'Account 1'), 'Main Profile')
assert.equal(maskAccountLabel('', 'Account 1'), 'Account 1')
assert.equal(parseAntigravityAcpGroups([{ name: 'Other', buckets: [{ name: '5h', remainingPct: 50 }] }], { geminiOnly: true }).length, 0)
const compactWindows = parseAntigravityAcpGroups([
  {
    name: 'Gemini Models',
    buckets: [
      { name: 'Weekly', window: 'weekly', remainingPct: 80, resetTime: '2026-12-20T05:48:41Z' },
      { name: '5h', window: '5h', remainingPct: 75 },
    ],
  },
  {
    name: 'Claude and GPT Models',
    buckets: [
      { name: 'Weekly', window: 'weekly', remainingPct: 100, resetTime: '1970-01-01T00:00:00Z' },
      { name: '5h', window: '5h', remainingPct: 100, resetTime: '1970-01-01T00:00:00.000Z' },
    ],
  },
  {
    name: '',
    buckets: [{ name: '5h', window: '5h', remainingPct: 50 }],
  },
  {
    name: 'Models',
    buckets: [{ name: '5h', window: '5h', remainingPct: 50 }],
  },
], { locale: 'zh' })
assert.deepEqual(
  compactWindows.map(w => w.label),
  ['Gemini · 7d', 'Gemini · 5h', 'Claude/GPT · 7d', 'Claude/GPT · 5h', 'Antigravity · 5h', 'Models · 5h'],
)
assert.equal(compactWindows[0].resetsAt, '2026-12-20T05:48:41.000Z')
assert.equal(compactWindows[2].resetsAt, null, 'epoch-zero placeholder resetTime should be ignored')
assert.equal(compactWindows[3].resetsAt, null, 'epoch-zero placeholder resetTime should be ignored')

// Filtering out all windows of an account marks that account unknown while preserving schema validity
{
  const nonGeminiOnly = {
    ...base,
    status: 'ok',
    accounts: [{
      id: 'acc-1', provider: 'antigravity', label: 'Account 1', status: 'ok', message: '',
      windows: [{ id: 'claude:0:0:5', label: 'Claude/GPT · 5h', percent: 10, resetsAt: null, periodHours: 5, scope: 'claude' }],
    }],
  }
  const projected = visibleAntigravityAcpQuota(nonGeminiOnly, { ...source, antigravityOnlyGemini: true }, 'en')
  stateSchema.shape.gatewayQuotas.parse([projected])
  assert.equal(projected.status, 'partial')
  assert.equal(projected.accounts[0].status, 'unknown')
  assert.equal(projected.accounts[0].windows.length, 0)
}

console.log('[ok] antigravity-acp-quota: Host Cordis adapter, masking, percentage/count buckets, Gemini filter and stale fallback')
