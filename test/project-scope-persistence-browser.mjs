// Offline regression for the overview project scope. DSH_TEST_UI_MODULES points
// at a node_modules with React and ReactDOM; CHROMIUM_PATH can select a local
// browser. The real built pricing chunk is mounted under a parent that unmounts
// like the Settings page, so the scope has to survive remounts and reloads.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'

const ui = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', 'fixture.cjs'))
const executablePath = process.env.CHROMIUM_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync)
const code = `
import React from ${JSON.stringify(ui.resolve('react'))}
import { createRoot } from ${JSON.stringify(ui.resolve('react-dom/client'))}
let pricing
window.__ModuleLoader__ = { load({ factory }) { pricing = factory(() => React) } }
${readFileSync(new URL('../lib/client.pricing.js', import.meta.url), 'utf8')}
const View = await pricing.mount({ get: () => ({ $mount: async () => () => {} }), effect() {} })
// Mirrors the host payload: rows[0] is the aggregate row with an empty id.
window.scopeRows = [{ id: '', name: '' }, { id: 'p-a', name: 'Alpha' }, { id: 'p-b', name: 'Beta' }]
window.__projectCalls = 0
window.scopeApi = {
  deepseekProjects: async () => {
    window.__projectCalls++
    const now = Date.now()
    return { status: 'ready', validUntil: now + 60000, fetchedAt: now, rows: window.scopeRows, currencies: ['CNY'] }
  },
  updateConfig: async () => {},
}
function Parent() {
  const [project, setProject] = React.useState(null)
  return React.createElement(View, { mode: 'project-scope', state: { config: {} }, api: window.scopeApi, project, setProject, resolveLocale: () => 'zh' })
}
let root
window.mountScope = () => { root = createRoot(document.querySelector('main')); root.render(React.createElement(Parent)) }
window.unmountScope = () => { root?.unmount(); root = undefined }
`
const script = (await build({ stdin: { contents: code, resolveDir: import.meta.dirname }, bundle: true, format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text
const html = '<!doctype html><meta charset="utf-8"><main class="cm-overview-grid"></main><script type="module" src="/app.js"></script>'
const KEY = 'dsh-cost-meter:overview-project-scope'
const errors = []
const browser = await chromium.launch({ executablePath, headless: true })

async function open(options = {}) {
  const context = await browser.newContext({ offline: true })
  if (options.blockStorage) await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('unavailable') } })
  })
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url === 'https://fixture.invalid/') return route.fulfill({ contentType: 'text/html', body: html })
    if (url === 'https://fixture.invalid/app.js') return route.fulfill({ contentType: 'text/javascript', body: script })
    errors.push('Unexpected request ' + url)
    return route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('https://fixture.invalid/')
  return { context, page }
}

const title = page => page.locator('.cm-scope-trigger').innerText().then(text => text.trim())

// Mount, wait for the first deepseekProjects() result to commit, then read the
// trigger title. Without this wait the initial "本机 DSH" placeholder would
// make a missing restore look successful.
async function mount(page) {
  const before = await page.evaluate(() => window.__projectCalls ?? 0)
  await page.evaluate(() => window.mountScope())
  await page.waitForFunction(n => window.__projectCalls > n, before)
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.waitForTimeout(50)
}
async function unmount(page) {
  await page.evaluate(() => window.unmountScope())
  await page.locator('.cm-scope-trigger').waitFor({ state: 'detached' })
}
async function pick(page, name) {
  await page.locator('.cm-scope-trigger').click()
  await page.locator('.cm-scope-option').filter({ hasText: name }).click()
  assert.equal(await title(page), name)
}

try {
  const { context, page } = await open()
  await mount(page)
  assert.equal(await title(page), '全部项目')
  assert.equal(await page.evaluate(() => localStorage.getItem('dsh-cost-meter:overview-project-scope')), null)
  console.log('[ok] First visit still defaults to all projects without writing storage')

  await pick(page, '本机 DSH')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), 'local')
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), '本机 DSH', '本机 DSH must survive leaving and re-entering Settings')
  console.log('[ok] Local DSH survives unmount/remount (the reported bug)')

  await page.reload()
  await mount(page)
  assert.equal(await title(page), '本机 DSH')
  console.log('[ok] Local DSH survives a page reload')

  await pick(page, 'Beta')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), 'p-b')
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), 'Beta', 'a chosen project must be restored by id')
  await page.reload()
  await mount(page)
  assert.equal(await title(page), 'Beta')
  console.log('[ok] A chosen project survives remount and reload')

  await pick(page, '全部项目')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), '')
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), '全部项目', 'explicitly choosing all projects must stick too')
  console.log('[ok] Explicitly returning to all projects is remembered')

  // A saved id the platform no longer offers must not override the live list.
  await page.evaluate(key => localStorage.setItem(key, 'p-gone'), KEY)
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), '全部项目', 'withdrawn project falls back to all projects')
  await unmount(page)
  console.log('[ok] Unknown or withdrawn saved project falls back to all projects')
  await context.close()

  const blocked = await open({ blockStorage: true })
  await mount(blocked.page)
  await pick(blocked.page, '本机 DSH')
  await unmount(blocked.page)
  await mount(blocked.page)
  assert.equal(await title(blocked.page), '全部项目', 'without storage the old behaviour stays intact')
  console.log('[ok] Blocked browser storage still renders and changes scope without errors')
  await blocked.context.close()

  assert.deepEqual(errors, [])
  console.log('[ok] No page errors and no external requests')
} finally {
  await browser.close()
}
