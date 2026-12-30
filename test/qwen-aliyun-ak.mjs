import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { apply } from '../lib/index.js'
import { ALIYUN_BALANCE_CREDENTIAL_VARS as refs } from '../lib/aliyun-balance.js'
import { parseQwenAccessKeyUsage, queryQwenAccessKey, signQwenTokenRequest } from '../lib/qwen-aliyun-ak.js'
import { stateSchema } from '../lib/typert.host.js'
import { CLIENT_CONTRIBUTION } from './typert-codecs.mjs'

const id = 'synthetic-test-id', secret = 'synthetic-test-secret', token = 'synthetic-temporary-token'
const signed = signQwenTokenRequest(id, secret, '', { now: new Date('2026-12-11T02:03:04Z'), nonce: 'nonce-for-test' })
assert.equal(signed.body, '')
assert.match(signed.headers.Authorization, /Signature=680c80fd52d4aa470713fcfba43eb4f3740c3aedcfc9cf0adcdb28fa959f720a$/)
assert.equal(signed.headers.host, 'modelstudio.cn-beijing.aliyuncs.com')
assert.ok(signQwenTokenRequest(id, secret, 'synthetic-sts').headers.Authorization.includes('x-acs-security-token'))
const resetTime = Date.UTC(2027, 0, 1)
const usage = { per5HourPercentage: 0, per1WeekPercentage: '0.00123', per1MonthPercentage: 0.23,
  per1MonthTotalCredits: 10000, per1MonthUsedCredits: 2300, per1MonthResetTime: resetTime }
const wrap = data => ({ successResponse: true, data: { success: true, DataV2: { data: { data } } } })
const parsed = parseQwenAccessKeyUsage(wrap(usage))
assert.equal(parsed.windows.monthly.percent, 23)
assert.equal(parsed.windows.monthly.creditUsed, 2300)
assert.equal(parsed.windows.monthly.resetsAt, new Date(resetTime).toISOString())
assert.equal(parsed.windows.weekly.percent, 0.123)
assert.equal(parsed.windows.fiveHour.percent, 0)
assert.match(parsed.windows.monthlyCredits.text, /2,300 \/ 10,000 Credits/)
assert.deepEqual(parseQwenAccessKeyUsage({ data: { data: { per1MonthPercentage: 1 } } }).windows,
  { monthly: { percent: 100, resetsAt: '' } }, 'no invented monthly total')
for (const invalid of [null, -0.1, 1.1, 'NaN', '', false]) {
  assert.throws(() => parseQwenAccessKeyUsage(wrap({ per1MonthPercentage: invalid })), { code: 'invalid' })
}
assert.throws(() => parseQwenAccessKeyUsage({ ...wrap(usage), successResponse: false }), { code: 'permission' })
const forbidden = wrap(usage)
Object.assign(forbidden.data, { success: false, errorMsg: secret })
assert.throws(() => parseQwenAccessKeyUsage(forbidden, 'en'), error => error.code === 'permission' && !error.message.includes(secret))

const root = mkdtempSync(join(tmpdir(), 'cm-qwen-ak-'))
const previous = new Map([...refs, 'DSH_HOME'].map(name => [name, process.env[name]]))
const disposers = [], requests = [], oldFetch = globalThis.fetch
const values = new Map()
const credentials = {
  resolve: async ref => ({ value: values.get(String(ref)) ?? '' }),
  describe: async ref => ({ configured: values.has(String(ref)), source: 'store' }),
  set: async (ref, value) => values.set(String(ref), value),
  unset: async ref => values.delete(String(ref)),
}
const ctx = { get: name => name === 'credentials' ? credentials : undefined }
let release, api
try {
  for (const ref of refs) delete process.env[ref]
  process.env.DSH_HOME = root
  const storage = join(root, 'storages', 'cost-meter')
  mkdirSync(storage, { recursive: true })
  globalThis.fetch = async (url, init) => {
    requests.push({ url: new URL(url), init })
    return Response.json(new URL(url).host === 'modelstudio.cn-beijing.aliyuncs.com' ? { cliAccessToken: token } : wrap(usage))
  }
  apply({ ...ctx, on: () => () => {}, inject() {}, logger: { info() {}, warn() {}, error() {} },
    effect: fn => { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
    provide: (key, value) => { if (key === 'costMeter') api = value } })
  const patch = { enabled: true, quotaSource: 'aliyun-ak', display: 'both' }
  await api.updateConfig({ balance: { display: 'off' }, goQuota: { enabled: false }, codingPlans: { qwen: patch } })
  const missing = await api.refreshCodingPlan('qwen')
  assert.equal(missing.ok, false)
  assert.equal(missing.state.codingPlans.qwen.loginRequired, undefined)
  assert.equal(requests.length, 0)
  assert.equal((await api.setCredential('customVar:' + refs[0], id)).ok, true)
  assert.equal((await api.setCredential('customVar:' + refs[1], secret)).ok, true)
  requests.length = 0
  const [result] = await Promise.all([api.refreshCodingPlan('qwen'), api.refreshCodingPlan('qwen')])
  assert.equal(result.ok, true, result.message)
  assert.equal(requests.length, 2, 'one token exchange and one usage request for concurrent refreshes')
  const [exchange, query] = requests
  assert.equal(exchange.url.href, 'https://modelstudio.cn-beijing.aliyuncs.com/modelstudio/cli/generateAccessToken')
  assert.equal(exchange.init.headers['x-acs-action'], 'GenerateCLIAccessToken')
  assert.match(exchange.init.headers.Authorization, /^ACS3-HMAC-SHA256 Credential=synthetic-test-id,/)
  assert.equal(query.url.origin + query.url.pathname, 'https://bailian-cs.console.aliyun.com/cli/api.json')
  assert.equal(query.url.searchParams.get('action'), 'BroadScopeAspnGateway')
  assert.equal(query.url.searchParams.get('product'), 'sfm_bailian')
  assert.equal(query.init.headers.authorization, 'Bearer ' + token)
  assert.ok(!JSON.stringify(query.init).includes(id))
  for (const { url, init } of requests) {
    assert.equal(init.redirect, 'manual')
    assert.equal(init.method, 'POST')
    assert.ok(!JSON.stringify(init).includes(secret))
    assert.ok(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).dshhub.permissions.network.includes(url.origin))
  }
  const form = new URLSearchParams(query.init.body)
  assert.equal(form.get('region'), 'cn-beijing')
  const params = JSON.parse(form.get('params'))
  assert.equal(params.V, '1.0')
  assert.equal(params.Api, 'zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage')
  assert.equal(query.url.searchParams.get('api'), params.Api)
  assert.equal(params.Data.cornerstoneParam.consoleSite, 'BAILIAN_ALIYUN')
  const wire = CLIENT_CONTRIBUTION.descriptors.find(d => d.method === 'getState').result.create()
  const snapshot = wire.parse(stateSchema.parse(result.state))
  assert.equal(snapshot.config.codingPlans.qwen.quotaSource, patch.quotaSource)
  assert.equal(result.state.codingPlans.qwen.windows.monthly.percent, 23)
  assert.equal(result.state.customVarStatus[refs[1]].configured, true)
  assert.equal(result.state.planStats.providers.qwen, undefined, 'account usage is independent of local model costs')
  const changed = await api.updateConfig({ codingPlans: { qwen: { monthlyFee: 99, feeCurrency: 'CNY' } } })
  assert.equal(changed.codingPlans.qwen.windows.monthly.percent, 23)
  assert.equal(changed.codingPlans.qwen.fetchedAt, result.state.codingPlans.qwen.fetchedAt)
  assert.equal(requests.length, 2, 'display changes do not reset a remote reading')

  for (const status of [302, 403, 500]) {
    let calls = 0
    await assert.rejects(queryQwenAccessKey(ctx, 'zh', { fetchImpl: async () => {
      calls++
      return new Response(secret, { status, headers: { location: 'https://example.com' } })
    } }), error => !error.message.includes(secret) && error.code === ({ 302: 'redirect', 403: 'auth', 500: 'network' })[status])
    assert.equal(calls, 1)
  }
  await assert.rejects(queryQwenAccessKey(ctx, 'en', { fetchImpl: async url => String(url).includes('generateAccessToken')
    ? Response.json({ data: { cliAccessToken: token } }) : Response.json(forbidden) }),
    error => error.code === 'permission' && !error.message.includes(secret))
  let markStarted
  const started = new Promise(resolve => { markStarted = resolve })
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('generateAccessToken')) return Response.json({ cliAccessToken: token })
    markStarted(init.signal)
    return new Promise(resolve => { release = () => resolve(Response.json(wrap(usage))) })
  }
  const pending = api.refreshCodingPlan('qwen')
  const signal = await started
  const removed = await api.clearCredential('customVar:' + refs[1])
  assert.equal(signal.aborted, true)
  release()
  await pending
  assert.notEqual(removed.state.codingPlans.qwen.status, 'ok')
  assert.deepEqual((await api.getLocalState()).codingPlans.qwen.windows, {})
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  const disk = readFileSync(join(storage, 'ledger.json'), 'utf8')
  assert.equal(JSON.parse(disk).config.codingPlans.qwen.quotaSource, patch.quotaSource)
  for (const value of [id, secret, token]) {
    assert.ok(!disk.includes(value))
    assert.ok(!JSON.stringify(result.state).includes(value))
  }
} finally {
  release?.()
  for (const dispose of disposers.reverse()) await dispose()
  globalThis.fetch = oldFetch
  for (const [key, value] of previous) if (value === undefined) delete process.env[key]; else process.env[key] = value
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true, maxRetries: 4 })
}
console.log('[ok] #666 Qwen AccessKey: ACS3, gateway, quota units, cancellation, credential isolation and host/client codecs')
