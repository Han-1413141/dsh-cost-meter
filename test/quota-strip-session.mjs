import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

// Issue #661:额度横条跟随当前会话。开关打开时只保留当前会话所用套餐的 chip,预算 chip 不受影响;
// 开关关闭、宿主没有 modelSelection 投影或会话尚未选定模型时,行为与原来完全一致。
const el = (type, props, ...children) => ({ type, props, children })
const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort().map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
let factory
vm.runInNewContext(source.replace('exports.apply = apply', 'exports.followTest = { QuotaStrip, renderSidebarFooter, parseConfig, sessionPlanIdOf, sessionChipsOf }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } }, navigator: { language: 'zh-CN' },
})
const React = { createElement: el, useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect() {}, useRef: value => ({ current: value }) }
const ui = factory(name => name === 'react' ? React : {}).followTest

// 开关默认关闭:旧配置的 quotaStrip 形状不变;只在为 true 时保留,非布尔值被拒绝。
assert.equal(sanitizeConfig({}).quotaStrip.followSession, undefined, 'existing configurations keep every enabled plan in the strip')
assert.equal(sanitizeConfig({ quotaStrip: { followSession: false } }).quotaStrip.followSession, undefined)
assert.ok(applyConfigPatch(sanitizeConfig({}), { quotaStrip: { followSession: 'yes' } }).errors.length, 'non-boolean switch is rejected')
let config = sanitizeConfig({ quotaStrip: { enabled: true }, budget: { enabled: true, amount: 100 }, goQuota: { enabled: true }, codingPlans: { zai: { enabled: true }, kimi: { enabled: true } } })
const saved = applyConfigPatch(config, { quotaStrip: { ...config.quotaStrip, followSession: true } })
assert.deepEqual(saved.errors, [])
config = stateSchema.shape.config.parse(sanitizeConfig(JSON.parse(JSON.stringify(saved.config))))
assert.equal(config.quotaStrip.followSession, true, 'switch survives save, wire codec and reload')
assert.equal(ui.parseConfig(config, 'config').quotaStrip.followSession, true, 'client copy of the config keeps the switch')
assert.equal(ui.parseConfig(sanitizeConfig({ quotaStrip: { enabled: true } }), 'config').quotaStrip.followSession, undefined)

// 当前会话套餐的判定:先看 modelPlans 手工指定,再按渠道名匹配;没有所选模型时为 undefined,模型不属于任何套餐时为 null。
const bare = sanitizeConfig({})
const manual = sanitizeConfig({ planBilling: { modelPlans: { 'custom-token-plan:glm-5.4': 'zai' } } })
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'glm-coding-plan', model: 'glm-4.6' }, lastUsed: { provider: 'kimi-code' } }, bare), 'zai', 'the model picked for the next message wins')
assert.equal(ui.sessionPlanIdOf({ next: null, lastUsed: { provider: 'kimi-code' } }, bare), 'kimi', 'falls back to the last used model')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'openai-codex' }, lastUsed: null }, bare), 'codex', 'a selection without a model still resolves its plan')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'opencode-go' } }, bare), 'go')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'custom-token-plan', model: 'glm-5.4' } }, bare), null, 'an unassigned custom channel belongs to no plan')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'custom-token-plan', model: 'glm-5.4' } }, manual), 'zai', 'manual modelPlans assignment decides first')
const custom = { next: { provider: 'relay', model: 'GLM-5.4' } }
const routeState = { codingPlans: { scnet: { scnetRoutes: { plans: ['relay'], payg: ['scnet'], unknown: [] } } } }
assert.equal(ui.sessionPlanIdOf(custom, bare, routeState), 'scnet')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'llm-scnet-tp' } }, bare), 'scnet')
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'llm-scnet' } }, bare, routeState), null)
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'llm-relay', model: 'GLM-5.4' } },
  { planBilling: { models: { 'relay:GLM-5.4': 'api' } } }, routeState), null)
const scnet = sanitizeConfig({ codingPlans: { scnet: { enabled: true, localProvider: 'relay' } } })
assert.equal(ui.sessionPlanIdOf(custom, scnet), 'scnet', 'follow the selected SCNet provider')
scnet.planBilling.providers.relay = 'api'
assert.equal(ui.sessionPlanIdOf(custom, scnet), null, 'manual API takes priority over quota-only bindings')
for (const selection of [undefined, null, {}, { next: null, lastUsed: null }, { next: {} }]) assert.equal(ui.sessionPlanIdOf(selection, bare), undefined, 'no selected model')

const apiOverride = sanitizeConfig({ planBilling: { models: { 'kimi-code:kimi-k3': 'api' } } })
assert.equal(ui.sessionPlanIdOf({ next: { provider: 'kimi-code', model: 'kimi-k3' } }, apiOverride), null)
const chips = [{ key: 'budget' }, { key: 'go', plan: 'go' }, { key: 'zai', plan: 'zai' }, { key: 'kimi', plan: 'kimi' }, { key: 'factory@home:core', plan: 'factory' }]
assert.deepEqual(ui.sessionChipsOf(chips, undefined), chips, 'unknown session plan keeps every chip')
assert.deepEqual(ui.sessionChipsOf(chips, 'zai').map(chip => chip.key), ['budget', 'zai'], 'only the chips of the session plan remain and the budget always stays')
assert.deepEqual(ui.sessionChipsOf(chips, null).map(chip => chip.key), ['budget'], 'a model outside every plan hides every plan chip but keeps the budget')

const stateOf = patch => ({ config: ui.parseConfig({ ...config, quotaStrip: { ...config.quotaStrip, ...patch } }, 'config'), budgetUsed: 40,
  goQuota: { status: 'ok', rolling: { percent: 30 } },
  codingPlans: { zai: { status: 'ok', windows: { fiveHour: { percent: 40 } } }, kimi: { status: 'ok', windows: { fiveHour: { percent: 60 } } } } })
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object' ? [node, ...nodes(node.props?.trigger), ...(node.children ?? []).flatMap(nodes)] : []
const PLAN_KEYS = ['budget', 'go', 'kimi', 'zai']
const strip = (state, useProjection) => ui.QuotaStrip({ useCost: () => ({ state }), useProjection })
const chipKeys = (state, selection) => nodes(strip(state, () => selection)).map(node => node.props?.key).filter(key => PLAN_KEYS.includes(key)).sort()
const zai = { next: { provider: 'glm-coding-plan', model: 'glm-4.6' } }, unknown = { next: { provider: 'custom-token-plan', model: 'glm-5.4' } }, none = { next: null, lastUsed: null }
assert.deepEqual(chipKeys(stateOf({}), zai), ['budget', 'zai'], 'follow-session keeps the budget chip and the chip of the session plan')
assert.deepEqual(chipKeys(stateOf({}), { next: { provider: 'kimi-code' } }), ['budget', 'kimi'])
assert.deepEqual(chipKeys(stateOf({}), { next: { provider: 'opencode-go' } }), ['budget', 'go'])
assert.deepEqual(chipKeys(stateOf({ budget: false }), { next: { provider: 'kimi-code' } }), ['kimi'], 'the budget chip is still governed by its own switch')
assert.deepEqual(chipKeys(stateOf({}), unknown), ['budget'], 'a session model outside every plan hides all plan chips')
const assigned = { ...stateOf({}), config: ui.parseConfig({ ...config, planBilling: { ...config.planBilling, modelPlans: { 'custom-token-plan:glm-5.4': 'zai' } } }, 'config') }
assert.deepEqual(chipKeys(assigned, unknown), ['budget', 'zai'], 'a manual plan assignment decides for a custom channel')
assert.equal(strip(stateOf({ budget: false }), () => unknown), null, 'nothing left to show hides the whole strip')
assert.deepEqual(chipKeys(stateOf({}), none), PLAN_KEYS, 'no selected model yet: every enabled plan is shown')
assert.deepEqual(chipKeys(stateOf({ followSession: false }), zai), PLAN_KEYS, 'switch off: unchanged behaviour')
assert.deepEqual(chipKeys(stateOf({}), () => { throw new Error('no such projection') }), PLAN_KEYS, 'a host without the modelSelection projection keeps the full strip')
assert.deepEqual(chipKeys(stateOf({}), undefined), PLAN_KEYS, 'a host that provides no projection hook keeps the full strip')
// One visibility decision feeds normal, compact and icon layouts, including sub-accounts.
const sidebarKeys = (provider, { followSession = true, preview = false, icons = false } = {}) => {
  const plan = { enabled: true, display: 'sidebar' }
  const config = sanitizeConfig({ sidebarStyle: icons ? 'icons' : 'standard', sidebarSimple: false,
    hideOfficialBalance: true, hideTodayCost: true, quotaStrip: { enabled: false, followSession },
    budget: { enabled: true, amount: 100 }, goQuota: plan, codexQuotaEnabled: true,
    codingPlans: { kimi: plan, minimax: plan, 'volcengine-agent': plan } })
  const state = { config, goQuota: { status: 'ok', rolling: { percent: 31 }, accountQuotas: [{ accountId: 'extra' }] },
    codingPlans: { kimi: { accountQuotas: [{ accountId: 'extra' }] } } }
  const tree = ui.renderSidebarFooter(state, true, undefined, preview, provider, false, false, { provider, model: 'demo' })
  const rows = icons ? tree.children[0].props.nodes : tree.children
  return Array.from(rows, row => row.props.key).filter(key => key !== 'peak').sort()
}
const allCards = ['budget', 'codex', 'go', 'plan:kimi', 'plan:minimax', 'plan:volcengine-agent']
assert.deepEqual(sidebarKeys(undefined), allCards)
assert.deepEqual(sidebarKeys('  '), allCards)
assert.deepEqual(sidebarKeys('kimi-code', { followSession: false }), allCards)
assert.deepEqual(sidebarKeys('kimi-code', { preview: true }), allCards)
assert.deepEqual(sidebarKeys('kimi-code'), ['budget', 'plan:kimi'])
assert.deepEqual(sidebarKeys('minimax', { icons: true }), ['budget', 'plan:minimax'])
assert.deepEqual(sidebarKeys('ark-agent-plan'), ['budget', 'plan:volcengine-agent'])
assert.deepEqual(sidebarKeys('opencode-go'), ['budget', 'go'])
assert.deepEqual(sidebarKeys('openai-codex'), ['budget', 'codex'])
assert.deepEqual(sidebarKeys('custom-pay-as-you-go-api'), ['budget'])
console.log('[ok] quota strip follows the session: opt-in switch survives save and reload, manual or channel-based plan matching, plan chips filtered by the current session model, budget chip and off state unchanged')
