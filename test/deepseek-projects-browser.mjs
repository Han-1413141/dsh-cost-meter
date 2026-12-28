// DSH_TEST_UI_MODULES points to React and ReactDOM. All page traffic is mocked.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { readProjectPage } from '../lib/deepseek-projects.js'
import { sanitizeConfig, zeroDay } from '../lib/store.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES, '__projects.cjs'))
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const context = await browser.newContext()
  const start = Math.floor(Date.now() / 86400000) * 86400
  const entries = ['默认项目', '研究项目'].map((project_name, i) => ({
    api_key: { project_name, project_id: 'project-' + i, name: 'Key for app', tracking_id: 'private-' + i },
    buckets: [{ time: start, cost: String(i + 1) }],
  }))
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://platform.deepseek.com') return route.abort()
    if (url.pathname === '/usage') return route.fulfill({ contentType: 'text/html',
      body: `<script>fetch('/api/v0/usage/by_api_key/cost?start=${start}&end=${start + 86400}&tz=0')</script>` })
    if (url.pathname !== '/api/v0/usage/by_api_key/cost') return route.abort()
    return route.fulfill({ json: { code: 0, data: { biz_code: 0, biz_data: { start, end: start + 86400, bucket: 86400,
      data: [{ currency: 'CNY', series: entries, function_series: [] }] } } } })
  })
  const reading = await readProjectPage(context, true, AbortSignal.timeout(8000))
  assert.equal(reading.bills[0].amount, 3)
  await context.close()

  const main = readdirSync('src/client').filter(name => name.endsWith('.js')).sort()
    .map(name => readFileSync('src/client/' + name, 'utf8')).join('\n')
    .replace('exports.apply = apply', 'exports.testUI = { CostSection, renderSidebarFooter, css }; exports.apply = apply')
  const config = sanitizeConfig({ locale: 'zh', currency: 'USD', symbol: '$', exchangeRate: 1, sidebar: true, hideOfficialBalance: true,
    peakEnabled: false, goQuota: { enabled: false } })
  const day = { ...zeroDay('2026-12-28'), calls: 1, cost: 1, apiCost: 1 }
  const code = `import React from ${literal(req.resolve('react'))}
  import { createRoot } from ${literal(req.resolve('react-dom/client'))}
  const h = React.createElement
  const requireModule = name => name === 'react' ? React : { Tooltip: ({ children }) => children }
  window.__ModuleLoader__ = {load: mod => window.ui = mod.factory(requireModule).testUI}
  ${main}
  window.__ModuleLoader__ = {load: mod => window.pricing = mod.factory(requireModule)}
  ${readFileSync('lib/client.pricing.js', 'utf8')}
  const page = window.pricing.mount({ get: () => ({ $mount: async () => () => {} }), effect() {} })
  const state = ${literal({ config, today: day, month: day, total: day, history: [], codingPlans: {}, balance: { status: 'off' } })}
  const reading = ${literal(reading)}
  window.actions = []
  const api = { loadPricing: () => page, loadCommunity: async () => () => null,
    deepseekProjects: async action => {
      window.actions.push(action)
      if (action === 'login') update({ status: 'pending' })
      else if (action === 'disconnect' || action === 'cancel') update({ status: 'idle' })
      else update({ status: 'connected', reading })
    } }
  const root = createRoot(document.getElementById('root'))
  function update(live, locale = 'zh', hide = false) {
    const s = { ...state, deepseekProjects: live, config: { ...state.config, locale, hideTodayCost: hide } }
    const cost = { status: 'ready', state: s, locale }
    root.render(h(React.Fragment, null, h('style', null, ui.css),
      h('div', { id: 'sidebar', style: { width: 200 } }, ui.renderSidebarFooter(s, true, api)),
      h('div', { id: 'preview', hidden: true }, ui.renderSidebarFooter(s, true, undefined, true, undefined, false)),
      h(ui.CostSection, { useCost: () => cost, api })))
  }
  window.show = (locale, hide) => update({ status: 'connected', reading }, locale, hide)
  update({status: 'idle'})`
  const bundle = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser' })
  const page = await browser.newPage({ viewport: { width: 960, height: 810 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  await page.route('**/*', route => route.abort())
  await page.setContent('<!doctype html><style>body{font:14px system-ui;--dsw-alias-border-l1:#ccc;--dsw-alias-bg-layer-1:#fafafa}</style><div id="root"></div>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const panel = page.locator('[data-cm-projects]')
  await panel.locator('summary').first().press('Enter')
  assert.deepEqual(await page.evaluate(() => window.actions), [])
  await panel.getByText('登录并读取费用').press('Enter')
  await panel.getByText('取消登录').click()
  await panel.getByText('登录并读取费用').click()
  await panel.getByText('刷新费用').waitFor()
  assert.match(await panel.innerText(), /¥3/)
  await panel.getByText(/研究项目/).press('Space')
  assert.match(await panel.innerText(), /Key for app/)
  assert.doesNotMatch(await panel.innerText(), /private-/)
  assert.match(await page.locator('#sidebar').innerText(), /¥3/)
  assert.match(await page.locator('#preview').textContent(), /¥3/)
  assert.equal(await page.locator('#preview [data-cm-display=projects]').count(), 0)
  assert.match(await page.locator('[data-cm-today=cost]').first().innerText(), /\$1/)
  for (const width of [960, 360]) {
    await page.setViewportSize({ width, height: 810 })
    assert.equal(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1 && node.getBoundingClientRect().right <= innerWidth), true)
    if (process.env.CM_TEST_SHOTS) await panel.screenshot({ path: resolve(process.env.CM_TEST_SHOTS, 'projects-' + width + '.png') })
  }
  await panel.getByText('刷新费用').click()
  await page.evaluate(() => window.show('en', true))
  const disconnect = panel.getByRole('button', { name: 'Disconnect' })
  await disconnect.waitFor()
  assert.doesNotMatch(await panel.innerText(), /¥3|Key for app/)
  assert.equal(await page.locator('[data-cm-display=projects]').count(), 0)
  await disconnect.click()
  assert.deepEqual(await page.evaluate(() => window.actions), ['login', 'cancel', 'login', 'status', 'refresh', 'disconnect'])
  assert.deepEqual(errors, [])
  console.log('[ok] #764: browser response, keyboard actions, isolation, visibility, 960 and 360 px')
} finally { await browser.close() }
