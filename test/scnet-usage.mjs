import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { apply } from '../lib/index.js'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { scnetQuotaMatcher } from '../lib/plan-billing.js'

const root = mkdtempSync(join(tmpdir(), 'cm-scnet-usage-'))
const previousHome = process.env.DSH_HOME
const disposers = []
const flash = 'DeepSeek-V4.1-Flash-261214'
const glm = 'GLM-5.2'
const alias = 'llm-scnet-token-plan'
const credits = plan => Number(plan.windows.credits.text.split('/')[0].trim().replaceAll(',', ''))
const apiOnly = { providers: { relay: 'api' }, models: { ['scnet:' + glm]: 'plan' } }
assert.equal(scnetQuotaMatcher(apiOnly, { localProvider: 'relay' })('relay', glm), false)
assert.equal(scnetQuotaMatcher(apiOnly, {}, { provider: 'relay' })('relay', glm), false)
assert.equal(scnetQuotaMatcher({}, {})('magpie', 'scnet-token-plan/GLM-5.4'), true)
assert.equal(scnetQuotaMatcher({}, {})('relay', 'zai/GLM-5.4'), false)

try {
  process.env.DSH_HOME = root
  const dir = join(root, 'storages', 'cost-meter')
  mkdirSync(dir, { recursive: true })
  // Existing installation: the automatic billing list was saved before SCNet was enabled.
  const config = {
    hideOfficialBalance: true, goQuota: { enabled: false },
    codingPlans: { scnet: { enabled: false, planCredits: 60000, display: 'both' } },
    planBilling: {
      autoProviders: [],
      models: { [alias + ':' + flash]: 'api', ['scnet-tokenplan:' + glm]: 'plan', ['relay:' + glm]: 'plan' },
      modelPlans: { ['scnet-tokenplan:' + glm]: 'qwen' },
    },
  }
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify({ version: 1, config, days: {}, migrations: ['plan-autodetect-v1'] }))
  let api, stream
  apply({
    on(name, fn) { if (name === 'llm/stream') stream = fn; return () => {} },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
    inject() {}, provide(name, value) { if (name === 'costMeter') api = value },
    get: key => key === 'settings' ? { get: () => ({}) } : undefined, logger: console,
  })
  async function call(provider, model) {
    const usage = { type: 'usage', usage: { inputTokens: 1_000_000, outputTokens: 0 } }
    const chunks = stream({ provider, model, sessionId: provider }, async function* () { yield usage })
    for await (const chunk of chunks) assert.deepEqual(chunk, usage)
  }
  async function refresh() {
    const result = await api.refreshCodingPlan('scnet')
    assert.ok(result.ok, result.message)
    return result.state.codingPlans.scnet
  }

  await call('scnet', flash)
  const before = await api.getState()
  await api.updateConfig({ codingPlans: { scnet: { enabled: true } } })
  const enabled = await api.getState()
  assert.deepEqual(enabled.config.planBilling, before.config.planBilling)
  assert.deepEqual(enabled.total, before.total, 'enabling quota must not reclassify past charges')
  assert.equal(credits(enabled.codingPlans.scnet), 1714, 'count the existing SCNet call with an empty auto list')
  await call(alias, glm)
  assert.equal(credits(await refresh()), 1714 + 6171, 'refresh includes new calls through subscription aliases')

  await call(alias, flash) // Explicitly billed as API.
  await call('scnet-tokenplan', glm) // Assigned to a different plan.
  await call('zai', glm)
  await call('relay', glm) // Generic Plan without a provider assignment.
  assert.equal(credits(await refresh()), 1714 + 6171, 'exclude API, other plans and unassigned channels')
  const bound = await api.updateConfig({ codingPlans: { scnet: { localProvider: 'relay' } } })
  assert.equal(stateSchema.parse(bound).config.codingPlans.scnet.localProvider, 'relay')
  assert.equal(sanitizeConfig(bound.config).codingPlans.scnet.localProvider, 'relay')
  assert.deepEqual(bound.config.planBilling, before.config.planBilling, 'quota bindings leave billing settings untouched')
  assert.equal(credits(await refresh()), 1714 + 2 * 6171, 'a custom provider can be added to the primary estimate')
  const cleared = await api.updateConfig({ codingPlans: { scnet: { localProvider: '' } } })
  assert.equal(cleared.config.codingPlans.scnet.localProvider, undefined)
  assert.equal(credits(await refresh()), 1714 + 6171, 'unbinding removes the custom provider')
  await api.updateConfig({ planBilling: { modelPlans: { ...config.planBilling.modelPlans, ['relay:' + glm]: 'scnet' } } })
  assert.equal(credits(await refresh()), 1714 + 2 * 6171, 'an explicit assignment includes the existing custom call')

  const other = { id: 'scnet-002', label: 'Second', enabled: true, provider: alias, planCredits: 60000 }
  await api.updateConfig({ codingPlans: { scnet: { localAccounts: [other] } } })
  const split = await api.getState()
  for (const localProvider of [alias, 'a:b', '  ', 'x'.repeat(129)]) {
    assert.ok(applyConfigPatch(split.config, { codingPlans: { scnet: { localProvider } } }).errors.length)
  }
  assert.equal(credits(split.codingPlans.scnet), 1714 + 6171, 'do not count a bound channel twice')
  assert.equal(credits(split.codingPlans.scnet.accountQuotas[0]), 6171, 'explicit API calls remain excluded on the second account')
  assert.equal(split.total.calls, 6)
  const snapshot = { used: 30000, total: 60000, fetchedAt: Date.now(), resetsAt: Date.now() + 3600000 }
  writeFileSync(join(dir, 'scnet_official.json'), JSON.stringify(snapshot))
  assert.equal(credits(await refresh()), snapshot.used, 'a valid external snapshot replaces the local estimate')
  await api.updateConfig({ codingPlans: { scnet: { enabled: false } } })
  assert.deepEqual((await api.getState()).total, split.total, 'snapshot reads and disabling quota preserve the ledger')
} finally {
  for (const dispose of disposers.reverse()) await dispose()
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
console.log('[ok] SCNet 本地用量、套餐归属、多账号隔离与外部快照优先级')
