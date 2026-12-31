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
import { createDeepSeekProjects } from '../lib/deepseek-projects.js'

// Recreate the host on every call. A fixture with hand-picked ids would miss
// collisions when the service restarts and the platform reorders the list.
async function hostRows(userId, names) {
  const getPlatformSession = async () => ({ origin: 'https://platform.deepseek.com', token: 'fixture-token', userId })
  const account = { getPlatformSession }
  const host = createDeepSeekProjects({ get: () => account })
  const original = globalThis.fetch
  try {
    globalThis.fetch = async url => {
      const { pathname, searchParams } = new URL(url)
      const period = { start: +searchParams.get('start'), end: +searchParams.get('end'), bucket: 86400 }
      const biz_data = pathname.endsWith('/list')
        ? { projects: names.map(name => ({ name, project_id: 'private-' + name })) }
        : { ...period, data: [], series: [] }
      return Response.json({ code: 0, data: { biz_code: 0, biz_data } })
    }
    const result = await host.read()
    assert.equal(result.status, 'ready')
    return result.rows
  } finally {
    globalThis.fetch = original
    host.invalidate()
  }
}
const rows = await hostRows('account-a', ['Alpha', 'Beta'])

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
window.scopeRows = ${JSON.stringify(rows)}
window.__projectCalls = 0
window.scopeApi = {
  deepseekProjects: async () => {
    window.__projectCalls++
    if (window.holdRead) return new Promise(resolve => { window.completeRead = resolve })
    const now = Date.now()
    return { status: 'ready', validUntil: window.expired ? 0 : now + 60000, fetchedAt: now, rows: window.scopeRows, currencies: ['CNY'] }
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
  await page.waitForFunction(() => document.querySelector('.cm-scope-trigger')?.title
    .includes(window.expired ? '项目用量暂不可用' : 'DeepSeek ·'))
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

async function checkResume(page) {
  const before = await page.evaluate(() => {
    window.holdRead = true
    window.visibility = state => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
      document.dispatchEvent(new Event('visibilitychange'))
    }
    return window.__projectCalls
  })
  await page.locator('.cm-scope-trigger').click()
  await page.evaluate(() => window.visibility('hidden'))
  await page.locator('.cm-scope-list').waitFor({ state: 'detached' })
  assert.equal(await page.evaluate(() => window.__projectCalls), before, 'no hidden reads')
  await page.evaluate(() => window.visibility('visible'))
  assert.equal(await title(page), 'Beta', 'do not switch to local totals while resuming')
  const trigger = page.locator('.cm-scope-trigger')
  assert.ok(await trigger.isDisabled())
  await trigger.evaluate(button => button.click())
  assert.equal(await page.locator('.cm-scope-list').count(), 0, 'do not expose cached options while revalidating')
  await page.evaluate(() => {
    for (let n = 0; n < 3; n++) {
      window.visibility('hidden')
      window.visibility('visible')
    }
  })
  assert.equal(await page.evaluate(() => window.__projectCalls), before + 1, 'no parallel reads')
  await page.evaluate(() => window.completeRead({ status: 'local' }))
  await page.waitForFunction(n => window.__projectCalls === n + 2, before)
  assert.equal(await title(page), 'Beta', 'ignore interrupted responses and coalesce pending refreshes')
  await page.evaluate(() => window.completeRead({ status: 'unavailable' }))
  await page.waitForFunction(() => document.querySelector('.cm-scope-trigger').title.includes('项目用量暂不可用'))
  assert.equal(await title(page), '本机 DSH', 'a confirmed failure still falls back to local')
  await page.evaluate(() => {
    window.holdRead = false
    window.visibility('hidden')
    window.visibility('visible')
    delete document.visibilityState
  })
  await page.locator('.cm-scope-trigger').filter({ hasText: 'Beta' }).waitFor()
  assert.ok(await trigger.isEnabled())

  await page.evaluate(() => {
    window.holdRead = true
    window.visibility('hidden')
    window.visibility('visible')
  })
  await page.waitForFunction(() => document.querySelector('.cm-scope-trigger').ariaDisabled === 'true')
  await page.evaluate(data => {
    window.holdRead = false
    window.completeRead({ status: 'ready', rows: data, currencies: ['CNY'], validUntil: Date.now() + 60000, fetchedAt: Date.now() })
    delete document.visibilityState
  }, await hostRows('account-b', ['Alpha', 'Beta']))
  await trigger.filter({ hasText: '全部项目' }).waitFor()
  assert.ok(await trigger.isEnabled(), 're-enable the menu only after checking the new account')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), rows[2].id)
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
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), rows[2].id)
  await checkResume(page)
  console.log('[ok] Minimize and restore preserve the current project while revalidating with one active request')
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), 'Beta', 'a chosen project must be restored by id')
  await page.reload()
  await page.evaluate(data => { window.scopeRows = data }, await hostRows('account-a', ['Beta', 'Alpha']))
  await mount(page)
  assert.equal(await title(page), 'Beta', 'a restarted host can list the same projects in a different order')
  console.log('[ok] A chosen project survives remount, reload and host restart with a reordered list')

  await unmount(page)
  await page.evaluate(data => { window.scopeRows = data }, await hostRows('account-b', ['Alpha', 'Beta']))
  await mount(page)
  assert.equal(await title(page), '全部项目', 'another account cannot inherit an identically named project')
  await unmount(page)
  await page.evaluate(data => { window.scopeRows = data; window.expired = true }, rows)
  await mount(page)
  assert.equal(await title(page), '本机 DSH', 'expired results must not display saved account data')
  await unmount(page)
  await page.evaluate(() => { window.expired = false })
  await mount(page)
  assert.equal(await title(page), 'Beta', 'a temporary failure does not overwrite the saved choice')
  console.log('[ok] Account changes and expired data do not restore another account’s project')

  await pick(page, '全部项目')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), '')
  await unmount(page)
  await mount(page)
  assert.equal(await title(page), '全部项目', 'explicitly choosing all projects must stick too')
  console.log('[ok] Explicitly returning to all projects is remembered')

  // A saved id the platform no longer offers must not override the live list.
  await pick(page, 'Beta')
  await unmount(page)
  await page.evaluate(data => { window.scopeRows = data }, await hostRows('account-a', ['Alpha']))
  await mount(page)
  assert.equal(await title(page), '全部项目', 'withdrawn project falls back to all projects')
  await unmount(page)
  console.log('[ok] Unknown or withdrawn saved project falls back to all projects')
  await page.evaluate(key => {
    localStorage.setItem(key, 'p1')
    window.scopeRows[1].id = 'p1'
  }, KEY)
  await mount(page)
  assert.equal(await title(page), '全部项目', 'never restore a temporary ordinal from a previous host')
  await pick(page, 'Alpha')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), '', 'old host ordinals must not persist')
  await unmount(page)
  await page.evaluate(data => {
    window.scopeRows = data
    window.scopeRows[2].name = 'Alpha'
  }, rows)
  await mount(page)
  await pick(page, '#2 Alpha')
  assert.equal(await page.evaluate(key => localStorage.getItem(key), KEY), rows[2].id)
  console.log('[ok] Legacy ids stay transient and duplicate names use local ordinals')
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
