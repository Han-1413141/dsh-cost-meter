import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, readdirSync } from 'node:fs'
import { sanitizeConfig } from '../lib/store.js'
import { parseKimiBalance, parseOllamaBalance, parseOpenKodoUsage, parseOpenRouterCredits, parseSiliconFlowInfo } from '../lib/coding-plans.js'

const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort()
  .map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
const el = (type, props, ...children) => ({ type, props: props ?? {}, children })
const nodes = value => Array.isArray(value) ? value.flatMap(nodes)
  : value && typeof value === 'object' ? [value, ...nodes(value.children)] : []
const text = value => Array.isArray(value) ? value.map(text).join(' ')
  : value && typeof value === 'object' ? text(value.children) : value == null ? '' : String(value)
let factory, active
vm.runInNewContext(source.replace('exports.apply = apply',
  'exports.test = { MiniMaxPlanBox, CodingPlanBox, renderSidebarFooter, CODING_PLAN_ROWS, codingPlanWindowEntries }; exports.apply = apply'), {
  URL, Date, navigator: { language: 'en' },
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } },
})
const React = {
  createElement: el, Fragment: 'fragment', useEffect() {}, useRef: value => ({ current: value }),
  useState(initial) {
    const owner = active, index = owner.cursor++
    owner.hooks[index] ??= { value: typeof initial === 'function' ? initial() : initial }
    const slot = owner.hooks[index]
    return [slot.value, value => {
      slot.value = typeof value === 'function' ? value(slot.value) : value
      owner.dirty = true
    }]
  },
}
const ui = factory(name => name === 'react' ? React : { Tooltip: 'tooltip' }).test
function mount(component, props) {
  const owner = { hooks: [], cursor: 0, props, dirty: false }
  owner.render = () => {
    owner.cursor = 0; owner.dirty = false; active = owner
    owner.tree = component(owner.props)
    active = null
    return owner.tree
  }
  owner.flush = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      if (owner.dirty) owner.render()
    }
  }
  owner.render()
  return owner
}
const expanded = value => Array.isArray(value) ? value.map(expanded)
  : value && typeof value === 'object'
    ? typeof value.type === 'function' ? expanded(mount(value.type, value.props).tree)
      : { ...value, children: value.children.map(expanded) } : value
const cardOf = tree => nodes(tree).find(node => node.props['data-cm-plan'])
const tooltipOf = tree => nodes(tree).find(node => node.type === 'tooltip')
const stateWith = (id, live, locale = 'zh', entry = {}) => ({
  config: sanitizeConfig({ locale, hideOfficialBalance: true, hideTodayCost: true, hideBudget: true,
    peakEnabled: false, peakNotice: false, codexQuotaEnabled: false, codexQuotaSidebar: false,
    goQuota: { enabled: false, display: 'off' }, sidebarModels: { enabled: false },
    balance: { display: 'off' }, codingPlans: { [id]: { enabled: true, display: 'both', ...entry } } }),
  codingPlans: live === undefined ? {} : { [id]: live },
  gatewayQuotas: { sources: [] }, customBalances: [], today: {}, month: {}, total: {},
})
const unavailable = [undefined, { status: 'off', message: '未找到凭据' },
  { status: 'error', message: 'HTTP 503' }, { status: 'loading' }, { status: 'ok', windows: {} }]

for (const [used, total, spent, remaining] of [[1, 3, '33.33%', '66.67%'], [12.34, 100, '12.34%', '87.66%']]) {
  const windows = parseOpenRouterCredits({ total_usage: used, total_credits: total })
  const state = stateWith('openrouter', { status: 'ok', windows })
  for (const [plan, expected] of [['used', spent], ['remaining', remaining]]) {
    const config = { ...state.config, barDirections: { plan } }
    const card = cardOf(expanded(ui.renderSidebarFooter({ ...state, config }, true)))
    assert.ok(text(card).includes(expected), text(card))
  }
}
// A cached balance must re-render on a settings change without rounding the source.
for (const [id, percent] of [['anthropic', 0.4], ['anthropic', 94.6], ['zai', 99.6]]) {
  const state = stateWith(id, { status: 'ok', windows: { five_hour: { percent } } })
  const card = cardOf(expanded(ui.renderSidebarFooter(state, true)))
  assert.ok(text(card).includes(percent.toFixed(2) + '%'), text(card))
  assert.ok(!nodes(card).some(n => /\bover\b/.test(n.props.className)), 'do not trigger the next threshold early')
}
const rawBalance = Object.freeze({ text: 'USD 1.441375044575', resetsAt: '' })
const modelGo = stateWith('modelgo', { status: 'ok', windows: Object.freeze({ balance: rawBalance }) })
for (const wide of [true, false]) {
  for (const [options, expected] of [
    [{}, '¥10.38'],
    [{ locale: 'auto', activeLocale: 'zh', currency: 'USD', symbol: '$', balance: { currency: 'native' } }, '¥10.38'],
    [{ locale: 'en' }, 'USD 1.44'],
    [{ planBalanceCurrency: 'balance', balance: { currency: 'native' } }, 'USD 1.44'],
    [{ balance: { currency: 'CNY' } }, '¥10.38'],
    [{ planBalanceCurrency: 'CNY', planBalanceDecimals: 4 }, '¥10.3779'],
    [{ planBalanceCurrency: 'display', planBalanceDecimals: 0 }, '¥10'],
    [{ planBalanceCurrency: 'native', planBalanceDecimals: 'configured', decimals: 5 }, 'USD 1.44138'],
    [{ planBalanceCurrency: 'CNY', fxRates: { USD: 1 } }, 'USD 1.44'],
  ]) {
    const state = { ...modelGo, config: { ...modelGo.config, ...options } }
    const tree = expanded(ui.renderSidebarFooter(state, wide))
    assert.ok(text(cardOf(tree)).trim().endsWith(expected), text(cardOf(tree)) + ' should end with ' + expected)
    assert.ok(text(tooltipOf(tree).props.label).includes(expected))
  }
}

const shown = (id, windows, options = {}, key = 'balance') =>
  Object.fromEntries(ui.codingPlanWindowEntries(windows, id, { ...modelGo.config, ...options }))[key].text
for (const [raw, expected] of [['0', '0.00'], ['1.2', '1.20'], ['-1.025', '-1.03'], ['-0.0001', '0.00'],
  ['0.000000000001', '0.00'], ['9876543210987654.32', '9876543210987654.32']]) {
  assert.equal(shown('modelgo', { balance: { text: 'USD ' + raw } }, { planBalanceCurrency: 'native' }), 'USD ' + expected)
}
const cny = { planBalanceCurrency: 'CNY' }
let commandModule
vm.runInNewContext(readFileSync(new URL('../src/commandcode/index.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { commandModule = value.factory(() => React) } } },
})
const commandQuota = { credits: 42, windows: { monthly: { text: '余额 $1.44', amounts: [1.441375044575] } } }
const commandText = text(commandModule.quotaView(commandQuota, zh => zh, ui.codingPlanWindowEntries, modelGo.config))
assert.ok(commandText.includes('余额 ¥10.38') && commandText.includes('剩余积分 42'), commandText)
const rate7 = { ...cny, fxRates: { USD: 1, CNY: 7 } }
assert.equal(shown('modelgo', { balance: { text: 'USD 1.005' } }, rate7), '¥7.04')
assert.equal(shown('modelgo', { balance: { text: 'USD -1.005' } }, rate7), '¥-7.04')
assert.equal(shown('modelgo', { balance: { text: 'USD 9876543210987654.32' } }, rate7), '¥69135802476913580.24')
assert.equal(shown('mimo', { balance: { text: '1.23', amounts: [1.23456] } }, { ...cny, planBalanceDecimals: 4 }), '1.2346')
assert.equal(shown('kimi', parseKimiBalance({ balance: 1e-7 }), { planBalanceDecimals: 8 }), '¥0.00000010')
assert.equal(shown('openkodo', parseOpenKodoUsage({ api_version: 1, credits_remaining_micros: 12345678 }), cny), '¥88.89')
assert.equal(shown('kimi', parseKimiBalance({ balance: 49.58894 }), { planBalanceDecimals: 4 }), '¥49.5889')
assert.equal(shown('siliconflow', parseSiliconFlowInfo({ balance: 12.345 }), { planBalanceDecimals: 3 }), '余额 ¥12.345')
assert.equal(shown('ollama-cloud', parseOllamaBalance({ included: { balance_usd: 0.004, allowance_usd: 50 } }), cny, 'included_balance'), '¥0.03 / ¥360.00')
assert.equal(shown('tokenplus', { tokenPlusEstimate: { text: 'USD 2.00 / USD 1,000.00 · remaining 0.2%' } },
  cny, 'tokenPlusEstimate'), '¥14.40 / ¥7,200.00 · remaining 0.20%')
assert.match(shown('tokenplus', { tokenPlusEstimate: { text: 'USD 1.00 / USD 3.00 · 剩余 33.3%', amounts: [1, 3] } }, cny, 'tokenPlusEstimate'), /剩余 33\.33%$/)
for (const [id, key, value, expected] of [
  ['workbuddy', 'balance', '125.5', '125.50'],
  ['workbuddy', 'balance', '1,011', '1,011.00'], ['trae', 'balance', '88.7', '88.70'],
  ['qwen', 'credits', '3 Credits', '3.00 Credits'], ['qwen', 'addon', '剩余: 1.005 Credits', '剩余: 1.01 Credits'],
  ['qwen', 'monthlyCredits', '本月剩余 4 / 45,000 Credits（估算）', '本月剩余 4.00 / 45,000.00 Credits（估算）'],
  ['scnet', 'credits', '<0.01 / 60,000 Credits (est.)', '<0.01 / 60,000.00 Credits (est.)'],
  ['scnet', 'credits', '— / 60,000 Credits (est.)', '— / 60,000.00 Credits (est.)'],
  ['baidu-coding', 'usage', '1.345 / 200 积分', '1.35 / 200.00 积分'],
  ['baidu-coding', 'usage', '123 / 456 Tokens', '123 / 456 Tokens'],
  ['qwen', 'expiry', '到期时间: 2027-02-03', '到期时间: 2027-02-03'],
]) assert.equal(shown(id, { [key]: { text: value } }, { ...cny, qwenQuotaUnit: 'both' }, key), expected)
for (const [id, value] of [['mimo', 'XYZ 3.1234'], ['modelgo', '—']]) {
  assert.equal(shown(id, { balance: { text: value } }, cny), value)
}

const freshKimi = parseKimiBalance({ code: 0, data: { available_balance: 83.32 } })
for (const amount of [freshKimi.balance.text, '余额 ¥83.32', 'Balance: ¥83.32']) {
  const kimi = { status: 'ok', windows: { balance: { text: amount } } }
  for (const [locale, label] of [['zh', '余额'], ['en', 'Balance']]) {
    for (const wide of [true, false]) {
      const tree = expanded(ui.renderSidebarFooter(stateWith('kimi', kimi, locale), wide))
      const expected = label + ' ¥83.32'
      assert.ok(text(cardOf(tree)).includes(expected))
      const tooltip = text(tooltipOf(tree).props.label)
      assert.equal(tooltip.split(expected).length, 2)
      if (locale === 'en') assert.doesNotMatch(text(cardOf(tree)) + tooltip, /余额/)
    }
  }
}

for (const { id } of ui.CODING_PLAN_ROWS) for (const wide of [false, true]) {
  for (const live of unavailable) {
    const state = stateWith(id, live)
    const tree = expanded(ui.renderSidebarFooter(state, wide))
    const card = cardOf(tree)
    assert.equal(card?.props['data-cm-plan'], id, `${id}/${live?.status}: configured card stays visible`)
    assert.equal(card.props.role, 'button')
    assert.equal(card.props.tabIndex, 0)
    assert.ok(!nodes(card).some(node => /cm-bbox-bar|cm-plan-gauge/.test(node.props.className ?? '')),
      'unavailable quota does not display a zero or a sample percentage')
    const tooltip = tooltipOf(tree)
    assert.equal(tooltip.props.portal, true)
    assert.ok(text(tooltip.props.label).includes(live?.message ?? ''), 'the actual query error is retained')
    assert.ok(nodes(card).every(node => node.props.title === undefined), 'no duplicate native tooltip')
    if (!wide) assert.equal(text(card), '—', 'collapsed sidebar has a compact placeholder')
    else assert.match(text(card), live?.status === 'error' ? /查询失败/
      : live?.status === 'loading' ? /刷新中/
      : live?.status === 'ok' ? /暂无额度数据/
      : id === 'zai' && live?.message ? /请配置 Coding Plan API Key/
      : ['modelgo', 'modelgo-cn'].includes(id) && live?.message ? /未配置/ : /未查询额度/)
  }
  for (const entry of [{ enabled: false }, { display: 'settings' }, { display: 'off' }]) {
    assert.equal(ui.renderSidebarFooter(stateWith(id, unavailable[1], 'zh', entry), wide), null,
      'disabled and settings-only plans stay out of the sidebar')
  }
  assert.ok(cardOf(expanded(ui.renderSidebarFooter(stateWith(id, unavailable[1], 'zh', { display: 'sidebar' }), wide))),
    'sidebar-only plans retain their placeholder')
}

for (const id of ['modelgo', 'modelgo-cn']) {
  const state = stateWith(id, { status: 'off', keyConfigured: true, message: 'Invalid tenant' })
  const tree = expanded(ui.renderSidebarFooter(state, true))
  assert.match(text(cardOf(tree)), /查询失败/)
  assert.match(text(tooltipOf(tree).props.label), /Invalid tenant/)
}

for (const id of ['minimax', 'zai']) {
  const component = id === 'minimax' ? ui.MiniMaxPlanBox : ui.CodingPlanBox
  const state = stateWith(id, { status: 'off', message: 'No credentials configured' }, 'en')
  let calls = 0, fulfill, reject
  const api = { refreshCodingPlan: async target => {
    assert.equal(target, id); calls++
    return new Promise((resolve, fail) => { fulfill = resolve; reject = fail })
  } }
  const instance = mount(component, { id, state, wide: true, api })
  assert.match(text(instance.tree), id === 'zai' ? /Coding Plan API key required/ : /Quota not queried/)
  cardOf(instance.tree).props.onClick()
  await instance.flush()
  assert.equal(calls, 1)
  assert.equal(cardOf(instance.tree).props['aria-busy'], 'true')
  assert.match(text(instance.tree), /Refreshing/)
  cardOf(instance.tree).props.onClick()
  await instance.flush()
  assert.equal(calls, 1, 'refreshing placeholder ignores another click')
  reject(new Error('Connection timed out'))
  await instance.flush()
  assert.match(text(instance.tree), /Query failed/)
  assert.match(text(tooltipOf(instance.tree).props.label), /Connection timed out/)
  assert.equal(cardOf(instance.tree).props['aria-busy'], 'false')
  let prevented = 0
  cardOf(instance.tree).props.onKeyDown({ key: 'Escape', preventDefault() { prevented++ } })
  await instance.flush()
  assert.equal(calls, 1, 'other keys do not query quota')
  cardOf(instance.tree).props.onKeyDown({ key: 'Enter', preventDefault() { prevented++ } })
  await instance.flush()
  assert.equal(calls, 2)
  fulfill()
  await instance.flush()
  cardOf(instance.tree).props.onKeyDown({ key: ' ', preventDefault() { prevented++ } })
  await instance.flush()
  assert.equal(calls, 3)
  assert.equal(prevented, 2, 'Enter and Space both handle activation')
  state.codingPlans[id] = { status: 'ok', windows: { '5h': { percent: 35 } }, fetchedAt: Date.now() }
  fulfill()
  await instance.flush()
  const success = expanded(instance.tree)
  assert.match(text(success), /35\.00%/, 'a successful retry replaces the placeholder with current quota')
  assert.doesNotMatch(text(success), /Quota not queried|Query failed/)
}

const accountWindow = percent => ({ fiveHour: { percent, resetsAt: '' } })
const twoZai = stateWith('zai', { status: 'ok', accountLabel: 'Work', windows: accountWindow(11), accountQuotas: [
  { accountId: 'personal-02', accountLabel: 'Personal', status: 'ok', windows: accountWindow(22) },
] }, 'en')
const refreshed = []
const dualCards = nodes(expanded(ui.renderSidebarFooter(twoZai, true, { refreshCodingPlan: async id => { refreshed.push(id); return { ok: true } } }))).filter(n => n.props['data-cm-plan'] === 'zai')
assert.equal(dualCards.length, 2)
assert.match(text(dualCards[0]), /Work.*11\.00%/)
assert.match(text(dualCards[1]), /Personal.*22\.00%/)
dualCards[1].props.onClick()
await new Promise(done => setImmediate(done))
assert.deepEqual(refreshed, ['zai@personal-02'])

twoZai.config.sidebarStyle = 'compact'
twoZai.config.codingPlans.zai.sidebarAfterSuccess = true
twoZai.codingPlans.zai.accountQuotas[0] = {
  accountId: 'personal-02', accountLabel: 'Personal', status: 'error', message: 'HTTP 503', windows: {},
}
const compactCards = nodes(expanded(ui.renderSidebarFooter(twoZai, true))).filter(n => n.props['data-cm-plan'] === 'zai')
assert.equal(compactCards.length, 2)
assert.match(text(compactCards[0]), /Work.*11\.00%/)
assert.match(text(compactCards[1]), /Personal.*Query failed/)

console.log('[ok] #477: enabled Coding Plan cards retain status, real errors, keyboard retry and successful quota updates')
