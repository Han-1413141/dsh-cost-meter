import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig } from '../lib/store.js'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES, '__history.cjs'))
const { chromium } = req('playwright-core')
const config = sanitizeConfig({ locale: 'en', includeSubagentCost: true, currency: 'USD', symbol: '$', exchangeRate: 1, codingPlans: { opendesign: { enabled: true, display: 'sidebar' } } })
const bundle = await build({
  stdin: { resolveDir: process.cwd(), contents: `
import React from ${JSON.stringify(req.resolve('react'))}
import { createPortal } from ${JSON.stringify(req.resolve('react-dom'))}
import { createRoot } from ${JSON.stringify(req.resolve('react-dom/client'))}
const entries = new Map()
const hooks = { get: name => name === 'react' ? React : name === 'react-dom' ? { createPortal } : {} }
let uiFactory
hooks.get.async = async name => {
  if (name !== './client.ui.js') throw Error('unexpected chunk ' + name)
  window.uiLoads = (window.uiLoads ?? 0) + 1
  return uiFactory(hooks.get)
}
window.__ModuleLoader__ = { load: mod => { if (mod.chunk === 'client.ui.js') uiFactory = mod.factory; else window.plugin = mod.factory(hooks.get) } }
${readFileSync('lib/client.ui.js', 'utf8')}
${readFileSync('lib/client.js', 'utf8')}
const state = { config: ${JSON.stringify(config)}, codingPlans: { opendesign: { status: 'loading' }, minimax: { status: 'loading' } } }
window.reads = []
let phase = 'loading'
const sessionListeners = new Set()
const session = { getSnapshot: () => ({ openState: phase }), subscribe: fn => {
  sessionListeners.add(fn); return () => sessionListeners.delete(fn)
} }
const sessions = { list: { getSnapshot: () => ({ phase: 'ready', byId: { history: { id: 'history', retainedBy: { mainView: 1 } } } }), subscribe: () => () => {} },
  binding: () => ({ session }) }
let quotaReads = 0
const remote = {
  getLocalState: () => new Promise(resolve => { window.finishLocal = () => resolve({ ok: true, value: state }) }),
  getState: () => { window.waitingForMinimax = true; return new Promise(() => {}) },
  getOpenDesignState: () => new Promise(resolve => {
    if (quotaReads++ === 0) {
      window.finishPlan = () => resolve({ ok: true, value: { ...state, codingPlans: { ...state.codingPlans,
        opendesign: { status: 'error', retryAt: Date.now() + 100 } } } })
    } else {
      resolve({ ok: true, value: { ...state, codingPlans: { ...state.codingPlans,
        opendesign: { status: 'ok', windows: { weekly: { percent: 20 } } } } } })
    }
  }),
  getTurnCost: async (id, start) => {
    window.reads.push(start)
    return { ok: true, value: { found: true, cost: 1, apiCost: 1, rows: [], calls: [],
      extras: { agents: { cost: 2, apiCost: 2, count: 1, calls: 1, rows: [] } } } }
  },
}
const slots = { inject: (_, fn) => fn(), register: (option, component) => {
  entries.set(option.id, { option, component })
  return () => entries.delete(option.id)
} }
let sessionService
const ctx = {
  remote: { $mount: async () => () => {} }, get: n => n === 'slots' ? slots : n === 'sessions' ? sessionService : n === 'remote.costMeter' ? remote : undefined,
  effect: fn => fn(), inject(names, attach) {
    if (names.includes('sessions')) window.attachSessions = () => { sessionService = sessions; attach(ctx) }
    return {}
  }, on: () => () => {},
}
await plugin.apply(ctx)
const props = () => entries.get('cost-meter-statistics')?.option.inject()
window.hasTurnSlot = () => entries.has('cost-meter-turn')
window.planPercent = () => props()?.hooks.cost.getSnapshot().state?.codingPlans?.opendesign?.windows?.weekly?.percent
function useCost(pick) {
  const { cost } = props().hooks
  return pick(React.useSyncExternalStore(cost.subscribe, cost.getSnapshot))
}
const root = createRoot(document.getElementById('history'))
window.placement = (placement, hide = false) => {
  const store = props().hooks.cost, snap = store.getSnapshot()
  store.set({ ...snap, state: { ...snap.state, config: { ...snap.state.config, turnCostPlacement: placement, hideTurnCost: hide } } })
  window.show(phase)
}
window.show = next => {
  phase = next
  for (const listener of sessionListeners) listener()
  const component = entries.get('cost-meter-turn')?.component
  const action = entries.get('cost-meter-turn-action')?.component
  root.render(React.createElement(React.Fragment, null, Array.from({ length: 120 }, (_, i) =>
    React.createElement('article', { key: i, 'data-turn-tail': i, style: { height: 200 } }, component && React.createElement(component, {
      ...props(), sessionId: 'history', useCost, useSession: pick => pick({ openState: phase }),
      turn: { start: { seq: i * 2 }, end: { seq: i * 2 + 1 } },
    }), i > 0 && React.createElement('nav', { 'data-clock': 'end', style: { display: 'flex', gap: 8 } },
      React.createElement('span', { 'data-slot-item': '', style: { display: 'contents' } },
        action && React.createElement(action, { messageId: 'reply-' + i })),
      React.createElement('span', { 'data-branch': '' }, 'Branch'),
      React.createElement('span', null, '14:32'))))))
}
show('cold')
` }, bundle: true, write: false, platform: 'browser', format: 'esm',
})
const browser = await chromium.launch({ executablePath: process.env.CM_TEST_BROWSER, headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 550 } })
  await page.setContent(`<style>
    nav[data-clock] button { background: gray; color: white; border: 1px solid gray }
    nav { --dsw-alias-label-secondary: rgb(58, 70, 84) }
  </style><main id="history"></main>`)
  await page.addScriptTag({ type: 'module', content: bundle.outputFiles[0].text })
  await page.waitForFunction(() => document.querySelectorAll('article').length === 120)
  const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  await settle()
  assert.deepEqual(await page.evaluate(() => [window.reads.length, !!window.finishLocal, window.hasTurnSlot()]), [0, false, false])
  await page.evaluate(() => window.attachSessions())
  await page.evaluate(() => window.show('loading'))
  await settle()
  assert.equal(await page.evaluate(() => !!window.finishLocal), false)
  assert.equal(await page.evaluate(() => window.uiLoads ?? 0), 0, 'the billing UI has not loaded during history restoration')
  await page.evaluate(() => window.show('open'))
  await page.waitForFunction(() => !!window.finishLocal)
  await page.evaluate(() => window.show('cold'))
  await page.evaluate(() => window.finishLocal())
  await page.waitForFunction(() => !!window.finishPlan)
  await page.evaluate(() => window.finishPlan())
  await page.waitForFunction(() => window.waitingForMinimax && window.planPercent() === 20)
  await settle()
  for (const phase of ['cold', 'loading', 'error']) {
    await page.evaluate(phase => window.show(phase), phase)
    await settle()
    assert.equal(await page.locator('summary').count(), 0, phase + ' session has no turn fee readers')
    assert.equal(await page.evaluate(() => window.reads.length), 0)
  }
  await page.evaluate(() => window.show('open'))
  await page.waitForFunction(() => document.querySelector('summary')?.textContent.includes('≈'))
  assert.match(await page.locator('summary').first().getAttribute('title'), /before installation.*verified from logs/)
  const first = await page.evaluate(() => window.reads.slice())
  assert.deepEqual(first.sort((a, b) => a - b), [0, 2, 4], 'only the three visible rows load')
  await page.locator('article').last().scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.reads.includes(238))
  const after = await page.evaluate(() => window.reads)
  assert.equal(new Set(after).size, after.length, 'each visible turn is read only once')
  assert.ok(after.length <= 6)
  await page.evaluate(() => window.placement('actions'))
  const footer = page.locator('article').last(), compact = footer.locator('nav button')
  await compact.waitFor()
  await compact.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('article:last-child nav button')?.textContent.includes('≈'))
  assert.equal(await footer.locator('summary').count(), 0, 'one cost entry in the native action bar')
  assert.equal(await compact.getAttribute('aria-label'), 'Turn cost ≈ $3')
  assert.equal((await compact.innerText()).trim(), '≈ $3')
  assert.match(await compact.getAttribute('title'), /before installation.*verified from logs/)
  assert.equal(await page.locator('article').first().locator('summary').count(), 1, 'turn without native actions falls back inline')
  assert.equal(await footer.locator('svg').count(), 1)
  const branch = await footer.locator('[data-branch]').boundingBox()
  assert.ok((await compact.boundingBox()).x >= branch.x + branch.width, 'cost follows the native branch outside the slot')
  const appearance = () => compact.evaluate(button => {
    const style = getComputedStyle(button)
    return [style.backgroundColor, style.color, style.borderTopWidth, style.fontSize]
  })
  assert.deepEqual(await appearance(), ['rgba(0, 0, 0, 0)', 'rgb(58, 70, 84)', '0px', '12px'])
  await footer.locator('nav').evaluate(row => {
    row.style.setProperty('--dsw-alias-label-secondary', 'rgb(188, 194, 207)')
    row.style.setProperty('--dsh-content-font-size-secondary', '16px')
  })
  assert.deepEqual(await appearance(), ['rgba(0, 0, 0, 0)', 'rgb(188, 194, 207)', '0px', '15px'])
  const cdp = await page.context().newCDPSession(page)
  for (let cycle = 0; cycle < 3; cycle++) {
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  }
  await page.evaluate(() => new Promise(done => setTimeout(done, 20)))
  await compact.click()
  assert.equal(await compact.getAttribute('aria-expanded'), 'true')
  assert.match(await footer.innerText(), /Individual calls/)
  await compact.press('Enter')
  assert.equal(await compact.getAttribute('aria-expanded'), 'false')
  await page.evaluate(() => window.placement('actions', true))
  assert.equal(await page.locator('article summary, article nav button').count(), 0)
  console.log('[ok] History restoration precedes quota and fee reads. OpenDesign recovers while another provider is pending. Only visible turns load.')
} finally {
  await browser.close()
}
