/**
 * 余额显示币种:native(原币种)/ display(跟随显示币种)/ 指定目录代码。
 * 只做展示层换算——源快照、预算上限与进度比例仍以余额记账币种为准。
 */
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, readdirSync } from 'node:fs'
import { CURRENCY_CATALOG } from '../lib/currency-catalog.js'

const dir = new URL('../src/client/', import.meta.url)
const source = readdirSync(dir).filter(name => name.endsWith('.js')).sort()
  .map(name => readFileSync(new URL(name, dir), 'utf8')).join('')
let factory
// 片段是单个 factory 闭包,测试通过替换末尾的 apply 导出取回内部助手;该语句改名时
// 下面的断言会立即报错,而不是用一个静默失败的替换继续跑。
assert.ok(source.includes('exports.apply = apply'), '客户端片段保留 exports.apply = apply 导出语句')
const instrumented = source.replace('exports.apply = apply',
  'exports.test = { formatBalanceMoney, formatCustomBalanceMoney, balanceMessage, gatewayWindowReading, gatewayCredits, gatewayWindowLabel, parseGatewayQuota, miniMaxRow, makeT, todayUsedInBalanceCurrency, segmentsForOfficialBalance, segmentsForCustomBalance, BalanceBar }; exports.apply = apply')
assert.notEqual(instrumented, source, '测试导出替换生效')
vm.runInNewContext(instrumented, {
  navigator: { language: 'zh' },
  window: { __ModuleLoader__: { load: value => { factory = value.factory } }, localStorage: { getItem: () => null } },
})
const ui = factory(name => name === 'react'
  ? { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), Fragment: 'fragment',
      useRef: value => ({ current: value }), useEffect() {}, useState: value => [typeof value === 'function' ? value() : value, () => {}] }
  : { Tooltip: 'tooltip' }).test

const rates = { USD: 1, CNY: 7.2, EUR: 0.92, GBP: 0.75, JPY: 160, INR: 94.24 }
const config = extra => ({ currency: 'CNY', symbol: '¥', decimals: 4, exchangeRate: 7.2, fxRates: rates, balance: { currency: 'native' }, ...extra })

// 语言切换只改变货币读数，不能把积分或无单位总数当成美元。
const zh = config({ locale: 'zh', currency: 'USD', symbol: '$', balance: { currency: 'auto' } })
const en = { ...zh, locale: 'en' }
const t = ui.makeT('zh')
assert.equal(ui.formatBalanceMoney(1.441375044575, zh, 'USD'), '¥10.38')
assert.equal(ui.formatBalanceMoney(1.441375044575, en, 'USD'), '$1.44')
for (const [decimals, result] of [[0, '¥10'], [1, '¥10.4'], ['configured', '¥10.3779']]) {
  const cfg = { ...zh, balance: { ...zh.balance, decimals } }
  assert.equal(ui.formatCustomBalanceMoney(1.441375044575, cfg, { unit: 'USD' }, { adapter: 'openai-credits', unit: 'USD' }), result)
}
const aliyun = { unit: 'USD', cashRemaining: 1.005, couponBalance: 2, message: '资金账户 $1.00 + 代金券 $2.00（2 张，最近 2027-01-01 到期）' }
assert.equal(ui.balanceMessage(aliyun, zh, { adapter: 'aliyun' }), '资金账户 ¥7.24 + 代金券 ¥14.40（2 张，最近 2027-01-01 到期）')
assert.equal(ui.balanceMessage({ ...aliyun, message: 'fund account $1.00 (no coupons)' }, zh, { adapter: 'aliyun' }), 'fund account ¥7.24 (no coupons)')
const read = (win, cfg = zh, dir = 'remaining', mode) => ui.gatewayWindowReading(win, dir, t, mode, cfg)
const credits = { remaining: 1.441375044575, unit: 'USD', used: null, limit: null, packages: [] }
const money = ui.parseGatewayQuota({ accounts: [{ windows: [{ label: 'USD', unit: 'USD', creditRemaining: credits.remaining,
  creditUsed: 2, creditLimit: 3.441375044575, percent: 58.1 }] }] }, 'gateway').accounts[0].windows[0]
assert.equal(ui.gatewayWindowLabel(money, t), '余额')
assert.match(read(money), /¥10\.38 \/ ¥24\.78/)
assert.match(read(money, zh, 'used'), /¥14\.40 \/ ¥24\.78/)
assert.equal(read(money, zh, 'used', 'percent'), null)
assert.equal(read({ reading: 'USD 1.441375044575' }), '¥10.38')
assert.equal(read({ reading: '¥42.50' }, { ...zh, planBalanceCurrency: 'USD' }), '$5.90')
assert.equal(read({ reading: '1.441375044575', unit: 'USD' }, { ...zh, planBalanceDecimals: 4 }), '¥10.3779')
assert.equal(read({ reading: '10.12345', unit: 'tokens' }), '10.12345')
assert.equal(read({ reading: '∞' }), '∞')
assert.equal(read({ reading: '1e-7', unit: 'USD' }, { ...zh, planBalanceDecimals: 8 }), '¥0.00000072')
assert.equal(read({ reading: '1e+9999', unit: 'USD' }), '1e+9999')
assert.equal(ui.miniMaxRow('quota', { percent: 42.5 }, 'remaining', t).label, 57.5)
const getCredits = windows => ui.gatewayCredits({ credits, windows }, { type: 'subscriptions' }, zh, t)
assert.equal(getCredits([money]), null)
assert.equal(getCredits([{ percent: 12 }]).remaining, '¥10.38')
assert.equal(getCredits([]).unit, '余额')
assert.equal(credits.remaining, 1.441375044575)
const points = { unit: 'credits', remaining: 1.005, used: 5, limit: 6.005, packages: [{ remaining: 2 }] }
const displayed = ui.gatewayCredits({ credits: points }, { type: 'subscriptions' }, zh, t)
assert.equal(displayed.remaining, '1.01')
assert.equal(displayed.used, '5.00')
assert.equal(displayed.packages[0].remaining, '2.00')
assert.equal(points.remaining, 1.005, 'display formatting keeps source precision')
assert.equal(read({ scope: 'credits', creditRemaining: 1.005, creditLimit: 4 }), '剩余 1.01 / 4.00')
assert.equal(read({ unit: 'requests', creditRemaining: 1, creditLimit: 4 }), '剩余 1 / 4')
assert.equal(ui.gatewayCredits({ credits: { unit: 'requests', remaining: 3 } }, {}, zh, t).remaining, 3)

// native:官方余额保持记账币种与符号
assert.equal(ui.formatBalanceMoney(72, config(), 'CNY'), '¥72.00')
assert.equal(ui.formatBalanceMoney(10, config({ currency: 'USD', symbol: '$', exchangeRate: 1 }), 'USD'), '$10.00')
// display:按显示币种折算,符号取显示币种
assert.equal(ui.formatBalanceMoney(72, config({ currency: 'USD', symbol: '$', exchangeRate: 1, balance: { currency: 'display' } }), 'CNY'), '$10.00')
assert.equal(ui.formatBalanceMoney(72, config({ currency: 'CNY', balance: { currency: 'display' } }), 'CNY'), '¥72.00')
// 指定代码:任何目录币种都取自己的符号,不再因为「与展示币种不同」退化成三字母前缀
assert.equal(ui.formatBalanceMoney(72, config({ balance: { currency: 'GBP' } }), 'CNY'), '£7.50')
assert.equal(ui.formatBalanceMoney(72, config({ currency: 'USD', symbol: '$', exchangeRate: 1, balance: { currency: 'GBP' } }), 'CNY'), '£7.50')
assert.equal(ui.formatBalanceMoney(72, config({ balance: { currency: 'JPY' } }), 'CNY'), 'JP¥1600.00')
assert.equal(ui.formatBalanceMoney(72, config({ balance: { currency: 'INR' } }), 'CNY'), '₹942.40')
// 符号必须唯一指认币种:任何目录币种都不能退回三字母前缀,也不能与别的币种共用符号。
for (const [code, symbol] of CURRENCY_CATALOG) {
  const shown = ui.formatBalanceMoney(1, config({ currency: 'ZZZ' }), code)
  assert.ok(shown.startsWith(symbol), `${code} 渲染自己的符号 ${symbol}(实际 ${shown})`)
}
// 符号与组合无关:native 模式下余额自身的记账币种也取符号
assert.equal(ui.formatBalanceMoney(72, config({ currency: 'GBP', symbol: '£', balance: { currency: 'native' } }), 'CNY'), '¥72.00')
// 缺汇率时保持原币种,不能出现符号与数值错配
assert.equal(ui.formatBalanceMoney(72, config({ fxRates: { CNY: 7.2 }, balance: { currency: 'GBP' } }), 'CNY'), '¥72.00')
// 源币种未知(接口返回空)时保留旧行为:沿用显示币种符号,数值不换算
assert.equal(ui.formatBalanceMoney(72, config({ balance: { currency: 'GBP' } }), ''), '¥72.00')

// 自定义余额:全局目标优先;积分永不换算
const custom = { remaining: 10 }
assert.equal(ui.formatCustomBalanceMoney(10, config({ balance: { currency: 'GBP' } }), custom, { unit: 'USD' }), '£7.50')
assert.equal(ui.formatCustomBalanceMoney(12.5, config({ balance: { currency: 'GBP' } }), { remaining: 12.5 }, { unit: 'CREDITS' }), '12.50 Credits')
for (const [win, expected] of [
  [{ scope: 'balance', reading: '100' }, '100.00'],
  [{ scope: 'balance', reading: '42.7 USD' }, '42.70 USD'],
  [{ scope: 'balance', unit: 'credits', reading: '1.005' }, '1.01'],
  [{ reading: '0 credits left' }, '0.00 credits left'],
  [{ reading: '7 days' }, '7 days'], [{ reading: '12 remaining' }, '12 remaining'],
  [{ reading: '—' }, '—'], [{ unit: 'tokens', reading: '200' }, '200'],
]) assert.equal(ui.gatewayWindowReading(win, 'remaining', null, null, config({})), expected)
// 旧单条开关只在全局保持原币种时生效(USD → 显示币种)
assert.equal(ui.formatCustomBalanceMoney(10, config(), { remaining: 10 }, { unit: 'USD', convertToDisplayCurrency: true }), '¥72.00')
assert.equal(ui.formatCustomBalanceMoney(10, config({ currency: 'USD', symbol: '$', exchangeRate: 1 }), { remaining: 10 }, { unit: 'USD', convertToDisplayCurrency: true }), '$10.00')

// 进度比例里「今日用量」必须换算到余额记账币种,而不是显示币种
const official = { today: { cost: 2 }, balance: { currency: 'CNY' } }
assert.equal(ui.todayUsedInBalanceCurrency(official, config({ currency: 'USD', symbol: '$', exchangeRate: 1, balance: { currency: 'display' } }), 'official', null), 14.4)
assert.equal(ui.todayUsedInBalanceCurrency(official, config(), 'official', null), 14.4)
assert.equal(ui.todayUsedInBalanceCurrency({ today: { cost: 2 } }, config(), 'custom', { remaining: 1 }, { unit: 'USD' }), 0)
const channelState = { today: { cost: 6.426, byProviderModel: {
  'llm-cc-switch-apikey-fun:flash': { costCny: 1.9356 }, 'deepseek-account:flash': { costCny: 4.4704 },
  'cc-switch-apikey-fun-extra:flash': { costCny: 0.02 },
} } }
const customSegments = ui.segmentsForCustomBalance(channelState, config(), { remaining: 154.19, maxBudget: 265.2 }, { unit: 'CNY', channels: ['cc-switch-apikey-fun'] })
assert.equal(customSegments.today, 1.9356)
assert.ok(Math.abs(customSegments.pastSpend - 109.0744) < 1e-8)

const wallet = { today: { cost: 2 }, balance: { currency: 'CNY', totalBalance: 72 } }
const uncapped = ui.segmentsForOfficialBalance(wallet, config())
assert.equal(uncapped.hasCap, false)
assert.equal(ui.BalanceBar({ segments: uncapped }), null)
assert.equal(ui.BalanceBar({ segments: ui.segmentsForCustomBalance({}, config(), { remaining: 5 }) }), null)
const manual = ui.segmentsForOfficialBalance(wallet, config({ balance: { budgetCap: 144 } }))
assert.equal(manual.cap, 144)
assert.equal(manual.remainingPct, 50)
assert.equal(manual.todayPct, 10)
assert.equal(manual.spentPct, 40)

console.log('[ok] balance display currency: native/display/fixed targets, missing-rate fallback, credits, legacy switch and source-currency progress math')
