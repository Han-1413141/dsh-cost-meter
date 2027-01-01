import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as zlib from 'node:zlib'
import { importLegacyHistory, replaySessionRecords, recomputeLedgerPricingBasis, repairRetryHistory, restoreDailyModelUsage } from '../lib/backfill.js'
import { BILLION_USAGE_EVENT } from '../lib/billion-context-history.js'
import { billingSessionRecord, createSessionRecordSource } from '../lib/session-storage-compat.js'
import { readUsageCache, saveUsageCache } from '../lib/session-usage-cache.js'
import { Ledger, localDayKey, sanitizeConfig } from '../lib/store.js'
import { makeCostUsageProjection } from '../lib/cost-usage-projection.js'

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
{
  const projection = makeCostUsageProjection({ config })
  const fold = (events, initial = projection.init(header, 0)) => events.reduce(projection.apply, initial)
  const interrupted = row('assistant/message', { interrupted: true, usage })
  const aborted = row('assistant/chunk', { chunk: { type: 'finish', reason: { kind: 'aborted' } } })
  const empty = row('assistant/chunk', { chunk: { type: 'usage', usage: {} } })
  for (const [expected, ...events] of [
    [32, chunk(12), chunk(32), empty],
    [0, chunk(12), chunk(0)],
    [32, chunk(12), finish, message],
    [64, chunk(12), finish, message, chunk(32), message],
    [32, chunk(12), finish, empty, failed],
    [44, chunk(12), finish, missing, message],
    [44, chunk(12), finish, started, chunk(32), message],
    [44, chunk(12), aborted, chunk(24), chunk(32), message],
    [64, chunk(32), finish, chunk(32), message],
    [64, chunk(32), interrupted, chunk(32), message],
    [64, interrupted, row('step/start'), message],
    [64, interrupted, message],
    [64, chunk(12), interrupted, message],
    [44, chunk(12), row('assistant/message', { interrupted: true }), message],
    [64, chunk(12), finish, message, message],
    [32, message, message],
  ]) {
    const records = log(...events)
    const projected = fold(records.slice(1))
    const recorded = replay(records).days[day][key]
    assert.equal(recorded.input, expected)
    assert.equal(projected.totals.input, expected)
    assert.equal(projected.byProviderModel[key].input, expected)
    assert.ok(Math.abs(projected.totals.cost - recorded.cost) < 1e-12)
  }
  // A v16 checkpoint without the new optional flag can carry unavailable history.
  const legacy = projection.stateSchema.parse(JSON.parse(JSON.stringify(fold(log(chunk(10)).slice(1)))))
  assert.equal(Object.hasOwn(legacy.last, 'failed'), false)
  assert.equal(fold([finish, chunk(32), message], legacy).totals.input, 42)
  assert.equal(legacy.totals.input, 10)
}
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
  const logs = join(root, 'retry-logs'), retryFolder = join(logs, 'project', id)
  await mkdir(retryFolder, { recursive: true })
  const writeLog = events => writeFile(join(retryFolder, 'session.v4.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  const bookFor = (name, conf = config) => new Ledger(structuredClone(conf), {}, join(root, name + '.json'))
  const charge = (book, input, time) => book.account({ input }, 'fixture', id, time, 'deepseek')
  const restore = (book, date) => restoreDailyModelUsage(book.path, logs, { date, model: key, apply: true })
  const overnight = log(row('step/start'), row('assistant/attempt', { usage: { inputTokens: 15 } }),
    { ...started, time: next }, row('assistant/message', { usage: { inputTokens: 70 } }, next + 1))
  await writeLog(overnight)
  // v1.9.131 imported both receipts on the first step's date.
  const old = bookFor('old')
  charge(old, 15, at)
  charge(old, 70, at)
  old.flush(5000)
  const original = await readFile(old.path)
  await assert.rejects(restore(old, tomorrow), /重试时间或历史归属/)
  assert.equal((await importLegacyHistory(old, logs)).sessions, 0)
  assert.equal(old.sumDays().input, 85)
  assert.equal(old.days[tomorrow], undefined)
  assert.deepEqual(await readFile(old.path), original)
  await old.close()
  for (const partial of [false, true]) {
    const fresh = bookFor('session-' + partial)
    if (partial) charge(fresh, 15, at)
    assert.equal((await importLegacyHistory(fresh, logs)).sessions, partial ? 1 : 2)
    assert.equal(fresh.days[day].input, 15)
    assert.equal(fresh.days[tomorrow].input, 70)
    assert.equal(fresh.days[tomorrow].attempts.retried.calls, 1)
    assert.equal((await importLegacyHistory(fresh, logs)).sessions, 0)
    await fresh.close()
  }
  const reset = bookFor('reset')
  reset.historyReset = { id: 'reset', at }
  await importLegacyHistory(reset, logs, null, { onlySessionIds: new Set([id]) })
  assert.equal(reset.days[day], undefined)
  assert.equal(reset.days[tomorrow].input, 70)
  await reset.close()

  // An unmarked resend spanning a peak change cannot be priced from its first
  // attempt. An explicit, chronological retry start makes that rate verifiable.
  const boundary = new Date(2026, 11, 22, 14).getTime()
  const start = new Date(boundary).getUTCHours() + new Date(boundary).getUTCMinutes() / 60
  const offPeak = { cacheHit: 1, cacheMiss: 10, output: 20 }
  const rates = sanitizeConfig({ peakEnabled: true, prices: { models: { fixture: {
    ...offPeak, peakSchedule: 'daily', peakWindows: [{ start, end: (start + 1) % 24 }],
    offPeak, peak: { ...offPeak, cacheMiss: 30 },
  } } } })
  const peak = bookFor('peak', rates)
  charge(peak, 15, boundary - 3000)
  peak.flush(5000)
  const pristine = await readFile(peak.path)
  const resend = (...markers) => [
    { ...header, createdAt: boundary - 4000 }, { ...request, time: boundary - 3500, seq: 0 },
    ...[row('step/start', {}, boundary - 3000), row('assistant/attempt', { usage: { inputTokens: 15 } }, boundary - 2000),
      ...markers, row('assistant/message', { usage: { inputTokens: 70 } }, boundary + 1000)].map((e, i) => ({ ...e, seq: i + 1 })),
  ]
  for (const events of [resend(), resend({ ...started, time: boundary - 2500 })]) {
    await writeLog(events)
    await assert.rejects(restore(peak, day), /重试时间或历史归属/)
    assert.equal((await repairRetryHistory(peak, logs, null, { apply: true })).applied, false)
    assert.deepEqual(await readFile(peak.path), pristine)
  }
  await writeLog(resend())
  const flat = bookFor('flat')
  charge(flat, 15, boundary - 3000)
  flat.flush(5000)
  assert.equal((await repairRetryHistory(flat, logs)).recovered, 1)
  assert.equal((await restore(flat, day)).addedCalls, 1)
  await flat.close()
  await writeLog(resend({ ...started, time: boundary }))
  const preview = await repairRetryHistory(peak, logs)
  assert.equal(preview.recovered, 1)
  assert.equal(preview.cost, 70 * 30 / 1e6)
  assert.equal((await restore(peak, day)).addedCalls, 1)
  const updated = JSON.parse(await readFile(peak.path))
  assert.equal(updated.days[day].attempts.retried.cost, preview.cost)
  assert.equal((await restore(peak, day)).addedCalls, 0)
  await peak.close()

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
  await writeFile(file, JSON.stringify({ ...stale, version: 5 }))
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
