import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { getSessionListCosts, sessionCostScopes, subagentIds } from '../lib/session-tree.js'
import { localDayKey } from '../lib/store.js'

const child = (id, parentSession) => ({ id, origin: 'subagent', parentSession })
const headers = [
  child('deep', 'mate'), child('other', 'root'), child('mate', 'root'),
  child('grandchild', 'deep'), child('orphan', 'absent'), child('fork', 'root'),
  { header: { id: 'fork', origin: 'fork', parentSession: 'root' } }, child('fork-child', 'fork'),
  child('a', 'b'), child('b', 'a'), child('branch', 'a'), child('leaf', 'branch'),
]
assert.deepEqual([...subagentIds('root', headers)], ['deep', 'other', 'mate', 'grandchild'],
  'preserve directory order, including children listed before parents and overwritten forks')
assert.deepEqual([...subagentIds('root', headers, new Set(['mate']))], ['deep', 'mate', 'grandchild'])
assert.deepEqual([...subagentIds('absent', headers)], ['orphan'])
assert.deepEqual([...subagentIds('fork', headers)], ['fork-child'])
for (const id of ['a', 'b', 'branch']) assert.equal(subagentIds(id, headers).size, 0, 'cycle above ' + id)

const roster = {
  roots: new Map([['root', 'root']]), rooms: new Map([['root', new Set(['root', 'fork'])]]),
  participants: new Set(['root', 'fork']),
}
const directory = { listSessions: () => headers }
const ctx = { get: key => key === 'sessionQuery' ? directory : undefined }
const config = { includeSubagentCost: true }
const rooms = await sessionCostScopes({ config }, ctx, ['root', 'mate'], roster)
assert.deepEqual([...rooms.dsIds], ['root', 'deep', 'other', 'mate', 'grandchild', 'fork', 'fork-child'])
assert.deepEqual([...rooms.scopes.get('mate')], ['mate', 'deep', 'grandchild'])

// A maximum-sized sidebar page with 2,100 entries, 100 leads, and two levels
// of children per lead. No wall-clock threshold: assert the work avoided.
const sessionIds = Array.from({ length: 100 }, (_, i) => 'lead-' + i)
const catalog = sessionIds.flatMap(id => [
  { id }, ...Array.from({ length: 20 }, (_, i) => child(id + '-' + i, i % 2 ? id + '-' + (i - 1) : id)),
])
let listings = 0
const services = {
  sessionQuery: { listSessions() { listings++; return catalog } },
  loader: { entries: () => [{ options: { name: 'ds-bot' }, fiber: { config: { home: fileURLToPath(new URL('./fixtures', import.meta.url)) } } }] },
}
const host = { get: key => services[key] }
const today = localDayKey(Date.now())
const sessions = catalog.map(({ id }) => ({
  id, input: 10, cost: 2, apiCost: 1, calls: 1, costCny: 14, apiCostCny: 7, costEur: 2, apiCostEur: 1,
  get byProviderModel() { assert.fail('sidebar summaries must not expand individual model buckets') },
}))
delete sessions[1].costEur
sessions[1].attempts = { unknown: 1 }
sessions[2].attempts = { retried: { calls: 1, cost: 2, apiCost: 1 } }
const ledger = { config, days: {
  [today]: { sessions },
  get '2000-01-01'() { assert.fail('a today query must not enumerate archived days') },
} }
const list = ids => getSessionListCosts(ledger, host, { sessionIds: ids, period: 'today' })
assert.deepEqual(await list([]), [])
assert.equal(listings, 0)
const totals = await list(sessionIds)
assert.deepEqual(totals.map(row => row.id), sessionIds)
assert.ok(totals.every(row => row.calls === 21 && row.cost === 42 && row.apiCost === 21 && row.found))
assert.deepEqual(totals[0].attempts, { unknown: 1, retried: { calls: 1, cost: 2, apiCost: 1 } })
assert.equal(totals[0].costCny, undefined, 'one missing rate invalidates all frozen amounts')
assert.equal(totals[1].costCny, 294)
assert.equal(totals[1].apiCostEur, 21)
assert.deepEqual((await list(['lead-0-0', 'lead-0', 'lead-0-0'])).map(row => row.calls), [2, 21])
assert.equal(listings, 1)
console.log('[ok] full sidebar page, directory order, room members, detached and cyclic branches, summary-only reads and frozen amounts')
