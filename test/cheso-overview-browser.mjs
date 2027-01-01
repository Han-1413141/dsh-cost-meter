// Offline, with the built pricing chunk and a temporary ledger. DSH_TEST_UI_MODULES
// points at React and React DOM. CHROMIUM_PATH can select a local browser.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { Ledger, applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { mergeRuntimeConfig } from '../lib/ledger-persistence.js'

const ui = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', 'fixture.cjs'))
const executablePath = process.env.CHROMIUM_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync)
const code = `
import React from ${JSON.stringify(ui.resolve('react'))}
import {createRoot} from ${JSON.stringify(ui.resolve('react-dom/client'))}
const modules = {}
window.__ModuleLoader__ = { load({chunk, factory}) { modules[chunk] = factory(() => React) } }
${readFileSync(new URL('../lib/client.pricing.js', import.meta.url), 'utf8')}
${readFileSync(new URL('../lib/client.community.js', import.meta.url), 'utf8')}
const ctx = {get: () => ({$mount: async () => () => {}}), effect() {}}
const View = await modules['client.pricing.js'].mount(ctx)
const Community = modules['client.community.js'].mount(ctx)
const api = { deepseekProjects: async () => ({status:'local'}), updateConfig: window.save }
const state = { config: { chesoDismissed: await window.readPreference() } }
const el = React.createElement
const root = createRoot(document.querySelector('main'))
root.render(el(React.Fragment, null,
  el('div', { className:'cm-tabs-row' }),
  location.hash === '#notice' && el(Community, { locale:'zh' }),
  el('div', { className:'cm-overview-grid' },
    el(View, {mode:'project-scope', state, api, setProject(){}, resolveLocale:()=> 'zh'}))))
`
const script = (await build({ stdin:{ contents:code, resolveDir:import.meta.dirname }, bundle:true, format:'esm', write:false,
  define:{ 'process.env.NODE_ENV':'"production"' } })).outputFiles[0].text
const html = '<!doctype html><meta charset="utf-8"><style>main{display:flex;flex-direction:column;gap:20px;font:13px system-ui}.cm-tabs-row{height:42px}</style>'
  + '<main></main><script type="module" src="/app.js"></script>'
const start = Date.parse('2027-01-03T16:00:00Z')
const day = 86400000
const end = start + 7 * day
const key = 'dsh-cost-meter:cheso-overview-dismissed'
const folder = mkdtempSync(join(tmpdir(), 'cm-cheso-'))
const path = join(folder, 'ledger.json')
const errors = []
const browser = await chromium.launch({ executablePath, headless:true })
let ledger = Ledger.load(path)
let writes = 0
async function open(context, time, options = {}) {
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.install({ time:new Date(time - 60000) })
  await page.clock.pauseAt(new Date(time))
  await page.exposeFunction('readPreference', () => ledger.config.chesoDismissed)
  let attempts = 0
  await page.exposeFunction('attempts', () => attempts)
  await page.exposeFunction('save', patch => {
    assert.deepEqual(patch, { chesoDismissed:true })
    attempts++
    if (options.reject || attempts <= options.failures) throw new Error('simulated host write failure')
    const { config, errors } = applyConfigPatch(ledger.config, patch)
    assert.deepEqual(errors, [])
    ledger.config = config
    ledger.scheduleWrite()
    writes++
  })
  if (options.blockStorage) await page.addInitScript(blockSession => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('unavailable') } })
    if (blockSession) Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('unavailable') } })
  }, options.blockSession === true)
  await page.goto('https://fixture.invalid/' + (options.notice ? '#notice' : ''))
  await page.locator('.cm-scope-trigger').waitFor()
  return page
}
async function profile(timezoneId) {
  const context = await browser.newContext({ offline:true, timezoneId })
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url === 'https://fixture.invalid/') return route.fulfill({contentType:'text/html',body:html})
    if (url === 'https://fixture.invalid/app.js') return route.fulfill({contentType:'text/javascript',body:script})
    errors.push('Unexpected request ' + url)
    return route.abort()
  })
  return context
}
const absent = async page => assert.equal(await page.locator('.cm-cheso').count(), 0)
try {
  assert.equal(sanitizeConfig({}).chesoDismissed, false)
  assert.ok(applyConfigPatch(ledger.config, {chesoDismissed:'yes'}).errors.length)
  const ctx = await profile('America/Los_Angeles')
  const wake = await open(ctx, start - 60000)
  await absent(wake)
  await wake.clock.setSystemTime(new Date(start + day))
  await wake.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await wake.locator('.cm-cheso').waitFor()
  await wake.clock.setSystemTime(new Date(end + day))
  await wake.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await wake.locator('.cm-cheso').waitFor({state:'detached'})
  const p = await open(ctx, start - 1)
  await absent(p)
  await p.clock.fastForward(1)
  await p.locator('.cm-cheso').waitFor()
  for (let i = 1; i < 7; i++) {
    await p.clock.fastForward(day)
    assert.ok(await p.locator('.cm-cheso').isVisible())
  }
  await p.clock.fastForward(day - 1)
  assert.ok(await p.locator('.cm-cheso').isVisible())
  await p.clock.fastForward(1)
  await p.locator('.cm-cheso').waitFor({state:'detached'})
  await absent(await open(ctx, end))
  await absent(await open(ctx, Date.parse('2028-01-04T04:00:00Z')))
  assert.equal(writes, 0)
  console.log('[ok] Beijing boundaries to 1 ms, all seven days, open screen, resume, no annual recurrence')

  const both = await open(ctx, start + day, { notice:true })
  const notice = both.locator('.cm-community-notice')
  for (const width of [840, 555, 360]) {
    await both.locator('main').evaluate((node, w) => { node.style.width = w + 'px' }, width)
    const bar = await notice.boundingBox()
    const picker = await both.locator('.cm-scope-trigger').boundingBox()
    const sponsor = await both.locator('.cm-cheso').boundingBox()
    assert.ok(bar.height <= 36 && bar.y + bar.height < picker.y, 'notice stays compact and clear of the picker')
    if (width >= 555) {
      assert.ok(sponsor && bar.y + bar.height < sponsor.y, 'the notice does not hide or cover the sponsor')
      assert.ok(sponsor.x + sponsor.width < picker.x, 'sponsor and picker do not overlap')
    }
    assert.ok(await notice.evaluate(node => node.scrollWidth <= node.clientWidth))
  }
  await both.locator('main').evaluate(node => { node.style.width = '555px' })
  await notice.getByRole('button').press('Space')
  await notice.waitFor({ state:'detached' })
  assert.ok(await both.locator('.cm-cheso').isVisible(), 'closing the notice leaves the sponsor available')
  assert.equal(writes, 0)
  await both.close()
  console.log('[ok] Compact community notice and sponsor coexist without changing the dismissal preference')

  const peer = await open(ctx, start + day)
  await peer.locator('.cm-cheso').waitFor()
  const a = await open(ctx, start, { reject:true })
  await a.locator('.cm-cheso-close').press('Enter')
  await absent(a)
  await peer.locator('.cm-cheso').waitFor({state:'detached'})
  assert.equal(await a.evaluate(key => localStorage.getItem(key), key), '1')
  assert.equal(writes, 0)
  const b = await open(ctx, start + day)
  await absent(b)
  await b.waitForFunction(async () => await window.readPreference(), undefined, {polling:50})
  assert.equal(writes, 1, 'only the new mount migrates the unsaved dismissal')
  assert.equal(ledger.config.chesoDismissed, true)
  await ctx.close()
  await ledger.close()
  ledger = Ledger.load(path)
  assert.equal(ledger.config.chesoDismissed, true)
  const fresh = await profile('Asia/Shanghai')
  const updated = await open(fresh, end - 1)
  await absent(updated)
  assert.equal(await updated.evaluate(key => localStorage.getItem(key), key), '1')
  await absent(await open(fresh, start + day, {blockStorage:true}))
  const stale = applyConfigPatch(ledger.config, {chesoDismissed:false, hideTodayCost:true})
  assert.deepEqual(stale.errors, [])
  assert.ok(stale.config.hideTodayCost && stale.config.chesoDismissed)
  for (const source of [0, 1, 2]) {
    const configs = [0, 1, 2].map(i => ({chesoDismissed:i === source}))
    assert.equal(mergeRuntimeConfig(...configs).chesoDismissed, true)
  }
  await fresh.close()
  console.log('[ok] Multi-window close, local fallback, migration to ledger, cold reload in a new profile, stale settings and merge')

  await ledger.close()
  ledger = Ledger.load(join(folder, 'blocked-storage.json'))
  const blocked = await profile('Asia/Tokyo')
  const c = await open(blocked, start + day, {blockStorage:true})
  await c.locator('.cm-cheso-close').press('Space')
  await absent(c)
  await c.waitForFunction(async () => await window.readPreference(), undefined, {polling:50})
  await ledger.close()
  ledger = Ledger.load(join(folder, 'blocked-storage.json'))
  await absent(await open(blocked, start + 2 * day, {blockStorage:true}))
  await blocked.close()
  console.log('[ok] Close with persistent browser storage blocked survives a host restart')

  await ledger.close()
  ledger = Ledger.load(join(folder, 'retry.json'))
  const flaky = await profile('Asia/Shanghai')
  const retry = await open(flaky, start, {blockStorage:true, blockSession:true, failures:1})
  await retry.locator('.cm-cheso-close').press('Enter')
  await absent(retry)
  await retry.waitForFunction(async () => await window.attempts() === 1)
  assert.equal(ledger.config.chesoDismissed, false)
  await retry.clock.fastForward(500)
  await retry.waitForFunction(async () => await window.readPreference())
  assert.equal(await retry.evaluate(() => window.attempts()), 2)
  await ledger.close()
  ledger = Ledger.load(join(folder, 'retry.json'))
  await retry.reload()
  await retry.locator('.cm-scope-trigger').waitFor()
  await absent(retry)
  await flaky.close()
  console.log('[ok] Both browser stores disabled and first host write rejected. Retried without remount, survived reload.')

  await ledger.close()
  ledger = Ledger.load(join(folder, 'session.json'))
  const outage = await profile('Asia/Shanghai')
  const fallback = await open(outage, start, {blockStorage:true, reject:true})
  await fallback.locator('.cm-cheso-close').press('Enter')
  await absent(fallback)
  await fallback.clock.fastForward(500)
  await fallback.clock.fastForward(2000)
  await fallback.clock.fastForward(8000)
  await fallback.clock.fastForward(day)
  assert.ok(await fallback.evaluate(() => window.attempts()) <= 4)
  await fallback.reload()
  await fallback.locator('.cm-scope-trigger').waitFor()
  await absent(fallback)
  await outage.close()
  assert.deepEqual(errors, [])
  console.log('[ok] Prolonged host outage, bounded retry, same-tab reload via session storage. No external requests.')
} finally {
  await browser.close()
  await ledger.close()
  rmSync(folder, { recursive:true, force:true })
}
