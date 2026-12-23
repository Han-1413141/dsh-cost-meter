import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { getTurnCost } from '../lib/turn-cost.js'
import { readBillingStatistics } from '../lib/billing-statistics.js'
import { todaySessionRows, conversationRows } from '../lib/session-tree.js'
import { sanitizeConfig, applyConfigPatch } from '../lib/store.js'
import { turnCostSchema, billingStatisticsSchema } from '../lib/typert.host.js'
import { CLIENT_CONTRIBUTION } from './typert-codecs.mjs'
import { writeJsonChunks } from '../lib/ledger-persistence.js'

const start = Date.parse('2026-10-20T10:00:00Z')
const price = { cacheMiss: 2, cacheHit: 0.5, output: 8 }
const config = sanitizeConfig({ locale: 'en', includeSubagentCost: true, backgroundTaskRules: 'sample-owner-=Scheduled check',
  peakEnabled: false, prices: { providers: { test: { currency: 'USD', models: { m: price } } } } })
assert.equal(config.backgroundTaskRules, 'sample-owner-=Scheduled check')
assert.ok(applyConfigPatch(config, { backgroundTaskRules: '.*' }).errors.length)
const headers = new Map(), events = new Map()
function add(id, parentSession, delta, workspace = 'project') {
  const at = start + delta
  headers.set(id, { id, createdAt: at, cwd: workspace, isSeeded: false, ...(parentSession ? { parentSession, origin: 'subagent' } : {}) })
  events.set(id, [
    { type: 'request/header', seq: 0, time: at, data: { header: { config: { provider: 'test', model: 'm' } } } },
    { type: 'turn/start', seq: 1, time: at + 1, data: { turn: 0 } },
    { type: 'assistant/message', seq: 2, time: at + 2, data: { turn: 0, step: 0, usage: { inputTokens: 1000, outputTokens: 100 } } },
    { type: 'turn/end', seq: 3, time: at + 10, data: { turn: 0 } },
  ])
}
add('parent', null, 0)
add('sub', 'parent', 1)
add('nested', 'sub', 2)
add('late', 'parent', 45)
add('b', 'mnemon-review-owner-v1-001', 16)
add('b-child', 'b', 17)
add('b2', 'mnemon-review-owner-v1-002', 30)
add('b3', 'sample-owner-one', 18)
add('other', 'sample-owner-two', 19, 'elsewhere')
add('next', null, 29)
add('unknown', 'unknown-owner', 13)
headers.get('parent').title = 'Renamed'
const sessions = {
  list: () => [...headers.values()],
  get: id => headers.has(id) ? { header: headers.get(id), snapshotEvents: () => events.get(id) } : undefined,
}
const query = { listSessions: () => [...headers.values()], readTitle: id => id === 'unknown' ? 'Stored title' : '' }
const ctx = { get: key => key === 'sessions' ? sessions : key === 'sessionQuery' ? query : undefined }
const row = id => ({ id, title: 'Old', at: headers.get(id).createdAt, calls: 1, input: 10, output: 5, cacheRead: 1, cacheWrite: 0, reasoning: 0, cost: 1, apiCost: 0.6 })
const today = { date: '2026-10-20', sessions: ['sub', 'nested', 'late', 'b', 'b-child', 'b2', 'b3', 'other', 'unknown'].map(row) }
const saved = structuredClone(today)
const rows = await todaySessionRows(today, config, ctx)
assert.equal(rows.reduce((n, row) => n + row.cost, 0), 9)
assert.equal(rows.find(r => r.id === 'parent').calls, 3)
assert.equal(rows.find(r => r.id === 'unknown').unclassified, true)
assert.equal(rows.find(r => r.id === 'parent').title, 'Renamed')
assert.equal(rows.find(r => r.id === 'unknown').title, 'Stored title')
const group = rows.find(r => r.title === 'Mnemon idle review')
assert.equal(group.calls, 3)
assert.deepEqual(group.runs.map(r => r.id), ['b2', 'b'])
assert.equal(group.runs[1].cost, 2)
assert.equal(rows.find(r => r.title === 'Scheduled check').runs.length, 2)
const separate = await todaySessionRows(today, { ...config, includeSubagentCost: false }, ctx)
assert.equal(separate.find(r => r.id === 'sub').agent, true)
assert.equal(separate.find(r => r.id === 'sub').cost, 1)
assert.equal(separate.find(r => r.title === 'Mnemon idle review').calls, 3)

const root = mkdtempSync(join(tmpdir(), 'cm-extras-'))
try {
  const ledger = { days: { [today.date]: today }, config, path: join(root, 'ledger.json') }
  headers.get('parent').title = 'Updated live'
  const stats = billingStatisticsSchema.parse(await readBillingStatistics(ledger, ctx, { from: today.date, to: today.date }))
  assert.equal(stats.sessions.find(r => r.id === 'parent').title, 'Updated live')
  assert.equal(stats.sessions.find(r => r.title === 'Mnemon idle review').runs[0].at, start + 30)
  assert.equal(stats.sessionCount, rows.length)
  const all = conversationRows(ledger.days, [...headers.values()], true, new Map(), config)
  assert.equal(all.reduce((n, r) => n + r.calls, 0), 9)
  const plain = await getTurnCost(ledger, ctx, 'parent', 1, 3, 'CNY')
  const expanded = await getTurnCost(ledger, ctx, 'parent', 1, 3, 'CNY', true)
  const { extras, ...rest } = expanded
  assert.deepEqual(rest, plain)
  assert.equal(plain.calls.length, 1)
  assert.equal(extras.live, false)
  assert.equal(extras.until, start + 30)
  assert.equal(extras.agents.count, 2, 'only in-turn descendants')
  assert.equal(extras.agents.calls, 2)
  assert.equal(extras.background.count, 2, 'only this workspace and interval')
  assert.equal(extras.background.calls, 3, 'nested task counted in its run')
  assert.equal(extras.background.types.length, 2)
  assert.ok(Math.abs(extras.background.cost - 3 * plain.cost) < 1e-10)
  const client = CLIENT_CONTRIBUTION.descriptors.find(d => d.method === 'getTurnCost').result.create()
  assert.equal(client.parse(turnCostSchema.parse(expanded)).extras.agents.rows.length, 2)
  const next = await getTurnCost(ledger, ctx, 'next', 1, 3, 'USD', true)
  assert.equal(next.extras.live, true)
  assert.equal(next.extras.background.count, 1, 'run at next start only appears on next turn')
  assert.deepEqual(today, saved, 'presentation never changes canonical rows')
} finally { rmSync(root, { recursive: true, force: true }) }

const unusual = { a: undefined, b: [Infinity, null, undefined, false], c: ['a'.repeat(32767) + '🌍\n"'.repeat(50000)] }
const parts = []
writeJsonChunks(unusual, chunk => parts.push(chunk))
assert.equal(parts.join(''), JSON.stringify(unusual))
assert.ok(parts.length > 4 && Math.max(...parts.map(s => s.length)) < 230000)
const loop = {}
loop.self = loop
assert.throws(() => writeJsonChunks(loop, () => {}), /Circular/)
console.log('[ok] live titles, daily/ranking attribution, per-turn agent windows, unique workspace tasks and chunked JSON')
