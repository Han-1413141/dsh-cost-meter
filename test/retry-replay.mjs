import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as zlib from 'node:zlib'
import { importLegacyHistory, replaySessionRecords, recomputeLedgerPricingBasis } from '../lib/backfill.js'
import { BILLION_USAGE_EVENT } from '../lib/billion-context-history.js'
import { billingSessionRecord, createSessionRecordSource } from '../lib/session-storage-compat.js'
import { readUsageCache, saveUsageCache } from '../lib/session-usage-cache.js'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'

const config = sanitizeConfig({ peakEnabled: false, prices: { models: { fixture: { cacheHit: 1, cacheMiss: 10, output: 20 } } } })
const id = 'retries', at = new Date(2026, 11, 22, 23, 59, 59).getTime(), next = at + 2000
const day = localDayKey(at), tomorrow = localDayKey(next), key = 'deepseek:fixture'
const header = { id, type: 'session', version: 4, createdAt: at, isSeeded: false }
const request = { type: 'request/header', time: at, data: { header: { config: { provider: 'deepseek', model: 'fixture' } } } }
const row = (type, data = {}, time = at) => ({ type, time, data: { turn: 1, step: 1, ...data } })
const usage = { inputTokens: 32 }
const chunk = inputTokens => row('assistant/chunk', { chunk: { type: 'usage', usage: { inputTokens } } })
const finish = row('assistant/chunk', { chunk: { type: 'finish', reason: { kind: 'error', failure: 'PRIVATE' } } })
const started = row('llm/retry-started'), message = row('assistant/message', { usage })
const missing = row('assistant/attempt'), failed = row('assistant/attempt', { usage })
const log = (...events) => [header, ...[request, ...events].map((e, seq) => ({ ...e, seq }))]
const replay = (records, dates = null) => replaySessionRecords(records, config, dates, true)
const flags = r => r.samples.map(s => [s.buckets.input, !!s.failed, !!s.retry])
const series = log(row('step/start'), failed, started, row('assistant/attempt', { stream: [
  { type: 'text-chunks', texts: ['PRIVATE'.repeat(1000)] },
  { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 8 } } },
  { type: 'chunk', chunk: { type: 'usage', usage } },
] }), missing, message, row('assistant/message', { interrupted: true, step: 2, usage }))
const expected = [[32, true, false], [32, true, true], [32, false, true], [32, true, false]]
function verify(records) {
  const result = replay(records)
  assert.deepEqual(flags(result), expected)
  assert.deepEqual(result.unknownAttempts, [{ sessionId: id, atMs: at, pricedAtMs: at, provider: 'deepseek', model: 'fixture',
    providerKey: key, turn: 1, step: 1, failed: true, retry: true, seed: false }])
  const b = result.days[day][key]
  assert.equal(b.calls, 4)
  assert.equal(b.input, 128)
  assert.equal(b.attempts.failed.calls, 3)
  assert.equal(b.attempts.retried.calls, 1)
  assert.equal(b.attempts.failed.cost + b.attempts.retried.cost, b.cost)
}
verify(series)
verify(series.map(billingSessionRecord))
assert.deepEqual(flags(replay(log(chunk(5), chunk(32), failed, message))), [[32, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(failed, message, message))), [[32, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(failed, started, row('step/start'), message))), [[32, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(row('assistant/attempt', { usage: { inputTokens: 0 } })))), [[0, true, false]])
assert.deepEqual(flags(replay(log(row('assistant/message', { interrupted: true, stream: [{ chunk: { type: 'usage', usage } }] })))), [[32, true, false]])
const wrapped = log(failed, message)
wrapped[1] = { ...request, data: { header: { config: { provider: 'modlens-deepseek', model: 'fixture' } } } }
assert.deepEqual(flags(replay(wrapped)), [[32, true, false], [32, false, true]])
const proxy = row(BILLION_USAGE_EVENT, { usage, startedAtMs: at, requestId: 'test', failed: true, retry: true })
assert.deepEqual(flags(replay(log(proxy, proxy))), [[32, true, true]])
assert.deepEqual(flags(replay(log(chunk(12), row('llm/retry'), started, chunk(8), message))), [[12, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(chunk(12), finish, missing, message))), [[12, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(chunk(12), started, message))), [[12, true, false], [32, false, true]])
assert.deepEqual(flags(replay(log(chunk(12), finish))), [[12, true, false]])
assert.equal(replay(log(finish, missing, row('llm/retry'))).unknownAttempts.length, 1)
assert.equal(replay(log(finish, started, message)).unknownAttempts.length, 1)
assert.equal(replay(log(row('assistant/attempt', { usage: {} }))).unknownAttempts.length, 1)
assert.equal(replay(log(chunk(12), missing)).unknownAttempts.length, 0)
assert.equal(replay(log(row('assistant/message', { interrupted: true }))).unknownAttempts.length, 1)
assert.equal(replay(log(row('llm/retry'), started)).unknownAttempts.length, 0)
assert.equal(replay(log(row('assistant/message'))).unknownAttempts.length, 0)
assert.deepEqual(replay(log(missing)).days, {})
const fork = log(missing, failed, message)
fork[0] = { ...header, isSeeded: true, seedLength: 3 }
const inherited = replay(fork)
assert.equal(inherited.unknownAttempts[0].seed, true)
assert.equal(inherited.days[day][key].attempts, undefined)
assert.equal(inherited.seedDays[day][key].attempts.failed.calls, 1)
const midnight = log(row('step/start'), failed, { ...started, time: next }, { ...message, time: next + 50 })
assert.deepEqual(flags(replay(midnight, new Set([tomorrow]))), [[32, false, true]])
assert.equal(replay(midnight).samples[1].pricedAtMs, next)

const root = await mkdtemp(join(tmpdir(), 'cm-retry-replay-'))
try {
  const dir = join(root, 'project', id)
  await mkdir(dir, { recursive: true })
  const raw = Buffer.from(series.map(e => JSON.stringify(e)).join('\n') + '\n')
  const path = join(dir, 'session.v4.jsonl')
  await writeFile(path, raw)
  const source = createSessionRecordSource({}, root)
  verify(await source.readRecords(id))
  if (zlib.zstdCompressSync) {
    const cut = raw.indexOf(10) + 1
    await writeFile(path + '.zstd', Buffer.concat([zlib.zstdCompressSync(raw.subarray(0, cut)), zlib.zstdCompressSync(raw.subarray(cut))]))
    verify(await source.readRecords(id))
  }
  const sqlite = { name: 'session-persistence-sqlite', async open() {
    return { header, async read(offset) { return { events: series.slice(offset + 1, offset + 3) } } }
  } }
  const db = createSessionRecordSource({ get: name => name === 'sessionPersistence' ? sqlite : undefined }, root)
  const records = await db.readRecords(id)
  verify(records)
  assert.ok(!JSON.stringify(records).includes('PRIVATE'))
  const ledgerPath = join(root, 'ledger.json'), cache = ledgerPath + '.usage-cache'
  await saveUsageCache(ledgerPath, path, 'test-revision', records)
  verify(await readUsageCache(ledgerPath, path, 'test-revision', billingSessionRecord))
  const file = join(cache, (await readdir(cache))[0])
  const stale = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...stale, version: 4 }))
  assert.equal(await readUsageCache(ledgerPath, path, 'test-revision', billingSessionRecord), null)
  const ledger = new Ledger(structuredClone(config), {}, ledgerPath)
  ledger.scheduleWrite = () => {}
  assert.equal((await importLegacyHistory(ledger, root, source)).sessions, 1)
  assert.equal((await importLegacyHistory(ledger, root, source)).sessions, 0)
  const saved = ledger.days[day], oldCost = saved.attempts.failed.cost
  assert.ok(oldCost > 0)
  ledger.config.prices.models.fixture.cacheMiss *= 2
  await recomputeLedgerPricingBasis(ledger, root, undefined, null, true, key, source)
  for (const b of [saved, saved.sessions[0], saved.byProviderModel[key], saved.sessions[0].byProviderModel[key]]) {
    assert.equal(b.attempts.failed.cost, oldCost * 2)
    assert.equal(b.attempts.unknown, 1)
    assert.equal(b.calls, 4)
  }
  const unreported = { listSessions: async () => [{ id }], readRecords: async () => log({ ...missing, time: next }) }
  assert.equal((await importLegacyHistory(ledger, root, unreported)).sessions, 1)
  assert.equal((await importLegacyHistory(ledger, root, unreported)).sessions, 0)
  assert.equal(ledger.days[tomorrow].attempts.unknown, 1)
  assert.equal(ledger.days[tomorrow].calls, 0)
  assert.equal(ledger.days[tomorrow].cost, 0)
  ledger.days = {}
  ledger.historyReset = { id: 'reset', at: next }
  assert.equal((await importLegacyHistory(ledger, root, unreported, { onlySessionIds: new Set([id]) })).sessions, 0)
  const acrossReset = { ...unreported, readRecords: async () => log({ ...missing, time: next }, { ...missing, time: next + 1 }) }
  await importLegacyHistory(ledger, root, acrossReset, { onlySessionIds: new Set([id]) })
  assert.equal(ledger.days[tomorrow].attempts.unknown, 1)
  const racing = { ...unreported, readRecords: async () => { ledger.resetHistory(); return log(missing) } }
  await assert.rejects(importLegacyHistory(ledger, root, racing), /reset during import/)
  assert.deepEqual(ledger.days, {})
} finally {
  await rm(root, { recursive: true, force: true })
}
console.log('失败与重试回放、跨日、继承、日志存储、历史导入及重算通过')
