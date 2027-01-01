// issue #662:套餐月费 → 已回本倍数 / 满额回本倍数。
// ① 纯函数 planFeePayback:窗口选择、币种换算、无月费/无估算;
// ② buildPlanStats 只给填了月费且有估算的套餐附带 feePayback;
// ③ 配置三处放行:applyConfigPatch / sanitizeConfig / strict schema;
// ④ 真实服务 e2e:填写月费 → 快照含 feePayback,通过 strict codec,客户端读到新字段;
// ⑤ 套餐卡:月费文案(中/英、含倍数/仅月费)与月费输入框接线。
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { buildPlanStats, planFeePayback, convertRecentCallsToBuckets } from '../lib/plan-billing.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'
import { apply } from '../lib/index.js'

// ── ① 纯函数 ──
// 等值金额是窗口估算的美元值;月费用人民币时按插件汇率(1 美元 = 7 元)换算后再相除。
const cny7 = { currency: 'USD', fxRates: { CNY: 7 } }
const windows = { fiveHour: { percent: 12.5, per1Cost: 0.5 }, monthly: { percent: 30, per1Cost: 1 } }
assert.deepEqual(planFeePayback(windows, { monthlyFee: 100 }, cny7), {
  window: 'monthly', currency: 'CNY', fee: 100,
  usedCost: 210, usedMultiplier: 2.1, fullCost: 700, fullMultiplier: 7,
}, 'monthly 窗口优先:已用 30% × 每 1% 1 美元 = 30 美元 = 210 元')
assert.equal(planFeePayback({ weekly: { percent: 20, per1Cost: 0.25 } }, { monthlyFee: 50 }, cny7).window, 'weekly', '没有 monthly 窗口时取可用的窗口')
assert.equal(planFeePayback({ monthly: { percent: 0, per1Cost: null }, fiveHour: { percent: 10, per1Cost: 0.4 } }, { monthlyFee: 20 }, cny7).window, 'fiveHour', 'monthly 窗口没有估算时退到其它有估算的窗口')
assert.deepEqual(planFeePayback({ monthly: { percent: 50, per1Cost: 0.2 } }, { monthlyFee: 10, feeCurrency: 'USD' }, cny7), {
  window: 'monthly', currency: 'USD', fee: 10, usedCost: 10, usedMultiplier: 1, fullCost: 20, fullMultiplier: 2,
}, '美元月费:按 1:1 比较,不受人民币汇率影响')
assert.equal(planFeePayback({ monthly: { percent: 10, per1Cost: 1 } }, { monthlyFee: 75 }, { currency: 'CNY', exchangeRate: 7.5 }).usedMultiplier, 1, '展示币种的手动汇率同样用于月费换算')
assert.equal(planFeePayback({ monthly: { percent: 150, per1Cost: 1 } }, { monthlyFee: 100, feeCurrency: 'USD' }, { currency: 'USD' }).usedMultiplier, 1, '读数越界按 100% 截断')
for (const plan of [undefined, {}, { monthlyFee: 0 }, { monthlyFee: -5 }, { monthlyFee: 'abc' }, { monthlyFee: null }]) {
  assert.equal(planFeePayback(windows, plan, cny7), null, '无月费或月费非法:不算倍数 ' + JSON.stringify(plan))
}
assert.equal(planFeePayback(windows, { monthlyFee: Number.MIN_VALUE }, cny7), null, 'overflow cannot invalidate the entire wire snapshot')
assert.equal('monthlyFee' in sanitizeConfig({ codingPlans: { kimi: { monthlyFee: '1e999' } } }).codingPlans.kimi, false)
for (const empty of [undefined, {}, { monthly: { percent: 30, per1Cost: null }, weekly: { percent: 40, per1Cost: 0 } }]) {
  assert.equal(planFeePayback(empty, { monthlyFee: 100 }, cny7), null, '没有任何窗口估算:不算倍数')
}

// ── ② buildPlanStats ──
const nowMs = Date.parse('2026-12-10T08:00:00Z')
const hourBuckets = convertRecentCallsToBuckets([{ t: nowMs - 60_000, provider: 'minimax', tokens: 1100, cost: 60 }])
const snapshot = { status: 'ok', windows: { monthly: { percent: 30, resetsAt: '' } } }
const statsOf = (config, buckets = hourBuckets) => buildPlanStats({
  days: {}, hourBuckets: buckets, samples: {}, nowMs,
  codingPlans: { minimax: snapshot, scnet: snapshot }, goQuota: { status: 'off' }, config,
})
const feeConfig = sanitizeConfig({ exchangeRate: 7, codingPlans: { minimax: { enabled: true, monthlyFee: 199 }, scnet: { enabled: true, monthlyFee: 199 } } })
const withFee = statsOf(feeConfig)
const payback = withFee.providers.minimax.feePayback
assert.ok(payback, '填写月费且有估算时附带 feePayback')
assert.equal(payback.window, 'monthly', '取 monthly 窗口')
assert.ok(Math.abs(payback.usedCost - 420) < 1e-9 && Math.abs(payback.usedMultiplier - 420 / 199) < 1e-9, '已用 30% × 每 1% 2 美元 = 60 美元 = 420 元')
assert.ok(Math.abs(payback.fullCost - 1400) < 1e-9 && Math.abs(payback.fullMultiplier - 1400 / 199) < 1e-9, '满额 200 美元 = 1400 元')
assert.deepEqual(planFeePayback(withFee.providers.minimax.windows, feeConfig.codingPlans.minimax, feeConfig), payback, '快照与纯函数同源')
assert.equal(withFee.providers.scnet, undefined, 'scnet 仍不参与统计')
assert.equal('feePayback' in statsOf(sanitizeConfig({ codingPlans: { minimax: { enabled: true } } })).providers.minimax, false, '未填月费:快照形状不变')
assert.equal('feePayback' in statsOf(feeConfig, {}).providers.minimax, false, '填了月费但没有估算:不附带 feePayback')

// ── ③ 配置:校验、清洗与 strict schema ──
const base = sanitizeConfig({})
const patched = applyConfigPatch(base, { codingPlans: { minimax: { enabled: true, monthlyFee: 199, feeCurrency: 'USD' } } })
assert.deepEqual(patched.errors, [], '月费补丁通过校验')
assert.equal(patched.config.codingPlans.minimax.monthlyFee, 199)
assert.equal(patched.config.codingPlans.minimax.feeCurrency, 'USD')
const defaulted = applyConfigPatch(base, { codingPlans: { minimax: { enabled: true, monthlyFee: '199.5', feeCurrency: 'EUR' } } })
assert.deepEqual(defaulted.errors, [], '币种不在可选范围时回落人民币,不报错')
assert.equal(defaulted.config.codingPlans.minimax.monthlyFee, 199.5)
assert.equal(defaulted.config.codingPlans.minimax.feeCurrency, 'CNY', '默认 CNY')
for (const bad of [0, -1, 'abc', null, NaN, true, [5]]) {
  const result = applyConfigPatch(base, { codingPlans: { minimax: { enabled: true, monthlyFee: bad } } })
  assert.deepEqual(result.errors, [], '非法月费不报错 ' + String(bad))
  assert.equal('monthlyFee' in result.config.codingPlans.minimax, false, '非法月费按未填处理 ' + String(bad))
}
const cleared = applyConfigPatch(patched.config, { codingPlans: { minimax: { monthlyFee: null } } })
assert.equal('monthlyFee' in cleared.config.codingPlans.minimax || 'feeCurrency' in cleared.config.codingPlans.minimax, false, '清空月费即删除两个字段')
assert.equal(cleared.config.codingPlans.minimax.enabled, true, '清空月费不影响其它设置')
const resanitized = sanitizeConfig(JSON.parse(JSON.stringify(patched.config)))
assert.equal(resanitized.codingPlans.minimax.monthlyFee, 199, 'sanitizeConfig 保留月费')
assert.equal(resanitized.codingPlans.minimax.feeCurrency, 'USD', 'sanitizeConfig 保留币种')
assert.equal('monthlyFee' in sanitizeConfig({ codingPlans: { minimax: { enabled: true, monthlyFee: -3, feeCurrency: 'USD' } } }).codingPlans.minimax, false, 'sanitizeConfig 剔除非法月费')
const wire = stateSchema.shape.config.parse(JSON.parse(JSON.stringify(patched.config)))
assert.equal(wire.codingPlans.minimax.monthlyFee, 199, 'strict schema 下发月费')
assert.equal(wire.codingPlans.minimax.feeCurrency, 'USD', 'strict schema 下发币种')
const updatePatch = TYPERT.invocations.find(i => i.method === 'updateConfig').parameters[0].codec.schema
assert.equal(updatePatch.safeParse({ codingPlans: { minimax: { monthlyFee: 199, feeCurrency: 'CNY' } } }).success, true, 'updateConfig 补丁通过 strict codec')
assert.equal(updatePatch.safeParse({ codingPlans: { minimax: { monthlyFee: null } } }).success, true, '清空月费的补丁通过 strict codec')

// ── 客户端读侧与套餐卡(真实源码,桩 React)──
const plain = value => JSON.parse(JSON.stringify(value))
const source = readdirSync(new URL('../src/client/', import.meta.url)).filter(name => name.endsWith('.js')).sort()
  .map(name => readFileSync(new URL('../src/client/' + name, import.meta.url), 'utf8')).join('')
let factory, hooks = [], cursor = 0
const React = {
  createElement: (type, props, ...children) => type?.name === 'QuotaEditor' ? type(props)
    : ({ type, props: props ?? {}, children: children.flat(Infinity) }),
  Fragment: 'fragment', useEffect() {}, useRef: value => ({ current: value }),
  useState: value => { const i = cursor++; if (!(i in hooks)) hooks[i] = typeof value === 'function' ? value() : value; return [hooks[i], next => { hooks[i] = typeof next === 'function' ? next(hooks[i]) : next }] },
}
vm.runInNewContext(source.replace('exports.apply = apply',
  'exports.test = { parseConfig, parseState, makeT, resolveLocale, numInput, useQuotaRefresh, quotaPlacementValue, quotaPlacementOptions, formatBalanceMoney, planProviderIdOfLocal }; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: module => { factory = module.factory } }, localStorage: { getItem: () => null } }, navigator: { language: 'zh-CN' },
})
const ui = factory(name => name === 'react' ? React : { Tooltip: 'tooltip' }).test
ui.QuotaCard = 'quota-card'
let plansFactory
vm.runInNewContext(readFileSync(new URL('../src/plan-settings/index.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { plansFactory = value.factory } } },
})
const planPage = plansFactory(name => name === 'react' ? React : {}).mount(ui)
const nodes = tree => tree && typeof tree === 'object' ? [tree, ...(tree.children ?? []).flatMap(nodes)] : []
const textOf = tree => typeof tree === 'string' ? tree : (tree?.children ?? []).map(textOf).join('')
// 渲染一张套餐卡(QuotaSettingsCard 默认分支 → PlanQuotaCard):返回卡片元素与草稿修改;statusNode / configNode 是已算好的子树。
function renderCard(state, planId, draft = null) {
  const edits = []
  cursor = 0
  const props = { state, api: {}, t: ui.makeT(ui.resolveLocale(state.config)), draft, setDraft: next => edits.push(plain(next)), planId, labelKey: 'codingPlanKimi', targeted: false }
  const card = planPage(props).type(props)
  return { edits, card }
}
const feeLineOf = (state, planId) => {
  const line = nodes(renderCard(state, planId).card.props.statusNode).find(node => node.props['data-cm-plan-fee'] === planId)
  return line ? textOf(line) : null
}

// ── ④ 真实服务 e2e:千问本地计量 + 月费 ──
const root = mkdtempSync(join(tmpdir(), 'cm-fee-payback-'))
const previousHome = process.env.DSH_HOME
const cleanup = []
let liveState
try {
  process.env.DSH_HOME = join(root, 'home')
  mkdirSync(join(process.env.DSH_HOME, 'storages', 'cost-meter'), { recursive: true })
  const provided = {}
  let streamHandler
  apply({
    on: (name, handler) => { if (name === 'llm/stream') streamHandler = handler; return () => {} },
    effect: fn => { const dispose = fn(); if (typeof dispose === 'function') cleanup.push(dispose) },
    inject() {}, provide: (name, value) => { provided[name] = value }, logger: console,
    get: key => key === 'settings' ? { get: () => ({}) } : undefined,
  })
  await provided.costMeter.updateConfig({ hideOfficialBalance: true, planBilling: { providers: { qwen: 'plan' } }, goQuota: { enabled: false },
    codingPlans: { qwen: { enabled: true, monthlyFee: 199,
      planCredits: 200000, planStart: new Date().toLocaleDateString('sv-SE'),
      rates: { 'qwen3.8-flash': { input: 100, cachedInput: 10, output: 200 } } } } })
  // qianwen-tokenplan 是千问订阅渠道别名(按量渠道 qianwen 不计入套餐额度);6000 万输入 token = 6000 Credits。
  for await (const chunk of streamHandler({ provider: 'qianwen-tokenplan', model: 'qwen3.8-flash', sessionId: 'fee-session' }, () => (async function* () {
    yield { type: 'usage', usage: { inputTokens: 60e6, outputTokens: 0 } }
  })())) assert.equal(chunk.type, 'usage')
  const state = await provided.costMeter.getState()
  liveState = plain(state)
  assert.equal(state.config.codingPlans.qwen.monthlyFee, 199, '月费经真实服务保存并回到快照')
  assert.equal(state.config.codingPlans.qwen.feeCurrency, 'CNY', '未选币种时默认人民币')
  const livePayback = state.planStats?.providers?.qwen?.feePayback
  assert.ok(livePayback, '产生本地用量后快照含 feePayback')
  assert.equal(livePayback.window, 'monthly')
  assert.ok(livePayback.usedMultiplier > 0 && Math.abs(livePayback.usedMultiplier - livePayback.usedCost / 199) < 1e-9, '倍数 = 已用等值金额 ÷ 月费')
  assert.deepEqual(planFeePayback(state.planStats.providers.qwen.windows, state.config.codingPlans.qwen, state.config), plain(livePayback), '快照与纯函数同源')
  const codec = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(plain(state))
  assert.ok(codec.success, '含 feePayback 的快照通过 getState strict codec:' + (codec.success ? '' : JSON.stringify(codec.error.issues.slice(0, 3))))
  // 客户端读侧:配置与统计里的新字段都能拿到。
  const clientConfig = ui.parseConfig(plain(state.config), 'config')
  assert.equal(clientConfig.codingPlans.qwen.monthlyFee, 199, '客户端 parseConfig 读到月费')
  assert.equal(clientConfig.codingPlans.qwen.feeCurrency, 'CNY', '客户端 parseConfig 读到币种')
  assert.equal(clientConfig.codingPlans.minimax?.monthlyFee, undefined, '未填月费的套餐不带该键')
  assert.deepEqual(plain(ui.parseState(plain(state), 'state').planStats.providers.qwen.feePayback), plain(livePayback), '客户端 parseState 读到 feePayback')
  // 形状不符的 feePayback 整体丢弃,不把残缺数字交给界面。
  const broken = plain(state)
  broken.planStats.providers.qwen.feePayback.currency = 'EUR'
  assert.equal(ui.parseState(broken, 'state').planStats.providers.qwen.feePayback, undefined, '客户端丢弃不合法的 feePayback')
  // 清空月费:字段删除,快照不再附带 feePayback,其它设置不受影响。
  const clearedState = await provided.costMeter.updateConfig({ codingPlans: { qwen: { monthlyFee: null } } })
  assert.equal('monthlyFee' in clearedState.config.codingPlans.qwen, false, '清空月费即删除字段')
  assert.equal(clearedState.config.codingPlans.qwen.enabled, true, '清空月费不影响其它设置')
  assert.equal(clearedState.planStats.providers.qwen.feePayback, undefined, '清空月费后不再下发 feePayback')
  assert.ok(clearedState.planStats.providers.qwen.windows.monthly, '窗口统计照常下发')
} finally {
  for (const dispose of cleanup.reverse()) await dispose()
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  assert.equal(dirname(resolve(root)), resolve(tmpdir()), '仅清理本测试创建的临时目录')
  rmSync(root, { recursive: true, force: true })
}

// ── ⑤ 套餐卡文案与输入框 ──
// 以真实快照为底:Kimi 套餐月费 199 元,月窗口已用 30% 、每 1% 等值 2 美元(汇率 7.2)→ 已用 432 元、满额 1440 元。
const round = value => Math.round(value * 100) / 100
const FEE = 199, USED = 432, FULL = 1440
const cardStateOf = (locale, plan = { monthlyFee: FEE }, windowKey = 'monthly') => {
  const state = plain(liveState)
  state.config = ui.parseConfig(plain({ ...state.config, locale, codingPlans: { ...state.config.codingPlans, kimi: { enabled: true, ...plan } } }), 'config')
  state.planStats.providers.kimi = plan.monthlyFee > 0 && windowKey
    ? { windows: {}, intervals: {}, feePayback: { window: windowKey, currency: 'CNY', fee: FEE, usedCost: USED, usedMultiplier: USED / FEE, fullCost: FULL, fullMultiplier: FULL / FEE } }
    : { windows: {}, intervals: {} }
  return ui.parseState(state, 'state')
}
const zhLine = windowKey => windowKey && windowKey !== 'monthly' ? '本周' : ''
const enLine = windowKey => windowKey && windowKey !== 'monthly' ? 'This week ' : ''
for (const windowKey of ['monthly', 'weekly']) {
  const zh = cardStateOf('zh', { monthlyFee: FEE }, windowKey)
  const en = cardStateOf('en', { monthlyFee: FEE }, windowKey)
  const scopeZh = zhLine(windowKey), scopeEn = enLine(windowKey)
  assert.equal(feeLineOf(zh, 'kimi'), `月费 ¥${FEE.toFixed(2)} · ${scopeZh}已用等值 ¥${USED.toFixed(2)}（已回本 ${round(USED / FEE)} 倍） · ${scopeZh}满额约 ¥${FULL.toFixed(2)}（${round(FULL / FEE)} 倍）`, '中文:月费 · 已回本倍数 · 满额回本倍数(' + windowKey + ')')
  assert.equal(feeLineOf(en, 'kimi'), `Monthly fee ¥${FEE.toFixed(2)} · ${scopeEn}used ≈ ¥${USED.toFixed(2)} (${round(USED / FEE)}×) · ${scopeEn}full quota ≈ ¥${FULL.toFixed(2)} (${round(FULL / FEE)}×)`, '英文:月费 · 已回本倍数 · 满额回本倍数(' + windowKey + ')')
}
// 没有估算数据:只显示月费,不显示倍数;未填月费:整行不显示。
assert.equal(feeLineOf(cardStateOf('zh', { monthlyFee: FEE }, ''), 'kimi'), '月费 ¥199.00', '无估算数据时只显示月费')
assert.equal(feeLineOf(cardStateOf('en', { monthlyFee: FEE }, ''), 'kimi'), 'Monthly fee ¥199.00', '无估算数据时只显示月费(英文)')
assert.equal(feeLineOf(cardStateOf('zh', {}), 'kimi'), null, '未填月费时不显示月费行')
// 设置面板:月费输入框与币种选择写入草稿;清空输入框提交 null。
for (const [locale, feeLabel, currencyLabel] of [['zh', '月费', '月费币种'], ['en', 'Monthly fee', 'Fee currency']]) {
  const state = cardStateOf(locale, {})
  const { card, edits } = renderCard(state, 'kimi', { codingPlans: { kimi: state.config.codingPlans.kimi } })
  const fields = nodes(card.props.configNode)
  const input = fields.find(node => node.type === 'input' && node.props['aria-label'] === feeLabel)
  const select = fields.find(node => node.type === 'select' && node.props['aria-label'] === currencyLabel)
  assert.ok(input && select, '套餐设置里有月费输入框与币种选择(' + locale + ')')
  assert.equal(input.props.value, '', '未填月费时输入框为空')
  assert.equal(select.props.value, 'CNY', '币种默认人民币')
  input.props.onChange({ target: { value: '199' } })
  assert.equal(edits.at(-1).codingPlans.kimi.monthlyFee, 199, '输入月费写入草稿')
  input.props.onChange({ target: { value: '' } })
  assert.equal(edits.at(-1).codingPlans.kimi.monthlyFee, null, '清空输入框提交 null,服务端据此删除月费')
  select.props.onChange({ target: { value: 'USD' } })
  assert.equal(edits.at(-1).codingPlans.kimi.feeCurrency, 'USD', '选择币种写入草稿')
  assert.ok(fields.some(node => node.type === 'label' && textOf(node) === feeLabel), '输入框有可见标签')
}
// Exercise the actual SCNet card and the saved value on both sides of the RPC.
for (const locale of ['zh', 'en']) {
  const state = cardStateOf(locale)
  state.total.byProviderModel = { 'custom-relay:GLM-5.4': {}, 'zai:GLM-5.4': {}, 'second:GLM-5.4': {}, 'paid:GLM-5.4': {}, 'bound:GLM-5.4': {} }
  state.config.planBilling.providers.paid = 'api'
  state.config.codingPlans.qwen.localAccounts = [{ id: 'extra-002', provider: 'bound', label: 'Qwen', enabled: true, planCredits: 20000 }]
  assert.ok(applyConfigPatch(state.config, { codingPlans: { scnet: { localProvider: 'bound' } } }).errors.length)
  state.config.codingPlans.scnet.localAccounts = [{ id: 'extra-001', provider: 'second', label: 'Second', enabled: true, planCredits: 60000 }]
  const { edits, card } = renderCard(state, 'scnet', state.config)
  const field = nodes(card.props.configNode).find(node => node.type?.name === 'ScnetProviderField')
  const select = nodes(field.type(field.props)).find(node => node.type === 'select')
  assert.deepEqual(nodes(select).filter(node => node.type === 'option').map(node => node.props.value), ['', 'custom-relay'])
  select.props.onChange({ target: { value: 'custom-relay' } })
  const saved = applyConfigPatch(state.config, { codingPlans: edits.at(-1).codingPlans })
  assert.deepEqual(saved.errors, [])
  const roundTrip = ui.parseConfig(stateSchema.shape.config.parse(saved.config), 'config')
  assert.equal(roundTrip.codingPlans.scnet.localProvider, 'custom-relay')
  select.props.onChange({ target: { value: '' } })
  assert.equal(edits.at(-1).codingPlans.scnet.localProvider, '')
}
// SCNet / Factory 没有百分比额度估算,不提供月费输入。
for (const planId of ['scnet', 'factory']) {
  const state = cardStateOf('zh')
  assert.equal(nodes(renderCard(state, planId).card.props.configNode).some(node => node.type === 'input' && node.props['aria-label'] === '月费'), false, planId + ' 不显示月费输入框')
}
console.log('[ok] issue #662:月费回本倍数(纯函数/快照/配置三处放行/e2e codec/套餐卡文案与输入框)通过')
