// Sequential plain assertions: runs directly and through test/verify.mjs.
const test = async (name, body) => { await body(); console.log('[ok] ' + name) }
import assert from 'node:assert/strict'

import {
  querySuperGrokGatewayQuota,
  superGrokSampleWindows,
} from '../lib/supergrok-gateway.js'
import {
  parseSubscriptionsWindows,
  readSubscriptionsQuota,
} from '../lib/subscriptions-quota.js'
import {
  applyConfigPatch,
  defaultConfig,
  sanitizeConfig,
} from '../lib/store.js'
import {
  billingClassOf,
  enabledPlanSetOf,
  planProviderIdOf,
} from '../lib/plan-billing.js'
import { stateSchema, TYPERT } from '../lib/typert.host.js'
import {
  emptyGatewayQuota,
  gatewaySourceUsesVar,
} from '../lib/gateway-quotas.js'

const WEEK_RESET_MS = Date.parse('2026-12-13T00:00:00.000Z')
const MONTH_RESET_MS = Date.parse('2027-01-01T00:00:00.000Z')
const FETCHED_AT_MS = Date.parse('2026-12-06T10:00:00.000Z')

function configWithSuperGrok() {
  return sanitizeConfig({
    gatewayQuotas: {
      sources: [{
        id: 'supergrok',
        type: 'supergrok',
        label: 'SuperGrok',
        baseURL: 'https://must-not-be-stored.example/',
        enabled: true,
        display: 'both',
        refreshMinutes: 15,
        includeProviders: ['codex', 'claude'],
        allowedHosts: [],
        allowInsecureHttp: false,
        managementKey: 'synthetic-config-secret',
      }],
    },
  })
}

function superGrokBase(config = configWithSuperGrok()) {
  return emptyGatewayQuota(config.gatewayQuotas.sources[0])
}

await test('supergrok config is canonical, validated, secret-free, and accepted by state schemas', () => {
  const config = configWithSuperGrok()
  assert.equal(config.gatewayQuotas.sources.length, 1)
  const source = config.gatewayQuotas.sources[0]
  assert.equal(source.type, 'supergrok')
  assert.equal(source.baseURL, '', 'native auth has no configurable gateway URL')
  assert.deepEqual(source.includeProviders, ['xai'], 'native SuperGrok is only the xAI display provider')
  assert.doesNotMatch(JSON.stringify(source), /synthetic-config-secret/)
  assert.equal(gatewaySourceUsesVar(source, 'CLIPROXYAPI_MANAGEMENT_KEY_SUPERGROK'), false)

  const accepted = applyConfigPatch(config, { gatewayQuotas: { sources: [source] } })
  assert.deepEqual(accepted.errors, [])
  assert.equal(accepted.config.gatewayQuotas.sources[0].type, 'supergrok')
  assert.deepEqual(accepted.config.gatewayQuotas.sources[0].includeProviders, ['xai'])

  const badUrl = applyConfigPatch(config, {
    gatewayQuotas: { sources: [{ ...source, baseURL: 'https://not-native.example' }] },
  })
  assert.ok(badUrl.errors.length > 0, 'a native source must reject a non-empty baseURL')
  const badProviders = applyConfigPatch(config, {
    gatewayQuotas: { sources: [{ ...source, includeProviders: ['claude'] }] },
  })
  assert.ok(badProviders.errors.length > 0, 'a native source must reject non-xAI providers')

  stateSchema.shape.config.parse(accepted.config)
  stateSchema.shape.gatewayQuotas.parse([superGrokBase(config)])
})

await test('querySuperGrokGatewayQuota maps a native success to one stable secret-free xAI account', async () => {
  const native = {
    status: 'ok',
    account: 'person@example.test',
    plan: 'SuperGrok Heavy',
    message: '',
    fetchedAt: FETCHED_AT_MS,
    windows: [
      {
        kind: 'weekly',
        label: 'weekly',
        usedPercent: 25.56,
        durationMs: 7 * 86400_000,
        resetsAt: WEEK_RESET_MS,
      },
      {
        kind: 'other',
        label: 'monthly',
        usedPercent: 75,
        durationMs: 30 * 86400_000,
        resetsAt: MONTH_RESET_MS,
      },
    ],
    accessToken: 'synthetic-access-token',
    refreshToken: 'synthetic-refresh-token',
    expiresAt: Date.parse('2026-12-06T11:00:00.000Z'),
  }
  let reads = 0
  const snapshot = await querySuperGrokGatewayQuota({
    async readQuota() {
      reads++
      return native
    },
  }, superGrokBase(), { locale: 'en' })

  assert.equal(reads, 1)
  assert.equal(snapshot.status, 'ok')
  assert.equal(snapshot.fetchedAt, FETCHED_AT_MS)
  assert.ok(Number.isFinite(snapshot.attemptedAt))
  assert.deepEqual(snapshot.unsupportedProviders, [])
  assert.equal(snapshot.accounts.length, 1)
  const account = snapshot.accounts[0]
  assert.equal(account.id, 'supergrok:default')
  assert.equal(account.provider, 'xai')
  assert.equal(account.label, 'person@example.test')
  assert.equal(account.status, 'ok')
  assert.equal(account.plan, 'SuperGrok Heavy')
  assert.deepEqual(account.windows, [
    {
      id: 'weekly:0',
      label: 'weekly',
      percent: 25.56,
      resetsAt: '2026-12-13T00:00:00.000Z',
      periodHours: 168,
      scope: '',
    },
    {
      id: 'other:1',
      label: 'monthly',
      percent: 75,
      resetsAt: '2027-01-01T00:00:00.000Z',
      periodHours: 720,
      scope: '',
    },
  ])
  assert.doesNotMatch(JSON.stringify(snapshot), /synthetic-access-token|synthetic-refresh-token/)
  assert.equal(account.accessToken, undefined)
  assert.equal(account.refreshToken, undefined)
  assert.equal(account.expiresAt, undefined)
  stateSchema.shape.gatewayQuotas.parse([snapshot])

  // Windows without an upstream label carry only a kind id, so the client
  // localizes them in the UI language instead of the host locale.
  const unlabeled = await querySuperGrokGatewayQuota({
    async readQuota() {
      return { ...native, windows: native.windows.map(({ label: _label, ...rest }) => rest) }
    },
  }, superGrokBase(), { locale: 'zh' })
  assert.deepEqual(unlabeled.accounts[0].windows.map(row => [row.id, row.label]), [['weekly', ''], ['monthly', '']])
  stateSchema.shape.gatewayQuotas.parse([unlabeled])
})

await test('querySuperGrokGatewayQuota distinguishes unknown, LKG fallback, sanitized errors, and logout', async () => {
  const base = superGrokBase()
  const query = result => querySuperGrokGatewayQuota({
    readQuota: async () => result,
  }, base, { locale: 'en', previousAccounts: result.previousAccounts })

  const unknown = await query({
    status: 'unknown',
    message: 'Quota is temporarily unknown',
    windows: [],
  })
  assert.equal(unknown.status, 'ok')
  assert.equal(unknown.accounts.length, 1)
  assert.equal(unknown.accounts[0].id, 'supergrok:default')
  assert.equal(unknown.accounts[0].provider, 'xai')
  assert.equal(unknown.accounts[0].label, 'SuperGrok')
  assert.equal(unknown.accounts[0].status, 'unknown')
  assert.deepEqual(unknown.accounts[0].windows, [])
  assert.equal(unknown.fetchedAt, unknown.attemptedAt)

  const previousAccounts = [{
    id: 'supergrok:default',
    provider: 'xai',
    label: 'Previous',
    status: 'ok',
    message: '',
    windows: [{ id: 'weekly:0', label: 'weekly', percent: 10, resetsAt: '', periodHours: 168, scope: '' }],
  }]
  const unknownWithPrevious = await query({
    status: 'unknown',
    message: 'Still unknown',
    windows: [],
    previousAccounts,
  })
  assert.equal(unknownWithPrevious.status, 'error', 'an error lets the shared cache retain generic LKG data')
  assert.equal(unknownWithPrevious.message, 'Still unknown')
  assert.deepEqual(unknownWithPrevious.accounts, [])
  assert.equal(unknownWithPrevious.fetchedAt, 0)

  const failed = await query({
    status: 'error',
    message: '\n failed\u0000\r\n' + 'x'.repeat(600) + '\n',
    retryAt: FETCHED_AT_MS + 30_000,
    windows: [],
    accessToken: 'synthetic-error-secret',
  })
  assert.equal(failed.status, 'error')
  assert.equal(failed.message, `failed ${'x'.repeat(493)}`, 'control characters are collapsed and messages are bounded')
  assert.equal(failed.retryAt, FETCHED_AT_MS + 30_000)
  assert.deepEqual(failed.accounts, [])
  assert.equal(failed.fetchedAt, 0)
  assert.doesNotMatch(JSON.stringify(failed), /synthetic-error-secret|[\u0000-\u001f\u007f]/)

  const off = await query({
    status: 'off',
    code: 'disconnected',
    message: 'Logged out\n',
    account: 'removed@example.test',
    accessToken: 'synthetic-logout-secret',
    windows: [],
    previousAccounts,
  })
  assert.equal(off.status, 'off')
  assert.equal(off.message, '', 'the sign-in panel renders the localized disconnected state itself')
  assert.deepEqual(off.accounts, [], 'logout never retains an authenticated account')
  assert.equal(off.fetchedAt, 0)
  assert.deepEqual(off.unsupportedProviders, [])
  assert.doesNotMatch(JSON.stringify(off), /removed@example\.test|synthetic-logout-secret/)
})

await test('superGrokSampleWindows maps weekly and monthly source labels to canonical sample windows', () => {
  const sampled = superGrokSampleWindows([
    {
      status: 'unknown',
      windows: [{ id: 'weekly:old', label: 'weekly', percent: 99, resetsAt: '' }],
    },
    {
      status: 'ok',
      windows: [
        { id: 'weekly:0', label: 'Weekly quota', percent: 25.6, resetsAt: '2026-12-13T00:00:00.000Z' },
        { id: 'other:1', label: 'monthly', percent: 75, resetsAt: '2027-01-01T00:00:00.000Z' },
        { id: 'broken', label: 'broken', percent: Number.NaN, resetsAt: '' },
      ],
    },
  ])
  assert.deepEqual(sampled, {
    weekly: { percent: 25.6, resetsAt: '2026-12-13T00:00:00.000Z' },
    monthly: { percent: 75, resetsAt: '2027-01-01T00:00:00.000Z' },
  })
  assert.equal(superGrokSampleWindows([{ status: 'unknown', windows: [] }]), null)
})

await test('parseSubscriptionsWindows preserves monthly source labels and scoped labels', () => {
  const windows = parseSubscriptionsWindows([
    {
      kind: 'other',
      label: 'monthly',
      usedPercent: 12.34,
      resetsAt: MONTH_RESET_MS,
    },
    {
      kind: 'weekly',
      scope: 'Heavy',
      label: 'weekly quota',
      usedPercent: 40,
      resetsAt: WEEK_RESET_MS,
    },
  ], 'en')
  assert.deepEqual(windows, [
    {
      id: 'other:0',
      label: 'monthly',
      percent: 12.34,
      resetsAt: '2027-01-01T00:00:00.000Z',
      periodHours: null,
      scope: '',
    },
    {
      id: 'weekly:heavy:1',
      label: 'Heavy · weekly quota',
      percent: 40,
      resetsAt: '2026-12-13T00:00:00.000Z',
      periodHours: 168,
      scope: 'Heavy',
    },
  ])
})

await test('readSubscriptionsQuota excludes only xAI/Grok and never exposes raw account keys', async () => {
  const grokKey = 'synthetic-grok-raw-account-key'
  const claudeKey = 'synthetic-claude-raw-account-key'
  const source = sanitizeConfig({
    gatewayQuotas: {
      sources: [{
        id: 'subscriptions',
        type: 'subscriptions',
        label: 'Subscriptions',
        includeProviders: ['xai', 'claude'],
      }],
    },
  }).gatewayQuotas.sources[0]
  const calls = []
  const rpc = {
    async call(channel, method, payload) {
      assert.equal(channel, '/api')
      calls.push({ method, payload })
      if (method === 'subscriptions-auth.status') {
        return {
          ok: true,
          value: {
            providers: {
              grok: {
                enabled: true,
                accounts: [{ key: grokKey, account: 'grok@example.test', isDefault: true }],
              },
              claude: {
                enabled: true,
                accounts: [{ key: claudeKey, account: 'claude@example.test', isDefault: true }],
              },
            },
          },
        }
      }
      if (method === 'subscriptions-auth.usage') {
        assert.equal(payload.provider, 'claude', 'excluded Grok must not even be queried')
        assert.equal(payload.account, claudeKey, 'the raw key is used only inside the authenticated RPC')
        return {
          ok: true,
          value: {
            supported: true,
            plan: 'Max',
            windows: [{ kind: 'weekly', scope: 'Opus', usedPercent: 45, resetsAt: WEEK_RESET_MS }],
          },
        }
      }
      throw new Error(`unexpected RPC method: ${method}`)
    },
  }

  const snapshot = await readSubscriptionsQuota(emptyGatewayQuota(source), {
    rpc,
    source,
    locale: 'en',
    excludeProviders: ['xai'],
  })
  assert.equal(snapshot.status, 'ok')
  assert.equal(snapshot.accounts.length, 1)
  assert.equal(snapshot.accounts[0].provider, 'claude')
  assert.equal(snapshot.accounts[0].label, 'claude@example.test')
  assert.equal(snapshot.accounts[0].windows[0].label, 'Opus · 7d')
  assert.equal(calls.filter(call => call.method === 'subscriptions-auth.status').length, 1)
  assert.equal(calls.filter(call => call.method === 'subscriptions-auth.usage').length, 1)
  assert.doesNotMatch(JSON.stringify(snapshot), /synthetic-grok-raw-account-key|synthetic-claude-raw-account-key/)
  stateSchema.shape.gatewayQuotas.parse([snapshot])
})

await test('explicit Grok routes are SuperGrok Plan while ordinary xAI usage remains API', () => {
  const config = defaultConfig()
  const enabledPlans = enabledPlanSetOf(config)
  assert.equal(config.planBilling.providers.supergrok, 'plan')
  assert.equal(planProviderIdOf('grok', config.planBilling, 'grok-4'), 'supergrok')
  assert.equal(
    billingClassOf('grok', 'grok-4', config.planBilling, enabledPlans, config.prices),
    'plan',
  )

  assert.equal(planProviderIdOf('xai', config.planBilling, 'grok-4'), null)
  assert.equal(
    billingClassOf('xai', 'grok-4', config.planBilling, enabledPlans, config.prices),
    'api',
    'the SuperGrok family must not reclassify every xAI API call',
  )

  const modelOverride = {
    ...config.planBilling,
    models: { ...config.planBilling.models, 'grok:grok-4': 'api' },
  }
  assert.equal(
    billingClassOf('grok', 'grok-4', modelOverride, enabledPlans, config.prices),
    'api',
    'an explicit per-model API classification still wins over the Plan family',
  )
})

await test('TYPERT exposes superGrokAuth with strict codecs and a secret-free status result', () => {
  const invocation = TYPERT.invocations.find(row => row.method === 'superGrokAuth')
  assert.ok(invocation, 'superGrokAuth invocation is registered')
  assert.equal(invocation.result.mode, 'strict')
  assert.equal(invocation.result.typeSymbol, 'dsh-cost-meter#SuperGrokAuthState')
  assert.equal(typeof invocation.result.create, 'function')
  assert.equal(invocation.result.create(), invocation.result.schema)
  assert.equal(invocation.parameters.length, 1)
  assert.equal(invocation.parameters[0].codec.mode, 'strict')
  assert.deepEqual(invocation.parameters[0].codec.create().parse({ action: 'status' }), { action: 'status' })
  assert.throws(() => invocation.parameters[0].codec.create().parse({ action: 'invalid' }))

  const status = {
    available: true,
    connected: true,
    busy: false,
    phase: 'idle',
    account: 'person@example.test',
    expiresAt: Date.parse('2026-12-06T11:00:00.000Z'),
    authorizeUrl: '',
    code: 'connected',
    message: '',
  }
  assert.deepEqual(invocation.result.create().parse(status), status)
  assert.throws(() => invocation.result.create().parse({ ...status, code: 7 }))
  assert.doesNotMatch(JSON.stringify(status), /accessToken|refreshToken|clientSecret/i)
  assert.throws(() => invocation.result.create().parse({ ...status, phase: 'finished' }))
})
