import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve, dirname, join } from 'node:path'
import vm from 'node:vm'

// Render the installed DSH ModelSelect, with inert UI primitives and a synthetic
// host directory. Selection and keyboard handlers are the real host component's.
const deps = process.argv[2] ?? process.env.DSH_TEST_NODE_MODULES
const req = createRequire(resolve(deps, '__picker.cjs'))
const host = createRequire(resolve(process.argv[3] ?? deps, '__host.cjs'))
const { JSDOM } = req('jsdom')
const dom = new JSDOM('<div id="root" data-slot="conversation.input.model"></div>', { url: 'http://localhost', pretendToBeVisual: true })
dom.window.HTMLElement.prototype.scrollIntoView = function () {}
const saved = Object.getOwnPropertyDescriptors(globalThis)
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'HTMLInputElement', 'HTMLButtonElement']) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] })
globalThis.IS_REACT_ACT_ENVIRONMENT = true
const React = req('react'), { createRoot } = req('react-dom/client'), { act } = req('react-dom/test-utils')
const el = React.createElement, root = createRoot(document.getElementById('root'))
const timers = new Set()
const clock = { now: () => now }
let now = Date.parse('2026-10-09T07:00:00Z'), tick, hidden = false
Object.defineProperty(document, 'hidden', { get: () => hidden })
function moduleOf(source, require, extra = {}) {
  let factory
  dom.window.__ModuleLoader__ = { load: row => { factory = row.factory } }
  vm.runInNewContext(source, { window: dom.window,
    document, navigator, HTMLElement, Element, Node, HTMLInputElement, HTMLButtonElement,
    queueMicrotask, setTimeout, clearTimeout, console, Date: class extends Date { static now() { return clock.now() } },
    MutationObserver: dom.window.MutationObserver, ...extra,
  })
  return factory(require)
}
const ui = moduleOf(readFileSync(new URL('../lib/client.openrouter.js', import.meta.url), 'utf8'), () => React, {
  setInterval: fn => { tick = fn; timers.add(fn); return fn }, clearInterval: fn => timers.delete(fn),
})
const primitives = new Proxy({
  MenuSurface: React.forwardRef(({ compact, ...props }, ref) => el('div', { ...props, ref })),
  Input: React.forwardRef((props, ref) => el('input', { ...props, ref })),
  Tag: ({ children }) => el('span', null, children),
  MenuGroup: ({ label, children }) => { const id = React.useId(); return el('section', { role: 'group', 'aria-labelledby': id, 'data-menu-group': '' }, el('div', { id, 'data-menu-group-heading': '' }, label), children) },
  rankByName: (models, query) => models.filter(model => model.name.toLowerCase().includes(query.toLowerCase())),
  observeStickyMenuGroups: () => () => {},
}, { get: (target, key) => target[key] ?? (() => null) })
const hostPath = join(dirname(host.resolve('@deepseek-ai/dsh-client-ui-model-selection/package.json')), 'lib/client.js')
const modelPlugin = moduleOf(readFileSync(hostPath, 'utf8'), name => ['@deepseek-ai/dsh-client-ui-primitives', '@deepseek-ai/dsh-client-ui-primitives/client'].includes(name) ? primitives : name === '@deepseek-ai/cordis' ? { Service: class {} } : name === '@deepseek-ai/dsh-client-store' ? {} : req(name))
let Selector
const t = key => ({ 'menu.model': 'Model', 'trigger.selectAria': 'Select model', 'trigger.fallback': 'Select model', 'search.placeholder': 'Search models...' }[key] ?? key)
modelPlugin.apply({
  locale: { register: () => () => {}, bind: () => t }, plugin() {}, use() {}, effect: fn => fn(),
  inject: (names, fn) => { if (!names.includes('slots')) return; fn({ modelDirectories: {}, sessions: {}, slots: { inject: (_, install) => install(), register: (_, component) => { Selector = component; return () => {} } } }) },
})
assert.equal(typeof Selector, 'function')
const models = [{ id: 'vendor/flash', name: 'Vendor: Flash', badge: { tone: 'info', text: 'New' } }, { id: 'vendor/flash:free', name: 'Vendor: Flash (free)' }, { id: 'vendor/absent', name: 'Unknown model' }]
const groups = [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'different', name: 'Vendor: Flash' }] }, { id: 'openrouter', name: 'OpenRouter', models }]
const snapshot = { groups, failures: [], status: 'ready', current: null, pending: null, error: null }
const directory = { getSnapshot: () => snapshot, subscribe: () => () => {} }
const selections = []
let locale = 'en', catalog = { models: [
  { id: 'vendor/flash', name: 'Official name', input: 0.1, output: 0.5, cachedInput: 0, cacheWrite: null, contextLength: 128000 },
  { id: 'vendor/flash:free', name: 'Official free name', input: 0, output: 0, cachedInput: null, cacheWrite: null, contextLength: 128000 },
], fetchedAt: '2026-10-09T07:00:00Z', stale: false, error: '' }, calls = 0, fail = false, release, waiting
const api = { getOpenRouterCatalog: async () => { calls++; if (waiting) await waiting; if (fail) throw Error('offline'); return structuredClone(catalog) } }
let stop, changedGroups
let mounted = 0
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
const buttons = () => [...document.querySelectorAll('button[role="menuitemradio"]')]
const open = async () => {
  await act(async () => document.querySelector('#root button').click()); await flush()
  // Older DSH first opens a root menu; newer DSH goes straight to model rows
  // when no model is currently selected.
  if (!buttons().length) { await act(async () => document.querySelector('[role="menuitem"]').click()); await flush() }
}
try {
  const cleanups = [], effect = fn => { cleanups.push(fn()) }
  await ui.mount({
    get: name => name === 'remote' ? { $mount: async () => { mounted++; return () => mounted-- } } : { getOpenRouterCatalog: async () => ({ ok: true, value: await api.getOpenRouterCatalog() }) },
    effect,
    inject: (names, install) => {
      assert.deepEqual(Array.from(names), ['modelDirectories'])
      install({ effect, get: () => ({ catalog: { store: {
        getSnapshot: () => ({ value: { groups } }),
        subscribe: fn => { changedGroups = fn; return () => { changedGroups = null } },
      } } }) })
    },
  }, () => locale)
  stop = () => { for (const dispose of cleanups.reverse()) dispose() }
  assert.equal(mounted, 1)
  assert.equal(calls, 0, 'installing the hook does not fetch prices')
  await act(async () => root.render(el(Selector, {
    locked: false, available: true, directory, t, load() {},
    useMobile: () => false, useProjection: () => false, useDocumentPortal: () => React.Fragment,
    renderSlot: (_, props, options) => options?.fallback ?? null, resolveText: text => text,
    select: async selection => { selections.push(selection); return { ok: true } },
  })))
  await open()
  assert.equal(buttons().length, 4)
  assert.equal(calls, 1)
  assert.equal(buttons()[0].title, 'Vendor: Flash', 'another provider with the same display name is untouched')
  const paid = buttons()[1], free = buttons()[2], absent = buttons()[3]
  const identity = paid.querySelector('[data-provider-id][data-model-id]')
  if (identity) {
    assert.match(identity.textContent, /Vendor: Flash New/)
    // Keep an exact text match while making the host identity stale or incomplete.
    // No case may fall back to a different provider or a similarly named row.
    const label = free.querySelector('[data-provider-id][data-model-id]')
    label.dataset.modelId = 'missing'
    assert.equal(ui.pickerModel(free, groups), null)
    label.dataset.modelId = models[1].id
    label.dataset.providerId = 'deepseek'
    assert.equal(ui.pickerModel(free, groups), null)
    delete label.dataset.providerId
    assert.equal(ui.pickerModel(free, groups), null)
    label.dataset.providerId = 'openrouter'
    assert.equal(ui.pickerModel(free, groups), models[1])
  }
  assert.match(paid.title, /Input: \$0.1\nOutput: \$0.5\nCache read: \$0\nCache write: —/)
  assert.match(paid.title, /Updated:/)
  assert.match(free.title, /Input: \$0\nOutput: \$0/)
  assert.match(absent.title, /Token price unavailable/)
  const interact = async (button, type) => {
    await act(async () => button.dispatchEvent(new window.Event(type, { bubbles: true })))
    await flush()
  }
  const query = document.querySelectorAll
  let scans = 0
  document.querySelectorAll = function (selector) {
    if (selector === 'button[role="menuitemradio"]') scans++
    return query.call(this, selector)
  }
  try {
    now += 14999
    await interact(paid, 'pointerover')
    await interact(free, 'focusin')
    await interact(absent, 'pointerover')
    assert.equal(scans, 0, 'moving between unchanged options does not rescan the menu')
    assert.equal(calls, 1, 'interaction before 15 seconds reuses the catalog')
  } finally { document.querySelectorAll = query }
  if (identity) {
    identity.dataset.modelId = models[1].id
    await interact(paid, 'focusin')
    assert.match(paid.title, /Input: \$0\nOutput: \$0/, 'a reused option follows its new model ID')
    identity.dataset.modelId = models[0].id
    await interact(paid, 'pointerover')
    assert.match(paid.title, /Input: \$0.1/)
  }
  locale = 'zh'
  await interact(paid, 'pointerover')
  assert.match(paid.title, /输入: \$0.1/)
  assert.match(free.title, /输入: \$0/, 'language change updates the other rows too')
  assert.equal(calls, 1, 'hover reuses the cached catalog')
  now += 1; catalog.models[0].input = 7
  await interact(free, 'focusin')
  assert.equal(calls, 2, 'keyboard focus refreshes the catalog at 15 seconds')
  assert.match(paid.title, /输入: \$7/)
  now += 60000; catalog.models[0].input = 9
  await act(async () => tick()); await flush()
  assert.match(paid.title, /输入: \$9/)
  hidden = true; now += 60000
  await act(async () => tick()); await flush()
  assert.equal(calls, 3, 'hidden windows do not poll')
  hidden = false; fail = true
  await act(async () => document.dispatchEvent(new window.Event('visibilitychange'))); await flush()
  assert.match(paid.title, /输入: \$9/); assert.match(paid.title, /刷新失败/)
  // Only hosts without IDs must reject an ambiguous display name.
  groups[1].models.push({ id: 'vendor/other', name: models[0].name })
  await act(async () => changedGroups()); await flush()
  if (identity) assert.match(paid.title, /OpenRouter · vendor\/flash\n/)
  else assert.equal(paid.title, 'Vendor: Flash')
  groups[1].models.pop(); await act(async () => changedGroups()); await flush()
  await act(async () => free.click()); await flush()
  assert.equal(selections[0].provider, 'openrouter'); assert.equal(selections[0].model, 'vendor/flash:free')
  assert.equal(buttons().length, 0, 'host selection still closes the menu')
  now += 60000; const beforeClosed = calls
  await act(async () => tick()); await flush()
  assert.equal(calls, beforeClosed, 'closed menus do not poll')
  fail = false; waiting = new Promise(resolve => { release = resolve })
  await open()
  const reopened = buttons()[1]
  stop(); stop = null
  assert.equal(reopened.title, 'Vendor: Flash', 'plugin unload restores the original title')
  assert.equal(timers.size, 0); assert.equal(changedGroups, null); assert.equal(mounted, 0)
  release(); await flush()
  assert.equal(reopened.title, 'Vendor: Flash', 'late responses cannot modify the unloaded picker')
} finally { stop?.(); await act(async () => root.unmount()); dom.window.close();
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'HTMLInputElement', 'HTMLButtonElement', 'IS_REACT_ACT_ENVIRONMENT']) {
    if (saved[key]) Object.defineProperty(globalThis, key, saved[key]); else delete globalThis[key]
  }
}
console.log('[ok] #244 real DSH model picker ' + host('@deepseek-ai/dsh-client-ui-model-selection/package.json').version + ': exact IDs, provider isolation, refresh/failures, bilingual native tooltips, selection, cleanup and late responses')
