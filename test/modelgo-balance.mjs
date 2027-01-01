import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { CODING_PLAN_ENDPOINTS, CODING_PLAN_PROVIDERS, queryCodingPlan } from '../lib/coding-plans.js'
import { billingClassOf, enabledPlanSetOf, planProviderIdOf } from '../lib/plan-billing.js'
import { applyConfigPatch, sanitizeConfig, secretRefOf, stripSecrets } from '../lib/store.js'
import { queryCustomBalance } from '../lib/custom-balance.js'
import { resolveRelogin } from '../lib/balance-relogin.js'
import { stateSchema } from '../lib/typert.host.js'
import { CLIENT_CONTRIBUTION } from './typert-codecs.mjs'

const endpoint = 'https://modelgo-web-api.modelgo.ai/api/openapi/v1/user/balance'
const cnEndpoint = 'https://modelgo-web-api.modelgo.com/api/openapi/v1/user/balance'
const cnId = 'modelgo-cn'
const cnTarget = 'codingPlans.modelgo-cn'
const cnRef = 'MODELGO_CN_ACCESS_TOKEN'
const target = 'codingPlans.modelgo'
const token = 'mgpat_PRIVATE_test'
const team = { tenant_id: 'tnt_team', balance: '15.230000', reserved: '3', currency: 'CNY', trace: 'PRIVATE' }
const personal = { tenant_id: 'tnt_home', is_personal: true, available: '0.000000000001', currency: 'USD' }
const query = (options, key = token) => queryCodingPlan('modelgo', key, 'en', (_, code) => code, options)
const config = sanitizeConfig({})
assert.deepEqual(config.codingPlans.modelgo, { enabled: false, display: 'settings', refreshMinutes: 15, tenantId: '', apiKey: '' })
assert.deepEqual(CODING_PLAN_ENDPOINTS.modelgo, [endpoint])
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
assert.ok(manifest.dshhub.permissions.network.includes(new URL(endpoint).origin), 'Declare the ModelGo balance API origin')
assert.deepEqual(CODING_PLAN_PROVIDERS.modelgo.credentialEnvs, ['MODELGO_ACCESS_TOKEN'])
assert.equal(secretRefOf(target), 'MODELGO_ACCESS_TOKEN')
assert.equal(planProviderIdOf('modelgo'), null)
assert.equal(enabledPlanSetOf({ codingPlans: { modelgo: { enabled: true } } }).has('modelgo'), false)
assert.equal(billingClassOf('modelgo', 'gpt-test', config.planBilling, new Set(['modelgo'])), 'api')
assert.deepEqual(config.codingPlans[cnId], config.codingPlans.modelgo)
assert.deepEqual(CODING_PLAN_ENDPOINTS[cnId], [cnEndpoint])
assert.ok(manifest.dshhub.permissions.network.includes(new URL(cnEndpoint).origin))
assert.deepEqual(CODING_PLAN_PROVIDERS[cnId].credentialEnvs, [cnRef])
assert.equal(secretRefOf(cnTarget), cnRef)
assert.equal(planProviderIdOf(cnId), null)
assert.equal(enabledPlanSetOf({ codingPlans: { [cnId]: { enabled: true } } }).has(cnId), false)
assert.equal(billingClassOf(cnId, 'gpt-test', config.planBilling, new Set([cnId])), 'api')
const cnPatch = entry => ({ codingPlans: { [cnId]: entry } })
const patch = modelgo => ({ codingPlans: { modelgo } })
for (const tenantId of [123, 'tnt_a\r\nsecret', 'x/y', 'mgk_PRIVATE', token, 'x'.repeat(129)]) {
  assert.ok(applyConfigPatch(config, cnPatch({ tenantId })).errors.length)
  assert.equal(sanitizeConfig(cnPatch({ enabled: true, tenantId })).codingPlans[cnId].enabled, false)
  assert.ok(applyConfigPatch(config, patch({ tenantId })).errors.length)
  assert.equal(sanitizeConfig(patch({ enabled: true, tenantId })).codingPlans.modelgo.enabled, false)
}
const raw = patch({ apiKey: token, token, accessToken: token, access_token: token, pat: token,
  personalAccessToken: token, nested: { secret: token }, tenantId: ' tnt_team ', settingsHidden: true,
  showInComposer: false, display: 'both', sidebarAfterSuccess: true })
for (const cfg of [applyConfigPatch(config, raw).config, sanitizeConfig(raw), stripSecrets(raw)]) {
  assert.equal(cfg.codingPlans.modelgo.tenantId, 'tnt_team')
  assert.equal(cfg.codingPlans.modelgo.display, 'both')
  assert.equal(cfg.codingPlans.modelgo.settingsHidden, true)
  assert.equal(cfg.codingPlans.modelgo.sidebarAfterSuccess, true)
  assert.equal(cfg.codingPlans.modelgo.showInComposer, false)
  assert.ok(!JSON.stringify(cfg.codingPlans.modelgo).includes('PRIVATE'))
}

const cnRaw = cnPatch(raw.codingPlans.modelgo)
for (const cfg of [applyConfigPatch(config, cnRaw).config, sanitizeConfig(cnRaw), stripSecrets(cnRaw)]) {
  assert.equal(cfg.codingPlans[cnId].tenantId, 'tnt_team')
  assert.ok(!JSON.stringify(cfg.codingPlans[cnId]).includes('PRIVATE'))
}

const originalFetch = globalThis.fetch
try {
  const calls = []
  let data = { items: [team, personal] }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return Response.json(data)
  }
  const urlOfBalance = new URL('https://example.invalid/balance')
  for (const ref of ['MODELGO_ACCESS_TOKEN', 'modelgo_access_token', cnRef, cnRef.toLowerCase()]) {
    const entry = { enabled: true, allowedHosts: [urlOfBalance.host],
      request: { url: urlOfBalance.href, headers: { Authorization: 'Bearer {{' + ref + '}}' } } }
    await assert.rejects(queryCustomBalance({}, { customBalance: entry }), /reserved for ModelGo/)
    for (const [applyVar, account] of [['SESSION', ref], [ref, 'USER']]) {
      const relogin = { url: 'https://example.invalid/login', method: 'POST', sessionCookie: 'session',
        body: JSON.stringify({ account: '{{' + account + '}}' }), applyVar }
      const request = { ...entry.request, headers: { cookie: '{{' + applyVar + '}}' } }
      assert.throws(() => resolveRelogin({ ...entry, request, relogin }, urlOfBalance, 'en'))
    }
  }
  for (const key of [null, 'sk-PRIVATE', 'mgpat_', token + '\nheader', { apiKey: token }]) {
    await assert.rejects(query({}, key), e => e.soft && e.message === 'modelGoTokenInvalid')
  }
  await assert.rejects(query({ tenantId: 'tnt_a\nheader' }), /modelGoTenantInvalid/)
  await assert.rejects(query({ signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(calls.length, 0)
  assert.deepEqual(await query({ baseUrl: 'https://untrusted.invalid/' }), {
    endpoint, windows: { balance: { text: 'USD 0.000000000001', resetsAt: '' } },
  })
  const { url, init } = calls[0]
  assert.equal(url, endpoint)
  assert.equal(init.method, 'GET')
  assert.equal(init.redirect, 'manual')
  assert.equal(init.body, undefined)
  assert.equal(init.headers.authorization, 'Bearer ' + token)
  assert.equal(init.headers['x-tenant-id'], undefined)
  data = team
  assert.equal((await query({ tenantId: ' tnt_team ' })).windows.balance.text, 'CNY 15.23')
  assert.equal(calls.at(-1).init.headers['x-tenant-id'], 'tnt_team')
  await assert.rejects(query({ tenantId: 'tnt_other' }), /modelGoUnavailable/)
  for (const [balance, expected] of [[0, '0.00'], ['-1.025', '-1.025'], ['9876543210987654.32', '9876543210987654.32'],
    [1e-7, '0.0000001'], [-1.23e-12, '-0.00000000000123'], [1.25e21, '1250000000000000000000.00']]) {
    data = { items: [{ ...team, balance }] }
    assert.equal((await query()).windows.balance.text, 'CNY ' + expected)
  }
  for (const items of [[], [team, team], [personal, personal]]) {
    data = { items }
    await assert.rejects(query(), /modelGoChooseTenant/)
  }
  for (const invalid of [{ balance_status: 'unavailable', balance: '0' }, { currency: 'PRIVATE' }, { balance: null, total: '2' },
    { balance: '' }, { balance: '0x10' }, { balance: 'PRIVATE' }, { balance: true },
    { balance: '1e-7' }, { balance: 1e-100 }, { balance: 1e100 }]) {
    data = { items: [{ ...team, ...invalid }] }
    await assert.rejects(query(), /modelGoUnavailable/)
  }
  for (const [status, message] of [[302, 'modelGoUnavailable'], [401, 'modelGoTokenInvalid'], [403, 'modelGoForbidden'],
    [429, 'modelGoRateLimited'], [500, 'modelGoUnavailable'], [200, 'modelGoUnavailable']]) {
    globalThis.fetch = async () => new Response('PRIVATE', { status, headers: { location: 'https://untrusted.invalid/', 'retry-after': '20' } })
    await assert.rejects(query(), e => e.message === message && (status !== 429 || e.retryAfterUntil > Date.now()))
  }
  const beforeRedirect = calls.length
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    return new Response(null, { status: 302, headers: { location: endpoint } })
  }
  await assert.rejects(queryCodingPlan(cnId, token, 'en', (_, code) => code, { baseUrl: endpoint }), /modelGoUnavailable/)
  assert.equal(calls.length, beforeRedirect + 1)
  assert.equal(calls.at(-1).url, cnEndpoint)
  assert.equal(calls.at(-1).init.redirect, 'manual')
  globalThis.fetch = async () => { throw Error(token) }
  await assert.rejects(query(), /modelGoUnavailable/)
} finally { globalThis.fetch = originalFetch }

const root = mkdtempSync(join(tmpdir(), 'cm-modelgo-'))
const names = ['DSH_HOME', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'MODELGO_API_KEY', 'MODELGO_ACCESS_TOKEN', cnRef]
const saved = Object.fromEntries(names.map(name => [name, process.env[name]]))
const disposers = []
try {
  for (const name of names) delete process.env[name]
  process.env.DSH_HOME = process.env.USERPROFILE = process.env.HOME = root
  process.env.XDG_CONFIG_HOME = join(root, 'config')
  process.env.MODELGO_API_KEY = 'sk-PRIVATE'
  const storage = join(root, 'storages', 'cost-meter')
  mkdirSync(storage, { recursive: true })
  const file = join(storage, 'ledger.json')
  writeFileSync(file, JSON.stringify({ version: 1, config: { balance: { display: 'off' }, goQuota: { enabled: false } }, days: {} }))
  const secrets = new Map(), services = {}, calls = [], listeners = {}
  const credentials = {
    resolve: async ref => secrets.has(String(ref)) ? { value: secrets.get(String(ref)), source: 'file' } : undefined,
    describe: async ref => ({ configured: secrets.has(String(ref)), source: 'file' }),
    set: async (ref, value) => secrets.set(String(ref), value), unset: async ref => secrets.delete(String(ref)),
  }
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    if (url === cnEndpoint && !init.headers['x-tenant-id']) {
      return Response.json({ items: [team, { ...personal, currency: 'CNY', available: '22.517' }] })
    }
    return Response.json(init.headers['x-tenant-id'] ? team : { items: [personal, team] })
  }
  apply({ get: name => name === 'credentials' ? credentials : undefined,
    provide: (name, service) => { services[name] = service }, on: (name, fn) => { listeners[name] = fn; return () => {} }, inject() {},
    effect: fn => { const disposer = fn(); if (typeof disposer === 'function') disposers.push(disposer) },
    logger: { info() {}, warn() {}, error() {} },
  })
  const meter = services.costMeter
  assert.equal((await meter.getState()).codingPlans.modelgo.enabled, false)
  assert.equal((await meter.refreshCodingPlan('modelgo')).ok, false)
  assert.equal((await meter.setCredential(target, 'sk-PRIVATE')).ok, false)
  assert.equal(secrets.size, 0)
  await meter.updateConfig(patch({ enabled: true }))
  assert.equal((await meter.refreshCodingPlan('modelgo')).ok, false)
  assert.equal(calls.length, 0, 'no use of the model key')
  process.env.MODELGO_ACCESS_TOKEN = 'mgpat_PRIVATE_env'
  assert.equal((await meter.refreshCodingPlan('modelgo')).ok, true)
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer mgpat_PRIVATE_env')
  const savedToken = await meter.setCredential(target, token)
  assert.equal(savedToken.ok, true)
  assert.equal(secrets.get('MODELGO_ACCESS_TOKEN'), token)
  const state = savedToken.state
  assert.equal(state.codingPlans.modelgo.keyConfigured, true)
  assert.equal(state.codingPlans.modelgo.windows.balance.text, 'USD 0.000000000001')
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer ' + token)
  const cached = calls.length
  await Promise.all([meter.getState(), meter.getState()])
  assert.equal(calls.length, cached)
  await meter.updateConfig(patch({ tenantId: team.tenant_id }))
  const live = await meter.getState()
  const codec = CLIENT_CONTRIBUTION.descriptors.find(d => d.method === 'getState').result.create()
  for (const snapshot of [stateSchema.parse(live), codec.parse(JSON.parse(JSON.stringify(live)))]) {
    assert.equal(snapshot.config.codingPlans.modelgo.tenantId, team.tenant_id)
    assert.equal(snapshot.codingPlans.modelgo.tenantId, team.tenant_id)
    assert.equal(snapshot.codingPlans.modelgo.windows.balance.text, 'CNY 15.23')
  }
  assert.ok(!JSON.stringify(live).includes('PRIVATE'))
  assert.equal(calls.at(-1).init.headers['x-tenant-id'], team.tenant_id)
  secrets.set('MODELGO_ACCESS_TOKEN', 'mgpat_PRIVATE_rotation')
  listeners['credentials/reference-updated']('MODELGO_ACCESS_TOKEN')
  await meter.getState()
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer mgpat_PRIVATE_rotation')
  assert.ok(calls.every(call => call.url === endpoint))
  // A second host may edit the selection without calling updateConfig on this one.
  const deadline = Date.now() + 10000
  const readConfig = () => JSON.parse(readFileSync(file, 'utf8'))
  while (readConfig().config.codingPlans?.modelgo?.tenantId !== team.tenant_id) {
    assert.ok(Date.now() < deadline, 'tenant choice must persist')
    await delay(30)
  }
  const sibling = readConfig()
  sibling.config.codingPlans.modelgo.tenantId = ''
  writeFileSync(file, JSON.stringify(sibling))
  const switched = await meter.getState()
  assert.equal(switched.codingPlans.modelgo.tenantId, '')
  assert.equal(switched.codingPlans.modelgo.windows.balance.text, 'USD 0.000000000001')
  assert.equal(calls.at(-1).init.headers['x-tenant-id'], undefined)
  // The existing international credential must never be tried on the China site.
  const beforeChina = calls.length
  assert.equal((await meter.setCredential(cnTarget, 'mgk_PRIVATE')).ok, false)
  await meter.updateConfig(cnPatch({ enabled: true }))
  assert.equal((await meter.refreshCodingPlan(cnId)).ok, false)
  assert.equal(calls.length, beforeChina)
  process.env[cnRef] = 'mgpat_PRIVATE_cn_env'
  const fromEnv = await meter.refreshCodingPlan(cnId)
  assert.equal(fromEnv.ok, true)
  assert.equal(fromEnv.state.codingPlans[cnId].windows.balance.text, 'CNY 22.517')
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer mgpat_PRIVATE_cn_env')
  const cnSaved = await meter.setCredential(cnTarget, 'mgpat_PRIVATE_cn')
  assert.equal(cnSaved.ok, true)
  assert.equal(cnSaved.state.codingPlans[cnId].keyConfigured, true)
  assert.equal(secrets.get(cnRef), 'mgpat_PRIVATE_cn')
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer mgpat_PRIVATE_cn')
  // The display inspector saves a whole plan map. Moving a visible balance
  // must keep both sites' snapshots and must not trigger another request.
  const beforePlacement = calls.length
  const placed = await meter.updateConfig({ codingPlans: { ...cnSaved.state.config.codingPlans,
    [cnId]: { ...cnSaved.state.config.codingPlans[cnId], display: 'both', sidebarAfterSuccess: false } } })
  assert.equal(placed.codingPlans[cnId].windows.balance.text, 'CNY 22.517')
  assert.equal(placed.codingPlans.modelgo.windows.balance.text, 'USD 0.000000000001')
  assert.equal(calls.length, beforePlacement)
  // Reopening a disabled display starts a new China query. A warm global
  // snapshot must neither mask that pending read nor supply its balance.
  for (const disabled of [{ display: 'off', showInComposer: false }, { enabled: false }]) {
    await meter.updateConfig(cnPatch(disabled))
    const fetchBalance = globalThis.fetch, beforeReopen = calls.length
    let finish
    const gate = new Promise(resolve => { finish = resolve })
    globalThis.fetch = async (...args) => { await gate; return fetchBalance(...args) }
    try {
      const reopening = await meter.updateConfig(cnPatch({ enabled: true, display: 'both' }))
      assert.equal(reopening.codingPlans[cnId].status, 'loading')
      assert.equal(reopening.codingPlans.modelgo.windows.balance.text, 'USD 0.000000000001')
      assert.equal((await meter.getLocalState()).codingPlans[cnId].status, 'loading')
    } finally {
      finish()
      globalThis.fetch = fetchBalance
    }
    await delay(0)
    const restored = await meter.getState()
    assert.equal(restored.codingPlans[cnId].windows.balance.text, 'CNY 22.517')
    assert.equal(calls.length, beforeReopen + 1)
    assert.equal(calls.at(-1).url, cnEndpoint)
  }
  await meter.updateConfig(cnPatch({ tenantId: team.tenant_id }))
  const both = await meter.getState()
  for (const snapshot of [stateSchema.parse(both), codec.parse(JSON.parse(JSON.stringify(both)))]) {
    assert.equal(snapshot.config.codingPlans[cnId].tenantId, team.tenant_id)
    assert.equal(snapshot.codingPlans[cnId].tenantId, team.tenant_id)
    assert.equal(snapshot.codingPlans[cnId].windows.balance.text, 'CNY 15.23')
    assert.equal(snapshot.codingPlans.modelgo.tenantId, '')
    assert.equal(snapshot.codingPlans.modelgo.windows.balance.text, 'USD 0.000000000001')
  }
  assert.ok(!JSON.stringify(both).includes('PRIVATE'))
  assert.equal(calls.at(-1).init.headers['x-tenant-id'], team.tenant_id)
  secrets.set(cnRef, 'mgpat_PRIVATE_cn_rotation')
  listeners['credentials/reference-updated'](cnRef)
  const beforeRotation = calls.length
  await Promise.all([meter.getState(), meter.getState()])
  assert.equal(calls.length, beforeRotation + 1)
  assert.equal(calls.at(-1).init.headers.authorization, 'Bearer mgpat_PRIVATE_cn_rotation')
  assert.ok(calls.slice(beforeChina).every(call => call.url === cnEndpoint))
  delete process.env[cnRef]
  assert.equal((await meter.clearCredential(cnTarget)).ok, true)
  assert.equal(secrets.has(cnRef), false)
  assert.equal(secrets.get('MODELGO_ACCESS_TOKEN'), 'mgpat_PRIVATE_rotation')
  assert.equal((await meter.refreshCodingPlan(cnId)).ok, false)
  assert.equal(calls.length, beforeRotation + 1)
  await meter.updateConfig(cnPatch({ enabled: false }))
  let failures = 0
  globalThis.fetch = async () => { failures++; return new Response('PRIVATE', { status: 500 }) }
  const failed = await meter.refreshCodingPlan('modelgo')
  assert.equal(failed.ok, false)
  assert.ok(!JSON.stringify(failed).includes('PRIVATE'))
  await meter.getState()
  assert.equal(failures, 1, 'no repeated failed requests during polling')
  let started
  const promise = new Promise(resolve => { started = resolve })
  globalThis.fetch = async (_, init) => new Promise((resolve, reject) => {
    started(init.signal)
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
  })
  const pending = meter.refreshCodingPlan('modelgo')
  const signal = await promise
  await meter.updateConfig(patch({ enabled: false }))
  assert.equal(signal.aborted, true)
  await pending
  assert.equal((await meter.getState()).codingPlans.modelgo.status, 'off')
  assert.equal((await meter.clearCredential(target)).ok, true)
  assert.equal(secrets.has('MODELGO_ACCESS_TOKEN'), false)
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  await delay(20)
  const disk = readFileSync(file, 'utf8')
  assert.ok(!disk.includes('PRIVATE'))
  assert.equal(JSON.parse(disk).config.codingPlans.modelgo.tenantId, '')
  assert.equal(JSON.parse(disk).config.codingPlans[cnId].tenantId, team.tenant_id)
} finally {
  for (const dispose of disposers.reverse()) await dispose()
  globalThis.fetch = originalFetch
  for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value }
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] ModelGo global + China balances: isolated PATs, tenant selection, amounts, host state, cache, cancellation and redaction')
