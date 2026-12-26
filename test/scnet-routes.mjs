import assert from 'node:assert/strict'
import { createScnetRouteReader } from '../lib/scnet-routes.js'

const endpoint = 'https://api.scnet.cn/api/llm/'
const route = (apiKeyEnv, baseURL = endpoint + 'v1') => ({ baseURL, apiKeyEnv })
const volatile = value => ({ [Symbol.for('cosmokit.volatile.write')]: true, get: () => value })
const plan = 'sk-tp-' + 'sample'
const api = 'sk-' + 'sample'
const services = entries => ({ get: id => entries[id] })
const expected = (plans = [], payg = [], unknown = []) => ({
  plans: new Set(plans), payg: new Set(payg), unknown: new Set(unknown),
})

{
  const profiles = {
    chat: route('FIRST'),
    code: route('FIRST', endpoint + 'anthropic/'),
    other: route('SECOND', 'https://API.SCNET.CN:443/api/llm/v1/'),
    usage: route('PAYG', endpoint + 'anthropic'),
    missing: route(undefined),
    invalid: route('bad-ref'),
    unavailable: route('UNAVAILABLE'),
    malformed: route('MALFORMED'),
  }
  const refused = [
    'http://api.scnet.cn', 'https://sub.api.scnet.cn', 'https://api.scnet.cn.example.org',
    'https://user@api.scnet.cn', 'https://@api.scnet.cn', 'https://api.scnet.cn:9443',
  ].map(host => host + '/api/llm/v1').concat([
    'v1?', 'v1#', 'v1?a=1', 'v1#section', 'v1/chat/completions', 'v1//',
    'x/../v1', 'V1', 'anthropic/v1', 'v1\\', 'v1\n', 'v1 ', 'v2',
  ].map(path => endpoint + path))
  refused.forEach((url, i) => { profiles['refused' + i] = route('NEVER', url) })
  const calls = []
  let second = plan
  const reader = createScnetRouteReader(services({
    settings: { get: ns => ns === 'llm-pi-ai' ? { providers: profiles } : undefined },
    credentials: { resolve(ref) {
      calls.push(ref)
      if (ref === 'UNAVAILABLE') throw new Error('unavailable')
      return { value: { FIRST: ' ' + plan + ' ', SECOND: second, PAYG: api, MALFORMED: 'sk-tp-' }[ref] }
    } },
  }))
  const unresolved = ['missing', 'invalid', 'unavailable', 'malformed']
  const single = expected(['chat', 'code', 'other'], ['usage'], unresolved)
  assert.deepEqual(await Promise.all([reader.read(), reader.read(true)]), [single, single])
  assert.deepEqual(calls, ['FIRST', 'SECOND', 'PAYG', 'UNAVAILABLE', 'MALFORMED'])
  const snapshot = await reader.read()
  snapshot.plans.clear()
  second = plan + '-two'
  assert.deepEqual(await reader.read(), single)
  assert.equal(calls.length, 5)
  assert.deepEqual(await reader.read(true), expected([], ['usage'], [...unresolved, 'chat', 'code', 'other']))
  second = api
  reader.invalidate()
  assert.deepEqual(await reader.read(), expected(['chat', 'code'], ['usage', 'other'], unresolved))
}

{
  // The host directory names the winning settings row, regardless of loader
  // order. No fallback to a shadowed profile or a dormant adapter.
  const toEntry = (id, profile) => ({ options: { id }, fiber: { state: 2, runtime: {}, effectiveConfig: profile } })
  const entries = [
    toEntry('pi', { providers: volatile({
      a: route('SHADOWED'), b: volatile(route('DICT')), c: route('INACTIVE'), d: route('SHADOWED'),
    }) }),
    toEntry('row-a', { provider: 'a', baseURL: volatile(endpoint + 'v1'), apiKeyEnv: volatile('ROW') }),
    toEntry('row-b', { provider: 'b', ...route('SHADOWED') }),
    toEntry('row-d', { provider: 'd', ...route('NEVER', 'https://example.org/') }),
    toEntry('row-e', { provider: 'other', ...route('NEVER') }),
  ]
  const rows = [
    { provider: 'a', settingsNs: 'row-a', settingsPath: [] },
    { provider: 'b', settingsNs: 'pi', settingsPath: ['providers', 'b'] },
    { provider: 'd', settingsNs: 'row-d', settingsPath: [] },
    { provider: 'e', settingsNs: 'row-e', settingsPath: [] },
  ]
  const calls = []
  const host = services({
    llm: { listConfigurableProviders: () => rows },
    configEditor: { entries: () => entries },
    credentials: { async resolve(ref) { calls.push(ref); return { value: ref === 'DICT' ? api : plan } } },
  })
  assert.deepEqual(await createScnetRouteReader(host).read(), expected(['a'], ['b']))
  assert.deepEqual(calls, ['ROW', 'DICT'])
}

{
  let complete, count = 0
  const settings = { get: () => ({ providers: { demo: route('DEMO') } }) }
  const reader = createScnetRouteReader(services({
    settings,
    credentials: { resolve: () => ++count === 1 ? new Promise(resolve => { complete = resolve }) : { value: api } },
  }))
  const stale = reader.read()
  reader.invalidate()
  assert.deepEqual(await reader.read(), expected([], ['demo']))
  complete({ value: plan })
  assert.deepEqual(await stale, expected([], ['demo']))
  assert.equal(count, 2)
  const loading = { settings }
  const cold = createScnetRouteReader(services(loading))
  assert.deepEqual(await cold.read(), expected([], [], ['demo']))
  loading.credentials = { resolve: () => ({ value: plan }) }
  assert.deepEqual(await cold.read(), expected(['demo']), 'a mounted store supersedes the provisional cache immediately')
  const starting = { settings }
  const first = createScnetRouteReader(services(starting)).read()
  setTimeout(() => { starting.credentials = loading.credentials }, 0)
  assert.deepEqual(await first, expected(['demo']), 'provider directory may mount one turn before the credential store')
  const slow = createScnetRouteReader(services({ settings, credentials: { resolve: () => new Promise(() => {}) } }))
  assert.deepEqual(await slow.read(), expected([], [], ['demo']))
  assert.deepEqual(await createScnetRouteReader({}).read(), expected())
}
console.log('[ok] SCNet 官方路由、订阅与按量隔离、多账号歧义及凭据轮换')
