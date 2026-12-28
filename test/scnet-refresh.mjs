import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { apply } from '../lib/index.js'
import { scnetTokenPlanWindows } from '../lib/coding-plans.js'
import { scnetQuotaMatcher } from '../lib/plan-billing.js'
import { parseScnetConsole } from '../lib/scnet-console.js'
import { Ledger, applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const shownAt = new Date(2026, 11, 25, 16, 51, 26).getTime()
const plan = { enabled: true, planStart: '2026-11-24', planCredits: 60000, display: 'both' }
const model = 'GLM-5.2'
const usage = { byProviderModel: { ['scnet-tp:' + model]: { input: 1e6 } } }
const reproduced = scnetTokenPlanWindows({ '2026-12-24': usage, '2026-12-25': usage }, plan, shownAt,
  undefined, scnetQuotaMatcher({}, plan))
assert.equal(reproduced.resetsAt, new Date(2027, 0, 24, 23, 59, 59, 999).toISOString())
assert.equal(reproduced.used, 6171, 'only the new cycle counts')
const wrapped = scnetQuotaMatcher({ providers: { scnet: 'plan' }, models: { ['scnet-tokenplan:' + model]: 'api' } }, plan)
assert.equal(wrapped('llm-scnet-tokenplan', model), false, 'a model API override precedes the family plan')

const sample = {
  source: 'console', status: 'active', ok: true, stale: false, needsCookie: false,
  usedCredits: 24338.72, totalCredits: 60000, fetchedAt: new Date().toISOString(),
  resetAt: new Date(Date.now() + 86400000).toISOString(),
}
for (const invalid of [{ source: 'catalog' }, { stale: true }, { ok: false }, { needsCookie: true },
  { usedCredits: null }, { usedCredits: -1 }, { totalCredits: 0 }, { status: 'expired' },
  { fetchedAt: shownAt - 2 * 86400000 }, { fetchedAt: shownAt + 1 }, { resetAt: shownAt },
  { expiresAt: 'bad' }, { periodStart: shownAt + 1 }]) {
  assert.ok(parseScnetConsole({ ...sample, fetchedAt: shownAt, resetAt: shownAt + 3600000, ...invalid }, shownAt).error)
}
assert.equal(parseScnetConsole({ ...sample, status: 'exhausted', usedCredits: 60000 }).used, 60000)
assert.equal(parseScnetConsole({ ...sample, fetchedAt: '2026-12-25 16:51:26', resetAt: '2027-01-24 23:59:59' },
  Date.parse('2026-12-25T08:52:00Z')).resetAt, Date.parse('2027-01-24T23:59:59+08:00'))

const root = mkdtempSync(join(tmpdir(), 'cm-scnet-refresh-'))
const previousHome = process.env.DSH_HOME
const disposers = []
const text = state => state.codingPlans.scnet.windows.credits.text
const secret = 'sk-tp-' + 'synthetic-only'
const route = apiKeyEnv => ({ baseURL: 'https://api.scnet.cn/api/llm/v1', apiKeyEnv })
const providers = { 'campus-route': route('TP'), scnet: route('API'), deepseek: route('TP') }
const keys = { TP: secret, API: 'sk-' + 'metered', OTHER: secret + '2' }
let api, calls = 0, data = sample, available = true
const events = {}
const tool = { async execute(args, exec) {
  assert.deepEqual(args, {})
  assert.ok(exec.signal)
  calls++
  if (data === null) throw new Error(secret)
  return data
} }
const services = {
  settings: { get: ns => ns === 'llm-pi-ai' ? { providers } : {} },
  credentials: { resolve: ref => keys[ref] && { value: keys[ref] }, describe: () => undefined },
  tools: { get: name => available && name === 'get_scnet_plan' ? tool : undefined },
}
try {
  process.env.DSH_HOME = root
  const dir = join(root, 'storages', 'cost-meter')
  mkdirSync(dir, { recursive: true })
  const config = { hideOfficialBalance: true, goQuota: { enabled: false }, locale: 'zh',
    codingPlans: { scnet: { ...plan, planStart: '' } }, planBilling: { autoProviders: [] } }
  const path = join(dir, 'ledger.json')
  writeFileSync(path, JSON.stringify({ version: 1, config, days: {}, migrations: ['plan-autodetect-v1'] }))
  apply({
    on(name, fn) { (events[name] ??= []).push(fn); return () => {} },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
    inject() {}, provide(name, service) { if (name === 'costMeter') api = service },
    get: name => services[name], logger: console,
  })
  const patch = scnet => api.updateConfig({ codingPlans: { scnet } })
  const refresh = () => api.refreshCodingPlan('scnet')
  const initial = await api.getState()
  const projectStatus = await api.deepseekProjects('status')
  assert.equal(projectStatus.ok, true)
  assert.deepEqual(stateSchema.parse(projectStatus.state).deepseekProjects, { status: 'idle' })
  assert.deepEqual(projectStatus.state.today, initial.today)
  assert.equal((await api.deepseekProjects('invalid')).ok, false)
  const consoleStatus = await api.scnetConsole('status')
  assert.equal(consoleStatus.ok, true)
  assert.equal(stateSchema.parse(consoleStatus.state).codingPlans.scnet.scnetWeb, 'idle')
  assert.equal((await api.scnetConsole('invalid')).ok, false)
  assert.match(text(initial), /^— \/ 60,000/)
  assert.ok(initial.codingPlans.scnet.windows.credits.resetsAt)
  assert.equal(initial.codingPlans.scnet.windows.monthly, undefined)
  assert.deepEqual(stateSchema.parse(initial).codingPlans.scnet.scnetRoutes,
    { plans: ['campus-route'], payg: ['scnet'], unknown: ['deepseek'] })
  async function sibling(...ids) {
    const writer = Ledger.open()
    try {
      for (const id of ids) writer.account({ input: 1e6, output: 0 }, model, id, Date.now(), id)
    } finally { await writer.close() }
  }
  await sibling('campus-route', 'scnet', 'deepseek')
  const first = (await refresh()).state
  assert.equal(first.total.calls, 3)
  assert.equal(text(first), '6,171 / 60,000 Credits (est.)', 'first click sees the other host and excludes API and ambiguous names')
  assert.match(text(await patch({ localProvider: 'deepseek' })), /^12,342 /)
  assert.match(text(await patch({ localProvider: '' })), /^6,171 /)
  const other = { id: 'scnet-002', label: 'Second', enabled: true, provider: 'campus-route', planCredits: 60000 }
  const qwen = { qwen: { localAccounts: [other] } }
  const reserved = await api.updateConfig({ codingPlans: qwen })
  assert.match(text(reserved), /^— /, 'an existing Qwen binding is exclusive')
  assert.ok(applyConfigPatch(reserved.config, { codingPlans: { scnet: { localAccounts: [other] } } }).errors.length)
  await api.updateConfig({ codingPlans: { qwen: { localAccounts: [] } } })
  providers.second = route('OTHER')
  await sibling('second')
  assert.match(text((await refresh()).state), /^— /, 'different keys require an account choice')
  const split = await patch({ localProvider: 'second', localAccounts: [other] })
  assert.match(text(split), /^6,171 /)
  assert.match(split.codingPlans.scnet.accountQuotas[0].windows.credits.text, /^6,171 /)
  assert.equal((await api.refreshCodingPlan('scnet@scnet-002')).ok, true)
  assert.equal(calls, 0, 'a disabled integration never invokes another plugin')
  const enabled = await patch({ useScnetPlan: true })
  assert.equal(sanitizeConfig(stateSchema.parse(enabled).config).codingPlans.scnet.useScnetPlan, true)
  const [real] = await Promise.all([refresh(), api.getLocalState()])
  assert.equal(real.ok, true)
  assert.equal(text(real.state), '24,338.72 / 60,000 Credits (dsh-scnet-plan)')
  assert.equal(real.state.codingPlans.scnet.windows.monthly.percent, 40.6)
  assert.equal(text(await api.getLocalState()), text(real.state))
  assert.match(real.state.codingPlans.scnet.accountQuotas[0].windows.credits.text, /^6,171 /)
  assert.deepEqual(real.state.total, split.total)
  data = { ...sample, usedCredits: 0 }
  for (const fn of events['credentials/reference-updated']) fn('SYNTHETIC_REF')
  const zero = await api.getState()
  assert.equal(zero.codingPlans.scnet.windows.monthly.percent, 0)
  assert.match(text(zero), /^0 \/ 60,000/)
  data = null
  const failed = await refresh()
  assert.equal(failed.ok, false)
  assert.match(text(failed.state), /^6,171 /)
  assert.ok(!JSON.stringify(failed).includes(secret))
  writeFileSync(join(dir, 'scnet_official.json'), JSON.stringify({ used: 100, total: 60000, fetchedAt: Date.now() }))
  available = false
  const missing = await api.getState()
  assert.match(text(missing), /^100 \/ 60,000 Credits \(外部控制台快照\)/)
  assert.match(missing.codingPlans.scnet.message, /dsh-scnet-plan/)
  assert.ok(!readFileSync(path, 'utf8').includes(secret))
  assert.ok(!JSON.stringify(first).includes(secret))
} finally {
  for (const dispose of disposers.reverse()) await dispose()
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
console.log('[ok] SCNet 首次跨端刷新、账号隔离、授权读取、零用量与回退')
