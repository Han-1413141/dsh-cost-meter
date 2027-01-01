import assert from 'node:assert/strict'
import { getSessionListCosts } from '../lib/session-tree.js'
import { sanitizeConfig, applyConfigPatch, localDayKey } from '../lib/store.js'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const row = (id, cost) => ({ id, input: 10, output: 2, cacheRead: 3, cacheWrite: 4, calls: 1, cost, apiCost: cost / 2, costCny: cost * 7, apiCostCny: cost * 3.5, costEur: cost * .9, apiCostEur: cost * .45 })
const today = localDayKey(Date.now()), ledger = { config: sanitizeConfig({ includeSubagentCost: true }), days: {
  '2020-01-01': { sessions: [row('parent', 1)] }, [today]: { sessions: [row('parent', 2), row('child', 3), row('fork', 10)] },
} }
const ctx = { get: name => name === 'sessions' ? { list: () => [{ id: 'parent' }, { id: 'child', parentSession: 'parent', origin: 'subagent' }, { id: 'fork', parentSession: 'parent', origin: 'fork' }] } : undefined }
const before = JSON.stringify(ledger)
const all = await getSessionListCosts(ledger, ctx, { sessionIds: ['parent', 'child', 'missing'], period: 'total' })
assert.equal(all[0].cost, 6); assert.equal(all[0].costCny, 42); assert.equal(all[0].apiCost, 3)
assert.equal(all[1].cost, 3); assert.equal(all[2].found, false)
assert.equal((await getSessionListCosts(ledger, ctx, { sessionIds: ['parent'], period: 'today' }))[0].cost, 5)
assert.equal(JSON.stringify(ledger), before)
assert.equal(applyConfigPatch(ledger.config, { sessionListCosts: true, sessionListCostPeriod: 'today' }).errors.length, 0)
assert.ok(applyConfigPatch(ledger.config, { sessionListCostPeriod: 'week' }).errors.length)
await assert.rejects(getSessionListCosts(ledger, ctx, { sessionIds: Array(101).fill('parent'), period: 'total' }))
let factory, time = Date.now(), timeout
vm.runInNewContext(readFileSync(new URL('../lib/client.session-list.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: mod => { factory = mod.factory } } }, document: { hidden: false },
  setTimeout(fn, ms) {
    if (ms === 15000) timeout = fn
    return setTimeout(fn, ms)
  },
  clearTimeout, Date: { now: () => time },
})
const { createBatchReader } = factory(() => ({}))
let state = { config: { sessionListCosts: true, sessionListCostPeriod: 'total' } }, requests = []
const reader = createBatchReader(async query => { requests.push(query); return getSessionListCosts(ledger, ctx, query) }, () => state)
const wait = () => new Promise(resolve => setTimeout(resolve, 55))
const hide = ['parent', 'child', 'missing'].map(reader.show)
await wait(); assert.equal(requests.length, 1); assert.equal(requests[0].sessionIds.length, 3)
reader.refresh(); await wait(); assert.equal(requests.length, 1, '5-second cache avoids duplicate calls')
state.config.sessionListCostPeriod = 'today'; reader.invalidate(); await wait(); assert.equal(reader.row('parent').cost, 5)
state.config.sessionListCosts = false; reader.invalidate(); await wait(); assert.equal(requests.length, 2)
for (const stop of hide) stop()
reader.dispose()
state.config.sessionListCosts = true
let batches = 0, fail = true
const issued = []
const large = createBatchReader(async ({ sessionIds }) => {
  batches++
  if (fail) throw Error('temporarily unavailable')
  time += 6000 // A slow batch exceeds the cache TTL.
  issued.push(...sessionIds)
  return sessionIds.map(id => ({ ...all[0], id }))
}, () => state)
const release = Array.from({ length: 512 }, (_, i) => large.show('s' + i))
await wait(); await wait()
assert.equal(batches, 1, 'failure cannot spin through the first batch every 30ms')
fail = false
large.refresh()
for (let i = 0; i < 15 && !large.row('s511'); i++) await wait()
await wait()
assert.equal(batches, 7, 'six successful batches for 512 visible rows, no eviction loop')
assert.ok(large.row('s0') && large.row('s511'))
assert.equal(new Set(issued).size, 512)
issued.length = 0
time += 10000
large.refresh()
for (let i = 0; i < 15 && issued.length < 512; i++) await wait()
await wait()
assert.equal(issued.length, 512)
assert.equal(new Set(issued).size, 512, 'refresh reaches every expired row exactly once')
for (const stop of release) stop()
large.dispose()
let finish, attempts = 0
const hanging = createBatchReader(() => ++attempts === 1 ? new Promise(resolve => { finish = resolve }) : [all[0]], () => state)
hanging.show('parent')
await wait()
timeout()
await wait()
hanging.refresh()
await wait()
finish([{ ...all[0], cost: 999 }])
await wait()
assert.equal(hanging.row('parent').cost, 6, 'late results cannot overwrite the retry')
hanging.dispose()
// Two ledger revisions arrive within the five-second TTL. A stale batch
// cannot publish either its old amount or a missing-row placeholder.
const replies = []
const updating = createBatchReader(() => new Promise(resolve => replies.push(resolve)), () => state)
updating.show('parent')
await wait()
replies.shift()([all[0]])
await wait()
updating.invalidate(true)
await wait()
assert.equal(updating.row('parent').cost, 6)
updating.invalidate(true)
replies.shift()([{ ...all[0], cost: 999 }])
await wait()
assert.equal(updating.row('parent').cost, 6, 'a superseded batch cannot replace the confirmed amount')
replies.shift()([{ ...all[0], cost: 8 }])
await wait()
assert.equal(updating.row('parent').cost, 8, 'a fresh batch can replace it before the TTL expires')
updating.invalidate()
assert.equal(updating.row('parent'), undefined, 'scope invalidation clears the confirmed row immediately')
updating.dispose()
console.log('[ok] #332 batched ledger reads, subagents/forks, frozen FX, missing data, period switches, cache and disabled behavior')
