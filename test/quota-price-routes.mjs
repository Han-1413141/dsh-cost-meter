import assert from 'node:assert/strict'
import { quotaPriceRoutes } from '../lib/quota-price-routes.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'

function test(name, run) {
  run()
  console.log('[ok] quota routes: ' + name)
}

function host(routes) {
  const providers = {}, settings = { shared: { providers } }, rows = [], config = []
  let reads = 0
  for (const [id, name, baseURL, own] of routes) {
    rows.push({ id, name })
    const profile = { baseURL, get apiKeyEnv() { reads++; throw Error() }, get headers() { reads++; throw Error() } }
    if (own) settings[id] = profile
    else providers[id] = profile
    config.push({ provider: id, settingsNs: own ? id : 'shared', settingsPath: own ? [] : ['providers', id] })
  }
  const calls = []
  const llm = {
    listProviders: () => rows, listConfigurableProviders: () => config,
    listModels() { reads++; throw Error() }, discoverModels() { reads++; throw Error() },
  }
  return {
    get(name) {
      if (name === 'llm') return llm
      if (name === 'settings') return { get(ns) { calls.push(ns); return settings[ns] } }
      if (name === 'agentDefaultModel') return { currentSelection: () => ({
        provider: 'team', model: 'openai/gpt:latest', reasoningEffort: 'high',
      }) }
      reads++
    },
    calls, check: () => assert.equal(reads, 0),
  }
}

test('disabled sources do not consult any host service', () => {
  let count = 0
  assert.deepEqual(quotaPriceRoutes({ get() { count++ } }, { codingPlans: { codex: { enabled: true } },
    customBalances: [{ enabled: false }], gatewayQuotas: { sources: [{}] } }), { routes: {} })
  assert.equal(count, 0)
})

test('explicit custom bindings survive save and reload for fixed and manual balances', () => {
  const ctx = host([['other', 'Other', 'https://api.openai.com/v1'], ['selected', 'Selected', 'https://relay.example/v1']])
  const entry = { label: 'Other', enabled: true, display: 'both', refreshMinutes: 15, channels: ['selected'], extract: {} }
  const saved = applyConfigPatch(sanitizeConfig({}), { customBalances: [
    { ...entry, adapter: 'openai-credits', request: { url: 'https://api.openai.com/v1/organization/costs' } },
    { ...entry, adapter: 'manual-quota', request: { url: '' }, quotaReading: { remaining: 5, total: 10, observedAt: Date.now() } },
  ] })
  assert.deepEqual(saved.errors, [])
  for (const config of [saved.config, sanitizeConfig(saved.config)]) {
    assert.deepEqual(quotaPriceRoutes(ctx, config).routes, { 'custom:0': ['selected'], 'custom:1': ['selected'] })
  }
})

test('wallets route by service domain before labels and preserve real provider IDs', () => {
  const ctx = host([
    ['team', 'Custom', 'https://api.modelgo.ai/v1?private=hidden'],
    ['team-cn', 'ModelGo', 'https://api.modelgo.com/v1'],
    ['llm-modelgo', 'ModelGo', 'https://api.modelgo.ai.example/v1'],
    ['unrelated', 'ModelGo', 'https://notmodelgo.ai/v1'],
    ['openai-codex', 'ChatGPT', 'https://api.modelgo.ai/v1'],
    ['other', 'Other', 'https://openrouter.ai/api/v1', true],
    ['llm-siliconflow', 'SiliconFlow'], ['tp', 'TokenPlus'],
  ])
  const codingPlans = Object.fromEntries(['modelgo', 'modelgo-cn', 'openrouter', 'siliconflow', 'tokenplus', 'kimi'].map(id => [id, { enabled: true }]))
  assert.deepEqual(quotaPriceRoutes(ctx, { codingPlans }), {
    routes: { 'plan:modelgo': ['team'], 'plan:modelgo-cn': ['team-cn'], 'plan:openrouter': ['other'], 'plan:siliconflow': ['llm-siliconflow'], 'plan:tokenplus': ['tp'] },
    selection: { provider: 'team', model: 'openai/gpt:latest' },
  })
  assert.deepEqual(ctx.calls, ['shared', 'other'])
  ctx.check()
})

test('explicit custom channels win, gateways are port-specific and dashboards are fallback evidence', () => {
  const ctx = host([
    ['llm-custom', 'Channel', 'https://example.net/v1'],
    ['a', 'Main', 'http://127.0.0.1:8800/v1'],
    ['b', 'Main', 'http://127.0.0.1:8801/v1'],
    ['c', 'Third', 'http://localhost:8801/v1'],
    ['s', 'Subscription', 'https://example.net/v1'],
  ])
  const config = {
    planBilling: { providers: { s: 'plan' } },
    customBalances: [
      { enabled: false },
      { enabled: true, channels: ['custom'], request: { url: 'http://localhost:8801/credits' } },
      { enabled: true, request: { url: 'https://site.example/account' }, dashboardUrl: 'https://example.net/ui' },
      { enabled: true, channels: ['unknown'], label: 'Channel' },
      { enabled: true, request: { url: 'https://private@example.net' } },
    ],
    gatewayQuotas: { sources: [
      { id: 'office', enabled: true, label: 'Main', baseURL: 'http://localhost:8801' },
      { id: 'off', enabled: false, baseURL: 'http://localhost:8800' },
      { id: 'a', enabled: true, label: 'Main', baseURL: 'http://localhost:8802' },
    ] },
  }
  assert.deepEqual(quotaPriceRoutes(ctx, config).routes, {
    'custom:1': ['llm-custom'], 'custom:2': ['llm-custom'], 'gateway:office': ['b'],
  })
  ctx.check()
})

test('older host with no directory metadata uses exact names only', () => {
  const ctx = { get: key => key === 'llm' ? { listProviders: () => [{ id: 'proxy', name: 'ModelGo' }, { id: 'other', name: 'ModelGo Plus' }] } : undefined }
  const config = { codingPlans: { modelgo: { enabled: true } } }
  assert.deepEqual(quotaPriceRoutes(ctx, config), { routes: { 'plan:modelgo': ['proxy'] } })
  assert.deepEqual(quotaPriceRoutes({}, config), { routes: {} })
})

test('explicit mappings read only the linked provider to find models before their first call', () => {
  const ctx = host([['test-channel', 'Example', 'https://example.net/v1'], ['unlinked', 'Unlinked', 'https://other.example.net/v1', true]])
  ctx.get('settings').get('shared').providers['test-channel'].models = [{ id: 'vendor/chat:latest' }, { id: 'https://redacted.invalid' }]
  ctx.calls.length = 0
  const config = { customBalances: [{ enabled: true, channels: ['llm-test-channel'] }] }
  const info = quotaPriceRoutes(ctx, config)
  assert.deepEqual(info.routes, { 'custom:0': ['test-channel'] })
  assert.deepEqual(info.priceModels, ['test-channel:vendor/chat:latest'])
  assert.deepEqual(ctx.calls, ['shared'])
  ctx.check()
})

test('installed defaults require a live provider and cannot override a configured endpoint', () => {
  const llm = {
    listProviders: () => [{ id: 'choice' }, { id: 'openrouter' }],
    listConfigurableProviders: () => ['choice', 'openrouter', 'dormant'].map(provider => ({
      provider, settingsNs: 'provider', settingsPath: ['providers', provider], defaultBaseURL: 'https://openrouter.ai/api/v1',
    })),
  }
  const settings = { get: () => ({ providers: {
    [Symbol.for('cosmokit.volatile.write')]: true, get: () => ({ openrouter: { baseURL: 'https://relay.example/v1' } }),
  } }) }
  const ctx = { get: key => ({ llm, settings })[key] }
  assert.deepEqual(quotaPriceRoutes(ctx, { codingPlans: { openrouter: { enabled: true } } }),
    { routes: { 'plan:openrouter': ['choice'] } })
})
