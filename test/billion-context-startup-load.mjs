import { billionLoader } from './fixtures/billion-loader.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { apply } from '../lib/index.js'
import { billionRoot } from '../lib/billion-context-history.js'

const home = fs.mkdtempSync(join(tmpdir(), 'cm-startup-610-'))
const dir = join(home, 'storages', 'cost-meter'), history = billionRoot(join(dir, 'ledger.json'))
fs.mkdirSync(history, { recursive: true })
const originals = { interval: globalThis.setInterval, clock: Date.now, read: fs.promises.readdir, home: process.env.DSH_HOME, fetch: globalThis.fetch }
const cleanups = [], polls = []
let releaseScan, scanStarted, meter
const gate = new Promise(resolve => { releaseScan = resolve })
const entered = new Promise(resolve => { scanStarted = resolve })
let directories = 0, snapshots = 0, clock = Date.now()
try {
  process.env.DSH_HOME = home
  globalThis.fetch = async () => { throw Error('offline fixture') }
  fs.promises.readdir = async function (path, ...args) {
    if (String(path) === history) { directories++; scanStarted(); await gate }
    return originals.read.call(this, path, ...args)
  }
  syncBuiltinESMExports()
  globalThis.setInterval = (fn, ms, ...args) => {
    if (ms === 3000) polls.push(fn)
    return originals.interval(fn, ms, ...args)
  }
  Date.now = () => clock
  apply({
    get: name => name === 'loader' ? billionLoader : name === 'sessions' ? { get: () => ({ snapshotEvents() { snapshots++; return [] } }) } : undefined,
    provide: (name, service) => { if (name === 'costMeter') meter = service },
    on() {}, inject() {}, effect(fn) { cleanups.push(fn()) },
  })
  const bridge = globalThis[Symbol.for('dsh-cost-meter.billion-context.v1')]
  assert.ok(bridge && polls.length)
  const normalRequest = async () => {
    const scope = bridge.createScope({ sessionId: 'ordinary', provider: 'mock', model: 'mock' }, clock)
    scope.run(() => bridge.begin('https://example.invalid/v1/chat/completions'))
    assert.equal(await scope.finish({ inputTokens: 2, outputTokens: 1 }), false)
  }
  for (let n = 0; n < 9; n++) {
    clock += 3000
    polls.forEach(fn => fn())
    await tick()
  }
  await normalRequest()
  assert.ok((await meter.getLocalState()).config)
  assert.equal(directories, 0, 'loading, the first state and ordinary traffic never enumerate proxy history')
  clock += 3000
  polls.forEach(fn => fn())
  await entered
  const recovery = bridge.ingest()
  // Withhold the directory result until both interactive operations complete.
  const timeout = AbortSignal.timeout(5000)
  await Promise.race([Promise.all([meter.getLocalState(), normalRequest()]),
    new Promise((_, reject) => timeout.addEventListener('abort', () => reject(Error('interactive work waited for recovery')), { once: true }))])
  assert.equal(snapshots, 0, 'ordinary completion does not copy the current conversation')
  releaseScan()
  await recovery
  console.log('[ok] #610 startup and ordinary requests avoid inventory; local state stays available during recovery')
} finally {
  releaseScan()
  for (const dispose of cleanups.reverse()) await dispose?.()
  globalThis.setInterval = originals.interval
  Date.now = originals.clock
  fs.promises.readdir = originals.read
  syncBuiltinESMExports()
  globalThis.fetch = originals.fetch
  if (originals.home === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = originals.home
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
