import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { sanitizeConfig } from '../lib/store.js'

// Default: exercise the RPC readers and the main renderer without a browser dependency.
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const source = readdirSync(new URL('../src/client/', import.meta.url)).filter(f => f.endsWith('.js')).sort()
  .map(f => read('src/client/' + f)).join('')
  .replace('exports.apply = apply', 'exports.ui = { parseDay, attemptCosts, ledgerMoney, CONTRIBUTION, CostSection, UsagePanel, HistoryPanel, TurnCost, css }; exports.apply = apply')
const stats = read('lib/client.statistics.js')
const load = code => {
  let factory
  vm.runInNewContext(code, { window: { __ModuleLoader__: { load: m => { factory = m.factory } } } })
  return factory(() => ({ createElement: (_, props, ...children) => children.flat().join('') }))
}
const ui = load(source).ui, analytics = load(stats)
const attempts = { failed: { calls: 2, cost: 1.2, apiCost: 0.5, costCny: 9, apiCostCny: 4, unpriced: 1 },
  retried: { calls: 1, cost: 2, apiCost: 1, costCny: 15, apiCostCny: 8 }, unknown: 3 }
const date = '2026-12-27'
const bucket = { calls: 5, cost: 8, apiCost: 3, costCny: 60, apiCostCny: 24, input: 15, output: 8, cacheRead: 0, cacheWrite: 0, reasoning: 0, attempts }
const day = ui.parseDay({ ...bucket, date, sessions: [{ ...bucket, id: 's', title: 'One' }] }, 'day')
const config = { ...sanitizeConfig({ locale: 'zh', hideOfficialBalance: true }), currency: 'CNY', exchangeRate: 7, symbol: '¥', decimals: 2 }
assert.equal(ui.ledgerMoney(day, config), '¥24')
const summary = ui.attemptCosts(day.sessions[0], config)
assert.match(summary, /其中失败 2 次 · ¥4 · 无单价 1 次/)
assert.match(summary, /重试成功 1 次 · ¥8/)
assert.match(summary, /3 次失败无回执，费用未知/)
assert.match(ui.attemptCosts(day, { ...config, showTotalWithPlan: true, locale: 'en' }), /Failed calls 2 · ¥9.*Successful retries 1 · ¥15/)
assert.equal(ui.attemptCosts({ ...day, attempts: undefined }, config), null)
const missing = { calls: 0, cost: 0, apiCost: 0, attempts: { unknown: 1 } }
assert.equal(ui.ledgerMoney(missing, config), '—')
assert.doesNotMatch(ui.attemptCosts(missing, config), /¥/)
assert.doesNotMatch(ui.attemptCosts({ attempts: { failed: { calls: 1, unpriced: 1, cost: 0, apiCost: 0 } } }, config), /¥/)
const call = { sessionId: 's', turn: 1, step: 1, kind: 'model', atMs: 1, provider: 'p', model: 'm', plan: false,
  priced: true, longContext: false, rows: [], cost: .5, apiCost: .5, retry: true, failed: true }
const turn = { found: true, cost: 8, apiCost: 3, calls: [call], rows: [], attempts }
const detail = analytics.parseDetail({ ...turn, totalCalls: 5, offset: 0, recorded: bucket, agents: [], kinds: [], turns: [],
  totalTurns: 0, turnOffset: 0, stepShares: { cost: [], calls: [] } })
const report = analytics.parseStatistics({ from: date, to: date, retainedFrom: date, retainedTo: date, totals: bucket, days: [day],
  models: [], sessions: day.sessions, providers: [], modelOptions: [], sessionCount: 1, offset: 0, unassignedCost: 0, unmodeledCost: 0 })
const wireTurn = ui.CONTRIBUTION.descriptors.find(row => row.method === 'getTurnCost').result.create().parse(turn)
for (const row of [day, day.sessions[0], report.totals, report.sessions[0], report.days[0], detail, wireTurn]) {
  assert.deepEqual(JSON.parse(JSON.stringify(row.attempts)), attempts)
}
for (const row of [detail, wireTurn]) assert.ok(row.calls[0].failed && row.calls[0].retry)
const refresh = total => analytics.refreshKeyOf({ total, config: {}, meta: { dayKey: date } }, 0)
assert.notEqual(refresh(missing), refresh({ ...missing, attempts: undefined }))
console.log('[ok] retry costs: wire fields, frozen exchange rates, plan toggle, unknown/unpriced calls, legacy data and refresh')

// Optional integration check: DSH_TEST_UI_MODULES points at a local React + ReactDOM installation.
if (process.argv.includes('--browser')) {
  const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', 'retry.cjs'))
  const { chromium } = await import('playwright-core')
  const { build } = await import('esbuild')
  const state = { config, today: day, month: day, total: day, history: [day], codingPlans: {}, meta: { dayKey: date, now: 1 } }
  const code = `import React from ${JSON.stringify(req.resolve('react'))}
    import { createRoot } from ${JSON.stringify(req.resolve('react-dom/client'))}
    const h = React.createElement, chunks = {}
    window.__ModuleLoader__ = { load: m => { chunks[m.chunk] = m.factory(name => name === 'react' ? React : { Tooltip: p => p.children }) } }
    ${source}
    ${stats}
    ${read('lib/client.settings-overview.js')}
    const ui = chunks['client.ui.js'].ui, stats = chunks['client.statistics.js']
    const { state, detail, wireTurn, report } = window.billingFixture
    const noop = async () => () => null
    const api = { loadSettingsOverview: async () => chunks['client.settings-overview.js'].mount(), loadPricing: noop, loadCommunity: noop,
      getDaySessions: async () => state.today, getSessionBilling: async () => detail, getTurnCost: async () => wireTurn,
      getBillingStatistics: async () => report }
    const root = createRoot(document.getElementById('root'))
    window.draw = (en, plan) => {
      state.config = { ...state.config, locale: en ? 'en' : 'zh', showTotalWithPlan: plan, statisticsBasis: plan ? 'plan' : 'api' }
      const props = { state, api, useCost: () => ({ state }), formatTokens: String }
      root.render(h(React.Fragment, { key: String(en) }, h('style', null, ui.css), h(ui.CostSection, props),
        h(ui.UsagePanel, props), h(ui.HistoryPanel, props), h(stats.Statistics, props),
        h('div', { id: 'detail' }, h(stats.SessionDetail, { ...props, text: (zh, english) => en ? english : zh, money: n => '$' + n,
          query: { sessionId: 's', basis: 'total' }, revision: 1 })),
        h('div', { id: 'turn' }, h(ui.TurnCost, { ...props, sessionId: 's', turn: { start: { seq: 1 }, end: { seq: 3 } } }))))
    }
    draw(false, false)`
  const output = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser' })
  const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
  const browser = await chromium.launch({ executablePath, headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
    page.setDefaultTimeout(5000)
    await page.setContent('<div id="root"></div>')
    await page.evaluate(data => { window.billingFixture = data }, { state, detail, wireTurn, report })
    await page.addScriptTag({ content: output.outputFiles[0].text })
    const cards = page.locator('.cm-overview-grid .cm-card')
    await cards.last().waitFor()
    assert.equal(await cards.count(), 3)
    assert.equal(await cards.last().locator('.cm-card-value').textContent(), '¥24')
    assert.equal(await cards.locator('.cm-attempts').count(), 1, 'only the cumulative card changes')
    const summary = cards.last().locator('details.cm-attempts>summary')
    assert.match(await summary.innerText(), /其中失败 ¥4 · 重试成功 ¥8 · 3 次费用未知/)
    assert.doesNotMatch(await cards.last().innerText(), /无单价/)
    await summary.click()
    assert.match(await cards.last().innerText(), /其中失败 2 次 · ¥4/)
    await summary.click()
    assert.match(await page.locator('.cm-table td.num[title]').first().getAttribute('title'), /重试成功 ¥8/)
    await page.locator('.cm-ug-cell').first().waitFor()
    assert.equal(await page.locator('.cm-ug-cell').count(), 26 * 7)
    await page.locator('.cm-collapse-h').last().click()
    await page.locator('.cm-row-click').click()
    assert.match(await page.locator('.cm-row-click + tr td.num[title]').first().getAttribute('title'), /重试成功 ¥8/)
    assert.match(await page.locator('.cm-stat .cm-stat-attempts').first().innerText(), /其中失败 2 次 · ¥3.50/)
    assert.match(await page.locator('#detail .cm-stat-call summary').innerText(), /重试 · 失败/)
    await page.locator('#turn summary').first().click()
    assert.match(await page.locator('#turn .cm-attempts').innerText(), /其中失败/)
    assert.match(await page.locator('#turn summary').last().textContent(), /重试 · 失败/)
    await page.setViewportSize({ width: 360, height: 800 })
    await page.evaluate(() => window.draw(true, true))
    await page.locator('.cm-card-title', { hasText: 'All time' }).waitFor()
    assert.match(await cards.last().innerText(), /Successful retries ¥15/)
    await summary.click()
    assert.match(await cards.last().innerText(), /Successful retries 1 · ¥15/)
    assert.match(await page.locator('.cm-stat .cm-stat-attempts').first().innerText(), /Failed calls 2 · ¥4.90/)
    assert.ok(await page.locator('.cm-overview-grid, .cm-attempts, .cm-stat-attempts').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1)))
    assert.deepEqual(errors, [])
    console.log('[ok] retry costs in React: settings, lazy heatmap, expanded history, statistics, individual calls, 360px English and 1280px Chinese')
  } finally { await browser.close() }
}
