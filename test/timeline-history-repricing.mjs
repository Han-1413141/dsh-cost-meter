import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Ledger, sanitizeConfig, defaultConfig, localDayKey } from '../lib/store.js'
import { recomputeLedgerPricingBasis, replaySessionRecords } from '../lib/backfill.js'
import { createSessionRecordSource, billingSessionRecord } from '../lib/session-storage-compat.js'
import { createPricingHistory } from '../lib/billing-history.js'

const near = (actual, expected, label = '') => assert.ok(Math.abs(actual - expected) < 1e-9, label + ': ' + actual + ' != ' + expected)
const KEY = 'openai-codex:fixture-timeline-report-model', MODEL = 'fixture-timeline-report-model', PROVIDER = 'openai-codex'
const TARGET = 'session-timeline-target', LONG = 'session-timeline-long-tier'
const FX_AT = 1797385600639, FX_CNY = 6.6806, FX_EUR = 0.92421
const TARGET_CREATED = 1797386182859
const root = mkdtempSync(join(tmpdir(), 'cm-timeline-reprice-'))
const sessions = join(root, 'sessions')
const EMPTY_FS = { existsSync: () => false, readFileSync: () => { throw new Error('ENOENT') }, readdirSync: () => [] }
const TEST_DETECT = { fs: EMPTY_FS, env: {}, homeDir: '' }
const source = createSessionRecordSource({ get: () => undefined }, sessions, TEST_DETECT)
const baseConfig = defaultConfig()
const fxRates = { ...baseConfig.fxRates, CNY: FX_CNY, EUR: FX_EUR }
// Explicit synthetic fixture quote; the test must not rely on a built-in catalog entry.
const RATES = { input: 8, output: 40, cacheRead: 0.4, longContextAboveInputTokens: 272000 }
const pricedPrices = structuredClone(baseConfig.prices)
pricedPrices.providers.openai.models[MODEL] = { cacheMiss: RATES.input, cacheHit: RATES.cacheRead, output: RATES.output,
  longContext: { aboveInputTokens: RATES.longContextAboveInputTokens, cacheMiss: RATES.input * 2, cacheHit: RATES.cacheRead * 2, output: RATES.output * 2 } }
const pricedConfig = sanitizeConfig({ ...baseConfig, codexQuotaEnabled: true, currency: 'CNY', exchangeRate: FX_CNY, exchangeRateAuto: false,
  hideOfficialBalance: true, goQuota: { enabled: false }, balance: { display: 'off' }, fxRates, prices: pricedPrices })
const unpricedPrices = structuredClone(pricedConfig.prices)
delete unpricedPrices.providers.openai.models[MODEL]
const unpricedConfig = sanitizeConfig({ ...pricedConfig, prices: unpricedPrices })

const makeHistory = () => {
  const history = createPricingHistory(unpricedConfig, true)
  const first = Object.keys(history.fxChanges)[0]
  history.fxChanges[first] = { ...history.fxChanges[first], at: 0, sequence: 0, rates: { USD: 1, CNY: 7, EUR: 0.92 } }
  history.fxChanges['fx-change-2026-12-16'] = { at: FX_AT, sequence: 1, rates: { USD: 1, CNY: FX_CNY, EUR: FX_EUR } }
  return history
}
const usageOf = usage => ({ inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead,
  cacheWriteTokens: 0, reasoningTokens: 0 })
const splitTokens = (totals, count) => {
  const rows = Array.from({ length: count }, () => ({}))
  for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']) {
    const total = totals[field] ?? 0, base = Math.floor(total / count), remainder = total % count
    for (let i = 0; i < count; i++) rows[i][field] = base + (i < remainder ? 1 : 0)
  }
  return rows
}
const sumTokens = rows => rows.reduce((out, row) => {
  for (const field of ['input', 'output', 'cacheRead']) out[field] += row[field]
  return out
}, { input: 0, output: 0, cacheRead: 0 })
const writeSession = (id, records) => {
  const dir = join(sessions, 'project', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'session.jsonl'), records.map(row => JSON.stringify(row)).join('\n') + '\n')
}
const timelineRequest = (id, seq, time, extra = {}) => ({
  type: 'plugin:timeline/request', seq, time, ignorable: true,
  data: { version: 1, sessionId: extra.sessionId ?? TARGET, id, contextSeq: 368, prefixLength: 0,
    request: { provider: PROVIDER, model: MODEL, purpose: extra.purpose ?? 'timeline-report',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'PRIVATE-TIMELINE-MESSAGES-' + id }] }],
      maxTokens: 4096, ...(extra.system ? { system: extra.system } : {}) } },
})
const timelineReport = (id, seq, time, sourceKind = 'model') => ({
  type: 'plugin:timeline/report', seq, time, ignorable: true,
  data: { version: 1, sessionId: TARGET,
    report: { id, level: 0, start: TARGET_CREATED, end: time - 1, policy: '[900000,4,4]', children: [],
      source: sourceKind, toolCount: 20, covered: 20, contextSeq: 368, workMs: 306840, createdAt: time,
      summary: { progress: ['PRIVATE-TIMELINE-SUMMARY-' + id], uncertainties: [], userActions: [] } } },
})

const TARGET_TOTALS = { input: 90292, output: 11704, cacheRead: 1876979 }
const TARGET_FIXED = [
  { time: 1797399438352, turn: 6, step: 1, usage: { input: 2379, output: 75, cacheRead: 57984 } },
  { time: 1797399456258, turn: 6, step: 2, usage: { input: 621, output: 544, cacheRead: 60360 } },
]
const targetCalls = () => {
  const rest = { input: TARGET_TOTALS.input - 2379 - 621, output: TARGET_TOTALS.output - 75 - 544,
    cacheRead: TARGET_TOTALS.cacheRead - 57984 - 60360 }
  const parts = splitTokens(rest, 34), start = 1797386184000, end = 1797399420000
  const calls = parts.map((usage, i) => ({ time: start + Math.floor(i * (end - start) / 34), turn: 2, step: i + 1, usage }))
  calls.push(...TARGET_FIXED)
  calls.sort((a, b) => a.time - b.time)
  return calls
}
const TARGET_TITLE_TIMES = [1797386222579, 1797386290057, 1797386447990, 1797386805856, 1797399430879, 1797399470267]
const TARGET_TITLE_SEQS = [21, 40, 254, 353, 369, 392]
const TARGET_MISSING = [3108, 636, 59415]
const targetMissingTimes = [...TARGET_TITLE_TIMES, 1797399430888, 1797399449210].sort((a, b) => a - b)

function buildTargetRecords() {
  const records = [{ type: 'session', version: 4, id: TARGET, createdAt: TARGET_CREATED, cwd: '/work/project',
    isSeeded: false, delegationDepth: 0, agentPreset: 'default' }]
  const calls = targetCalls()
  for (const [i, call] of calls.entries()) records.push({
    type: 'assistant/message', seq: 1000 + i, time: call.time,
    data: { turn: call.turn, step: call.step, usage: usageOf(call.usage),
      message: { content: [{ type: 'text', text: 'PRIVATE-TARGET-MESSAGE-' + i }], source: { provider: PROVIDER, model: MODEL } },
      stream: [{ chunk: { type: 'usage', usage: usageOf(call.usage) } }, { chunk: { type: 'text-delta', text: 'PRIVATE-TARGET-STREAM-' + i } }] },
  })
  for (const [i, time] of TARGET_TITLE_TIMES.entries()) records.push({
    type: 'session/title-llm-request', seq: TARGET_TITLE_SEQS[i], time,
    data: { route: { provider: PROVIDER, model: MODEL }, system: 'PRIVATE-TITLE-SYSTEM-' + i },
  })
  records.push(timelineRequest('report-9165d29b56c4479e', 370, 1797399430888, {
    system: 'PRIVATE-TIMELINE-SYSTEM-1', sessionId: TARGET,
  }))
  records.push(timelineReport('report-9165d29b56c4479e', 379, 1797399449199))
  records.push(timelineRequest('report-dc99fd4706a347d1', 380, 1797399449210, { sessionId: TARGET }))
  records.push(timelineReport('report-dc99fd4706a347d1', 384, 1797399457138))
  // A copied request row with another seq but the same id/time/route must count once.
  records.push({ ...structuredClone(records.find(row => row.type === 'plugin:timeline/request' && row.seq === 370)), seq: 371 })
  records.push(timelineRequest('report-failed', 386, 1797399459000, { sessionId: TARGET }))
  records.push({ type: 'plugin:timeline/failure', seq: 387, time: 1797399459001,
    data: { version: 1, sessionId: TARGET, id: 'report-failed', message: 'PRIVATE-TIMELINE-FAILURE' } })
  records.push(timelineRequest('report-other-purpose', 388, 1797399459500, { purpose: 'other-purpose', sessionId: TARGET }))
  records.push(timelineReport('report-other-purpose', 389, 1797399459600))
  records.push({ type: 'plugin:timeline/report', seq: 390, time: 1797399459700,
    data: { version: 1, sessionId: TARGET, report: { id: 'report-no-activity', source: 'no-activity' } } })
  records.push({ type: 'assistant/private-op', seq: 500, time: 1797399475000, data: { text: 'PRIVATE-UNKNOWN-EVENT' } })
  records.sort((a, b) => a.time - b.time || (a.seq ?? 0) - (b.seq ?? 0))
  return records
}
function accountTarget(ledger) {
  for (const call of targetCalls()) ledger.account(call.usage, MODEL, TARGET, call.time, PROVIDER)
  const missing = splitTokens({ input: TARGET_MISSING[0], output: TARGET_MISSING[1], cacheRead: TARGET_MISSING[2] }, 8)
  for (const [i, time] of targetMissingTimes.entries()) ledger.account(missing[i], MODEL, TARGET, time, PROVIDER)
}

const LONG_REPLAY = { input: 1022221, output: 56377, cacheRead: 19297536 }
const LONG_MISSING = { input: 323219, output: 1415, cacheRead: 24320 }
const LONG_BASE = Date.parse('2026-12-14T00:00:00Z')
const LONG_TITLE_TIMES = [1797205735915, 1797206866654, 1797208937757, 1797209578436]
const LONG_TITLE_SEQS = [360, 1357, 1485, 2072]
const LONG_TIMELINE = [
  [361, 1797205735928, 'report-b-1', 362, 1797205740000],
  [375, 1797205743134, 'report-b-2', 376, 1797205744000],
  [393, 1797205749058, 'report-b-3', 394, 1797205750000],
  [1310, 1797206655205, 'report-b-4', 1311, 1797206656000],
  [1486, 1797208937794, 'report-b-5', 1487, 1797208938500],
  [1951, 1797209358829, 'report-b-6', 1952, 1797209359500],
]
const LONG_MISSING_TIMES = [...LONG_TITLE_TIMES, ...LONG_TIMELINE.map(row => row[1])].sort((a, b) => a - b)
const longCalls = () => {
  const parts = splitTokens(LONG_REPLAY, 134), start = 1797206400000, end = 1797210000000
  return parts.map((usage, i) => ({ time: start + Math.floor(i * (end - start) / 134), turn: 2, step: i + 1, usage }))
}
const FLASH_USAGE = { input: 100000, output: 10000, cacheRead: 50000 }
function buildLongRecords() {
  const records = [{ type: 'session', version: 4, id: LONG, createdAt: Date.parse('2026-11-29T04:00:00Z'), cwd: '/work/project', isSeeded: false }]
  for (const [i, call] of longCalls().entries()) records.push({
    type: 'assistant/message', seq: 3000 + i, time: call.time,
    data: { turn: call.turn, step: call.step, usage: usageOf(call.usage),
      message: { source: { provider: PROVIDER, model: MODEL }, content: [{ type: 'text', text: 'private long message' }] } },
  })
  records.push({ type: 'assistant/message', seq: 3500, time: 1797206500000,
    data: { turn: 9, step: 1, usage: usageOf(FLASH_USAGE), message: { source: { provider: 'deepseek-official', model: 'deepseek-flash' } } } })
  for (const [i, time] of LONG_TITLE_TIMES.entries()) records.push({
    type: 'session/title-llm-request', seq: LONG_TITLE_SEQS[i], time, data: { route: { provider: PROVIDER, model: MODEL } },
  })
  for (const [requestSeq, requestTime, id, reportSeq, reportTime] of LONG_TIMELINE) {
    records.push(timelineRequest(id, requestSeq, requestTime, { sessionId: LONG }))
    records.push({ ...timelineReport(id, reportSeq, reportTime), data: { version: 1, sessionId: LONG,
      report: { ...timelineReport(id, reportSeq, reportTime).data.report, start: LONG_BASE, summary: { progress: ['private long report'], uncertainties: [], userActions: [] } } } })
  }
  records.sort((a, b) => a.time - b.time || (a.seq ?? 0) - (b.seq ?? 0))
  return records
}
function accountLong(ledger) {
  for (const call of longCalls()) ledger.account(call.usage, MODEL, LONG, call.time, PROVIDER)
  const missing = splitTokens(LONG_MISSING, 10)
  for (const [i, time] of LONG_MISSING_TIMES.entries()) ledger.account(missing[i], MODEL, LONG, time, PROVIDER)
  ledger.account(FLASH_USAGE, 'deepseek-flash', LONG, 1797206500000, 'deepseek-official')
}

const replayedCost = (90292 * RATES.input + 11704 * RATES.output + 1876979 * RATES.cacheRead) / 1e6
const expectedTotal = (93400 * RATES.input + 12340 * RATES.output + 1936394 * RATES.cacheRead) / 1e6
const expectedMissing = (TARGET_MISSING[0] * RATES.input + TARGET_MISSING[1] * RATES.output + TARGET_MISSING[2] * RATES.cacheRead) / 1e6

let ledger, reopened
// These timestamps span midnight UTC but belong to a single billing day in the original profile.
const originalTimeZone = process.env.TZ
try {
  process.env.TZ = 'Asia/Shanghai'
  const targetRecords = buildTargetRecords(), longRecords = buildLongRecords()
  writeSession(TARGET, targetRecords)
  writeSession(LONG, longRecords)

  // The real adapter must retain only the minimal Timeline billing fields and never message bodies.
  const targetSourceRecords = await source.readRecords(TARGET)
  assert.ok(targetSourceRecords.some(row => row.type === 'plugin:timeline/request'))
  assert.ok(targetSourceRecords.some(row => row.type === 'plugin:timeline/report'))
  assert.ok(targetSourceRecords.some(row => row.type === 'plugin:timeline/failure'))
  assert.ok(!JSON.stringify(targetSourceRecords).includes('PRIVATE-'))
  const keptRequest = targetSourceRecords.find(row => row.type === 'plugin:timeline/request' && row.seq === 370)
  assert.deepEqual(Object.keys(keptRequest.data).sort(), ['id', 'request'])
  assert.deepEqual(Object.keys(keptRequest.data.request).sort(), ['model', 'provider', 'purpose'])
  assert.equal(keptRequest.data.request.purpose, 'timeline-report')
  const keptReport = targetSourceRecords.find(row => row.type === 'plugin:timeline/report' && row.seq === 379)
  assert.deepEqual(keptReport.data, { report: { id: 'report-9165d29b56c4479e', source: 'model' } })
  const keptFailure = targetSourceRecords.find(row => row.type === 'plugin:timeline/failure')
  assert.deepEqual(keptFailure.data, { id: 'report-failed' })
  const keptMessage = targetSourceRecords.find(row => row.type === 'assistant/message')
  assert.equal(keptMessage.data.message.content, undefined)
  assert.equal(keptMessage.data.stream, undefined)
  assert.equal(billingSessionRecord({ type: 'plugin:timeline/request', seq: 1, time: 1, data: { id: 'x', request: { provider: PROVIDER, model: MODEL, purpose: 'other-purpose' } } }), null)
  assert.equal(billingSessionRecord({ type: 'plugin:timeline/report', seq: 1, time: 1, data: { report: { id: '' } } }), null)

  // Paired successful model reports become missing-call evidence; failed, duplicate, wrong-purpose and seeded rows do not.
  const missing = new Map()
  const missingReplay = replaySessionRecords(targetRecords, pricedConfig, null, false, missing)
  const missingTimes = missing.get(JSON.stringify([TARGET, localDayKey(TARGET_CREATED), KEY]))
  assert.deepEqual([...missingTimes].sort((a, b) => a - b), targetMissingTimes)
  assert.equal(missingReplay.days[localDayKey(TARGET_CREATED)][KEY].calls, 36)
  const repairMissing = new Map()
  const repairAt = Date.parse('2026-12-16T04:00:00Z')
  const repairRecords = [{ type: 'session', id: 'repair', version: 4, createdAt: repairAt, isSeeded: false },
    timelineRequest('report-repair', 1, repairAt + 10, { sessionId: 'repair' }),
    timelineRequest('report-repair', 2, repairAt + 20, { sessionId: 'repair' }),
    timelineReport('report-repair', 3, repairAt + 30)]
  replaySessionRecords(repairRecords, pricedConfig, null, false, repairMissing)
  assert.deepEqual(repairMissing.get(JSON.stringify(['repair', localDayKey(repairAt), KEY])), [repairAt + 10, repairAt + 20],
    'format repair writes two real requests under one report id')
  const failedWithReport = new Map()
  const failedRecords = [{ type: 'session', id: 'failed', version: 4, createdAt: repairAt, isSeeded: false },
    timelineRequest('report-failure', 1, repairAt + 10, { sessionId: 'failed' }),
    timelineReport('report-failure', 2, repairAt + 11),
    { type: 'plugin:timeline/failure', seq: 3, time: repairAt + 12, data: { id: 'report-failure', message: 'failed after report' } }]
  replaySessionRecords(failedRecords, pricedConfig, null, false, failedWithReport)
  assert.equal(failedWithReport.has(JSON.stringify(['failed', localDayKey(repairAt), KEY])), false,
    'a failure record excludes its report request')

  const seededAt = Date.parse('2026-12-16T04:00:00Z')
  const seededHeader = { type: 'session', id: 'seeded', version: 4, createdAt: seededAt, isSeeded: true, seedLength: 4 }
  const seededRecords = [seededHeader,
    timelineRequest('report-seeded', 0, seededAt + 10, { sessionId: 'seeded' }), timelineReport('report-seeded', 1, seededAt + 11),
    { type: 'plugin:timeline/failure', seq: 2, time: seededAt + 12, data: { id: 'report-own' } },
    { type: 'session/title-llm-request', seq: 3, time: seededAt + 13, data: { route: { provider: PROVIDER, model: MODEL } } },
    { type: 'session/title-llm-request', seq: 4, time: seededAt + 20, data: { route: { provider: PROVIDER, model: MODEL } } },
    timelineRequest('report-own', 5, seededAt + 21, { sessionId: 'seeded' }),
    { ...timelineReport('report-own', 6, seededAt + 22), data: { version: 1, sessionId: 'seeded', report: { id: 'report-own', source: 'model' } } },
  ]
  const seededMissing = new Map()
  replaySessionRecords(seededRecords, pricedConfig, null, false, seededMissing)
  assert.deepEqual(seededMissing.get(JSON.stringify(['seeded', localDayKey(seededAt), KEY])), [seededAt + 20, seededAt + 21])

  const ledgerPath = join(root, 'ledger.json')
  ledger = new Ledger(unpricedConfig, {}, ledgerPath, [], { pricingHistory: makeHistory() })
  ledger.scheduleWrite = () => {}
  accountTarget(ledger)
  accountLong(ledger)
  assert.equal(ledger.days[localDayKey(TARGET_CREATED)].sessions.find(row => row.id === TARGET).calls, 44)
  assert.equal(ledger.days[localDayKey(TARGET_CREATED)].sessions.find(row => row.id === TARGET).cost, 0)
  const beforeLong = structuredClone(ledger.days[localDayKey(LONG_TITLE_TIMES[0])])
  ledger.config = pricedConfig

  const sourceRecords = await source.readRecords(TARGET)
  assert.equal(sourceRecords.filter(row => row.type === 'plugin:timeline/request' && row.seq === 370).length, 1)
  assert.equal(sourceRecords.filter(row => row.type === 'plugin:timeline/request' && row.seq === 371).length, 1)
  const first = await recomputeLedgerPricingBasis(ledger, sessions, undefined, null, true, KEY, source)
  assert.equal(first.recostedSessions, 1)
  assert.equal(first.skippedSessions, 1)
  assert.equal(first.recostedDays, 1)
  near(first.before, 0, 'before')
  near(first.after, expectedTotal, 'after')
  near(first.beforeCny, 0, 'beforeCny')
  near(first.afterCny, expectedTotal * FX_CNY, 'afterCny')
  assert.equal(first.skippedDetails.length, 1)
  assert.equal(first.skippedDetails[0].sessionId, LONG)
  assert.equal(first.skippedDetails[0].date, localDayKey(LONG_TITLE_TIMES[0]))
  assert.equal(first.skippedDetails[0].model, KEY)
  assert.equal(first.skippedDetails[0].reason, 'auxiliaryUsage')
  assert.deepEqual(Object.fromEntries(first.skippedDetails[0].fields.map(row => [row.field, row.ledger - row.log])),
    { input: 323219, output: 1415, cacheRead: 24320, calls: 10 })

  const targetDay = ledger.days[localDayKey(TARGET_CREATED)]
  const row = targetDay.sessions.find(item => item.id === TARGET)
  const bucket = row.byProviderModel[KEY], dayBucket = targetDay.byProviderModel[KEY]
  near(row.cost, expectedTotal, 'row cost')
  near(row.apiCost, 0, 'row apiCost')
  near(row.costCny, expectedTotal * FX_CNY, 'row costCny')
  near(row.apiCostCny, 0, 'row apiCostCny')
  near(row.costEur, expectedTotal * FX_EUR, 'row costEur')
  near(row.apiCostEur, 0, 'row apiCostEur')
  near(dayBucket.cost, expectedTotal, 'day model cost')
  assert.equal(dayBucket.apiCost, 0, 'API=0 stays plan')
  near(bucket.cost, expectedTotal, 'session model cost')
  near(bucket.costCny, expectedTotal * FX_CNY, 'session model costCny')
  assert.equal(bucket.apiCost, 0, 'session model apiCost')
  assert.equal(bucket.cost - replayedCost > 0, true)
  near(bucket.cost - replayedCost, expectedMissing, 'missing cost diff')
  for (const [owner, label] of [[row, 'row'], [dayBucket, 'day'], [bucket, 'bucket']]) {
    for (const [field, value] of Object.entries({ input: 93400, output: 12340, cacheRead: 1936394, cacheWrite: 0, reasoning: 0 })) {
      assert.equal(owner[field], value, label + ' ' + field + ' preserved')
    }
  }
  assert.equal(row.calls, 44, 'ledger call count preserved')
  assert.equal(dayBucket.calls, 44, 'day model call count preserved')
  assert.deepEqual(ledger.days[localDayKey(LONG_TITLE_TIMES[0])], beforeLong, 'long-context session and other model preserved')

  const second = await recomputeLedgerPricingBasis(ledger, sessions, undefined, null, true, KEY, source)
  assert.equal(second.recostedSessions, 1)
  assert.equal(second.skippedSessions, 1)
  near(second.before, expectedTotal, 'repeat before')
  near(second.after, expectedTotal, 'repeat after idempotent')
  near(ledger.days[localDayKey(TARGET_CREATED)].sessions.find(item => item.id === TARGET).cost, expectedTotal, 'repeat stored cost')
  assert.deepEqual(ledger.days[localDayKey(LONG_TITLE_TIMES[0])], beforeLong, 'repeat preserves long-context session')

  delete ledger.scheduleWrite
  ledger.scheduleWrite()
  ledger.flush()
  ledger.close()
  ledger = null
  reopened = Ledger.load(ledgerPath)
  near(reopened.days[localDayKey(TARGET_CREATED)].sessions.find(item => item.id === TARGET).cost, expectedTotal, 'persisted cost')
  assert.equal(reopened.days[localDayKey(TARGET_CREATED)].sessions.find(item => item.id === TARGET).apiCost, 0, 'persisted API=0')
  const revisions = Object.values(reopened.pricingHistory.revisions).filter(entry => entry.sessionId === TARGET && entry.model === KEY)
  assert.ok(revisions.length > 0, 'persisted model-scoped revision')
  near(revisions.at(-1).after.cost, expectedTotal, 'revision after cost')
  assert.equal(revisions.at(-1).after.apiCost, 0, 'revision after API=0')
  const third = await recomputeLedgerPricingBasis(reopened, sessions, undefined, null, true, KEY, source)
  assert.equal(third.recostedSessions, 1)
  assert.equal(third.skippedSessions, 1)
  near(third.after, expectedTotal, 'restart reprice idempotent')

  // A Timeline request whose call is already present as logged usage is not double-counted:
  // the extra missing-call time makes the strict call-gap check reject the whole session.
  const meteredId = 'session-timeline-metered', meteredAt = 1797399500000
  const meteredRecords = [{ type: 'session', version: 4, id: meteredId, createdAt: meteredAt - 1000, isSeeded: false },
    { type: 'assistant/message', seq: 1, time: meteredAt, data: { turn: 1, step: 1, usage: usageOf({ input: 1000, output: 100, cacheRead: 0 }),
      message: { source: { provider: PROVIDER, model: MODEL } } } },
    { type: 'session/title-llm-request', seq: 2, time: meteredAt + 1000, data: { route: { provider: PROVIDER, model: MODEL } } },
    timelineRequest('report-metered', 3, meteredAt + 2000),
    { type: 'assistant/message', seq: 4, time: meteredAt + 2500, data: { turn: 2, step: 1, usage: usageOf({ input: 50, output: 5, cacheRead: 0 }),
      message: { source: { provider: PROVIDER, model: MODEL } } } },
    timelineReport('report-metered', 5, meteredAt + 3000),
  ]
  writeSession(meteredId, meteredRecords)
  const meteredLedger = new Ledger(unpricedConfig, {}, '', [], { pricingHistory: makeHistory() })
  meteredLedger.scheduleWrite = () => {}
  meteredLedger.account({ input: 1000, output: 100, cacheRead: 0 }, MODEL, meteredId, meteredAt, PROVIDER)
  meteredLedger.account({ input: 50, output: 5, cacheRead: 0 }, MODEL, meteredId, meteredAt + 2500, PROVIDER)
  meteredLedger.account({ input: 7, output: 2, cacheRead: 0 }, MODEL, meteredId, meteredAt + 1000, PROVIDER)
  meteredLedger.config = pricedConfig
  const meteredResult = await recomputeLedgerPricingBasis(meteredLedger, sessions, undefined, new Set([meteredId]), true, KEY, source)
  assert.equal(meteredResult.recostedSessions, 0)
  assert.equal(meteredResult.skippedSessions, 1)
  assert.equal(meteredResult.skippedDetails[0].reason, 'auxiliaryUsage')
  assert.equal(meteredLedger.days[localDayKey(meteredAt)].sessions.find(item => item.id === meteredId).cost, 0)
  meteredLedger.close()

  console.log('[ok] Timeline history repricing: paired Timeline reports fill only provable missing calls, keep API=0, reject long-context, repeat and persist')
} finally {
  try { ledger?.close() } catch {}
  try { reopened?.close() } catch {}
  if (originalTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimeZone
  rmSync(root, { recursive: true, force: true })
}
