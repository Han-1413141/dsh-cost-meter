// #823: run the shipped entry, lazy UI and quota settings on an intercepted origin.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { managementKeyVarOf, queryGatewayQuota } from '../lib/gateway-quotas.js'
import { sanitizeConfig, zeroDay } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__qoder.cjs'))
const { chromium } = req('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync)
const output = resolve('.tmp-qoder-sidebar-browser')
mkdirSync(output, { recursive: true })

const source = { type: 'qoder', id: 'qoder', label: 'Qoder2API', enabled: true, display: 'both', baseURL: 'http://127.0.0.1:8790' }
const config = sanitizeConfig({ balance: { display: 'off' }, goQuota: { enabled: false }, peakEnabled: false,
  sidebarSimple: false, gatewayQuotas: { sources: [source] } })
const accounts = [
  { uid: 'cn1', nickname: 'North', realm: 'cn', credits: {
    size: 12000, remain: 3456, remain_effective: 3956, used: 8544,
    composition: [
      { kind: 'plan', size: 6000, remain: 3000, used: 3000 },
      { kind: 'pack', size: 500, remain: 56, used: 444 },
      { kind: 'sota', size: 5500, remain: 400, used: 5100 },
    ],
    shared: { size: 600, remain: 500, used: 100 },
  } },
  { uid: 'intl1', nickname: 'OverseasLongName'.repeat(4), realm: 'intl', credits: {
    size: 98765.43, remain: 54321.12, used: 44444.31,
    composition: [{ kind: 'plan', size: 98765.43, remain: 54321.12, used: 44444.31 }],
  } },
  { uid: 'cn2', nickname: 'Empty', realm: 'cn' },
  { uid: 'intl2', nickname: 'Organization', realm: 'intl', credits: { shared: { unlimited: true } } },
]
const snapshot = await queryGatewayQuota({ get: () => ({ resolve: async () => ({ value: 'test-qoder' }) }) },
  config.gatewayQuotas.sources[0], { fetchImpl: async url => {
    const path = new URL(url).pathname
    if (path === '/panel/login') return Response.json({ ok: true, token: Math.ceil(Date.now() / 1000 + 3600) + '.nonce00000001.' + 'a'.repeat(64) })
    assert.equal(path, '/accounts')
    return Response.json({ accounts })
  } })
stateSchema.shape.gatewayQuotas.parse([snapshot])
assert.equal(snapshot.accounts.length, accounts.length)
const day = zeroDay('2027-01-01')
const keyVar = managementKeyVarOf(config.gatewayQuotas.sources[0])
config.gatewayQuotas.sources[0].keyVar = keyVar
const state = { config, today: day, month: day, total: day, gatewayQuotas: [snapshot],
  customVarStatus: { [keyVar]: { configured: true, source: 'store' } } }

const code = `
  import React from ${JSON.stringify(req.resolve('react'))}
  import * as ReactDOM from ${JSON.stringify(req.resolve('react-dom'))}
  import { createRoot } from ${JSON.stringify(req.resolve('react-dom/client'))}
  const chunks = new Map(), entries = new Map(), disposers = []
  const require = name => name === 'react' ? React : name === 'react-dom' ? ReactDOM : { Tooltip: ({ children }) => children }
  require.async = async path => {
    await import(path)
    return chunks.get(path)
  }
  window.__ModuleLoader__ = { load: mod => chunks.set('./' + (mod.chunk ?? 'client.js'), mod.factory(require)) }
  await import('./client.js')
  const read = async () => ({ ok: true, value: structuredClone(window.fixture) })
  const services = {
    'remote.costMeter': { getLocalState: read, getState: read, getStateSince: read },
    slots: {
      entries: () => [], inject: (_, fn) => fn(),
      register(options, component) {
        const key = options.name + ':' + options.id
        entries.set(key, { options, component })
        return () => entries.delete(key)
      },
    },
  }
  const ctx = {
    fiber: { uid: 1 }, remote: { $mount: async () => () => {} }, on: () => () => {},
    get: name => services[name],
    inject: (names, fn) => { if (names.every(name => services[name])) fn(ctx) },
    effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') disposers.push(cleanup) },
  }
  await chunks.get('./client.js').apply(ctx)
  await new Promise(done => setTimeout(done, 0))
  const settings = entries.get('settings.section:cost-meter')
  const footer = entries.get('sidebar.footer.action:cost-meter')
  const injected = settings.options.inject(), store = injected.hooks.cost
  function useCost(pick) { return pick(React.useSyncExternalStore(store.subscribe, store.getSnapshot)) }
  const el = React.createElement, root = createRoot(document.getElementById('root'))
  root.render(el(React.Fragment, null,
    el('div', { id: 'sidebar' }, el(footer.component, { ...footer.options.inject(), useCost, wide: true })),
    el('div', { id: 'settings' }, el(settings.component, { ...injected, useCost }))))
  window.dispose = () => { root.unmount(); for (const fn of disposers.reverse()) fn() }
`
const app = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false,
  external: ['./client.js'], format: 'esm', platform: 'browser' })
const html = `<!doctype html><meta charset="utf-8"><style>
  :root { color-scheme:light;--dsw-font-family:system-ui;--dsw-radius-md:12px;--dsw-alias-bg-base:#fff;--dsw-alias-bg-layer-1:#f7f8fa;--dsw-alias-bg-layer-2:#eee;
    --dsw-alias-label-primary:#25262b;--dsw-alias-label-secondary:#62656b;--dsw-alias-label-tertiary:#737780;--dsw-alias-border-l1:#e5e7eb;--dsw-alias-state-business-primary:#4d6bfe }
  @media (prefers-color-scheme:dark) { :root { color-scheme:dark;--dsw-alias-bg-base:#131315;--dsw-alias-bg-layer-1:#202022;--dsw-alias-bg-layer-2:#29292b;
    --dsw-alias-label-primary:#eee;--dsw-alias-label-secondary:#bbb;--dsw-alias-label-tertiary:#aaa;--dsw-alias-border-l1:#38383c;--dsw-alias-state-business-primary:#889ef6 } }
  body{margin:20px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:14px/1.6 system-ui}
  #settings{max-width:820px}#sidebar{width:220px;background:var(--dsw-alias-bg-layer-1)}button,input{font:inherit}
</style><div id="root"></div><script type="module" src="/app.js"></script>`

const origin = 'http://qoder.invalid'
// Inspect text fragments, not just the card box. A clipped label or a wrapped last
// digit can otherwise pass even when the outer grid fits the sidebar.
function layout(node) {
  const bounds = node.getBoundingClientRect()
  const problems = []
  const cells = Array.from(node.querySelectorAll('.cm-qs > *, .cm-qt > *, .cm-qnote, .cm-gw-switcher'), item => {
    const rect = item.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(item)
    const lines = Array.from(range.getClientRects())
    if (item.textContent && (!lines.length || item.scrollWidth > item.clientWidth + 1 ||
        lines.some(line => line.left < bounds.left - 1 || line.right > bounds.right + 1 ||
          line.left < rect.left - 1 || line.right > rect.right + 1 || line.bottom > bounds.bottom + 1))) {
      problems.push('clipped: ' + item.textContent)
    }
    if (item.matches('.cm-qv,.cm-qsv,.cm-qc,.cm-qp') && lines.length !== 1) problems.push('wrapped: ' + item.textContent)
    return { text: item.textContent, left: rect.left, right: rect.right, top: rect.top, lines: lines.length }
  })
  for (const grid of node.querySelectorAll('.cm-qs,.cm-qt')) {
    const columns = grid.matches('.cm-qs') ? 2 : 4
    const boxes = Array.from(grid.children, child => child.getBoundingClientRect())
    for (const [i, box] of boxes.entries()) {
      const column = i % columns
      if (Math.abs(box.right - boxes[column].right) > 1 || (grid.children[i].textContent && Math.abs(box.top - boxes[i - column + 1].top) > 2) ||
          (column && box.left < boxes[i - 1].right - 1) || (i >= columns && box.top < boxes[i - columns].bottom - 1)) {
        problems.push('misaligned: ' + grid.children[i].textContent)
      }
    }
  }
  return { width: bounds.width, cells, problems }
}

const errors = [], external = [], measurements = []
const browser = await chromium.launch({ executablePath, headless: true })
try {
  for (const locale of ['zh', 'en']) {
    const page = await browser.newPage({ viewport: { width: 1152, height: 960 }, locale: 'en-US' })
    page.setDefaultTimeout(10000)
    page.on('pageerror', error => errors.push(String(error)))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin) {
        const path = url.pathname
        if (path === '/') return route.fulfill({ contentType: 'text/html', body: html })
        if (path === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: app.outputFiles[0].text })
        if (/^\/client(?:\.[a-z-]+)?\.js$/.test(path)) return route.fulfill({ contentType: 'text/javascript', body: readFileSync('lib' + path) })
      }
      external.push(url.origin)
      return route.abort()
    })
    await page.addInitScript(value => { window.fixture = value }, { ...state, config: { ...config, locale } })
    await page.goto(origin, { waitUntil: 'commit' })
    const sidebar = page.locator('#sidebar')
    const card = sidebar.locator('[data-cm-source="qoder"]')
    const next = card.locator('.cm-gw-switcher')
    await next.waitFor()
    const en = locale === 'en'
    const headings = en ? ['Total', 'Left', 'Used'] : ['原本', '剩余', '消耗']
    const labels = en ? ['Base', 'Pack', 'SOTA', 'Shared'] : ['基础额度', '资源包', 'SOTA', '共享池']
    const empty = en ? 'No credit data' : '暂无额度数据'
    const values = ['6,000', '3,000', '3,000', '500', '56', '444', '5,500', '400', '5,100', '600', '500', '100']
    const large = ['98,765.43', '54,321.12', '44,444.31']
    const compact = en ? ['98.8K', '54.3K', '44.4K'] : ['9.88万', '5.43万', '4.44万']
    const totals = [en ? '110.8K' : '11.08万', '57,777.12']
    assert.equal(await next.getAttribute('role'), 'button')
    assert.equal(await next.evaluate(node => node.tabIndex), 0)
    await page.getByRole('tab', { name: locale === 'en' ? 'Quotas' : '额度', exact: true }).click()
    const settings = page.locator('#settings .cm-quota-card').filter({ hasText: 'Qoder2API' })
    await settings.getByRole('button', { name: 'Qoder2API', exact: true }).click()
    await settings.locator('.cm-qt').first().waitFor()
    const settingsText = await settings.innerText()
    for (const text of ['North · China', accounts[1].nickname + ' · Global', empty]) assert.ok(settingsText.includes(text), text)
    assert.deepEqual(await settings.locator('.cm-qsv').allTextContents(), ['12,000', '3,456', ...large.slice(0, 2)])
    assert.deepEqual(await settings.locator('.cm-qv').allTextContents(), [...values, ...large, '∞', '∞', '—'])
    assert.deepEqual(await settings.locator('.cm-qp').allTextContents(), [...labels, labels[0], labels[3]])
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme })
      await settings.screenshot({ path: join(output, locale + '-' + theme + '-settings.png') })
      measurements.push({ locale, theme, view: 'settings', ...await settings.evaluate(layout) })
      for (const width of [220, 280, 320]) {
        await sidebar.evaluate((node, width) => { node.style.width = width + 'px' }, width)
        for (const [index, key] of ['Enter', 'Space', 'Enter', 'Space', 'Enter'].entries()) {
          const name = [locale, theme, width, index].join('-')
          assert.equal(await next.innerText(), (index + 1) + '/5 ⇄', name)
          const text = await card.innerText()
          if (index === 0) {
            assert.deepEqual(await card.locator('.cm-qsv').allTextContents(), totals)
            assert.ok(text.includes(en ? 'Shared pools excluded' : '共享池另列'))
            assert.ok(text.includes('2/4'))
            assert.equal(await card.locator('.cm-qt').count(), 0)
          } else {
            assert.ok(text.includes(accounts[index - 1].nickname + ' · ' + (index % 2 ? 'China' : 'Global')), name)
            assert.equal(await card.locator('.cm-qs').count(), 0)
            if (index === 3) {
              assert.ok(text.includes(empty))
              assert.equal(await card.locator('.cm-qt').count(), 0)
            } else {
              assert.deepEqual(await card.locator('.cm-qc').allTextContents(), headings)
              assert.deepEqual(await card.locator('.cm-qp').allTextContents(), index === 1 ? labels : [index === 2 ? labels[0] : labels[3]])
              assert.deepEqual(await card.locator('.cm-qv').allTextContents(), index === 1 ? values : index === 2 ? compact : ['∞', '∞', '—'])
              if (index === 2) assert.deepEqual(await card.locator('.cm-qv').evaluateAll(nodes => nodes.map(n => n.title)), ['98765.43', '54321.12', '44444.31'])
            }
          }
          await sidebar.screenshot({ path: join(output, name + '.png') })
          const result = await sidebar.evaluate(layout)
          assert.equal(result.width, width)
          measurements.push({ locale, theme, view: name, ...result })
          await next.press(key)
        }
        assert.deepEqual(await card.locator('.cm-qsv').allTextContents(), totals)
      }
    }
    await page.evaluate(() => window.dispose())
    await page.close()
  }
  writeFileSync(join(output, 'layout.json'), JSON.stringify(measurements, null, 2))
  assert.deepEqual(measurements.filter(row => row.problems.length).map(({ view, problems }) => [view, problems]), [])
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log('[ok] Qoder: ' + measurements.length + ' views via client.js, bilingual settings and sidebar, keyboard, no external requests')
} finally {
  await browser.close()
}
