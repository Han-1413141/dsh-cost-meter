// DSH_TEST_UI_MODULES points to React + ReactDOM. CM_STAT_PREVIEW optionally saves screenshots.
import assert from 'node:assert/strict'
import { disclosureState } from './disclosure-checks.mjs'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { billingStatistics, emptyStats } from '../lib/billing-statistics.js'
import { sanitizeConfig } from '../lib/store.js'

// Same date span as the settings report. Includes three-day totals, a partial final
// bar, sub-cent amounts, missing receipts, no activity and a Plan-only charge.
const date = i => new Date(Date.UTC(2026, 7, 14 + i)).toISOString().slice(0, 10)
const config = sanitizeConfig({ locale: 'zh', currency: 'CNY', symbol: '¥', exchangeRate: 7,
  statisticsBasis: 'api', decimals: 4,
  prices: { providers: { deepseek: { currency: 'USD', models: { 'v4-flash': { cacheMiss: 2, output: 8 } } } } } })
const days = {}
const peaks = new Map([[48, 7.3], [51, 9.25], [63, 4.8], [66, 3.6], [69, 8.2], [117, 2.4]])
function usage(i) {
  if (i < 3) return { calls: i + 2, apiCost: [11.1111, .2222, .555][i] }
  if (i < 6) return { calls: 1, apiCost: .000001 }
  if (i < 12 || i === 16) return { calls: 0, apiCost: 0 }
  if (i <= 15) return { calls: 1, cost: 1, apiCost: 0 }
  if (i <= 20) return { calls: 1, cost: 0, apiCost: 0 }
  const calls = (i * 73) % 227 + 1
  return { calls, apiCost: peaks.get(i) ?? calls / 500 }
}
for (let i = 0; i < 140; i++) {
  const { calls, apiCost, cost = apiCost } = usage(i)
  const bucket = { ...emptyStats(), calls, input: 10 * calls, output: 20 * calls, cacheRead: 40 * calls, cost, apiCost }
  if (i >= 6 && i < 9) bucket.attempts = { unknown: 1 }
  if (i === 16) bucket.attempts = { unknown: 4 }
  if (i >= 17 && i <= 20) bucket.attempts = { failed: { calls: 1, unpriced: 1, cost: 0, apiCost: 0 } }
  const route = i >= 17 && (i <= 20 || i % 5 === 0) ? 'external:custom-model' : 'deepseek:v4-flash'
  const row = { ...bucket, byProviderModel: { [route]: bucket } }
  days[date(i)] = { ...row, sessions: [{ ...row, id: 's' + i % 36, title: '测试对话 ' + i % 36 }] }
}

const preview = process.env.CM_STAT_PREVIEW
if (preview) mkdirSync(preview, { recursive: true })
const react = await build({
  stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'
    window.root = createRoot(document.getElementById('root'))
    window.render = (Component, props) => window.root.render(React.createElement(Component, props))
    window.__ModuleLoader__ = { load: mod => { window.ui = mod.factory(() => React) } }`, resolveDir: process.cwd() },
  nodePaths: [resolve(process.env.DSH_TEST_UI_MODULES ?? process.env.DSH_TEST_NODE_MODULES ?? '.tmp-context-host/node_modules')],
  bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
})
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 880, height: 760 }, hasTouch: true })
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  const requests = []
  let stage
  function holdFullRead(pending) {
    let release
    const full = new Promise(resolve => { release = resolve })
    stage = { pending, full }
    return () => { stage = null; release() }
  }
  await page.exposeFunction('statisticsRpc', async query => {
    requests.push(query)
    const value = billingStatistics({ config, days }, query)
    if (stage?.pending === 'both') {
      if (query.background) Object.assign(value, { pending: 'directory', sessions: [], sessionCount: 0 })
      else if (query.deferTitles) {
        value.pending = 'titles'
        for (const row of value.sessions) row.title = '待校验标题'
      } else await stage.full
      return { ok: true, value }
    }
    if (stage && query.background) {
      value.pending = stage.pending
      if (stage.pending === 'directory') Object.assign(value, { sessions: [], sessionCount: 0 })
      else for (const row of value.sessions) row.title = '待校验标题'
    } else if (stage) await stage.full
    return { ok: true, value }
  })
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body{margin:20px;font:14px/1.5 "Segoe UI","Microsoft YaHei UI",system-ui,sans-serif;
      background:var(--dsw-alias-bg-base);--dsw-alias-bg-base:#fff;--dsw-alias-bg-layer-2:#fff;
      --dsw-alias-label-primary:#202126;--dsw-alias-label-tertiary:#737987;--dsw-alias-state-business-primary:#416eff}
    body.dark{color-scheme:dark;--dsw-alias-bg-base:#1c1d21;--dsw-alias-bg-layer-1:#26272c;--dsw-alias-bg-layer-2:#1d1e22;
      --dsw-alias-label-primary:#eeeef1;--dsw-alias-label-tertiary:#a0a4af;--dsw-alias-border-l1:#383941;
      --dsw-alias-border-l3:#383a42;--dsw-alias-interactive-bg-hover:#2d3038;--dsw-alias-state-business-primary:#8aa7ff}
  </style><div id="root"></div>`)
  await page.addScriptTag({ content: react.outputFiles[0].text })
  await page.addScriptTag({ path: 'lib/client.statistics.js' })
  await page.evaluate(async state => {
    const unavailable = async () => ({ ok: false, error: { message: '测试会话明细不可用' } })
    const remote = { getBillingStatistics: window.statisticsRpc, getSessionBilling: unavailable, getContextCosts: unavailable }
    const ctx = { get: key => key === 'remote' ? { $mount: () => () => {} } : remote, effect: fn => fn() }
    const source = { getSnapshot: () => ({ state }) }
    const props = { state, formatTokens: n => n.toLocaleString('en-US') }
    const Page = await window.ui.mount(ctx, source, () => 'zh', {
      updateConfig: async patch => {
        state.config = { ...state.config, ...patch }
        window.render(Page, props)
        return state
      },
    })
    window.render(Page, props)
  }, { config, meta: { dayKey: date(139) } })
  const $ = s => page.locator(s)
  const button = name => page.getByRole('button', { name, exact: true })
  const shot = async name => {
    if (preview) await page.screenshot({ path: resolve(preview, name + '.png'), animations: 'disabled' })
  }
  const bars = $('.cm-stat-chart .cm-stat-bar')
  const info = $('.cm-stat-trend-info')
  const pinned = $('.cm-stat-bar[aria-pressed=true]')
  const detail = $('.cm-stat-trend-detail')
  const expectInfo = async (first, last, amount) => {
    await info.filter({ hasText: date(first) }).waitFor()
    const text = await info.innerText()
    assert.ok(text.includes(date(last)), text)
    assert.match(text, amount)
  }
  const layout = async width => {
    await page.setViewportSize({ width: width + 40, height: 760 })
    const box = await $('.cm-stat-chart').boundingBox()
    const overflow = await $('.cm-stat-overview, .cm-stat-head, .cm-stat-trend, .cm-stat-trend-info, .cm-stat-chart, .cm-stat-value, .cm-stat-filters')
      .evaluateAll(nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className))
    assert.deepEqual(overflow, [], 'horizontal overflow at ' + width)
    assert.ok(box.y + box.height < 740, 'bars must fit the first screen at ' + width)
    return box
  }
  await bars.nth(6).waitFor()
  await button('全部记录').click()
  await bars.nth(46).waitFor()
  assert.equal(await bars.count(), 47)
  await page.evaluate(() => document.fonts.ready)
  const initial = await layout(552)
  assert.ok(initial.y < 320, 'the filter toolbar should leave room for the trend and rankings')
  await page.getByText('Token 构成', { exact: true }).waitFor()
  await shot('statistics')
  const count = requests.length
  await bars.nth(1).hover()
  await expectInfo(3, 5, /¥0\.000021/)
  await bars.first().hover()
  await expectInfo(0, 2, /¥83\.2181/)
  assert.match(await info.innerText(), /9\s*次/)
  assert.match(await info.innerText(), /630/)
  await bars.first().click()
  await bars.nth(1).hover()
  await expectInfo(3, 5, /¥0\.000021/)
  await page.mouse.move(0, 0)
  assert.equal(await bars.first().getAttribute('aria-pressed'), 'true')
  await expectInfo(0, 2, /¥83\.2181/)
  assert.equal(await button('全部记录').getAttribute('aria-pressed'), 'true')
  assert.equal((await layout(552)).y, initial.y, 'pinning must not move the bars')
  await shot('statistics-selected')
  await page.keyboard.press('ArrowRight')
  assert.ok(await bars.nth(1).evaluate(node => node === document.activeElement))
  await expectInfo(3, 5, /¥0\.000021/)
  await page.keyboard.press('End')
  await expectInfo(138, 139, /¥/)
  await page.keyboard.press('Home')
  await page.keyboard.press('Escape')
  assert.equal(await pinned.count(), 0)
  await page.keyboard.press('Enter')
  await pinned.waitFor()
  assert.equal(requests.length, count, 'inspecting a bar must not change the query')
  await detail.click()
  await page.waitForFunction(() => document.querySelectorAll('.cm-stat-chart .cm-stat-bar').length === 3)
  assert.deepEqual([requests.at(-1).from, requests.at(-1).to], [date(0), date(2)])
  await shot('statistics-detail')
  await $('.cm-stat-back').click()
  await bars.nth(46).waitFor()
  await page.waitForFunction(() => document.activeElement?.dataset.from === '2026-08-14')
  assert.equal(await button('全部记录').getAttribute('aria-pressed'), 'true')
  await bars.nth(2).hover()
  await expectInfo(6, 8, /未知/)
  assert.doesNotMatch(await info.innerText(), /¥0/)
  await bars.nth(3).hover()
  await expectInfo(9, 11, /¥0/)
  await bars.nth(4).hover()
  await expectInfo(12, 14, /¥0/)
  await bars.nth(5).hover()
  await expectInfo(15, 17, /已知\s*¥0/)
  assert.match(await info.innerText(), /4\s*次无回执|无回执\s*4/)
  await bars.nth(6).hover()
  await expectInfo(18, 20, /未定价/)

  // Stacked drill-downs must return to the model and the original table page,
  // even if fetching the selected conversation's details fails.
  const back = $('.cm-stat-back')
  const session = $('.cm-stat-sessions .cm-stat-table button').first()
  await $('.cm-stat-rank button').first().click()
  await back.waitFor()
  await button('下一页').click()
  await page.waitForFunction(() => document.querySelector('.cm-stat-sessions .cm-stat-page button')?.disabled === false)
  const sessionId = await session.getAttribute('title')
  await session.click()
  await page.getByText('测试会话明细不可用').waitFor()
  assert.deepEqual([requests.at(-1).sessionId, requests.at(-1).model], [sessionId, 'v4-flash'])
  await back.click()
  await page.waitForFunction(id => document.activeElement?.title === id, sessionId)
  assert.equal(await session.getAttribute('title'), sessionId)
  await back.click()
  await page.waitForFunction(() => document.activeElement?.title === 'deepseek:v4-flash')
  assert.equal(await $('.cm-stat-chip').count(), 0)

  const filterToggle = $('.cm-stat-filter-toggle')
  assert.deepEqual(await disclosureState(filterToggle), { angle: -45, duration: '0.16s' })
  await filterToggle.press('Enter')
  assert.equal((await disclosureState(filterToggle)).angle, 45)
  const filters = $('.cm-stat-filters select')
  await filters.nth(1).selectOption('deepseek')
  await filters.nth(2).locator('option[value=v4-flash]').waitFor({ state: 'attached' })
  await filters.nth(2).selectOption('v4-flash')
  await filters.first().selectOption('plan')
  await bars.nth(46).waitFor()
  await bars.nth(4).hover()
  await expectInfo(12, 14, /¥21/)
  assert.deepEqual([requests.at(-1).provider, requests.at(-1).model, requests.at(-1).basis], ['deepseek', 'v4-flash', 'plan'])
  await filterToggle.press('Escape')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.deepEqual(await disclosureState(filterToggle), { angle: -45, duration: '0s' })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await $('.cm-stat-chip').first().waitFor()
  await layout(840)
  await shot('statistics-filtered')

  await page.evaluate(() => document.body.className = 'dark')
  const narrow = await layout(320)
  const beforeTap = requests.length
  await bars.nth(4).tap()
  await pinned.waitFor()
  await expectInfo(12, 14, /¥21/)
  assert.equal((await layout(320)).y, narrow.y, 'tap targets must stay in place')
  await shot('statistics-touch-dark')
  await $('.cm-stat-trend-next').tap()
  await expectInfo(15, 17, /¥7/)
  await $('.cm-stat-trend-prev').tap()
  await expectInfo(12, 14, /¥21/)
  assert.equal(requests.length, beforeTap)
  await bars.nth(4).tap()
  assert.equal(await pinned.count(), 0)
  await layout(552)
  await shot('statistics-dark')

  // Keep the second RPC outstanding until the user has actually inspected a
  // bar. A cold directory must not block the chart or imply zero conversations.
  const status = $('.cm-stat-sessions [role=status]')
  const metrics = $('.cm-stat-metrics')
  const beforeDirectory = requests.length
  const releaseDirectory = holdFullRead('directory')
  await button('近 30 天').click()
  await status.waitFor()
  assert.equal(await bars.count(), 30)
  assert.equal(await session.count(), 0)
  assert.match(await metrics.innerText(), /—\s*个对话/)
  const totals = await $('.cm-stat-value').allInnerTexts()
  await bars.first().click()
  await expectInfo(110, 110, /¥0/)
  await pinned.waitFor()
  releaseDirectory()
  await session.waitFor()
  assert.deepEqual(requests.slice(beforeDirectory).map(q => q.background), [true, undefined])
  assert.match(await metrics.innerText(), /[1-9]\d*\s*个对话/)
  assert.deepEqual(await $('.cm-stat-value').allInnerTexts(), totals)
  assert.equal(await bars.first().getAttribute('aria-pressed'), 'true')

  // Refresh verifies cached titles without hiding the existing ranking.
  const beforeRefresh = requests.length
  const releaseTitles = holdFullRead('titles')
  await button('刷新').click()
  await status.waitFor()
  assert.equal(await session.innerText(), '待校验标题')
  assert.equal(await bars.count(), 30)
  releaseTitles()
  await status.waitFor({ state: 'detached' })
  assert.match(await session.innerText(), /测试对话/)
  assert.deepEqual(requests.slice(beforeRefresh).map(q => [q.background, q.verifyTitles]), [[true, true], [undefined, true]])
  const beforeCold = requests.length
  const releaseBoth = holdFullRead('both')
  await button('近 7 天').click()
  await session.filter({ hasText: '待校验标题' }).waitFor()
  assert.equal(await bars.count(), 7)
  assert.match(await metrics.innerText(), /[1-9]\d*\s*个对话/)
  await bars.last().click()
  releaseBoth()
  await status.waitFor({ state: 'detached' })
  assert.equal(await bars.last().getAttribute('aria-pressed'), 'true')
  assert.deepEqual(requests.slice(beforeCold).map(q => [q.background, q.deferTitles]), [
    [true, undefined], [undefined, true], [undefined, undefined],
  ])
  assert.deepEqual(errors, [])
  console.log('[ok] statistics overview: 140-day trend, exact values, drill-down/back, filters, keyboard, touch and staged loading')
} finally {
  await browser.close()
}
