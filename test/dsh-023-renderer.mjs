import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'

const host = createRequire(resolve(process.env.DSH_TEST_NODE_MODULES, 'fixture.cjs'))
const ui = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? process.env.DSH_TEST_NODE_MODULES, 'fixture.cjs'))
const { chromium } = ui('playwright-core')
const base = name => dirname(host.resolve('@deepseek-ai/' + name + '/package.json'))
const renderer = await build({ entryPoints: [join(base('dsh-client-ui-renderer'), 'src/client/styles/document-styles.ts')],
  bundle: true, platform: 'browser', format: 'iife', globalName: 'renderer', write: false })
const scripts = new Map([
  ['/realm.js', readFileSync(join(base('dsh-client-script-realm'), 'lib/client.js'), 'utf8')],
  ['/iframe.js', readFileSync(join(base('dsh-client-script-realm-iframe'), 'lib/client.js'), 'utf8')],
  ['/client.js', readFileSync('lib/client.js', 'utf8')],
  ['/client.ui.js', readFileSync('lib/client.ui.js', 'utf8')],
  ['/session-list.js', readFileSync('lib/client.session-list.js', 'utf8')],
  ['/order.js', readFileSync('lib/client.sidebar-order.js', 'utf8')],
])
const fixture = ['other', 'dsh-cost-meter'].map(owner =>
  '<div data-plugin="' + owner + '"><div class="cm-footer-stack">card</div><span class="cm-session-list-price">$1</span></div>').join('') +
  '<section class="cm-sidebar-selection" data-cm-order=\'["today","balance"]\'><button data-cm-order-key="today">Today</button>' +
  '<button data-cm-order-key="balance">Balance</button></section>'
const browser = await chromium.launch({ executablePath: process.env.CM_TEST_BROWSER, headless: true })
try {
  for (const script of [false, true]) for (const style of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1350, height: 850 } })
    await page.route('http://renderer.test/**', route => {
      const source = scripts.get(new URL(route.request().url()).pathname)
      return route.fulfill({ contentType: source ? 'application/javascript; charset=utf-8' : 'text/html; charset=utf-8', body: source ?? fixture })
    })
    await page.goto('http://renderer.test/')
    await page.addScriptTag({ content: renderer.outputFiles[0].text })
    await page.evaluate(() => {
      window.registrations = new Map()
      window.__ModuleLoader__ = { load: record => window.registrations.set(record.chunk ?? record.id, record) }
    })
    for (const url of ['/realm.js', '/iframe.js']) await page.addScriptTag({ url })
    if (script) {
      await page.evaluate(async () => {
        const api = registrations.get('@deepseek-ai/dsh-client-script-realm').factory(() => ({ Service: class {} }))
        const iframe = registrations.get('@deepseek-ai/dsh-client-script-realm-iframe').factory(() => api)
        let provider
        iframe.apply({ scriptRealms: { register: (_, value) => { provider = value } } })
        window.realm = await provider.create({ id: 'dsh-cost-meter', signal: new AbortController().signal })
        await realm.expose({ __ModuleLoader__: window.__ModuleLoader__ })
        for (const url of ['/client.js', '/client.ui.js', '/session-list.js', '/order.js']) await realm.execute({ url })
      })
    } else {
      for (const url of ['/client.js', '/client.ui.js', '/session-list.js', '/order.js']) await page.addScriptTag({ url })
    }
    const result = await page.evaluate(async ({ script, style }) => {
      const records = [], listeners = new Set()
      const styles = new renderer.DocumentStyles(document.head, {
        activeRecords: () => records, resolveAsset: ref => ref,
        subscribeModules: fn => { listeners.add(fn); return () => listeners.delete(fn) },
      })
      styles.mount()
      let orderModule
      for (const key of ['dsh-cost-meter', 'client.ui.js', 'client.session-list.js', 'client.sidebar-order.js']) {
        const registration = registrations.get(key)
        if (!registration) throw Error('Missing ' + key + ' in ' + [...registrations.keys()].join(', '))
        const module = registration.factory(() => ({}))
        if (key === 'client.sidebar-order.js') orderModule = module
        records.push({ ...registration, id: key, ownerId: 'dsh-cost-meter', edges: new Set(), isolation: { script, style } })
        for (const notify of listeners) notify()
      }
      const selector = 'style[data-plugin="dsh-cost-meter"]'
      const cards = [...document.querySelectorAll('.cm-footer-stack')]
      const display = cards.map(node => getComputedStyle(node).display)
      cards[1].classList.add('same-line')
      cards[1].innerHTML = '<span data-cm-display="today">Today</span><span data-cm-display="balance">Balance</span>'
      const store = { getSnapshot: () => ({ state: { config: { sidebarTodayBalanceInline: true } } }), subscribe: () => () => {} }
      let dispose, reordered
      const binding = orderModule.mount({ effect: fn => { dispose = fn() } }, store, null, { useRenderedDocuments: true })
      binding.observeDocument(cards[1].ownerDocument)
      const preview = document.querySelector('.cm-sidebar-selection')
      preview.addEventListener('cost-meter:sidebar-reorder', event => { reordered = event.detail })
      preview.firstElementChild.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
      await new Promise(done => requestAnimationFrame(done))
      const inline = cards[1].classList.contains('cm-inline-ready')
      dispose()
      return {
        installed: document.querySelectorAll(selector).length,
        ownedSheets: document.querySelectorAll(selector + '[data-path]').length,
        iframeSheets: window.realm?.document.querySelectorAll(selector).length ?? 0,
        display, reordered, inline,
        fontSize: getComputedStyle(document.querySelector('[data-plugin="dsh-cost-meter"] .cm-session-list-price')).fontSize,
      }
    }, { script, style })
    assert.deepEqual(result, { installed: 3, ownedSheets: 3, iframeSheets: 0, display: [style ? 'block' : 'flex', 'flex'],
      reordered: ['balance', 'today'], inline: true, fontSize: '11px' })
    await page.close()
  }
  console.log('[ok] alpha.3 renderer applies main and lazy CSS in all four isolation modes')
} finally { await browser.close() }
