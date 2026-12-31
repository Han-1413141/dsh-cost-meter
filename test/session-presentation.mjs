import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { getTurnCost } from '../lib/turn-cost.js'
import { readBillingStatistics } from '../lib/billing-statistics.js'
import { todaySessionRows, conversationRows, refreshSessionTitles, readSessionHeaders } from '../lib/session-tree.js'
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
const noSessions = { get() {}, get sessions() { throw Error('sessions without inject') } }
const offline = await todaySessionRows(today, config, noSessions)
assert.equal(offline.length, today.sessions.length, 'missing Cordis injection preserves ledger rows')
assert.equal(offline[0].title, 'Old')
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

// Real DSH 0.3 titles are snapshots. Live projections take precedence, and
// cold sessions share one directory read even when some logs are unavailable.
let batches = 0
const snapshotQuery = {
  readTitleSnapshots: async ids => {
    batches++
    assert.deepEqual(ids, ['cold', 'missing'])
    return [{ sessionId: 'missing', status: 'rejected' },
      { sessionId: 'cold', status: 'fulfilled', value: { title: { title: 'User rename', eventSeq: 42 } } }]
  },
}
const snapshotCtx = { get: key => ({
  sessionQuery: snapshotQuery,
  sessions: { get: id => id === 'live' ? { header: { id } } : undefined },
  sessionProjections: { getProjections: () => ({ values: { title: 'Live projection' } }) },
})[key] }
const stale = ['live', 'cold', 'missing'].map(id => ({ id, title: 'Old' }))
await Promise.all([refreshSessionTitles(stale, snapshotCtx), refreshSessionTitles(structuredClone(stale), snapshotCtx)])
assert.deepEqual(stale.map(row => row.title), ['Live projection', 'User rename', 'Old'])
assert.equal(batches, 1)
const single = { get: key => key === 'sessionQuery' ? { readTitle: async () => ({ title: 'Single snapshot' }) } : undefined }
assert.equal((await refreshSessionTitles([{ id: 'cold' }], single))[0].title, 'Single snapshot')

// A real parent billed yesterday must not become an autonomous owner today.
const past = { date: '2026-10-19', sessions: [{ ...row('parent'), title: 'Archived parent', cost: 23 }] }
const childDay = { date: today.date, sessions: [row('sub')] }
const priorDays = { [past.date]: past, [childDay.date]: childDay }
const coldCtx = { get: key => key === 'sessionQuery' ? { listSessions: () => [headers.get('sub')] } : undefined }
const attributed = await todaySessionRows(childDay, { ...config, backgroundTaskRules: 'par=Scheduled' }, coldCtx, priorDays)
assert.deepEqual(attributed.map(r => [r.id, r.title, r.cost]), [['parent', 'Archived parent', 1]])
// The daily view follows ancestors only. A live reparenting must take effect on
// the next read, and disappear without changing the shared persisted directory.
{
  const child = (id, parentSession) => ({ id, origin: 'subagent', parentSession })
  const chain = Array.from({ length: 128 }, (_, i) => child('node' + i, i ? 'node' + (i - 1) : 'lead'))
  const directory = [
    ...Array.from({ length: 512 }, (_, i) => ({ id: 'other' + i, title: 'Same' })),
    { id: 'lead', title: 'Same' }, { id: 'peer', title: 'Same' }, ...chain,
    child('cycle-a', 'cycle-b'), child('cycle-b', 'cycle-a'),
    child('nested-run', 'daily-run'), child('daily-run', 'sample-owner-daily'),
  ]
  let lists = 0, live = []
  const query = { listSessions: () => { lists++; return directory } }
  const active = { list: () => live }
  const host = { get: key => key === 'sessionQuery' ? query : key === 'sessions' ? active : undefined }
  const ids = ['node127', 'peer', 'cycle-a', 'cycle-b', 'nested-run']
  const day = { date: today.date, sessions: ids.map(id => ({ id, cost: 1, calls: 1 })) }
  const read = () => todaySessionRows(day, config, host, { [day.date]: day })
  const scoped = await readSessionHeaders(host, false, false, ids)
  assert.equal(scoped.length, chain.length + 6, 'unrelated cached headers stay outside daily indexes')
  const initial = await read()
  assert.deepEqual(initial.map(row => row.id), ['lead', 'peer', 'cycle-a', 'cycle-b', 'background:sample-owner-'])
  assert.deepEqual(initial.slice(0, 2).map(row => row.title), ['Same', 'Same'])
  assert.equal(initial.at(-1).runs[0].id, 'daily-run')
  live = [child('node0', 'peer'), { id: 'peer', title: 'Updated' }]
  const moved = await read()
  assert.deepEqual([moved[0].id, moved[0].title, moved[0].calls], ['peer', 'Updated', 2])
  live = []
  assert.deepEqual(await read(), initial)
  assert.deepEqual(await readSessionHeaders(host), directory)
  assert.equal(lists, 1)
}
const off = { days: { [today.date]: today }, config: { ...config, includeSubagentCost: false } }
const drill = sessionId => readBillingStatistics(off, ctx, { sessionId, from: today.date, to: today.date })
assert.equal((await drill('b')).totals.cost, 2, 'a background run still contains its nested calls')
assert.equal((await drill('sub')).totals.cost, 1, 'ordinary subagents keep the global setting')

// One viewport can restore multiple turns at once. Reusing the same agent in
// later turns must not multiply reads or charge its entire lifetime each time.
{
  const reads = new Map(), history = new Map()
  for (const id of ['parent', 'sub', 'nested']) {
    history.set(id, Array.from({ length: 120 }, (_, turn) => events.get(id).map(event => ({
      ...event, seq: event.seq + 4 * turn, time: event.time + 100 * turn, data: { ...event.data, turn },
    }))).flat())
  }
  let lists = 0, dayReads = 0
  const active = { ...sessions, list: () => { lists++; return sessions.list() }, get: id => ({
    header: headers.get(id), snapshotEvents: () => {
      reads.set(id, (reads.get(id) ?? 0) + 1)
      return history.get(id) ?? events.get(id)
    },
  }) }
  const live = { get: key => key === 'sessions' ? active : undefined }
  const ledger = { config: off.config, days: new Proxy(off.days, {
    ownKeys(days) { dayReads++; return Reflect.ownKeys(days) },
  }) }
  const read = i => getTurnCost(ledger, live, 'parent', 4 * i + 1, 4 * i + 3, 'CNY')
  assert.equal((await read(0)).extras, undefined)
  assert.equal(lists + dayReads, 0, 'disabled summaries need no directory or daily currency conversion')
  ledger.config = config
  const batch = await Promise.all(Array.from({ length: 12 }, (_, i) => read(i)))
  assert.equal(lists, 1)
  assert.equal(dayReads, 1)
  for (const id of ['sub', 'nested', 'late']) assert.equal(reads.get(id), 1, id)
  assert.deepEqual([...reads.keys()].sort(), ['late', 'nested', 'parent', 'sub'], 'no peer or background history reads')
  for (const result of batch) {
    assert.equal(result.extras.agents.calls, 2)
    assert.equal(result.extras.agents.cost, 2 * result.cost)
  }
  ledger.historyReset = { at: start + 10 }
  assert.equal((await read(0)).extras, undefined, 'reset invalidates cached child samples')
  assert.equal((await read(119)).extras.agents.calls, 2)
}

// A queued next turn can start in the same millisecond as the previous end.
// An unreported failed call is not a zero-cost call.
{
  const turns = [0, 1].flatMap(turn => events.get('parent').map(row => ({
    ...row, seq: row.seq + 4 * turn, time: row.time + 9 * turn, data: { ...row.data, turn },
  })))
  const child = events.get('sub').map(row => ({ ...row, time: start + 10 }))
  const streams = new Map([['parent', turns], ['sub', child]])
  const local = { list: () => [...streams.keys()].map(id => headers.get(id)),
    get: id => ({ header: headers.get(id), snapshotEvents: () => streams.get(id) }) }
  const live = { get: key => key === 'sessions' ? local : undefined }
  const ledger = { config, days: {} }
  const read = (turn, expanded) => getTurnCost(ledger, live, 'parent', 4 * turn + 1, 4 * turn + 3, 'USD', expanded)
  for (const expanded of [false, true]) {
    assert.equal((await read(1, expanded)).extras.agents.calls, 1)
    assert.equal((await read(0, expanded)).extras?.agents, undefined, 'the shared timestamp belongs only to the next turn')
  }
  streams.set('sub', child.map(row => row.seq === 2 ? { ...row, type: 'assistant/attempt', data: { turn: 0, step: 0 } } : row))
  assert.equal((await read(1, true)).extras.incomplete, true)
  assert.equal((await read(0, true)).extras.incomplete, false)
  streams.set('parent', turns.slice(0, 4))
  streams.set('sub', child)
  assert.equal((await read(0, false)).extras.agents.calls, 1, 'an unshared end time still belongs to this turn')
}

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
  const plain = await getTurnCost({ ...ledger, config: off.config }, ctx, 'parent', 1, 3, 'CNY')
  assert.equal(plain.extras, undefined)
  const summary = await getTurnCost(ledger, ctx, 'parent', 1, 3, 'CNY')
  assert.equal(summary.extras?.agents?.count, 2, 'visible summary includes only descendants active in this turn')
  assert.equal(summary.extras.background, undefined)
  assert.equal(summary.extras.live, undefined)
  const expanded = await getTurnCost(ledger, ctx, 'parent', 1, 3, 'CNY', true)
  const { extras, ...rest } = expanded
  assert.deepEqual(rest, plain)
  assert.deepEqual(summary.extras.agents, extras.agents)
  assert.deepEqual((await getTurnCost({ ...ledger, config: off.config }, ctx, 'parent', 1, 3, 'CNY', true)).extras, extras)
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
  assert.equal(client.parse(turnCostSchema.parse(summary)).extras.agents.count, 2)
  assert.equal(client.parse(turnCostSchema.parse(expanded)).extras.agents.rows.length, 2)
  const next = await getTurnCost(ledger, ctx, 'next', 1, 3, 'USD', true)
  assert.equal(next.extras.live, true)
  assert.equal(next.extras.background.count, 1, 'run at next start only appears on next turn')
  assert.deepEqual(today, saved, 'presentation never changes canonical rows')
  // The same time boundary and descendants must survive a host restart.
  const previousHome = process.env.DSH_HOME
  try {
    process.env.DSH_HOME = root
    for (const [id, header] of headers) {
      const dir = join(root, 'sessions', 'project', id)
      mkdirSync(dir, { recursive: true })
      const records = [{ type: 'session', ...header }, ...events.get(id)]
      writeFileSync(join(dir, 'session.jsonl'), records.map(event => JSON.stringify(event)).join('\n') + '\n')
    }
    const disk = { get: key => key === 'sessionQuery' ? query : undefined }
    const replay = await getTurnCost(ledger, disk, 'parent', 1, 3, 'CNY', true)
    assert.deepEqual(replay.extras, extras)
    assert.deepEqual((await getTurnCost(ledger, disk, 'parent', 1, 3, 'CNY')).extras.agents, extras.agents)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  }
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
