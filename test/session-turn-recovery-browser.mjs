// Reuse the same mounted slot across conversations, with offline RPC fixtures.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'
import { sanitizeConfig } from '../lib/store.js'
import { aggregateSessionCost } from '../lib/session-tree.js'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__turn.cjs'))
const { chromium } = req('playwright-core')
const source = readdirSync('src/client').filter(n => n.endsWith('.js')).sort()
  .map(name => readFileSync('src/client/' + name, 'utf8')).join('\n')
  .replace('exports.apply = apply', 'exports.ui = { DockLine, TurnCost, css, mergeSessionUsage, modelCostDetail }; exports.apply = apply')
const config = sanitizeConfig({ locale: 'en', currency: 'CNY', symbol: '¥', exchangeRate: 7, includeSubagentCost: true })
const row = (id, cost, fx) => {
  const data = { cost, apiCost: cost, input: 100, calls: 1, ...fx }
  return { id, ...data, byProviderModel: { 'demo:chat': data } }
}
const days = { today: { sessions: [row('A', 2), row('child', 1, { costCny: 7, apiCostCny: 7, costEur: .9, apiCostEur: .9 })] } }
const ledger = aggregateSessionCost(days, 'A', [{ id: 'child', origin: 'subagent', parentSession: 'A' }], true)
const code = `
import React from ${literal(req.resolve('react'))}
import { createRoot } from ${literal(req.resolve('react-dom/client'))}
window.__ModuleLoader__ = { load: mod => window.ui = mod.factory(name => name === 'react' ? React : { Tooltip: ({ children }) => children }).ui }
${source}
const state = { config: ${literal(config)}, meta: { now: 1 } }, ledger = ${literal(ledger)}
window.merged = (a, b) => ui.mergeSessionUsage(null, { own: a, subagents: b, subagentCount: 1 }, true, state.config)
window.model = ui.modelCostDetail(merged(ledger.own, ledger.subagents), state.config)
const root = createRoot(document.querySelector('main')), h = React.createElement
window.turns = []; window.docks = []
let hidden = false
Object.defineProperty(document, 'hidden', { get: () => hidden })
window.setHidden = value => { hidden = value; document.dispatchEvent(new Event('visibilitychange')) }
const group = cost => ({ cost, apiCost: cost, count: 1, calls: 1, rows: [] })
const result = cost => ({ found: true, rows: [], calls: [], cost, apiCost: cost, extras: { agents: group(1), background: group(20) } })
const api = {
  loadSettingsOverview: async () => () => null,
  getSessionCost: async id => { docks.push(id); if (window.failRead) throw Error('Offline'); return ledger },
  getTurnCost: async (id, start, end, detail = false) => {
    turns.push([id, start, detail])
    if (id === 'B' && !window.online) throw Error('Offline')
    if (id === 'C' && !window.late) return new Promise(resolve => { window.late = () => resolve(result(99)) })
    return result(detail ? 4 : 1)
  }
}
const schedule = window.setTimeout
window.setTimeout = (fn, ms, ...args) => ms === 15000 ? (window.expire = fn, 0) : schedule(fn, ms, ...args)
window.show = (sessionId, start = 1, entryPosition = 'dock') => {
  state.meta.now++
  state.config = { ...state.config, hideSessionCostDock: sessionId !== 'A', backgroundTaskRules: [] }
  const props = { api, sessionId, entryPosition, useCost: () => ({ state }), turn: { start: { seq: start }, end: { seq: start + 2 } } }
  root.render(h(React.Fragment, null, h('style', null, ui.css), h(ui.DockLine, props), h(ui.TurnCost, props)))
}
show('A')
`
const bundle = await build({ stdin: { contents: code, resolveDir: process.cwd() }, write: false, bundle: true, platform: 'browser' })
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 800, height: 500 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent('<!doctype html><main></main>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const turn = page.locator('summary').first()
  await page.getByText(/This session ¥21.00/).waitFor()
  await page.evaluate(() => {
    setHidden(true); setHidden(false)
    show('A') // The main store returned a fresh snapshot for this resume.
  })
  await page.waitForFunction(() => docks.length >= 2)
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(() => docks), ['A', 'A'], 'the main snapshot cancels the resume fallback')
  await page.evaluate(() => { window.failRead = true; setHidden(true); setHidden(false) })
  await page.waitForFunction(() => docks.length >= 3)
  assert.match(await page.locator('.cm-dp').innerText(), /This session ¥21.00/, 'fallback failure retains the amount')
  await page.evaluate(() => {
    window.failRead = false
    setHidden(true); setHidden(false); setHidden(true)
  })
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => docks.length), 3, 're-hiding cancels a pending fallback')
  await page.evaluate(() => { setHidden(false); show('A') })
  await page.waitForFunction(() => docks.length >= 4)
  assert.equal(await page.evaluate(() => window.model), 'demo:chat ¥21')
  assert.deepEqual(await page.evaluate(() => {
    const old = { cost: 1, apiCost: 1, costEur: 0, apiCostEur: 0 }, current = { cost: 2, apiCost: 2, costEur: 2.2, apiCostEur: 2.2 }
    return [merged(current, old).costEur, merged(current, { cost: 0 }).apiCostEur, merged(current, current).costEur]
  }), [undefined, 2.2, 4.4])
  await page.getByText('Turn cost ≈ ¥14.00').waitFor()
  await turn.press('Enter')
  await page.getByText('Turn cost ≈ ¥35.00').waitFor()
  await page.evaluate(() => show('B'))
  await page.getByText('Turn cost ⚠').waitFor()
  assert.deepEqual(await page.evaluate(() => turns), [['A', 1, false], ['A', 1, true], ['B', 1, false]])
  assert.equal(await page.locator('details[open]').count(), 0)
  await page.setViewportSize({ width: 280, height: 500 })
  await turn.press('Enter')
  await page.getByText(/Offline/).waitFor()
  await page.evaluate(() => { window.online = true })
  await page.getByRole('button', { name: 'Retry' }).press('Enter')
  await page.getByText('Turn cost ≈ ¥35.00').waitFor()
  await page.evaluate(() => show('B', 4))
  await page.getByText('Turn cost ≈ ¥14.00').waitFor()
  assert.deepEqual(await page.evaluate(() => turns.slice(3)), [['B', 1, false], ['B', 1, true], ['B', 4, false]])
  await page.evaluate(() => show('C'))
  await page.waitForFunction(() => !!window.late)
  await page.evaluate(() => expire())
  await turn.press('Enter')
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByText('Turn cost ≈ ¥35.00').waitFor()
  await page.evaluate(() => { late(); show('C', 1, 'header') })
  await page.locator('.cm-dp').waitFor()
  assert.equal(await turn.innerText(), 'Turn cost ≈ ¥35.00')
  assert.deepEqual(await page.evaluate(() => docks), ['A', 'A', 'A', 'A', 'C'], 'hidden dock is idle, header resumes reads')
  assert.deepEqual(errors, [])
  console.log('[ok] mixed frozen FX, turn isolation, recovery, late receipts and hidden dock')
} finally {
  await browser.close()
}
