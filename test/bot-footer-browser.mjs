// Chrome + real React. Only the DS Bot panel and the chat stream are synthetic.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { readClientSource } from './client-source-at-revision.mjs'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__bot.cjs'))
const { chromium } = req('playwright-core')
const source = readClientSource(process.cwd()).replace('exports.apply = apply', 'exports.useBotFooterTarget = useBotFooterTarget; exports.apply = apply')
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
    import React from ${JSON.stringify(req.resolve('react'))}
    import { createPortal } from ${JSON.stringify(req.resolve('react-dom'))}
    import { createRoot } from ${JSON.stringify(req.resolve('react-dom/client'))}
    window.__ModuleLoader__ = { load: mod => window.ui = mod.factory(name => name === 'react' ? React : {}) }
    ${source}
    function Sidebar() {
      const target = ui.useBotFooterTarget()
      const label = React.createElement('output', null, 'cost')
      return target ? createPortal(label, target) : label
    }
    window.root = createRoot(document.querySelector('aside'))
    root.render(React.createElement(Sidebar))
  ` }, bundle: true, write: false, platform: 'browser', format: 'iife',
})
const browser = await chromium.launch({ executablePath: process.env.CM_TEST_BROWSER, headless: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', err => errors.push(String(err)))
  await page.route('**/*', route => route.abort())
  await page.setContent('<aside></aside><main></main>')
  await page.evaluate(() => {
    window.scans = 0
    window.probes = 0
    const localQuery = Element.prototype.querySelector
    Element.prototype.querySelector = function (selector) {
      if (selector.includes('bt-leftcol')) window.probes++
      return localQuery.call(this, selector)
    }
    const query = document.querySelector.bind(document)
    document.querySelector = selector => {
      if (selector.includes('bt-leftcol')) window.scans++
      return query(selector)
    }
    window.waitFrames = async () => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
    }
    window.chat = query('main')
    chat.innerHTML = '<article><p>Previous reply</p></article>'.repeat(2000)
    window.panel = document.createElement('section')
    panel.innerHTML = '<div class="bt-leftcol"><div class="bt-leftcol-foot"></div></div>'
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.waitForFunction(() => window.scans > 0)
  const counts = await page.evaluate(async () => {
    scans = 0
    for (let i = 0; i < 24; i++) {
      const row = document.createElement('article')
      row.innerHTML = '<p>Reply <em>fragment</em></p>'
      chat.append(row, 'text')
      if (i) chat.firstChild.remove()
      await new Promise(requestAnimationFrame)
    }
    await waitFrames()
    const stream = scans
    scans = probes = 0
    for (let i = 0; i < 1000; i++) chat.append(chat.firstElementChild.cloneNode(true))
    await waitFrames()
    return { stream, restore: scans, restoreProbes: probes }
  })
  console.log('Document footer lookups', counts)
  assert.equal(counts.stream, 0)
  assert.ok(counts.restore <= 1)
  assert.equal(counts.restoreProbes, 0, 'a history restore should not walk each new row')
  const mounted = page.locator('.cm-bot-cost-mount:has(output) + .bt-leftcol-foot')
  const attached = { state: 'attached' }
  await page.evaluate(() => document.body.append(panel))
  await mounted.waitFor(attached)
  await page.evaluate(() => panel.querySelector('.bt-leftcol-foot').before(document.createElement('hr')))
  await mounted.waitFor(attached)
  await page.evaluate(() => panel.querySelector('.cm-bot-cost-mount').remove())
  await mounted.waitFor(attached)
  await page.evaluate(() => panel.querySelector('.bt-leftcol-foot').remove())
  await page.locator('aside output').waitFor(attached)
  await page.evaluate(() => {
    const col = panel.firstElementChild
    col.innerHTML = '<div class="cm-bot-cost-mount"></div><div class="bt-leftcol-foot"></div>'
    return waitFrames()
  })
  assert.equal(await page.locator('.cm-bot-cost-mount').count(), 1, 'another slot owns the footer')
  await page.evaluate(() => panel.querySelector('.cm-bot-cost-mount').remove())
  await mounted.waitFor(attached)
  await page.evaluate(() => panel.remove())
  await page.locator('aside output').waitFor(attached)
  await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    document.body.append(panel)
    await waitFrames()
  })
  assert.equal(await mounted.count(), 0)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await mounted.waitFor(attached)
  await page.evaluate(async () => {
    root.unmount()
    scans = 0
    panel.replaceWith(panel.cloneNode(true))
    await waitFrames()
  })
  assert.equal(await page.locator('.cm-bot-cost-mount').count(), 0)
  assert.equal(await page.evaluate(() => scans), 0)
  assert.deepEqual(errors, [])
} finally { await browser.close() }
