// Exercise the shipped statistics mount against a real SlotRegistry. A legacy
// opt-in must never trigger discovery, a prompt or a change to another plugin.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import vm from 'node:vm'

const host = resolve(process.env.DSH_TEST_NODE_MODULES ?? '.tmp-context-host/node_modules')
const req = createRequire(join(host, '__context_lifecycle.cjs'))
const uiReq = createRequire(join(resolve(process.env.DSH_TEST_UI_MODULES ?? host), '__context_lifecycle.cjs'))
const React = uiReq('react'), reactDom = uiReq('react-dom'), reactDomClient = uiReq('react-dom/client')
const cordis = await import(pathToFileURL(req.resolve('@deepseek-ai/cordis')).href)
let slotsCore = await import(pathToFileURL(req.resolve('@deepseek-ai/dsh-client-ui-slots')).href)
const document = { hidden: false, addEventListener() {}, removeEventListener() {} }
const window = { addEventListener() {}, removeEventListener() {} }
function moduleFrom(source) {
  let factory
  window.__ModuleLoader__ = { load: value => { factory = value.factory } }
  vm.runInNewContext(source, { window, document, queueMicrotask, setTimeout, clearTimeout, setInterval, clearInterval, console })
  return factory(name => {
    const modules = { react: React, 'react-dom': reactDom, 'react-dom/client': reactDomClient,
      'react/jsx-runtime': uiReq('react/jsx-runtime'), '@deepseek-ai/cordis': cordis, '@deepseek-ai/dsh-client-ui-slots': slotsCore,
      '@deepseek-ai/dsh-client-ui-slots/client': slotsCore }
    assert.ok(name in modules, 'unexpected browser dependency ' + name)
    return modules[name]
  })
}
// Newer hosts ship the browser implementation separately from the host entry.
if (!slotsCore.SlotCore) slotsCore = moduleFrom(readFileSync(req.resolve('@deepseek-ai/dsh-client-ui-slots/client'), 'utf8'))
const { SlotRegistry } = moduleFrom(readFileSync(req.resolve('@deepseek-ai/dsh-client-ui-renderer/client'), 'utf8'))
const ui = moduleFrom(readFileSync(resolve(process.env.CM_TEST_STATISTICS_BUNDLE ?? 'lib/client.statistics.js'), 'utf8'))
const targets = [['conversation.view', 'id', 'context'], ['sidebar.right.pane.tab', 'key', 'dsh-context'], ['conversation.input.overlay', 'id', 'context-modal']]
const client = new cordis.Context()
await client.plugin(ctx => { new SlotRegistry(ctx) })
const slots = client.get('slots')
const children = Object.fromEntries(targets.map(([name, key]) => [name, { kind: key === 'id' ? 'list' : 'keyed', scope: 'session' }]))
slots.register({ name: 'root', children: { ...children, 'shell.overlay': { kind: 'list', scope: 'root' } } }, () => null)
const calls = []
const services = {
  slots,
  remote: { $mount: async () => () => {} },
  'remote:costMeter': {
    getContextIntegration: async () => { calls.push('probe'); return { ok: true, value: { version: '0.68.1', compatible: true, reason: 'ready' } } },
    updateConfig: async () => { calls.push('save') },
  },
}
function registerPeer() {
  const originals = targets.map(([name, key, id]) => {
    const remove = slots.register({ name, [key]: id, order: 20, locale: 'dsh-context', label: () => 'Context', registrant: 'dsh-context' }, () => null)
    return { name, remove, entry: slots.entries(name)[0] }
  })
  return {
    check() {
      assert.equal(slots.entries('shell.overlay').length, 0, 'no opt-in prompt')
      for (const { name, entry } of originals) {
        assert.equal(slots.entries(name).length, 1, name + ': no extra registration')
        assert.equal(slots.entriesOfSlot(name)[0], entry, name + ': original component still wins')
      }
    },
    remove() { for (const { remove } of originals) remove() },
  }
}
try {
  for (const enabled of [true, false]) {
    let peer = registerPeer()
    const state = { config: { contextCostsEnabled: enabled, contextCostsPromptSeen: enabled } }
    const store = { getSnapshot: () => ({ state }), subscribe: () => () => {} }
    const disposers = []
    const page = await ui.mount({
      get: name => services[name],
      effect(fn) { disposers.push(fn()) },
    }, store)
    assert.equal(typeof page.billing.ContextCosts, 'function', 'standalone context costs remain available')
    assert.equal(page.billing.ContextIntegrationSettings, undefined)
    peer.check()
    peer.remove()
    peer = registerPeer()
    await new Promise(resolve => setImmediate(resolve))
    peer.check()
    assert.deepEqual(calls, [], 'no peer checks or configuration writes after peer reinstallation')
    for (const dispose of disposers.reverse()) dispose()
    peer.check()
    peer.remove()
  }
  console.log('[ok] old opt-in and fresh profile leave all peer slots alone, without probes or prompts')
} finally {
  await client.fiber.dispose()
}
