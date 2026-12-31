import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { sanitizeConfig } from '../lib/store.js'
import { billingStatistics, readBillingStatistics } from '../lib/billing-statistics.js'
import { readSessionHeaders, refreshSessionTitles, groupTaskRows } from '../lib/session-tree.js'
import { billingStatisticsSchema, statisticsQuerySchema } from '../lib/typert.host.js'

let factory
vm.runInNewContext(readFileSync(new URL('../lib/client.statistics.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { factory = value.factory } } },
})
const client = factory(() => ({}))
const usage = n => ({ calls: n, cost: n, apiCost: n / 2, input: 7 * n, cacheRead: 13 * n })
const total = n => ({ ...usage(n), byProviderModel: { 'test:m': usage(n) } })
const query = { from: '2026-08-15', to: '2026-08-15', basis: 'api', provider: 'test', model: 'm', includePreviousWeek: true }
const rows = ['cold', 'child', 'cached', 'live'].map((id, i) => ({ id, title: 'saved-' + id, ...total(4 - i) }))
const ledger = { config: sanitizeConfig({ includeSubagentCost: true }), days: {
  '2026-08-14': { ...total(2), sessions: [] },
  '2026-08-15': { ...total(11), sessions: rows },
} }
const original = JSON.stringify(ledger)
const directory = rows.map(({ id }) => ({ header: { id, cwd: 'test', createdAt: 123, version: 6, isSeeded: false,
  ...(id === 'child' ? { origin: 'subagent', parentSession: 'cold' } : {}) } }))
let releaseDirectory, releaseTitles, notifyBatch
const directoryReady = new Promise(resolve => { releaseDirectory = resolve })
const titleReady = new Promise(resolve => { releaseTitles = resolve })
const titleStarted = new Promise(resolve => { notifyBatch = resolve })
let listings = 0, projected = 'cached title', logPrefix = 'log-', failProjection = false
const batches = [], probes = []
const services = {
  // Isolate these ledger-only cases from any configured DS Bot home.
  loader: { entries: () => [{ options: { name: 'ds-bot' }, fiber: { config: { home: import.meta.filename } } }] },
  sessionQuery: {
    async listSessions() { listings++; await directoryReady; return directory },
    async readTitleSnapshots(ids) {
      batches.push(ids); notifyBatch(); await titleReady
      return ids.map(sessionId => ({ sessionId, status: 'fulfilled', value: { title: { title: logPrefix + sessionId } } }))
    },
  },
  sessions: { get: id => id === 'live' ? { header: { id } } : undefined },
  sessionProjections: {
    getProjections: () => ({ values: { title: 'live title' } }),
    getProjectionsFromCache(header, keys, options) {
      probes.push({ header, keys, options })
      if (header.id === 'cached') return { values: { title: { title: projected } }, meta: { title: { error: failProjection } } }
    },
  },
}
const ctx = { get: key => services[key] }
const read = (extra, options) => readBillingStatistics(ledger, ctx, statisticsQuerySchema.parse({ ...query, ...extra }), options)
const unassigned = await read({ from: '2026-08-14', to: '2026-08-14', background: true })
assert.equal(unassigned.pending, undefined)
assert.equal(unassigned.unassignedCost, 1)
assert.equal(listings, 0, 'no session rows in this period, no directory enumeration')
const preview = await read({ background: true })
assert.equal(preview.pending, 'directory')
assert.deepEqual(preview.sessions, [])
assert.equal(preview.totals.apiCost, 5.5)
assert.equal(preview.previousDays.at(-1).cost, 2)
assert.equal((await read({ background: true })).pending, 'directory')
assert.equal(listings, 1)
releaseDirectory()
const headers = await readSessionHeaders(ctx)
assert.equal('version' in headers[0], false)
const ranking = await read({ deferTitles: true })
assert.equal(ranking.pending, 'titles')
assert.equal(ranking.sessionCount, 3)
assert.deepEqual(ranking.sessions.map(row => row.title), ['saved-cold', 'cached title', 'live title'])
assert.deepEqual(probes.find(p => p.header.id === 'cached'), { header: directory[2].header, keys: ['title'], options: { acceptLowerFormatVersion: true } })
assert.deepEqual(batches, [], 'previews should never replay cold logs')
const first = read()
await titleStarted
const concurrent = read()
await read({ background: true })
releaseTitles()
const full = await first
assert.deepEqual(await concurrent, full)
assert.equal(full.pending, undefined)
assert.equal(full.unassignedCost, 0.5)
assert.deepEqual(full.sessions.map(s => [s.title, s.cost]), [['log-cold', 7], ['cached title', 2], ['live title', 1]])
assert.deepEqual(batches, [['cold']])
for (const stage of [preview, ranking, full]) {
  for (const key of ['totals', 'days', 'previousDays', 'providers', 'modelOptions', 'models', 'unmodeledCost']) assert.deepEqual(stage[key], full[key])
  const parsed = billingStatisticsSchema.parse(stage)
  assert.deepEqual(JSON.parse(JSON.stringify(client.parseStatistics(parsed))), parsed)
}
assert.throws(() => client.parseStatistics({ ...preview, pending: 'other' }))
assert.throws(() => billingStatisticsSchema.parse({ ...preview, pending: 'other' }))
assert.throws(() => statisticsQuerySchema.parse({ ...query, verifyTitles: 'false' }))
assert.deepEqual(await read({ background: true }), full)
assert.equal((await read({ background: true }, { allSessions: true })).pending, undefined)
assert.equal((await read({ background: true, sessionId: 'cold' })).totals.cost, 7)
assert.equal((await read({ background: true, verifyTitles: true })).pending, 'titles')
assert.equal((await read({ verifyTitles: true })).sessions[1].title, 'log-cached')
assert.deepEqual(batches.at(-1), ['cold', 'cached'])
assert.equal((await read()).sessions[1].title, 'log-cached')
const clock = Date.now
try {
  Date.now = () => clock() + 6000
  const relisted = await readSessionHeaders(ctx)
  const checked = await refreshSessionTitles([{ id: 'cached' }], ctx, relisted)
  assert.equal(checked[0].title, 'log-cached', 'an unchanged directory keeps the manual correction')
} finally { Date.now = clock }
// A refresh on an individual conversation goes through sessionCostScopes.
// It must be able to replace the same expired list as a global refresh.
let releaseScope, scopeReads = 0
const heldScope = new Promise(resolve => { releaseScope = resolve })
const scopeService = { listSessions: () => ++scopeReads === 1 ? heldScope : directory }
const scoped = { get: key => key === 'sessionQuery' ? scopeService : key === 'loader' ? services.loader : undefined }
const originalList = readSessionHeaders(scoped)
try {
  Date.now = () => clock() + 16_000
  const renewed = await readBillingStatistics(ledger, scoped, { ...query, sessionId: 'cold', verifyTitles: true })
  assert.equal(renewed.totals.calls, 7)
  assert.equal(scopeReads, 2)
} finally {
  Date.now = clock
  releaseScope([])
  await originalList
}
projected = 'newer title'
assert.equal((await read()).sessions[1].title, projected, 'a new projection wins immediately')
failProjection = true
services.sessionQuery = { ...services.sessionQuery }
logPrefix = 'replacement-'
assert.equal((await read()).sessions[1].title, 'replacement-cached')
assert.equal(listings, 3)
assert.deepEqual(batches.at(-1), ['cold', 'cached'])
assert.equal(JSON.stringify(ledger), original)
// A real zero, a missing price and a partial day in the very same chart.
const free = { ...usage(1), cost: 0, apiCost: 0 }
const config = sanitizeConfig({ prices: { providers: { test: { currency: 'USD', models: {
  free: { cacheMiss: 0, output: 0, cacheHit: 0, cacheWrite: 0, reasoning: 0 },
} } } } })
const mixed = billingStatistics({ config, days: {
  '2026-08-16': { ...free, byProviderModel: { 'test:free': free } },
  '2026-08-17': { ...free, byProviderModel: { 'external:missing': free } },
  '2026-08-18': { ...usage(1), calls: 2, byProviderModel: { 'test:m': usage(1), 'external:missing': free } },
} }, { from: '2026-08-16', to: '2026-08-18' })
const points = client.dailyChartRows(client.parseStatistics(billingStatisticsSchema.parse(mixed)).days, 'api')
assert.deepEqual(Array.from(points, p => [p.unpriced, p.recorded, p.unrated]),
  [[false, true, false], [true, false, false], [true, true, false]])

const freeSession = { ...free, id: 'free', byProviderModel: { 'test:free': free } }
const noRateSession = { ...free, id: 'missing', byProviderModel: { 'external:missing': free } }
const compared = billingStatistics({ config, days: {
  '2026-08-16': freeSession, '2026-08-17': noRateSession,
  '2026-08-18': { ...free, calls: 2, sessions: [freeSession, noRateSession],
    byProviderModel: { ...freeSession.byProviderModel, ...noRateSession.byProviderModel } },
} }, { from: '2026-08-18', to: '2026-08-18', includePreviousWeek: true })
const parse = value => client.parseStatistics(billingStatisticsSchema.parse(value))
assert.deepEqual(Array.from(parse(compared).previousDays, d => d.unpriced), [false, true])
assert.deepEqual(Array.from(parse(compared).sessions, row => row.unpriced), [false, true])
const grouped = groupTaskRows(compared.sessions, { byId: new Map(), tasks: new Map(compared.sessions.map(row =>
  [row.id, { id: row.id, prefix: 'task', label: 'task', workspace: '' }])) })
const task = parse({ ...compared, sessions: grouped, sessionCount: 1 }).sessions[0]
assert.equal(task.unpriced, true)
assert.deepEqual(Array.from(task.runs, run => run.unpriced), [false, true])

// The UI can retry a stalled read after its deadline without starting
// duplicate work on every poll. A late result cannot overwrite the retry.
let finishOldList, finishOldTitle
const oldList = new Promise(resolve => { finishOldList = resolve })
const oldTitle = new Promise(resolve => { finishOldTitle = resolve })
let lists = 0, reads = 0
const slow = {
  listSessions: () => ++lists === 1 ? oldList : directory,
  readTitle: () => ++reads === 1 ? oldTitle : 'recovered',
}
const slowCtx = { get: key => key === 'sessionQuery' ? slow : undefined }
try {
  const staleList = readSessionHeaders(slowCtx)
  Date.now = () => clock() + 16_000
  const fresh = await readSessionHeaders(slowCtx, false, true)
  assert.equal(fresh.length, directory.length)
  finishOldList([])
  assert.equal((await staleList).length, fresh.length)
  const getTitle = verify => refreshSessionTitles([{ id: 'cold' }], slowCtx, fresh, { verify })
  const staleTitle = getTitle(false)
  Date.now = () => clock() + 32_000
  const shared = getTitle(false)
  assert.equal(reads, 1)
  assert.equal((await getTitle(true))[0].title, 'recovered')
  finishOldTitle('outdated')
  await Promise.all([staleTitle, shared])
  assert.equal((await getTitle(false))[0].title, 'recovered')
  assert.equal(reads, 2)
} finally { Date.now = clock }
console.log('[ok] staged statistics, accurate groups, projection identity, shared reads and verified refresh')
