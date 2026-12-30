// #785: exercise the host credential service, quota refresh and public state together.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { miniMaxEndpoints } from '../lib/coding-plans.js'
import { queryAccountTarget } from '../lib/query-accounts.js'
import { secretRefOf } from '../lib/secret-refs.js'
import { stateSchema } from '../lib/typert.host.js'
import { CLIENT_CONTRIBUTION } from './typert-codecs.mjs'

const cn = 'MINIMAX_CN_API_KEY', generic = 'MINIMAX_API_KEY'
const mainland = 'https://api.minimax.cn', international = 'https://api.minimax.io'
const source = 'codingPlans.minimax', named = 'work-1234'
const group = { selected: named, accounts: [{ id: named, label: 'Work' }], displayed: [named] }
const queryAccounts = { [source]: group }
const namedRef = queryAccountTarget({ queryAccounts }, source, secretRefOf).ref
const root = mkdtempSync(join(tmpdir(), 'cm-minimax-credentials-'))
const saved = new Map(['DSH_HOME', cn, generic].map(name => [name, process.env[name]]))
const originalFetch = globalThis.fetch, cleanups = [], calls = [], reads = []
const resolved = [], writes = []
const values = new Map([[cn, 'TEST_CN']])
const credentials = {
  async resolve(ref) { reads.push(ref); resolved.push(ref); return { value: values.get(ref) } },
  async describe(ref) { reads.push(ref); return { configured: values.has(ref), source: 'file' } },
  async set(ref, value) { writes.push(ref); values.set(ref, value) },
  async unset(ref) { writes.push(ref); values.delete(ref) },
}
let api, updated, reject = false
try {
  process.env.DSH_HOME = root
  delete process.env[cn]
  delete process.env[generic]
  globalThis.fetch = async (url, init) => {
    const key = ['TEST_CN', 'TEST_GENERIC', 'TEST_NAMED'].find(value => init.headers.authorization === 'Bearer ' + value)
    calls.push({ origin: new URL(url).origin, key, redirect: init.redirect })
    return reject ? new Response('', { status: 401 }) : Response.json({
      current_interval_remaining_percent: 81, current_weekly_remaining_percent: 62,
    })
  }
  apply({
    get: name => name === 'credentials' ? credentials : undefined,
    on(name, fn) { if (name === 'credentials/reference-updated') updated = fn; return () => {} },
    inject() {}, logger: { info() {}, warn() {}, error() {} },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    provide(name, service) { if (name === 'costMeter') api = service },
  })
  const refresh = async (baseUrl, key, patch = {}) => {
    calls.length = reads.length = resolved.length = 0
    await api.updateConfig({ balance: { display: 'off' }, goQuota: { enabled: false },
      codingPlans: { minimax: { enabled: true, baseUrl } }, ...patch })
    const { ok, state } = await api.refreshCodingPlan('minimax')
    const plan = state.codingPlans.minimax
    assert.equal(plan.keyConfigured, Boolean(key), 'credential status for ' + baseUrl)
    if (key !== 'TEST_CN') assert.equal(plan.miniMaxGenericKey, undefined)
    assert.equal(ok, Boolean(key) && !reject, 'refresh for ' + baseUrl)
    assert.equal(calls.length > 0, Boolean(key), 'no request without a matching credential')
    for (const call of calls) {
      assert.equal(call.key, key)
      assert.equal(call.redirect, 'error')
      if (baseUrl) assert.equal(call.origin, new URL(baseUrl).origin)
    }
    assert.ok(!/TEST_CN|TEST_GENERIC|TEST_NAMED/.test(JSON.stringify(state)), 'state contains no secret')
    return state
  }

  const first = await refresh(mainland, 'TEST_CN')
  assert.equal(first.codingPlans.minimax.keySource, 'file')
  assert.equal(first.codingPlans.minimax.miniMaxGenericKey.keyConfigured, false)
  const wire = JSON.parse(JSON.stringify(first))
  const client = CLIENT_CONTRIBUTION.descriptors.find(row => row.method === 'getState').result.create()
  for (const codec of [stateSchema, client]) {
    assert.deepEqual(codec.parse(wire).codingPlans.minimax.miniMaxGenericKey, { keyConfigured: false, keySource: '' })
  }
  const windows = first.planStats.providers.minimax.windows
  assert.equal(windows.fiveHour.percent, 19)
  assert.equal(windows.weekly.percent, 38)
  assert.ok(windows.fiveHour.sampleCount && windows.weekly.sampleCount)

  for (const origin of [international, 'https://www.minimax.io', 'https://api.minimax.cn.example', mainland + ':8443']) {
    await refresh(origin, null)
    assert.ok(!reads.includes(cn), 'unrelated origins must not look up the domestic key')
    assert.deepEqual(miniMaxEndpoints(origin, { chinaOnly: true }), [], 'a scoped credential cannot override the destination check')
  }
  await refresh('', 'TEST_CN')
  reject = true
  await refresh('', 'TEST_CN')
  assert.ok(calls.length > 1, 'exercise fallback after rejection')
  assert.ok(calls.every(call => [mainland, 'https://api.minimaxi.com', 'https://www.minimax.cn', 'https://www.minimaxi.com'].includes(call.origin)))
  values.set(generic, 'TEST_GENERIC')
  const both = await refresh(mainland, 'TEST_CN')
  assert.equal(both.codingPlans.minimax.miniMaxGenericKey.keyConfigured, true)
  assert.ok(!resolved.includes(generic), 'rejection must not switch accounts')
  reject = false
  const cleared = await api.clearCredential(source + '@default')
  assert.equal(cleared.ok, true)
  assert.equal(cleared.state.codingPlans.minimax.miniMaxGenericKey.keyConfigured, false)
  assert.equal(cleared.state.codingPlans.minimax.keyConfigured, true)
  assert.equal((await api.setCredential(source + '@default', 'TEST_GENERIC')).ok, true)
  assert.deepEqual(writes, [generic, generic])
  assert.equal(values.get(cn), 'TEST_CN')
  await refresh('', 'TEST_GENERIC')
  await refresh(' HTTPS://API.MINIMAX.CN:443/ ', 'TEST_CN')
  await refresh('https://api.minimaxi.com', 'TEST_CN')
  await refresh(international, 'TEST_GENERIC')
  await refresh('https://quota.example', 'TEST_GENERIC')
  values.delete(cn)
  await refresh(mainland, 'TEST_GENERIC')
  process.env[cn] = 'TEST_CN'
  assert.equal((await refresh(mainland, 'TEST_CN')).codingPlans.minimax.keySource, 'env')

  await refresh(mainland, null, { queryAccounts })
  assert.ok(!reads.includes(cn) && !reads.includes(generic))
  values.set(namedRef, 'TEST_NAMED')
  await refresh(mainland, 'TEST_NAMED')
  assert.ok(!reads.includes(cn) && !reads.includes(generic))
  await refresh(mainland, 'TEST_CN', { queryAccounts: { [source]: { ...group, selected: 'default', displayed: ['default'] } } })
  delete process.env[cn]
  calls.length = 0
  updated(cn)
  await api.getState()
  assert.equal(calls.at(-1)?.key, 'TEST_GENERIC', 'rotating the domestic reference invalidates the cached quota')
} finally {
  for (const cleanup of cleanups.reverse()) await cleanup()
  globalThis.fetch = originalFetch
  for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value }
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] MiniMax credentials: domestic and generic routing, fallback, account isolation, cache and quota samples')
