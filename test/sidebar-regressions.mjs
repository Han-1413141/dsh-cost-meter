import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, readdirSync } from 'node:fs'
import { sanitizeConfig } from '../lib/store.js'
import { modelStatisticsAggregate } from '../lib/model-statistics.js'

const dir = new URL('../src/client/', import.meta.url)
const src = readdirSync(dir).filter(n => n.endsWith('.js')).sort().map(n => readFileSync(new URL(n, dir), 'utf8')).join('')
let factory
const now = Date.parse('2026-09-10T07:00:00Z')
class Clock extends Date { static now() { return now } }
const el = (type, props, ...children) => ({ type, props: props ?? {}, children })
vm.runInNewContext(src.replace('exports.apply = apply', 'exports.test = { SidebarFooter, BudgetBoxContent, BalanceBox, BalanceRowContent, codexQuotaCache }; exports.apply = apply'), {
  URL, Date: Clock, navigator: { language: 'zh' }, window: { __ModuleLoader__: { load: v => { factory = v.factory } }, localStorage: { getItem: () => null } },
})
const ui = factory(name => name === 'react' ? { createElement: el, Fragment: 'fragment', useRef: value => ({ current: value }), useEffect() {}, useState: value => [typeof value === 'function' ? value() : value, () => {}] } : { Tooltip: 'tooltip' }).test
const render = n => Array.isArray(n) ? n.map(render) : n && typeof n === 'object'
  ? typeof n.type === 'function' ? render(n.type(n.props)) : { ...n, children: n.children.map(render) } : n
const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n && typeof n === 'object' ? [n, ...nodes(n.children)] : []
const text = n => Array.isArray(n) ? n.map(text).join('') : n && typeof n === 'object' ? text(n.children) : n == null ? '' : String(n)
const hasClass = (n, cls) => n.props.className?.split(' ').includes(cls)
ui.codexQuotaCache.status = 'off'
const totals = cost => ({ cost, apiCost: cost, calls: 1, input: 100, output: 20, cacheRead: 0, cacheWrite: 0 })
const state = { today: totals(1 / 7.2), month: totals(8 / 7.2), total: totals(9 / 7.2), budgetUsed: 8 / 7.2,
  balance: { status: 'ok', totalBalance: 47.68, grantedBalance: 0, toppedUpBalance: 47.68, currency: 'CNY', fetchedAt: now },
  codingPlans: {}, gatewayQuotas: { sources: [] }, goQuota: { status: 'ok', rolling: { percent: 20 }, weekly: { percent: 40 }, monthly: { percent: 60 }, fetchedAt: now } }

let combinations = 0
for (const sidebarSimple of [false, true]) for (const wide of [false, true]) for (const budget of [false, true])
for (const hideTodayCost of [false, true]) for (const peakEnabled of [false, true]) for (const peakNotice of [false, true])
for (const peakStyle of ['compact', 'classic']) for (const go of [false, true]) {
  state.config = sanitizeConfig({ sidebarSimple, hideTodayCost, peakEnabled, peakNotice, peakStyle,
    balance: { display: 'sidebar', showProgressBar: true }, budget: { enabled: budget, amount: 10 }, goQuota: { enabled: go, display: 'sidebar' } })
  const tree = render(ui.SidebarFooter({ wide, useCost: pick => pick({ state }) }))
  for (const tooltip of nodes(tree).filter(n => n.type === 'tooltip')) {
    assert.equal(tooltip.props.portal, true, '侧栏提示挂到宿主浮层，避免被相邻插件的层级或裁剪遮住')
  }
  const peakClasses = ['cm-peak-strip', 'cm-peak-classic', 'cm-peak-rail', 'cm-peak-rail-classic']
  const strips = nodes(tree).filter(n => peakClasses.some(cls => hasClass(n, cls)))
  const expected = peakEnabled && peakNotice ? 1 : 0
  assert.equal(strips.length, expected, JSON.stringify({ sidebarSimple, wide, budget, hideTodayCost, peakEnabled, peakNotice, peakStyle, go }))
  if (expected) assert.ok(hasClass(strips[0], wide ? peakStyle === 'classic' ? 'cm-peak-classic' : 'cm-peak-strip' : peakStyle === 'classic' ? 'cm-peak-rail-classic' : 'cm-peak-rail'))
  const summaries = nodes(tree).filter(n => hasClass(n, 'cm-simple-summary'))
  assert.equal(summaries.length, sidebarSimple && wide ? Number(!hideTodayCost) + Number(budget) : 0)
  if (sidebarSimple && wide && budget) {
    const summary = summaries.find(n => n.props['data-cm-display'] === 'budget')
    assert.match(text(summary), /预算\(本月\).*¥8\.00 \/ ¥10\.00/)
    assert.ok(hasClass(summary, 'warn'), '预算摘要按本月已用 80% 预警')
    assert.ok(nodes(tree).some(n => n.type === 'tooltip' && String(n.props.label).includes('80.00%')))
  }
  combinations++
}

for (const [period, label, used] of [['day', '今日', 1], ['month', '本月', 8], ['all', '累计', 9], ['custom', '自定义区间', 5]]) {
  state.config = sanitizeConfig({ locale: 'zh', sidebarSimple: true, budget: { enabled: true, amount: 10, period, customStart: '2026-09-01', customEnd: '2026-09-10' } })
  state.budgetUsed = used / 7.2
  const tree = render(ui.BudgetBoxContent({ state, wide: true, summary: true }))
  assert.ok(text(tree).includes(`预算(${label})`))
  assert.match(String(tree.props.label), new RegExp(`已用 ¥${used}\\.00 / ¥10\\.00`))
}
for (const sidebarSimple of [false, true]) for (const sidebarStyle of ['standard', 'compact']) for (const wide of [false, true])
for (const budget of [false, true]) for (const today of [false, true]) for (const peak of [false, true]) for (const detail of [false, true]) {
  state.config = sanitizeConfig({ locale: 'zh', sidebarSimple, sidebarStyle, sidebar: today, hideTodayCost: !today,
    hideOfficialBalance: true, balance: { display: 'off' }, goQuota: { enabled: false }, sidebarModels: { enabled: false },
    budget: { enabled: true, amount: 10, detail }, hideBudget: !budget, peakEnabled: true, peakNotice: peak })
  const tree = render(ui.SidebarFooter({ wide, useCost: pick => pick({ state }) }))
  const marked = key => nodes(tree).filter(n => n.props['data-cm-display'] === key)
  assert.equal(marked('budget').length, Number(budget), 'budget visibility is independent of today and peak')
  assert.equal(marked('today').length, Number(today), 'today remains visible with a hidden budget or collapsed budget details')
  assert.equal(nodes(tree).filter(n => ['cm-peak-strip','cm-peak-rail'].some(cls => hasClass(n, cls))).length, Number(peak), 'peak works as the only visible component')
  for (const card of marked('budget')) assert.equal(nodes(card).filter(n => ['today','peak'].includes(n.props['data-cm-display'])).length, 0, 'budget does not own sibling display targets')
  assert.equal(tree === null, !budget && !today && !peak, 'all hidden leaves no empty footer')
  combinations++
}

const balanceState = { ...state, config: sanitizeConfig({ balance: { display: 'sidebar' } }) }
for (const view of [ui.BalanceRowContent, ui.BalanceBox]) {
  const tree = render(view({ state: balanceState, wide: true }))
  const links = nodes(tree).filter(n => n.type === 'a' && hasClass(n, 'cm-bal-link'))
  assert.equal(links.length, 1, `#59 ${view.name} 应有一个充值链接`)
  const [link] = links
  assert.equal(link.props.href, 'https://platform.deepseek.com/usage')
  assert.equal(link.props.target, '_blank')
  assert.ok(nodes(link).some(n => n.type === 'svg'), '充值链接使用矢量图标且保留无障碍名称')
  assert.ok(link.props['aria-label'])
  let stopped = 0
  link.props.onClick({ stopPropagation: () => { stopped++ } })
  link.props.onKeyDown({ stopPropagation: () => { stopped++ } })
  assert.equal(stopped, 2, '充值链接不触发外层余额刷新')
}

// A subscription can generate all the tokens while official tools are the only API expenses.
{
  const amount = (cny, input = 0, plan = false) => ({
    ...totals(cny / 7.2), input, output: 0, costCny: cny, apiCostCny: plan ? 0 : cny, apiCost: plan ? 0 : cny / 7.2,
  })
  const plan = amount(12.975, 36_900_000, true)
  const search = 'deepseek-official:deepseek-search-api', fetch = 'deepseek-official:deepseek-fetch-api'
  const usage = (api, rows, p = plan) => ({
    ...api, input: api.input + p.input, cost: p.cost + api.cost, costCny: p.costCny + api.costCny,
    byProviderModel: { 'go:glm': p, ...rows },
  })
  const show = (today, patch = {}) => {
    const config = sanitizeConfig({ locale: 'zh', currency: 'CNY', exchangeRate: 8, decimals: 4, sidebarTodayMetric: 'both', ...patch })
    const row = ui.BudgetBoxContent({ state: { ...state, today, config }, wide: true, todayOnly: true })
    const part = key => text(nodes(row).find(n => n.props['data-cm-today'] === key))
    const extra = nodes(row).find(n => hasClass(n, 'cm-today-plan'))
    const values = nodes(row).find(n => hasClass(n, 'cm-today-values'))
    return { cost: part('cost'), tokens: part('tokens'), plan: text(extra), visible: values.children.filter(Boolean).map(text), tip: row.props.label }
  }
  const rows = { [search]: amount(.22), [fetch]: amount(.06) }
  const day = usage(amount(.28), rows)
  const mixed = show(day)
  assert.deepEqual(mixed.visible, ['¥0.28', '36.9M tokens', 'Plan 等值 ¥12.98'], 'keep the original row and append only the Plan equivalent')
  assert.match(mixed.tip, /综合单价 ¥0\.3592\/1M/)
  assert.equal(show(day, { showTotalWithPlan: true }).cost, mixed.cost)
  assert.equal(show(usage(amount(0), {}, amount(12.8, 40, true))).cost, 'Plan 等值 ¥12.80')
  assert.equal(show(usage(amount(0), {}, amount(.001, 40, true))).cost, 'Plan 等值 <¥0.01')
  for (const [value, expected] of [[.005, '¥0.01'], [.015, '¥0.02'], [.01499999, '¥0.01']]) {
    const p = amount(value, 100, true)
    assert.equal(show(usage(amount(0), {}, p)).cost, 'Plan 等值 ' + expected)
    assert.equal(show(usage(amount(1), { [search]: amount(1) }, p)).plan, 'Plan 等值 ' + expected)
  }
  assert.equal(show(usage(amount(.26), { [search]: amount(.26) }, amount(.045, 100, true)), { exchangeRate: 7.2 }).plan, 'Plan 等值 ¥0.05')
  assert.deepEqual(show(usage(amount(.03), { [search]: amount(.015), [fetch]: amount(.015) }), { decimals: 2 }).visible,
    ['¥0.03', '36.9M tokens', 'Plan 等值 ¥12.98'])
  for (const [input, expected] of [[999, '999'], [1000, '1K'], [999950, '1M'], [1000000, '1M'],
    [36900000, '36.9M'], [80574700, '80.6M'], [93000000, '93M'], [123450000, '123.5M'],
    [999950000, '1B'], [1000000000, '1B'], [1250000000, '1.3B']]) {
    assert.equal(show(amount(1, input)).tokens, expected + ' tokens')
  }
  assert.equal(show(amount(1, 80574700), { sidebarTokenUnit: 'chinese' }).tokens, '8057.5 万 tokens')
  assert.equal(show(amount(1, 1250000000), { sidebarTokenUnit: 'chinese' }).tokens, '12.5 亿 tokens')
  assert.deepEqual(show(day, { sidebarTodayFields: ['api', 'tokens'] }).visible, ['¥0.28', '36.9M tokens'],
    'a visibility toggle must not turn a day of Plan usage with API tools into zero tokens')
  const justTokens = show(day, { sidebarTodayMetric: 'tokens' })
  assert.deepEqual(justTokens.visible, ['36.9M tokens'])
  assert.doesNotMatch(justTokens.tip, /¥|\/1M/)
  const hidden = show(usage(amount(.06), rows), { modelStatistics: { [search]: { today: false } } })
  assert.deepEqual(hidden.visible, ['¥0.06', '36.9M tokens', 'Plan 等值 ¥12.98'])
  const filtered = (usage, ...keys) => {
    const config = sanitizeConfig({ modelStatistics: Object.fromEntries(keys.map(key => [key, { today: false }])) })
    return show(modelStatisticsAggregate(usage, config, 'today'), { modelStatistics: config.modelStatistics })
  }
  const hidePlan = filtered(day, 'go:glm')
  assert.deepEqual(hidePlan.visible, ['¥0.28', '0 tokens'])
  const requests = usage(amount(.025), { [search]: amount(.01), [fetch]: amount(.015) })
  // Individual calls and model subtotals are added in different orders.
  requests.apiCost = Array(5).fill(.005 / 7.2).reduce((sum, value) => sum + value)
  const hideTools = filtered(requests, search, fetch)
  assert.equal(hideTools.cost, 'Plan 等值 ¥12.98')
  assert.equal(hideTools.plan, '')
  // Replay individual entries, not just their mathematically exact subtotals.
  const replay = (value, searches, fetches, rate = 7.2) => {
    const d = usage(amount(0), {}, amount(value, 100, true))
    for (let i = 0; i < Math.max(searches, fetches); i++) {
      for (const [key, count] of [[search, searches], [fetch, fetches]]) {
        if (i >= count) continue
        const row = d.byProviderModel[key] ??= { ...amount(0), calls: 0 }
        for (const target of [d, row]) {
          target.calls++
          target.cost += .005 / rate
          target.apiCost += .005 / rate
          target.costCny += .005
          target.apiCostCny += .005
        }
      }
    }
    return d
  }
  assert.deepEqual(filtered(replay(12.9746, 44, 12), 'go:glm').visible, ['¥0.28', '0 tokens'])
  assert.deepEqual(show(replay(1.005, 44, 12), { sidebarTodayMetric: 'cost' }).visible, ['¥0.28', 'Plan 等值 ¥1.01'])
  const busy = replay(100.005, 5832, 5832)
  assert.equal(filtered(busy, search, fetch).cost, 'Plan 等值 ¥100.01')
  assert.equal(show(busy).plan, 'Plan 等值 ¥100.01')
  // A partial or legacy breakdown cannot replace a larger day total.
  assert.equal(show({ ...day, byProviderModel: { ...rows, 'go:glm': amount(1, 100, true) } }).plan, 'Plan 等值 ¥12.98')
  for (const [searches, fetches, rate] of [[24, 0, 7.2], [20, 87, 6.92], [730, 729, 7.2]]) {
    const kept = filtered(replay(.005, searches, fetches, rate), search, fetch)
    assert.equal(kept.cost, 'Plan 等值 ¥0.01')
    assert.equal(kept.plan, '')
  }
  const apiHeavy = show(usage(amount(1.005, 1_000_000), { [search]: amount(.005), 'plain:m': amount(1, 1_000_000) }, amount(1, 500_000, true)))
  assert.equal(apiHeavy.cost, '¥1.01')
  assert.equal(apiHeavy.tokens, '1.5M tokens')
  assert.equal(apiHeavy.plan, 'Plan 等值 ¥1.00')
  assert.match(apiHeavy.tip, /综合单价 ¥1\.3367\/1M/)
  const unknown = show(usage(amount(.28), rows, amount(0, 100, true)), { planBilling: { models: { 'go:glm': 'plan' } } })
  assert.equal(unknown.cost, '¥0.28')
  assert.equal(unknown.plan, 'Plan 等值 —')
  console.log('[ok] sidebar: API spend, total tokens and separate Plan equivalent, frozen FX and filtering')
}
console.log(`[ok] #122/#123：${combinations} 种组合的峰谷条唯一性、隐藏项、预算周期/合并口径及充值图标交互`)
