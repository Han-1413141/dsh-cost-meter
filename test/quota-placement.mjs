import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const el = (type, props, ...children) => ({ type, props, children })
const fragment = readFileSync(new URL('../src/client/02-validators-helpers-sidebar.js', import.meta.url), 'utf8')
export const quotaPlacementHelpers = new Function('el', fragment.slice(fragment.indexOf('function quotaInComposer('), fragment.indexOf('function QuotaStrip(')) + '\nreturn { quotaInComposer, quotaPlacementValue, quotaPlacementPatch, quotaPlacementOptions }')(el)
const { quotaInComposer, quotaPlacementValue, quotaPlacementPatch } = quotaPlacementHelpers
let config = sanitizeConfig({ locale: 'zh', codingPlans: { zai: { enabled: true, display: 'sidebar' }, kimi: { enabled: true, display: 'both' } } })
assert.equal(config.balance.showSource, false)
assert.equal(config.codingPlans.zai.showInComposer, undefined, 'old placement remains governed by existing strip defaults')
const save = patch => {
  const result = applyConfigPatch(config, patch)
  assert.deepEqual(result.errors, [])
  config = stateSchema.shape.config.parse(sanitizeConfig(JSON.parse(JSON.stringify(result.config))))
}
const sibling = JSON.stringify(config.codingPlans.kimi)
for (const value of ['sidebar', 'settings', 'both', 'composer', 'sidebar-composer', 'settings-composer', 'all', 'off']) {
  save({ codingPlans: { ...config.codingPlans, zai: { ...config.codingPlans.zai, ...quotaPlacementPatch(value) } } })
  const entry = config.codingPlans.zai
  assert.equal(quotaPlacementValue(entry, config.quotaStrip, 'plans'), value, 'selection survives save, wire codec and reload')
  assert.equal(quotaInComposer(entry, config.quotaStrip, 'plans'), ['composer', 'sidebar-composer', 'settings-composer', 'all'].includes(value))
  assert.equal(JSON.stringify(config.codingPlans.kimi), sibling, 'moving one vendor does not alter another vendor')
}
save({ goQuota: { ...config.goQuota, ...quotaPlacementPatch('composer') }, balance: { ...config.balance, showSource: true } })
assert.equal(config.goQuota.showInComposer, true)
assert.equal(config.balance.showSource, true)
for (const invalid of ['yes', 1, null]) {
  assert.ok(applyConfigPatch(config, { balance: { ...config.balance, showSource: invalid } }).errors.length)
  assert.ok(applyConfigPatch(config, { goQuota: { ...config.goQuota, showInComposer: invalid } }).errors.length)
  assert.ok(applyConfigPatch(config, { codingPlans: { ...config.codingPlans, zai: { ...config.codingPlans.zai, showInComposer: invalid } } }).errors.length)
}
const legacy = { enabled: true, display: 'sidebar' }, strip = { enabled: true, plans: true }
assert.equal(quotaInComposer(legacy, strip, 'plans'), true)
assert.equal(quotaPlacementValue(legacy, strip, 'plans'), 'sidebar-composer')
assert.equal(quotaInComposer({ ...legacy, showInComposer: false }, strip, 'plans'), false, 'explicit sidebar selection overrides old all-plan strip')

const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort().map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
let factory
vm.runInNewContext(source.replace('exports.apply = apply', 'exports.placementTest = { QuotaStrip, balanceLabel, makeT, parseConfig }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } }, navigator: { language: 'zh-CN' },
})
const React = { createElement: el, useState: value => [typeof value === 'function' ? value() : value, () => {}], useEffect() {}, useRef: value => ({ current: value }) }
const ui = factory(name => name === 'react' ? React : {}).placementTest
assert.equal(ui.balanceLabel(ui.makeT('zh'), sanitizeConfig({})), '余额')
assert.equal(ui.balanceLabel(ui.makeT('zh'), config), 'DeepSeek 余额')
assert.equal(ui.parseConfig(config, 'config').goQuota.showInComposer, true)
const plan = { enabled: true, display: 'off', showInComposer: true }
const displayConfig = sanitizeConfig({ codingPlans: { zai: plan, kimi: { ...plan, showInComposer: false } }, quotaStrip: { enabled: false } })
const tree = ui.QuotaStrip({ useCost: () => ({ state: { config: displayConfig, codingPlans: { zai: { status: 'ok', windows: { fiveHour: { percent: 30 }, weekly: { percent: 100 } } }, kimi: { status: 'ok', windows: { weekly: { percent: 10 } } } } } }) })
const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object' ? [node, ...nodes(node.props?.trigger), ...(node.children ?? []).flatMap(nodes)] : []
const chips = nodes(tree).filter(node => node.props?.className?.startsWith('cm-qchip'))
assert.equal(chips.length, 1, 'a single explicit placement shows only that vendor even when the default strip is disabled')
assert.equal(nodes(tree).filter(node => node.props?.key === 'zai').length, 1)
const textOf = node => Array.isArray(node) ? node.map(textOf).join('') : node && typeof node === 'object' ? textOf(node.children ?? []) : node == null ? '' : String(node)
for (const planAmounts of [true, false]) {
  const config = sanitizeConfig({ codingPlans: { opendesign: { enabled: true, showInComposer: true } }, quotaStrip: { planAmounts } })
  assert.equal(stateSchema.shape.config.parse(config).quotaStrip.planAmounts, planAmounts)
  assert.equal(ui.parseConfig(config, 'config').quotaStrip.planAmounts, planAmounts)
  const state = { config, codingPlans: { opendesign: { status: 'ok', windows: { weekly: { percent: 36 }, balance: { text: '$1.0000' } } } } }
  const tree = ui.QuotaStrip({ useCost: () => ({ state }) })
  assert.equal(textOf(tree).includes('¥7.20'), planAmounts, 'amount switch changes visible text')
  assert.ok(!textOf(tree).includes('$1.0000'), 'strip uses the same precision as the sidebar')
  assert.ok(nodes(tree).some(node => node.props?.className === 'cm-qseg'), 'progress remains visible')
  assert.ok(nodes(tree).some(node => String(node.props?.label ?? '').includes('¥7.20')), 'balance remains in the tooltip')
}
for (const direction of ['used', 'remaining']) {
  const config = sanitizeConfig({ locale: 'zh', barDirections: { plan: direction }, codingPlans: { anthropic: { enabled: true, showInComposer: true } } })
  const state = { config, codingPlans: { anthropic: { status: 'ok', windows: { five_hour: { percent: 0.437 } } } } }
  const tree = ui.QuotaStrip({ useCost: () => ({ state }) })
  const shown = direction === 'used' ? '0.44%' : '99.56%'
  assert.ok(textOf(tree).includes(shown), textOf(tree))
  assert.ok(nodes(tree).some(node => String(node.props?.label ?? '').includes(shown)), 'tooltip and strip show the same direction')
}
save({ planBalanceCurrency: 'balance' })
assert.equal(sanitizeConfig(config).planBalanceCurrency, 'balance')
for (const value of [0, 4, 10, 'configured']) {
  save({ planBalanceCurrency: 'CNY', planBalanceDecimals: value })
  const parsed = ui.parseConfig(config, 'config')
  assert.equal(parsed.planBalanceCurrency, 'CNY')
  assert.equal(parsed.planBalanceDecimals, value)
  assert.equal(parsed.balance.currency, 'auto')
}
for (const value of [-1, 11, 0.5, null, '4', true]) {
  assert.ok(applyConfigPatch(config, { planBalanceDecimals: value }).errors.length)
  assert.equal(sanitizeConfig({ planBalanceDecimals: value }).planBalanceDecimals, 2)
}
assert.ok(applyConfigPatch(config, { planBalanceCurrency: 'XYZ' }).errors.length)
assert.equal(sanitizeConfig({ planBalanceCurrency: 'XYZ' }).planBalanceCurrency, 'auto')
assert.equal(sanitizeConfig({}).quotaStrip.planAmounts, true, 'older configurations keep amounts visible')
for (const locale of ['zh', 'en']) for (const direction of ['used', 'remaining']) {
  const c = sanitizeConfig({ locale, currency: 'USD', symbol: '$', exchangeRate: 1,
    budget: { enabled: true, amount: 100 }, goQuota: { enabled: true },
    codingPlans: { zai: { enabled: true } }, quotaStrip: { enabled: true },
    barDirections: { budget: direction, go: direction, plan: direction } })
  const state = { config: c, budgetUsed: 25, goQuota: { status: 'ok', rolling: { percent: 30 } },
    codingPlans: { zai: { status: 'ok', windows: { fiveHour: { percent: 40 } } } } }
  const rendered = ui.QuotaStrip({ useCost: () => ({ state }) })
  const labels = nodes(rendered).filter(node => node.props?.className === 'cm-qseg').map(textOf)
  assert.equal(labels.length, 3)
  assert.deepEqual(labels, [25, 30, 40].map(used => ui.makeT(locale)(direction === 'used' ? 'quotaUsed' : 'quotaRemaining', { pct: (direction === 'used' ? used : 100 - used).toFixed(2) })), 'budget, Go and Plan explicitly label the preserved used/remaining direction')
}
console.log('[ok] quota placement: all location combinations, vendor isolation, wire/reload, legacy strip defaults, composer-only chips and optional balance source')
