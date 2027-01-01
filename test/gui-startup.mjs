import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, rmdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { apply } from '../lib/bootstrap.js'
import { applyGui } from '../lib/gui-startup.js'
import { ledgerLockOwner } from '../lib/ledger-lock-owner.js'
import { TYPERT as dispatch } from '../lib/typert-registration.js'
import { TYPERT as contract } from '../lib/typert.host.js'

for (const [i, method] of dispatch.invocations.entries()) {
  const expected = contract.invocations[i]
  assert.equal(method.method, expected.method)
  assert.equal(method.result.create(), expected.result.schema)
  for (const [j, parameter] of method.parameters.entries()) {
    assert.equal(parameter.codec.schema, expected.parameters[j].codec.create())
  }
}

const dir = mkdtempSync(join(tmpdir(), 'dsh-cm-before-gui-'))
const previousHome = process.env.DSH_HOME
// #751: the profile is a copy of Web. Cordis has created its runtime row,
// but it may still be importing while Cost Meter registers its hooks.
const webApp = '@deepseek-ai/dsh-web-app'
const services = new Map([
  ['profileContext', { name: 'linux', startedBundles: ['@deepseek-ai/dsh-base', webApp, 'dsh-cost-meter'] }],
  ['loader', { *entries() { yield { options: { id: 'web-runtime', name: webApp } } } }],
])
const effects = [], streams = [], events = []
const path = join(dir, 'storages', 'cost-meter', 'ledger.json')
const require = createRequire(import.meta.url)
const runtime = require.resolve('../lib/host-runtime.js')
try {
  process.env.DSH_HOME = dir
  const ctx = {
    get: name => services.get(name),
    provide: (name, value) => services.set(name, value),
    inject() {},
    effect(setup) { const dispose = setup(); if (typeof dispose === 'function') effects.push(dispose) },
    on(name, listener) { if (name === 'llm/stream') streams.push(listener); if (name === 'session/event') events.push(listener); return () => {} },
  }
  await apply(ctx)
  assert.equal(existsSync(dirname(path)), false, 'a renamed Web profile waits to create the ledger directory')
  if (process.features.require_module) assert.equal(require.cache[runtime], undefined, 'GUI registration leaves the bundled runtime cold')
  assert.equal(streams.length, 1)
  const options = { sessionId: 'first-live-call', provider: 'deepseek', model: 'deepseek-v4-flash' }
  const emit = (type, step, seq, data = {}) => {
    for (const listener of [...events]) listener({ id: options.sessionId }, {
      type, seq, time: Date.now(), data: { turn: 1, step, ...data },
    })
  }
  const message = { message: { source: options }, usage: { inputTokens: 15, outputTokens: 6 } }
  emit('step/start', 1, 4)
  for await (const chunk of streams[0](options, async function* () {
    yield { type: 'usage', usage: { inputTokens: 15, outputTokens: 6 } }
  })) assert.equal(chunk.type, 'usage')
  if (process.features.require_module) {
    assert.ok(require.cache[runtime], 'the first billable stream loads the bundled host synchronously')
    assert.equal(require.cache[require.resolve('../lib/index.js')], undefined, 'the unbundled entry must not run as well')
  }
  const { listSessionLogs } = await import('../lib/host-runtime-backfill.js')
  const { billionCoverageIndex } = await import('../lib/host-runtime-history.js')
  assert.equal(typeof listSessionLogs, 'function')
  assert.equal(typeof billionCoverageIndex, 'function')
  emit('assistant/message', 1, 5, message)
  // A middleware returned a complete stream without invoking the billing hook.
  emit('step/start', 2, 6)
  emit('assistant/message', 2, 7, message)
  emit('assistant/message', 2, 7, message)
  emit('step/start', 3, 8)
  for await (const chunk of streams[0](options, async function* () { yield { type: 'finish' } })) assert.equal(chunk.type, 'finish')
  emit('assistant/message', 3, 9, message)
  const service = services.get('costMeter')
  const [one, two] = await Promise.all([service.getSessionCost(options.sessionId), service.getSessionCost(options.sessionId)])
  assert.deepEqual(one, two)
  assert.equal(one.own.calls, 3)
  assert.equal(one.own.input, 45)
  assert.equal(streams.length, 1, 'starting the host adds no second billing listener')
  for (const dispose of effects.splice(0).reverse()) await dispose()
  const saved = Object.values(JSON.parse(readFileSync(path, 'utf8')).days).flatMap(day => day.sessions)
  assert.equal(saved.find(row => row.id === options.sessionId).calls, 3)
  for (const corruptBackup of [false, true]) {
    if (corruptBackup) writeFileSync(path + '.config-bak', 'incomplete backup')
    else rmSync(path + '.config-bak', { force: true })
    applyGui(ctx, () => assert.fail('a legacy ledger must wait for the conversation'), dispatch)
    assert.equal(typeof services.get('costMeter').getLocalState, 'function')
    for (const dispose of effects.splice(0).reverse()) await dispose()
  }
  // #691: a profile check must not start the ledger, scan all installed
  // packages or sit on the event loop while another process holds a lock.
  services.delete('loader')
  services.set('profileContext', { name: 'desktop' })
  let scans = 0
  services.set('pluginManager', {
    listBundles() { scans++; return [] },
  })
  await apply(ctx)
  const desktop = services.get('costMeter')
  const server = createServer((req, res) => { res.writeHead(401); res.end('unauthorized') })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const lock = path + '.lock'
  mkdirSync(lock)
  try {
    assert.equal(desktop.getContextIntegration, undefined)
    assert.equal(scans, 0)
    let settled = false
    const reads = Promise.all([desktop.getLocalState(), desktop.getLocalState()]).finally(() => { settled = true })
    reads.catch(() => {})
    const response = await fetch('http://127.0.0.1:' + server.address().port, { signal: AbortSignal.timeout(3000) })
    assert.equal(response.status, 401)
    assert.equal(await response.text(), 'unauthorized')
    assert.equal(settled, false, 'HTTP must return while both snapshots still wait for the lock')
    rmdirSync(lock)
    const snapshots = await reads
    assert.equal(snapshots[0].today.calls, snapshots[1].today.calls)
    assert.equal(scans, 0)
  } finally {
    if (existsSync(lock)) rmdirSync(lock)
    server.closeAllConnections()
    await new Promise(done => server.close(done))
  }
  if (process.platform === 'win32' || process.platform === 'darwin') {
    // #749: no model call is required to recover a reused PID on Desktop.
    for (const dispose of effects.splice(0).reverse()) await dispose()
    const previous = JSON.parse(ledgerLockOwner())
    previous.identity.startedAtMs -= 60000
    previous.identity.start = String(Math.round(previous.identity.startedAtMs))
    mkdirSync(lock)
    // On macOS, use a real foreign PID so the bundled GUI has to run ps.
    const child = process.platform === 'darwin' ? spawn(process.execPath, ['-e', 'process.stdin.resume()']) : null
    if (child) await once(child, 'spawn')
    const stopped = child && once(child, 'exit')
    try {
      const oldOwner = join(lock, `${child?.pid ?? process.pid}-${randomUUID()}`)
      writeFileSync(oldOwner, JSON.stringify(previous))
      await apply(ctx)
      const first = services.get('costMeter').getLocalState()
      assert.equal(existsSync(oldOwner), true, 'the first zero-wait request does not probe a live PID')
      await first
      assert.equal(existsSync(oldOwner), false, 'GUI retries clear a proven stale owner')
      if (child) assert.deepEqual([child.exitCode, child.signalCode], [null, null], 'the reused PID is still live')
    } finally {
      child?.stdin.end()
      await stopped
    }
  }
  // #751: bundles identify Web on hosts without a loader. A patched-out
  // Web runtime or a standalone HTTP server must not defer CLI accounting.
  for (const dispose of effects.splice(0).reverse()) await dispose()
  const webProfile = { name: 'custom', startedBundles: [webApp] }
  const disabledWeb = { options: { name: webApp }, disabled: true }
  for (const [label, deferred, host] of [
    ['legacy-web', true, { profileContext: { name: 'web' }, loader: { entries: () => [] } }],
    ['web-bundle', true, { profileContext: webProfile, loader: { entries: () => [{ name: 'dsh-cost-meter' }] } }],
    ['web-service', true, { webApp: {} }],
    ['web-row', true, { loader: { entries: () => [{ options: { name: webApp } }] } }],
    ['disabled', false, { profileContext: webProfile, loader: { entries: () => [disabledWeb] } }],
    ['headless', false, { profileContext: { name: 'batch', startedBundles: ['@deepseek-ai/dsh-headless'] }, webServer: {} }],
  ]) {
    process.env.DSH_HOME = join(dir, label)
    await apply({ ...ctx, get: key => host[key] })
    assert.equal(existsSync(join(process.env.DSH_HOME, 'storages', 'cost-meter')), !deferred, label)
    for (const dispose of effects.splice(0).reverse()) await dispose()
  }
} finally {
  for (const dispose of effects.reverse()) await dispose()
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(dir, { recursive: true, force: true })
}
console.log('[ok] GUI dispatch retains the full RPC contract. The first live model call is billed once before opening a conversation.')
