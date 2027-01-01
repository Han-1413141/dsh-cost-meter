// Mount the real quota settings chunk without connecting it to DSH or a network.
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig, zeroDay } from '../../lib/store.js'
import { javascriptLiteral as literal } from '../../scripts/javascript-literal.mjs'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__finder.cjs'))
export const { chromium } = req('playwright-core')
export async function finderApp(chunk = 'lib/client.plan-accounts.js') {
  const read = file => readFileSync(file, 'utf8')
  const switchCss = read('src/display/preview.css').split('\n').filter(line => line.includes('.cm-display-switch')).join('\n')
  const main = readdirSync('src/client').filter(name => name.endsWith('.js')).sort()
    .map(name => read('src/client/' + name)).join('')
    .replace('exports.apply = apply', 'exports.finder = { QuotasSection, BillingStatistics, BalancePanel, makeT, css, sessionPlanIdOf, planBalanceWindow }; exports.apply = apply')
  const config = sanitizeConfig({ locale: 'zh', goQuota: { enabled: false }, codexQuotaEnabled: false, quotaStrip: { enabled: false },
    codingPlans: { zai: { enabled: true, display: 'both' }, trae: { settingsHidden: true }, kimi: { enabled: true, display: 'both' } } })
  const app = `
import React from ${literal(req.resolve('react'))}
import { createRoot } from ${literal(req.resolve('react-dom/client'))}
const modules = {}
const load = name => name === 'react' ? React : { Tooltip: ({ children }) => children }
load.async = async name => modules[name.replace('./','')]
window.__ModuleLoader__ = { load: mod => { modules[mod.chunk] = mod.factory(load) } }
${main}
${read(chunk)}
${read('lib/client.supergrok-auth.js')}
${read('lib/client.quota-models.js')}
const { QuotasSection, BillingStatistics, BalancePanel, makeT, css, sessionPlanIdOf, planBalanceWindow } = modules['client.ui.js'].finder
const h = React.createElement, root = createRoot(document.getElementById('root'))
const day = ${literal(zeroDay())}
const initial = ${literal(config)}
const example = () => ({ status: 'ok', fetchedAt: Date.now(), windows: { fiveHour: { percent: 34 }, weekly: { percent: 58 } } })
const exampleBalance = id => id === 'modelgo-cn' ? 'CNY 22.517' : id === 'modelgo' ? 'USD 12.34' : null
let state, selection, view, revision = 0, scenario = 'fresh'
function reset(locale = 'zh', sample = scenario) {
  note = ''
  scenario = sample
  const codingPlans = { ...initial.codingPlans }
  for (const key of ['zai', 'kimi']) codingPlans[key] = { ...codingPlans[key], enabled: sample === 'active' }
  codingPlans.modelgo = { ...codingPlans.modelgo, enabled: sample === 'sponsor', settingsHidden: sample === 'hidden' }
  state = { config: { ...initial, codingPlans, locale }, today: day, month: day, total: day, history: [], budgetUsed: 0,
    codingPlans: { zai: example(), kimi: example() }, goQuota: { status: 'off' }, gatewayQuotas: [], customBalances: [],
    balance: { status: 'ok', totalBalance: 16, grantedBalance: 2, toppedUpBalance: 14, currency: 'CNY', fetchedAt: Date.now() } }
  selection = { next: { provider: 'qwen-tokenplan', model: 'qwen3-coder' } }
  view = 'quotas'
  revision++
  render()
}
const setDraft = patch => {
  const config = typeof patch === 'function' ? patch(state.config) : patch
  if (config.customBalances?.some(entry => entry.adapter === 'manual-quota' && entry.enabled && !entry.quotaReading)) {
    note = isEn() ? 'Record a remaining amount before enabling this card.' : '请先填写并记录剩余额度，再启用。'
    render()
    return
  }
  note = ''
  const customBalances = (config.customBalances ?? []).map((entry, index) => {
    const same = entry.request?.url === state.config.customBalances?.[index]?.request?.url
    if (!entry.enabled) return { index, status: 'off' }
    if (entry.quotaReading) return { index, status: 'ok', remaining: entry.quotaReading.remaining,
      maxBudget: entry.quotaReading.total, fetchedAt: entry.quotaReading.observedAt, unit: entry.unit }
    if (same && state.customBalances[index]?.status === 'ok') return state.customBalances[index]
    return { index, status: 'off' }
  })
  state = { ...state, config, customBalances }
  render()
}
const navigate = page => { view = page; render() }
const isEn = () => state.config.locale === 'en'
const success = async () => ({ ok: true, message: isEn() ? 'Sample only' : '仅本地演示' })
const refresh = async (kind, id, fail = false) => {
  const data = fail ? { status: 'error', message: isEn() ? 'Sample: login expired. Sign in and refresh.' : '示例 · 授权已过期，请重新登录后刷新。' } : example()
  if (!fail && kind === 'plan' && exampleBalance(id)) data.windows = { balance: { text: exampleBalance(id), resetsAt: '' } }
  if (kind === 'plan') state = { ...state, codingPlans: { ...state.codingPlans, [id]: data } }
  if (kind === 'go') state = { ...state, goQuota: { ...data, rolling: { percent: 34 }, weekly: { percent: 58 } } }
  if (kind === 'gateway') state = { ...state, gatewayQuotas: [...state.gatewayQuotas.filter(r => r.id !== id), { id, ...data, accounts: [], unsupportedProviders: [] }] }
  if (kind === 'custom' && state.config.customBalances[id]?.adapter !== 'manual-quota') {
    const rows = [...state.customBalances]
    rows[id] = { index: id, ...data, remaining: 32.8, unit: state.config.customBalances[id].unit }
    state = { ...state, customBalances: rows }
  }
  render()
  return fail ? { ok: false, message: data.message } : success()
}
const offline = async () => ({ ok: false, message: isEn() ? 'Offline preview. No login requested.' : '离线预览中不发起真实登录。' })
const api = {
  useCodexQuota: () => ({ status: 'unavailable' }),
  modelRequest: async () => ({ status: 'unavailable' }),
  loadQuotaModels: async () => {
    const Panel = await modules['client.quota-models.js'].mount({
      get: name => name === 'remote' ? { $mount: async () => () => {} }
        : { quotaModelAccess: async body => ({ ok: true, value: await api.modelRequest(body) }) },
      effect() {},
    })
    return props => props.quick ? h(Panel, props) : h('div', { className: 'cm-buttons' },
      h('span', null, isEn() ? 'Model setup is offline in this preview.' : '离线预览保留模型接入入口，不连接真实账号。'),
      h('button', { type: 'button', className: 'cm-btn small', onClick: props.onClose }, isEn() ? 'Close' : '关闭'))
  },
  refreshCodingPlan: id => refresh('plan', id), refreshGoQuota: () => refresh('go'),
  refreshCustomBalance: index => refresh('custom', index), refreshGatewayQuota: id => refresh('gateway', id),
  reload: async () => { const index = state.config.customBalances.length - 1; if (index >= 0) await refresh('custom', index) },
  refreshBalance: success, setCredential: success, clearCredential: success, loginCodingPlan: offline,
  loginCustomBalance: offline, loginOpenDesign: offline, superGrokAuth: offline, scnetConsole: offline, getQuotaSourceRecovery: async () => ({}),
}
let note = ''
// Count work at the existing header and editor labels, without wall-clock thresholds.
const work = { headers: 0, editors: 0 }
function render() {
  const translate = makeT(state.config.locale)
  const t = (key, vars) => {
    if (key === 'quotaQuery') work.headers++
    if (key === 'codingPlanRefreshIntervalLabel' || key === 'gatewaySourceRefreshInterval') work.editors++
    return translate(key, vars)
  }
  const props = { state, api, draft: api.pendingDraft ?? state.config, setDraft, t, BalancePanel, useCodexQuota: api.useCodexQuota, refreshCodex: api.refreshCodex, useSessions: () => selection,
    modelPage: BillingStatistics, openPrice: () => navigate('pricing'),
    sessionPlanIdOf, openDisplay: id => navigate(id === 'deepseek' ? 'location' : id === 'codex' ? 'codex' : 'display'), openBalance: () => navigate('balance') }
  const title = view === 'balance' ? (isEn() ? 'Overview' : '概览') : (isEn() ? 'Display' : '显示设置')
  root.render(h(React.Fragment, null, h('style', null, css),
    note && h('div', { role:'alert', className:'cm-note', style:{ position:'sticky',top:0,zIndex:2,background:'var(--dsw-alias-bg-layer-1)' } },note),
    h('div', { className:'cm-section', hidden: view !== 'quotas', style: { display: view === 'quotas' ? 'flex' : 'none' } },
      h(QuotasSection, { ...props, key: revision })),
    view !== 'quotas' && h('section', { className: 'cm-section' },
      h('div', { className: 'cm-budget-head' }, h('h2', null, title),
        h('button', { className:'cm-btn', onClick: () => navigate('quotas') }, isEn() ? 'Back to quotas' : '返回额度')),
      view === 'pricing' ? h('p', null, isEn() ? 'Preview only. Rates are unchanged.' : '此处仅演示跳转，没有调整倍率。') :
      view === 'display' ? h('details', { className:'cm-budget cm-display-general cm-display-inspector', open:true,
          style:{'--cm-preview-accent':'var(--dsw-alias-state-business-primary)'} },
        h('summary', null, isEn() ? 'General · appearance, currency and language' : '通用设置 · 外观、金额与语言'),
        h('style', null, ${literal(switchCss)}),
        h('label', { className:'cm-field' }, props.t('languageLabel'),
          h('select', { className:'cm-input', value:state.config.locale, onChange:e=>setDraft({ ...state.config, locale:e.target.value }) },
            h('option', { value:'zh' }, '简体中文'), h('option', { value:'en' }, 'English'))),
        h('label', { className:'cm-check cm-display-switch' }, h('span', null, props.t('translateGatewayQuotaLabels')),
          h('input', { role:'switch', type:'checkbox', checked:state.config.translateGatewayQuotaLabels !== false,
            onChange:e=>setDraft({ ...state.config, translateGatewayQuotaLabels:e.target.checked }) })),
        h('p', { className:'cm-note' }, props.t('translateGatewayQuotaLabelsHint')),
        h('span', null, !isEn() && state.config.translateGatewayQuotaLabels !== false ? '总积分 125 · 附加积分 20' : 'Total credits 125 · Add-on credits 20')) :
      view === 'balance' ? h(BalancePanel, props) : view === 'location' ? h('div', { className:'cm-budget' },
        h('strong', null, isEn() ? 'Display → Official balance → Location' : '显示 → 官方余额 → 显示位置'),
        h('span', null, isEn() ? 'Choose sidebar or settings in DSH. This is a navigation preview.' : '在 DSH 内选择侧栏或设置页。此处仅演示跳转路径。')) : h('div', { className:'cm-budget' },
        h('strong', null, isEn() ? 'Sidebar or input area → Codex quota → Data source' : '侧栏或输入区 → Codex 额度 → 数据源'),
        h('span', null, isEn() ? 'In DSH, enable Codex quota, then choose automatic detection or a signed-in connector.' :
          '在 DSH 里启用 Codex 额度，选择「自动检测」或已登录的连接插件。通用显示设置也在这个页面调整。'),
        h('small', null, isEn() ? 'The host display page is outside this preview.' : '此处仅演示跳转路径，完整显示设置请在宿主中查看。')))))
}
window.demo = { reset, work, current: () => state.config, refresh, setDraft, api,
  publish: patch => { state = { ...state, ...patch }; render() },
  exampleBalance: id => planBalanceWindow(id, 'balance', { text: exampleBalance(id) }, state.config).text,
  select: (provider, model) => { selection = provider ? { next: { provider, model } } : {}; render() } }
reset()
`
  const out = await build({ stdin: { contents: app, resolveDir: process.cwd() }, bundle: true, write: false, minify: true,
    platform: 'browser', format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' } })
  return out.outputFiles[0].text
}
