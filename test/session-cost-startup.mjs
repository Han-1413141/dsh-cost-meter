// Real React DOM and the published host's slot error boundary. No model requests.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sanitizeConfig } from '../lib/store.js'

const req = createRequire(resolve(process.env.DSH_TEST_NODE_MODULES ?? '.tmp-alpha3-host/node_modules', '__startup.cjs'))
const uiReq = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? process.env.DSH_TEST_NODE_MODULES ?? '.tmp-alpha3-host/node_modules', '__startup.cjs'))
const { JSDOM } = uiReq('jsdom')
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost', pretendToBeVisual: true, runScripts: 'outside-only' })
const savedGlobals = new Map()
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
  savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}
const React = uiReq('react'), reactDom = uiReq('react-dom'), reactDomClient = uiReq('react-dom/client')
const { act } = uiReq('react-dom/test-utils'), h = React.createElement
const cordis = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href)
const slotsCore = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-client-ui-slots')).href)
const modules = { react: React, 'react-dom': reactDom, 'react-dom/client': reactDomClient, 'react/jsx-runtime': uiReq('react/jsx-runtime'),
  '@deepseek-ai/cordis': cordis, '@deepseek-ai/dsh-client-ui-slots': slotsCore,
  '@deepseek-ai/dsh-client-ui-primitives': { Tooltip: ({ children, label }) => h('span', { 'data-tooltip': label }, children) } }
function load(source) {
  let factory
  dom.window.__ModuleLoader__ = { load: value => { factory = value.factory } }
  dom.window.eval(source)
  return factory(name => { assert.ok(name in modules, name); return modules[name] })
}
const rendererSource = readFileSync(req.resolve('@deepseek-ai/dsh-client-ui-renderer/client'), 'utf8')
const slotsClient = '@deepseek-ai/dsh-client-ui-slots/client'
if (rendererSource.includes(slotsClient)) modules[slotsClient] = load(readFileSync(req.resolve(slotsClient), 'utf8'))
const { SlotErrorBoundary } = load(rendererSource.replace(/exports\.SlotRegistry\s*=\s*SlotRegistry;/, 'exports.SlotErrorBoundary = SlotErrorBoundary; $&'))
assert.equal(typeof SlotErrorBoundary, 'function', 'use the published host error boundary')
const source = readdirSync('src/client').filter(n => n.endsWith('.js')).sort().map(n => readFileSync('src/client/' + n, 'utf8')).join('')
const { DockLine } = load(source.replace('exports.apply = apply', 'exports.DockLine = DockLine; exports.apply = apply'))
const config = sanitizeConfig({ locale: 'en', currency: 'USD', exchangeRate: 1, symbol: '$' })
const usage = { input: 100, output: 20, cost: 5, apiCost: 3 }
const ledger = own => ({ found: true, own, subagents: {}, subagentCount: 0 })
const root = reactDomClient.createRoot(dom.window.document.getElementById('root'))
const errors = []
let generation = 0
try {
  for (const entryPosition of ['dock', 'header']) for (const projectionFirst of [false, true]) for (const frozen of [false, true]) {
    config.includeSubagentCost = frozen
    let state = { state: null }, projection = projectionFirst ? usage : undefined
    const listeners = new Set(), requests = []
    const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
    const useCost = pick => pick(React.useSyncExternalStore(subscribe, () => state))
    const publish = next => act(async () => { state = next; for (const fn of listeners) fn() })
    const api = { getSessionCost: id => new Promise(resolve => requests.push({ id, resolve })) }
    const props = { entryPosition, useCost, useProjection: () => projection, api }
    const key = ++generation
    const render = id => act(async () => root.render(h(SlotErrorBoundary, { key, slotKey: 'conversation.composer.dock', onEntryError: e => errors.push(e) }, h(DockLine, { ...props, sessionId: id }))))
    const text = () => dom.window.document.getElementById('root').textContent
    const own = { ...usage, ...(frozen ? { costCny: 35, apiCostCny: 21 } : {}) }
    await render('one')
    assert.match(text(), /Loading|加载中/, 'cold start keeps the entry mounted')
    assert.equal(errors.length, 0)
    // Even the authoritative ledger can arrive while config is unavailable.
    await act(async () => requests.shift().resolve(ledger(own)))
    assert.match(text(), /Loading|加载中/)
    await publish({ state: null, error: 'Configuration temporarily unavailable' })
    assert.match(text(), /Configuration temporarily unavailable/)
    await publish({ state: { config, meta: { now: 1 } } })
    await act(async () => { for (const r of requests.splice(0)) r.resolve(ledger(own)) })
    assert.match(text(), /This session \$3/)
    assert.ok(dom.window.document.querySelector('.cm-dp'))
    assert.match(dom.window.document.querySelector('[data-tooltip]').dataset.tooltip, frozen ? /Includes subagents/ : /Main session only/)
    if (!config.includeSubagentCost) {
      await publish({ state: { config, meta: { now: 2 } } })
      await act(async () => requests.shift().resolve({ ...ledger(own), subagentCount: 1, subagents: { ...usage, cost: 2, apiCost: 2 } }))
      assert.match(text(), /This session \$5/)
      assert.match(dom.window.document.querySelector('[data-tooltip]').dataset.tooltip, /Includes member costs/)
    }
    await render('two')
    assert.match(text(), /Loading session cost/)
    assert.doesNotMatch(text(), /This session \$3/, 'switching sessions does not show the previous amount')
    await act(async () => requests.shift().resolve(ledger({ ...own, cost: 9, apiCost: 7 })))
    assert.match(text(), /This session \$7/)
    assert.doesNotMatch(dom.window.document.querySelector('[data-tooltip]').dataset.tooltip, /Includes member costs/)
    await publish({ state: { config: { ...config, hideSessionCostDock: true }, meta: { now: 1 } } })
    assert.equal(!!dom.window.document.querySelector('.cm-dp'), entryPosition === 'header', 'explicit dock hiding is still respected')
    await publish({ state: { config, meta: { now: 1 } } })
    assert.match(text(), /This session \$7/)
    assert.equal(errors.length, 0, 'startup and state changes never retire the slot')
    assert.equal(dom.window.document.querySelector('[data-slot-error]'), null)
    await act(async () => root.render(null))
    assert.equal(listeners.size, 0)
  }
  // #670: stream updates arrive faster than the ledger RPC. Exercise a real
  // React tree with the host boundary and a composer that stays mounted.
  const requests = [], submissions = []
  const api = { getSessionCost: id => new Promise(resolve => requests.push({ id, resolve })) }
  const renderStream = (now, output, id = 'stream') => act(async () => {
    const props = {
      api, sessionId: id, entryPosition: 'dock',
      useCost: pick => pick({ state: { config: { ...config, includeSubagentCost: false }, meta: { now } } }),
      useProjection: () => ({ ...usage, output }),
    }
    root.render(h('form', { onSubmit: event => {
      event.preventDefault()
      submissions.push(event.currentTarget.elements.draft.value)
    } },
    h('input', { name: 'draft' }),
    h('button', { type: 'submit' }, 'Send'),
    h(SlotErrorBoundary, { slotKey: 'conversation.composer.dock', onEntryError: e => errors.push(e) }, h(DockLine, props))))
  })
  const entry = () => dom.window.document.querySelector('.cm-dp, .cm-dp-status')?.textContent
  await renderStream(1, 1)
  const draft = dom.window.document.querySelector('input')
  draft.value = 'still editable'
  for (let n = 2; n <= 25; n++) await renderStream(n, n)
  assert.match(entry(), /Loading session cost/)
  dom.window.document.querySelector('button[type="submit"]').click()
  assert.deepEqual(submissions, ['still editable'])
  await act(async () => requests[0].resolve(ledger(usage)))
  assert.match(entry(), /This session \$3/, 'the first response survives newer state and projection revisions')
  assert.equal(requests.length, 2, '24 revisions coalesce into one trailing read')
  assert.equal(dom.window.document.querySelector('.cm-dp').type, 'button')
  await renderStream(26, 25)
  await renderStream(26, 26)
  assert.match(entry(), /This session \$3/, 'refresh keeps the last confirmed amount visible')
  await act(async () => requests[1].resolve(ledger({ ...usage, cost: 6, apiCost: 6 })))
  assert.match(entry(), /This session \$6/)
  assert.equal(requests.length, 3)
  await renderStream(27, 27)
  await renderStream(27, 27, 'other')
  assert.match(entry(), /Loading session cost/)
  await act(async () => requests[2].resolve(ledger({ ...usage, cost: 99, apiCost: 99 })))
  assert.match(entry(), /Loading session cost/, 'an old session cannot publish or restart its queued read')
  assert.deepEqual(requests.map(r => r.id), ['stream', 'stream', 'stream', 'other'])
  await act(async () => requests[3].resolve(ledger({ ...usage, cost: 7, apiCost: 7 })))
  assert.match(entry(), /This session \$7/)
  assert.equal(errors.length, 0)
  console.log('[ok] session cost startup: 8 DOM/host-boundary scenarios plus streaming, delayed RPC, composer submission and session switching')
} finally {
  await act(async () => root.unmount())
  dom.window.close()
  for (const [key, descriptor] of savedGlobals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
}
