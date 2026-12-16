// #706. Exercise a fresh profile and a pre-upgrade enabled card without using a real login.
import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { syncBuiltinESMExports } from 'node:module'

const home = fs.mkdtempSync(join(tmpdir(), 'cm-optional-'))
const profile = join(home, 'profiles', 'web')
const authPath = join(home, 'opencode', 'auth.json')
const store = join(home, 'storages', 'cost-meter')
const originalSpawn = ChildProcess.prototype.spawn
const originalRead = fs.readFileSync
const hooks = Symbol.for('dsh-cost-meter.billion-context.auto.v1')
const peer = { options: { name: 'billion-context/dsh' }, disabled: true }
const entries = [peer, { options: { name: 'billion-context/compaction-gate' } }]
const listeners = [], effects = []
let meter, reads = 0, requests = 0
try {
  Object.assign(process.env, { DSH_HOME: home, DSH_PROFILE_DIR: profile, XDG_DATA_HOME: home, HOME: home, USERPROFILE: home })
  for (const name of ['OPENCODE_GO_API_KEY', 'OPENCODE_API_KEY', 'OPENCODE_AUTH_CONTENT']) delete process.env[name]
  fs.mkdirSync(join(home, 'opencode'))
  fs.writeFileSync(authPath, JSON.stringify({ 'opencode-go': { type: 'api', key: 'fixture-only' } }))
  fs.readFileSync = function (file, ...args) {
    if (file === authPath) reads++
    return originalRead(file, ...args)
  }
  syncBuiltinESMExports()
  globalThis.fetch = async (url, init) => {
    if (url !== 'https://opencode.ai/inference/go/v1/usage') throw Error('offline fixture')
    assert.equal(init.headers.authorization, 'Bearer fixture-only')
    requests++
    return Response.json({ usage: { rolling: { percent: 8 } } })
  }
  const noObserver = () => {
    assert.equal(ChildProcess.prototype.spawn, originalSpawn)
    assert.equal(globalThis[hooks], undefined)
  }
  const { apply } = await import('../lib/bootstrap.js')
  noObserver()
  const ctx = {
    get(key) {
      if (key === 'loader') return { entries: () => entries }
      if (key === 'profileContext') return { name: 'web', dir: profile }
    },
    effect(setup) { effects.push(setup()) },
    on(name, cb) { if (name === 'plugin-manager/changed') listeners.push(cb) },
    inject() {},
    provide(name, service) { if (name === 'costMeter') meter = service },
  }
  apply(ctx)
  noObserver()
  const state = await meter.getState()
  assert.equal(state.config.goQuota.enabled, false)
  assert.equal(state.config.goQuota.useCliLogin, false)
  assert.equal((await meter.refreshGoQuota()).ok, false)
  assert.equal(fs.existsSync(join(store, 'billion-context-bridge.json')), false)
  noObserver()
  // Older ledgers saved enabled:true by default. This alone is not permission to use CLI credentials.
  await meter.updateConfig({ goQuota: { enabled: true } })
  assert.equal((await meter.getLocalState()).config.goQuota.keyConfigured, false)
  assert.equal((await meter.refreshGoQuota()).ok, false)
  assert.deepEqual([reads, requests], [0, 0])
  await meter.updateConfig({ goQuota: { useCliLogin: true } })
  await tick()
  const result = await meter.refreshGoQuota()
  assert.equal(result.ok, true)
  assert.equal(result.state.goQuota.keySource, 'auto')
  assert.ok(reads > 0 && requests > 0)
  assert.ok(!JSON.stringify(result).includes('fixture-only'))
  for (const patch of [{ useCliLogin: false }, { enabled: false, useCliLogin: true }, { enabled: true, display: 'off' }]) {
    const before = [reads, requests]
    await meter.updateConfig({ goQuota: patch })
    await meter.getState()
    await meter.refreshGoQuota()
    assert.deepEqual([reads, requests], before)
  }
  peer.disabled = false
  for (const changed of listeners) changed()
  assert.notEqual(ChildProcess.prototype.spawn, originalSpawn)
  assert.equal(globalThis[hooks].references, 1)
  await meter.updateConfig({ billionContextEnabled: false })
  noObserver()
  await meter.updateConfig({ billionContextEnabled: true })
  assert.equal(globalThis[hooks].references, 1)
  entries.length = 0
  for (const changed of listeners) changed()
  noObserver()
  console.log('[ok] #706 cold import, GUI, peer enable/remove, OpenCode opt-in and revocation')
} finally {
  for (const cleanup of effects.reverse()) await cleanup?.()
  fs.readFileSync = originalRead
  syncBuiltinESMExports()
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
