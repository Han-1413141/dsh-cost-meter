// Exercise the main client and the shipped lazy overview together, with synthetic RPC responses.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig } from '../lib/store.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__sessions.cjs'))
const { chromium } = req('playwright-core')
const main = readdirSync('src/client').filter(name => name.endsWith('.js')).sort()
  .map(name => readFileSync('src/client/' + name, 'utf8')).join('\n')
  .replace('exports.apply = apply', 'exports.testUI = { TurnCost, TodaySessions, HistoryPanel, SessionRankPanel, css }; exports.apply = apply')
const config = sanitizeConfig({ locale: 'en', includeSubagentCost: false, currency: 'USD', symbol: '$', exchangeRate: 1, hideTurnCost: false, turnCostPlacement: 'below' })
const usage = { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 1, apiCost: 1, calls: 1 }
const at = Date.parse('2026-12-22T00:00:00Z')
const sessions = [
  { ...usage, id: 'session-parent', title: 'Updated title' },
  { ...usage, id: 'session-fallback', at },
  { ...usage, id: 'group', title: 'Idle review', runs: Array.from({ length: 250 }, (_, i) =>
    ({ ...usage, at: at + i, id: 'run-' + i, workspace: '/work/' + i })) },
]
const day = { ...usage, date: '2026-12-22', sessions }
const code = `import React from ${literal(req.resolve('react'))}
import { createRoot } from ${literal(req.resolve('react-dom/client'))}
const h = React.createElement
window.__ModuleLoader__ = {load: mod => window.ui = mod.factory(name => name==='react'?React:{Tooltip:({children})=>children}).testUI}
${main}
window.__ModuleLoader__ = {load: mod => window.overview = mod.factory(() => React).mount()}
${readFileSync('lib/client.settings-overview.js', 'utf8')}
window.__ModuleLoader__ = {load: mod => window.statistics = mod.factory(() => React)}
${readFileSync('lib/client.statistics.js', 'utf8')}
const state = ${literal({ config, today: day, history: [day] })}
window.requests = []
const api = {
  loadSettingsOverview: async () => window.overview,
  getTopSessions: async () => state.today,
  getDaySessions: async () => state.today,
  getTurnCost: async (id, start, end, extra) => {
    window.requests.push(!!extra)
    const group = { rows: [], calls: 1, cost: 2, apiCost: 1, count: 1 }
    if (window.partial) return { found: true, cost: 0, apiCost: 0, attempts: { unknown: 1 }, rows: [], calls: [],
      extras: { agents: group, incomplete: true } }
    const extras = extra ? {
      agents: group, background: { ...group, apiCost: 7, cost: 9, types: [{label:'Idle review',count:1}] }, until: Date.now(), live: true
    } : state.config.includeSubagentCost ? { agents: group } : undefined
    return { found: true, rows: [], calls: [], cost: 1, apiCost: 1, extras }
  },
}
const props = { api, state, useCost: () => ({state}), sessionId: 'session-parent', turn: { start: {seq: 1}, end: {seq: 3} } }
const root = createRoot(document.querySelector('#root'))
function render(names) {
  root.render(h(React.Fragment, null, h('style', null, ui.css),
    ...names.map(name => h('div',{ id:name, key:name }, h(ui[name],props)))))
}
render(['TodaySessions','HistoryPanel','SessionRankPanel'])
window.renderRanking = async () => {
  const Page = await statistics.mount({get: name => name === 'remote' ? {$mount: async () => () => {}} : {}, effect() {}}, state, () => 'en')
  const row = state.today.sessions.at(-1)
  root.render(h('section', {id:'ranking'}, Page.billing.sessionLink(row, choice => { window.choice = choice.id }, (zh,en) => en, String)))
}
window.busyDay = (count, prefix) => {
  const sessions = Array.from({length:count}, (_,i) => ({...state.today, id:'s'+i, title:prefix+i, sessions:undefined}))
  const snapshot = {...state, today:{...state.today, sessions}}
  root.render(h(React.Fragment, null, h('style',null,ui.css),h(ui.TodaySessions,{state:snapshot})))
}
window.configure = patch => {
  state.config = { ...state.config, ...patch }
  render(['TurnCost'])
}
`
const compiled = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser' })
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await page.setContent('<!doctype html><div id="root"></div>')
  await page.addScriptTag({ content: compiled.outputFiles[0].text })
  const today = page.locator('#TodaySessions')
  await today.getByText('Updated title').waitFor()
  assert.doesNotMatch(await today.innerText(), /session-fallback/)
  assert.equal(await today.locator('details div').count(), 0, 'collapsed runs do not build a hidden list')
  await today.locator('summary').press('Enter')
  await today.getByText('/work/249', { exact: false }).waitFor()
  assert.equal(await today.locator('details div').count(), 250)
  await today.locator('summary').press('Enter')
  await today.locator('details div').first().waitFor({ state: 'detached' })
  for (const panel of ['#SessionRankPanel', '#HistoryPanel']) {
    const view = page.locator(panel)
    await view.locator('.cm-collapse-h').click()
    if (panel === '#HistoryPanel') await view.locator('.cm-row-click').click()
    await view.getByText('Updated title').waitFor()
    await view.getByText('Idle review', { exact: false }).waitFor()
  }
  await page.evaluate(() => window.renderRanking())
  const ranking = page.locator('#ranking')
  await ranking.getByText('Idle review · 250 runs').waitFor()
  assert.equal(await ranking.locator('button').count(), 0)
  await ranking.locator('summary').click()
  await ranking.getByText('/work/249', { exact: false }).waitFor()
  assert.equal(await ranking.locator('button').count(), 250, 'all runs remain available on demand')
  await ranking.locator('button').last().click()
  assert.equal(await page.evaluate(() => window.choice), 'run-249')
  await ranking.locator('summary').click()
  await ranking.locator('button').first().waitFor({ state: 'detached' })
  await page.evaluate(() => window.busyDay(1000, 'original-'))
  const scroller = page.locator('#root .cm-scroll')
  const titles = scroller.locator('tbody .cm-sess-title')
  await titles.first().waitFor()
  assert.equal(await titles.count(), 32)
  assert.equal(await scroller.locator('table').getAttribute('aria-rowcount'), '1001')
  await scroller.focus()
  await page.keyboard.press('End')
  await titles.nth(32).waitFor()
  assert.equal(await titles.count(), 64)
  await page.evaluate(() => window.busyDay(87, 'new-'))
  await page.getByText('new-63', { exact: true }).waitFor()
  await scroller.locator('button').evaluate(node => node.click())
  await titles.nth(86).waitFor()
  assert.deepEqual(await titles.allTextContents(), Array.from({ length: 87 }, (_, i) => 'new-' + i))
  assert.equal(await scroller.locator('button').count(), 0)
  // A turn only loads on intersection. Keep its viewport independent of
  // the expanded ranking and history fixtures and their font-dependent heights.
  await page.evaluate(() => window.configure({}))
  const turn = page.locator('#TurnCost')
  const summary = turn.locator('summary').first()
  await turn.getByText(/Turn cost.*1/).waitFor()
  assert.deepEqual(await page.evaluate(() => window.requests), [false])
  const mainCharge = await summary.innerText()
  await summary.click()
  await turn.getByText(/Subagents \(additional\).*1/).waitFor()
  await turn.getByText(/Background tasks \(additional\)/).click()
  await turn.getByText(/Idle review.*1/).waitFor()
  assert.equal(await summary.innerText(), mainCharge)
  await summary.click()
  await turn.locator('[data-cm-turn-extras]').waitFor({ state: 'detached' })
  assert.deepEqual(await page.evaluate(() => window.requests), [false, true])
  const height = (await turn.boundingBox()).height
  await page.evaluate(() => window.configure({ includeSubagentCost: true }))
  await turn.getByText('Turn cost ≈ $2.00', { exact: true }).waitFor()
  assert.equal((await turn.boundingBox()).height, height)
  assert.deepEqual(await page.evaluate(() => window.requests), [false, true, false])
  await page.evaluate(() => window.configure({ locale: 'zh', showTotalWithPlan: true }))
  await page.setViewportSize({ width: 320, height: 350 })
  await turn.getByText('本轮费用 ≈ $3.00', { exact: true }).waitFor()
  assert.equal(await turn.innerText(), '本轮费用 ≈ $3.00')
  await summary.press('Enter')
  await turn.getByText(/子代理任务 ≈ \$2/).waitFor()
  await turn.getByText(/后台自治任务（另计） ≈ \$9/).waitFor()
  assert.match(await turn.innerText(), /主对话 API ≈ \$1/)
  assert.doesNotMatch(await turn.innerText(), /本轮总计|含子代理|子代理任务（另计）/)
  assert.equal(await summary.innerText(), '本轮费用 ≈ $3.00')
  assert.ok(await turn.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
  await summary.press('Enter')
  await turn.locator('[data-cm-turn-extras]').waitFor({ state: 'detached' })
  await page.evaluate(() => window.configure({ includeSubagentCost: false }))
  await page.waitForFunction(() => window.requests.length >= 5)
  await turn.getByText('本轮费用 ≈ $1.00', { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.requests), [false, true, false, true, false])
  await page.evaluate(() => { window.partial = true; window.configure({ includeSubagentCost: true }) })
  await turn.getByText('本轮费用 ≈ $2.00 ⚠', { exact: true }).waitFor()
  await summary.press('Enter')
  await turn.getByText(/次失败无回执，费用未知/).waitFor()
  await turn.getByText('部分任务记录不可用。').waitFor()
  assert.doesNotMatch(await turn.innerText(), /后台自治任务/)
  // Recreate the 248px English WorkBuddy panel without loading an external account.
  const panel = await browser.newPage()
  const prefix = 'dsm-workbuddy-composer-panel'
  const css = process.env.CM_WORKBUDDY_CSS ? readFileSync(process.env.CM_WORKBUDDY_CSS, 'utf8') : `
    .wb{width:248px;padding:12px;font:12px system-ui;box-sizing:border-box}
    .wb-head,.wb-actions{display:flex;gap:8px}
    .wb-title,.wb-actions{flex:none;white-space:nowrap}
    .wb-table{width:100%}
    .wb-num,.wb-switch{white-space:nowrap}
    .wb-switch{display:flex;width:100%;overflow:hidden}
    .wb-who{display:flex;flex-direction:column;min-width:0}
    .wb-soon{display:block}`.replaceAll('.wb', '.' + prefix)
  await panel.setContent(`<!doctype html><style>body{font-family:system-ui}</style>
    <div class="wb"><div class="wb-head"><span class="wb-title">WB CN credits</span>
      <div class="wb-actions"><button class="wb-refresh">↻ Test all</button><button class="wb-settings">Settings ↗</button></div>
    </div><table class="wb-table"><thead><tr><th>Account</th><th class="wb-num">Credits</th></tr></thead>
    <tbody><tr><th><button class="wb-switch"><span class="wb-dot"></span><span class="wb-who">
      <span class="wb-name">Sample</span><span class="wb-mark"><span class="wb-mark-reason">Rate limited · recovers in about 10 h</span></span>
    </span></button></th><td class="wb-num">2,279<span class="wb-soon">129 credits lost within 3 days</span></td></tr></tbody></table></div>`.replaceAll('class="wb', 'class="' + prefix))
  await panel.addStyleTag({ content: css })
  const overflow = () => panel.locator('.' + prefix).evaluate(node => {
    const nodes = [node, ...node.querySelectorAll('button, table, span')]
    return nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className)
  })
  assert.ok((await overflow()).length > 0)
  await panel.addStyleTag({ content: await page.evaluate(() => window.ui.css) })
  assert.deepEqual(await overflow(), [])
  assert.deepEqual(errors, [])
  console.log('[ok] Session titles, background runs, day history, ranking and lazy turn details')
} finally {
  await browser.close()
}
