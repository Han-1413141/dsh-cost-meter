// Synthetic store and network only. Exercise the actual public host adapter.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createQuotaModelAccess } from '../lib/quota-model-access.js'
import { codexModelAccess } from '../lib/codex-model-access.js'
import { QUOTA_MODEL_CATALOG } from '../lib/quota-model-catalog.js'
import { validModelResult, validModelId } from '../lib/quota-model-wire.js'
import { billingClassOf, planProviderIdOf } from '../lib/plan-billing.js'
import { apply as standalone } from '../plugins/dsh-model-connect/lib/index.js'

const secret = randomUUID()
const modelgo = 'DSH_COST_METER_MODEL_MODELGO_API_KEY'
const call = (action, details = {}) => ({ action, preset: 'modelgo', accountId: 'default', ...details })
const add = (models, details) => call('connect', { models, ...details })
const profile = (apiKeyEnv = modelgo) => ({
  apiKeyEnv, api: 'openai-completions', baseURL: 'https://api.modelgo.ai/v1',
  models: [{ id: 'existing', maxTokens: 128 }],
})

function fixture() {
  const providers = {}, values = new Map(), saved = [], config = {}
  const writes = [], requests = [], credentials = {
    async describe(ref) { return { configured: values.has(ref), writable: true, source: 'file' } },
    async resolve(ref) { return values.has(ref) ? { value: values.get(ref) } : undefined },
    async set(ref, value) { values.set(ref, value); writes.push(ref) },
    async unset(ref) { values.delete(ref) },
  }
  const settings = {
    revision: 23, writable: true,
    describe(options) {
      assert.equal(options.redactSecrets, true)
      return [{ ns: 'llm-pi-ai', revision: settings.revision, value: { providers }, user: { providers } }]
    },
    async mutate(ns, [op], rev) {
      assert.equal(ns, 'llm-pi-ai')
      assert.equal(rev, settings.revision)
      assert.equal(op.path[0], 'providers')
      assert.equal(op.op, 'set')
      const [, provider, field] = op.path
      if (field) {
        assert.equal(field, 'models')
        providers[provider].models = op.value
      } else providers[provider] = op.value
      settings.revision++
    },
  }
  const llm = {
    listProviders: () => Object.keys(providers).map(id => ({ id })),
    listConfigurableProviders: () => [...new Set(['opencode-go', ...Object.keys(providers)])]
      .map(provider => ({ provider, settingsNs: 'llm-pi-ai', settingsPath: ['providers', provider] })),
    discoverModels: async () => [{ id: 'native' }],
  }
  const services = { settings, llm, credentials }
  const ctx = { get: name => services[name], effect() {}, provide(name, value) { services[name] = value } }
  const adapter = createQuotaModelAccess({
    ctx, config: () => config, onSaved: account => saved.push(account),
    fetchImpl: async (url, init) => { requests.push({ url, init }); return f.response() },
  })
  const f = { ctx, values, saved, writes, requests, config, providers, credentials, settings,
    async run(body) {
      const result = await adapter(body)
      assert.ok(validModelResult(result))
      assert.ok(!JSON.stringify([result, providers, config]).includes(secret))
      return result
    },
  }
  return f
}

{
  const f = fixture(), provider = 'openai-codex'
  assert.equal(billingClassOf(provider, 'gpt-5.4', {}, new Set()), 'plan')
  assert.equal(billingClassOf('openai', 'gpt-5.4', {}, new Set()), 'api')
  assert.equal(billingClassOf(provider, 'gpt-5.4', { providers: { codex: 'api' } }, new Set()), 'api')
  assert.equal(billingClassOf(provider, 'gpt-5.4', { models: { 'openai-codex:gpt-5.4': 'api' } }, new Set()), 'api')
  const llm = f.ctx.get('llm')
  let verified = true, grant = true
  const spec = { provider, declared: false, settingsNs: 'llm-pi-ai', settingsPath: ['providers', provider] }
  llm.listConfigurableProviders = () => [spec]
  llm.discoverModels = async (ns, body) => {
    assert.equal(ns, 'llm-pi-ai')
    assert.deepEqual(body, { provider })
    return [{ id: 'first' }, { id: 'second' }, { id: '../unsafe' }]
  }
  f.credentials.describeRecord = async () => ({ configured: true, kind: grant ? 'grant' : 'api-key' })
  const run = async (action, extra) => {
    const result = await codexModelAccess(f.ctx, call(action, { preset: provider, ...extra }), () => verified)
    assert.ok(validModelResult(result))
    return result
  }
  const addOne = (id, extra) => run('connect', { models: [id], ...extra })
  assert.deepEqual((await run('status')).models, ['first', 'second'])
  for (const extra of [{ apiKey: secret }, { accountId: 'work-account' }]) assert.equal((await addOne('first', extra)).status, 'invalid')
  assert.equal((await addOne('unknown')).status, 'unsupported')
  assert.equal((await run('clear')).status, 'invalid')
  verified = false
  assert.equal((await addOne('first')).status, 'stale')
  verified = true; grant = false
  assert.equal((await addOne('first')).status, 'stale')
  grant = true; spec.declared = true
  assert.equal((await addOne('first')).status, 'conflict')
  spec.declared = false
  assert.equal(f.settings.revision, 23)
  assert.equal((await addOne('first')).added, 1)
  assert.deepEqual(f.providers, { [provider]: { models: [{ id: 'first' }] } })
  assert.equal((await addOne('first')).added, 0)
  f.providers[provider].models[0].name = 'Original'
  assert.equal((await addOne('second')).added, 1)
  assert.equal(f.providers[provider].models[0].name, 'Original')
  f.providers[provider] = {}
  assert.deepEqual((await run('status')).installed, ['first', 'second'])
  assert.equal((await addOne('first')).added, 0)
  for (const custom of [{ baseURL: 'https://other.example' }, { apiKeyEnv: 'OTHER' }, { headers: { test: 'v' } }]) {
    f.providers[provider] = custom
    assert.equal((await addOne('first')).status, 'conflict')
  }
  assert.equal(f.settings.revision, 25)
  assert.deepEqual([f.writes, f.requests], [[], []])
}

assert.equal(new Set(QUOTA_MODEL_CATALOG.map(p => p.id)).size, QUOTA_MODEL_CATALOG.length)
for (const p of QUOTA_MODEL_CATALOG) {
  assert.equal(new URL(p.baseURL).protocol, 'https:')
  assert.ok(p.models.length && p.models.every(validModelId), p.id)
  assert.equal(new Set(p.models).size, p.models.length)
  if (p.keyUrl) assert.equal(new URL(p.keyUrl).protocol, 'https:')
}

{
  const f = fixture()
  f.values.set('MODELGO_ACCESS_TOKEN', randomUUID())
  assert.equal((await f.run(call('status'))).configured, false)
  for (const apiKey of ['mgpat_' + secret, 'Cookie: session=' + secret, 'sk-admin-' + secret,
    'OPENAI_API_KEY=' + secret, 'Bearer \n' + secret, 'sk-sp-' + secret, 'ttp-' + secret,
    'sk-ant-' + secret, 'sk-or-v1-' + secret, 'gsk_' + secret, 'AIza' + secret]) {
    assert.equal((await f.run(call('discover', { apiKey }))).status, 'invalid-key')
  }
  for (const body of [add(['../foo']), add(['sk-' + secret]), add(Array(101).fill('a')), call('save', { ref: 'SOME_KEY' }),
    call('discover', { baseURL: 'https://invalid.example' }), call('status', { preset: 'unknown' })]) {
    assert.equal((await f.run(body)).status, 'invalid')
  }
  assert.deepEqual(f.requests, [])
  assert.deepEqual(f.writes, [])
  const key = 'MODELGO_API_KEY="' + secret + '"'
  const first = await f.run(add(['one', 'one', 'lab/model:free'], { apiKey: key }))
  assert.equal(first.added, 2)
  assert.equal(first.stored, true)
  assert.ok(f.values.get(modelgo) === secret)
  assert.ok(f.values.has('MODELGO_ACCESS_TOKEN'))
  assert.equal((await f.run(add(['one']))).added, 0)
  assert.equal(f.settings.revision, 24)
  assert.equal((await f.run(call('save', { apiKey: randomUUID() }))).status, 'exists')
  assert.deepEqual(f.writes, [modelgo])
  assert.equal((await f.run(call('clear'))).status, 'cleared')
  assert.ok(f.values.has('MODELGO_ACCESS_TOKEN'))
  assert.equal(f.providers.modelgo.models.length, 2)
  assert.deepEqual(f.requests, [])
}
{
  const f = fixture()
  f.providers.modelgo = profile('MODELGO_API_KEY')
  f.values.set('MODELGO_API_KEY', secret)
  assert.equal((await f.run(call('status'))).credential, 'official')
  assert.equal((await f.run(add(['another']))).added, 1)
  assert.deepEqual(f.providers.modelgo.models, [...profile().models, { id: 'another' }])
  assert.equal((await f.run(call('clear'))).status, 'invalid')
  assert.deepEqual(f.writes, [])
  const g = fixture()
  g.providers.modelgo = { apiKeyEnv: 'OTHER', baseURL: 'https://invalid.example' }
  assert.equal((await g.run(add(['two'], { apiKey: secret }))).provider, 'modelgo-cm-quick')
  assert.equal(g.providers.modelgo.apiKeyEnv, 'OTHER')
  assert.equal((await g.run(add(['three']))).added, 1)
  assert.equal(g.providers['modelgo-cm-quick'].models.length, 2)
  for (const override of [{ baseURL: 'https://invalid.example' }, { headers: { sample: 'test' } }]) {
    const h = fixture()
    h.providers.unrelated = { ...profile(), ...override }
    assert.equal((await h.run(add(['m'], { apiKey: secret }))).status, 'conflict')
    assert.deepEqual(h.writes, [])
  }
}
{
  const f = fixture()
  const mutate = f.settings.mutate
  f.settings.mutate = () => { throw Object.assign(Error(secret), { code: 'SETTINGS_CONFLICT' }) }
  const failed = await f.run(add(['retry'], { apiKey: secret }))
  assert.equal(failed.stored, true)
  assert.equal(failed.status, 'stale')
  f.settings.mutate = mutate
  assert.equal((await f.run(add(['retry']))).added, 1)
  assert.equal(f.writes.length, 1)
  const h = fixture()
  h.credentials.set = () => { throw Error(secret) }
  assert.equal((await h.run(add(['test'], { apiKey: secret }))).status, 'store-error')
  assert.equal(h.settings.revision, 23)
}
{
  const f = fixture(), accountId = 'work-account'
  f.config.queryAccounts = { balance: { selected: accountId, accounts: [{ id: accountId, label: 'Work' }] } }
  const req = add(['custom'], { preset: 'deepseek', apiKey: secret })
  assert.equal((await f.run(req)).status, 'stale')
  const added = await f.run({ ...req, accountId })
  assert.match(added.provider, /^deepseek-cm-[a-f0-9]{16}$/)
  assert.deepEqual(f.writes, ['DSH_COST_METER_ACCOUNT_BALANCE_WORK_ACCOUNT'])
  assert.equal(f.saved[0].accountId, accountId)
  assert.equal((await f.run(call('clear', { preset: 'deepseek', accountId }))).status, 'invalid')
  const g = fixture()
  const details = { preset: 'opencode-go', apiKey: secret }
  assert.equal((await g.run(add(['unknown'], details))).status, 'unsupported')
  assert.deepEqual(g.writes, [])
  assert.equal((await g.run(add(['native'], details))).status, 'connected')
  assert.equal(g.providers['opencode-go'].baseURL, undefined)
  assert.equal(g.providers['opencode-go'].api, undefined)
}
{
  const f = fixture()
  f.response = () => Response.json({ data: ['allowed', { id: 'allowed' }, { id: secret }, '..', 'https://invalid.example', 'sk-' + secret] })
  const result = await f.run(call('discover', { apiKey: 'Authorization: Bearer ' + secret }))
  assert.deepEqual(result.models, ['allowed'])
  assert.deepEqual(f.writes, [])
  const { url, init } = f.requests[0]
  assert.equal(url, 'https://api.modelgo.ai/v1/models')
  assert.equal(init.redirect, 'error')
  assert.equal(init.credentials, 'omit')
  assert.ok(init.headers.authorization === 'Bearer ' + secret)
  f.response = () => new Response(secret, { status: 401 })
  assert.equal((await f.run(call('discover', { apiKey: secret }))).status, 'auth')
  f.response = () => Response.json({ models: [{ name: 'models/chat', supportedGenerationMethods: ['generateContent'] }, { name: 'embed' }] })
  assert.deepEqual((await f.run(call('discover', { preset: 'google', apiKey: secret }))).models, ['chat'])
  assert.ok(f.requests.at(-1).init.headers['x-goog-api-key'] === secret)
  f.response = () => { throw Error(secret) }
  assert.equal((await f.run(call('discover', { preset: 'anthropic', apiKey: secret }))).status, 'network')
  assert.ok(f.requests.at(-1).init.headers['x-api-key'] === secret)
  assert.deepEqual(f.writes, [])
}
{
  const f = fixture()
  standalone(f.ctx)
  const both = await Promise.all([
    f.run(add(['first'], { apiKey: secret })),
    f.ctx.get('modelConnect').quotaModelAccess(add(['second'], { apiKey: randomUUID() })),
  ])
  assert.deepEqual(both.map(row => row.status), ['connected', 'exists'])
  assert.equal(f.writes.length, 1)
}
for (const provider of ['kimi-coding-cm-0123456789abcdef', 'kimi-coding-global', 'kimi-coding-cm-quick']) {
  assert.equal(billingClassOf(provider, 'k3', {}), 'plan')
  assert.equal(billingClassOf(provider, 'k3', { providers: { [provider]: 'api' } }), 'api')
}
assert.equal(planProviderIdOf('volcengine-agent-cm-0123456789abcdef'), 'volcengine-agent')
console.log('[ok] quota model access: credentials, profile merge, route isolation, idempotency, discovery and billing')
