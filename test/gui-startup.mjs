import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/bootstrap.js'
import { applyGui } from '../lib/gui-startup.js'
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
const services = new Map([['profileContext', { name: 'web' }]])
const effects = [], streams = []
const path = join(dir, 'storages', 'cost-meter', 'ledger.json')
try {
  process.env.DSH_HOME = dir
  const ctx = {
    get: name => services.get(name),
    provide: (name, value) => services.set(name, value),
    inject() {},
    effect(setup) { const dispose = setup(); if (typeof dispose === 'function') effects.push(dispose) },
    on(name, listener) { if (name === 'llm/stream') streams.push(listener); return () => {} },
  }
  await apply(ctx)
  assert.equal(existsSync(path), false, 'installing GUI hooks does not open or populate a ledger')
  assert.equal(streams.length, 1)
  const options = { sessionId: 'first-live-call', provider: 'deepseek', model: 'deepseek-v4-flash' }
  for await (const chunk of streams[0](options, async function* () {
    yield { type: 'usage', usage: { inputTokens: 15, outputTokens: 6 } }
  })) assert.equal(chunk.type, 'usage')
  const service = services.get('costMeter')
  const [one, two] = await Promise.all([service.getSessionCost(options.sessionId), service.getSessionCost(options.sessionId)])
  assert.deepEqual(one, two)
  assert.equal(one.own.calls, 1)
  assert.equal(one.own.input, 15)
  assert.equal(streams.length, 1, 'starting the host adds no second billing listener')
  for (const dispose of effects.splice(0).reverse()) await dispose()
  const saved = Object.values(JSON.parse(readFileSync(path, 'utf8')).days).flatMap(day => day.sessions)
  assert.equal(saved.find(row => row.id === options.sessionId).calls, 1)
  for (const corruptBackup of [false, true]) {
    if (corruptBackup) writeFileSync(path + '.config-bak', 'incomplete backup')
    else rmSync(path + '.config-bak', { force: true })
    applyGui(ctx, () => assert.fail('a legacy ledger must wait for the conversation'), dispatch)
    assert.equal(typeof services.get('costMeter').getLocalState, 'function')
    for (const dispose of effects.splice(0).reverse()) await dispose()
  }
} finally {
  for (const dispose of effects.reverse()) await dispose()
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(dir, { recursive: true, force: true })
}
console.log('[ok] GUI dispatch retains the full RPC contract. The first live model call is billed once before opening a conversation.')
