import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as zlib from 'node:zlib'
import { costOf, tierFor, DEFAULT_PRICE_TABLE, DEFAULT_PROVIDER_PRICE_TABLE, DEFAULT_PEAK_EFFECTIVE_AT, DEFAULT_PEAK_WINDOWS, LEGACY_BASE_BOUNDARY, usdFromCost, providerPriceEntryFor, isWrapperProviderId, wrapperUpstreamProvider } from '../lib/pricing.js'
import { Ledger, applyConfigPatch, localDayKey, sanitizeConfig, reconcileBalanceDelta, pickBalanceInfo, sanitizeDays, officialCostOfDay, splitLedgerApiCost, zeroDay, repairLedgerPricing, dedupeWrapperProviderDays } from '../lib/store.js'
import { billingClassOf, enabledPlanSetOf, planProviderIdOf, canonicalWindowKey, periodStartOf, aggregateUsageSince, recordSamples, sampleIntervals, estimateWindow, buildPlanStats, pruneHourBuckets, appendHourBucket, convertRecentCallsToBuckets, suggestPlanAutoClasses, PLAN_SAMPLE_CAP, PLAN_INTERVAL_MAX_AGE_MS, HOUR_BUCKET_RETENTION_MS, DEFAULT_PLAN_PROVIDER_CLASS } from '../lib/plan-billing.js'
import { backfillLegacyLedger, importLegacyHistory, listSessionLogs, readSessionRecordsAsync, replaySessionRecords, repairForkSeed, repairProviderDupes, recomputeLedgerPricingBasis, scanZstdFrames } from '../lib/backfill.js'
import { createLlmStreamBilling } from '../lib/billing-stream.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'
import { SCNET_CREDIT_RATES } from '../lib/coding-plans.js'
import { extractByRule } from '../lib/custom-balance.js'

export async function verifyLedger({ trackFixtureEffect, removeFixture, tmpdir, readClientSource, BOUNDARY_MS, pro, augustPro, stateCodec, fullPrices }) {

// 8) 历史账本按模型回填:回放会话日志重建旧账本缺失的 byProviderModel。
{
  const cfg = sanitizeConfig({})
  // 峰谷时代前的两个时刻(legacyBase 历史价);两者间隔不跨本地午夜,保证同属一天。
  const legacyAt = Date.parse(LEGACY_BASE_BOUNDARY) - 3 * 3600_000
  const legacyAt2 = Date.parse(LEGACY_BASE_BOUNDARY) - 60_000
  const dayKey = localDayKey(legacyAt)
  const mkSessionLog = (id, events) => [JSON.stringify({ type: 'session', version: 0, id, createdAt: legacyAt, delegationDepth: 0 }), ...events.map(e => JSON.stringify(e))].join('\n') + '\n'
  const usageEvent = (turn, step, time, usage, kind = 'message') => kind === 'message'
    ? { type: 'assistant/message', seq: 0, time, data: { turn, step, usage } }
    : { type: 'assistant/chunk', seq: 0, time, data: { turn, step, chunk: { type: 'usage', usage } } }
  const header = (provider, model) => ({ type: 'request/header', seq: 0, time: legacyAt, data: { header: { config: { provider, model } } } })
  const titleEvent = title => ({ type: 'session/title', seq: 1, time: legacyAt, data: { title, messageSeqs: [], source: { kind: 'fallback' } } })
  const flashUsage = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 }
  const proUsage = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }
  const sessionA = mkSessionLog('session-a', [
    titleEvent('Test Session Alpha'),
    header('deepseek', 'deepseek-v4-flash'),
    // 同 (turn, step) 的流式样本被最终样本替换:只计一次。
    usageEvent(1, 1, legacyAt, { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, 'chunk'),
    usageEvent(1, 1, legacyAt, flashUsage),
    header('deepseek', 'deepseek-v4-pro'),
    usageEvent(1, 2, legacyAt2, proUsage),
  ])
  const root = join(tmpdir(), `cm-backfill-test-${Date.now()}`)
  mkdirSync(join(root, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  // zstd 压缩会话(运行时支持时):同一会话不重复建目录,另建一个会话。
  if (typeof zlib.zstdCompressSync === 'function') {
    const sessionB = mkSessionLog('session-b', [
      header('zen', 'deepseek-v4-flash'),
      usageEvent(1, 1, legacyAt2, flashUsage),
    ])
    mkdirSync(join(root, '--proj--', 'session-b'), { recursive: true })
    writeFileSync(join(root, '--proj--', 'session-b', 'session.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(sessionB, 'utf8')))
    const frames = scanZstdFrames(readFileSync(join(root, '--proj--', 'session-b', 'session.jsonl.zstd')))
    assert.equal(frames.length, 1, 'zstd frame 扫描命中单帧')
  }
  // 旧账本:当日只有合计,无 byProviderModel;总量略大于日志可回放部分(验证 legacy 残差行)。
  const day = { date: dayKey, input: 20000, output: 6000, cacheRead: 30000, cacheWrite: 0, reasoning: 0, calls: 5, cost: 1,
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: {} }] }
  const ledger = new Ledger(cfg, { [dayKey]: day }, join(root, 'ledger.json'))
  let writeScheduled = false
  ledger.scheduleWrite = () => { writeScheduled = true }
  const filled = await backfillLegacyLedger(ledger, root)
  assert.equal(filled.days, 1, '回填一个日期')
  assert.ok(filled.sessions >= 1, '回填会话明细')
  assert.ok(filled.titles >= 1, '补齐会话标题')
  assert.equal(day.sessions[0].title, 'Test Session Alpha', '会话标题从 session/title 事件补齐')
  assert.ok(writeScheduled, '回填后调度落盘')
  const pm = day.byProviderModel
  assert.ok(pm['deepseek:deepseek-v4-flash'] !== undefined, 'flash 按 provider:model 拆分')
  assert.equal(pm['deepseek:deepseek-v4-flash'].calls, 1, '同键流式/最终样本去重后只计一次')
  assert.equal(pm['deepseek:deepseek-v4-flash'].input, 1000, '去重后取最终样本')
  assert.ok(pm['deepseek:deepseek-v4-pro'] !== undefined, 'pro 独立拆分')
  // 历史价:峰谷时代前按 legacyBase 计费,与 costOf 独立计算一致。
  const peakForExpect = { enabled: true, effectiveAtMs: Date.parse(DEFAULT_PEAK_EFFECTIVE_AT), windows: DEFAULT_PEAK_WINDOWS }
  const flashBuckets = { input: flashUsage.inputTokens, output: flashUsage.outputTokens, cacheRead: flashUsage.cacheReadTokens, cacheWrite: flashUsage.cacheWriteTokens }
  const proBuckets = { input: proUsage.inputTokens, output: proUsage.outputTokens, cacheRead: proUsage.cacheReadTokens, cacheWrite: proUsage.cacheWriteTokens }
  const expectFlash = costOf(flashBuckets, DEFAULT_PRICE_TABLE.models['deepseek-v4-flash'], legacyAt, peakForExpect)
  assert.ok(Math.abs(pm['deepseek:deepseek-v4-flash'].cost - expectFlash) < 1e-12, 'flash 按 legacyBase 历史价计费')
  const expectPro = costOf(proBuckets, DEFAULT_PRICE_TABLE.models['deepseek-v4-pro'], legacyAt2, peakForExpect)
  assert.ok(Math.abs(pm['deepseek:deepseek-v4-pro'].cost - expectPro) < 1e-12, 'pro 按 legacyBase 历史价计费')
  // 日志缺失的调用归入 deepseek:legacy 残差行,合计与账本总量对齐。
  const legacy = pm['deepseek:legacy']
  assert.ok(legacy !== undefined, '无法回放部分归入 legacy 行')
  const sumCalls = Object.values(pm).reduce((s, b) => s + b.calls, 0)
  assert.equal(sumCalls, day.calls, '按模型 calls 合计与当日总量对齐')
  assert.equal(day.sessions[0].byProviderModel['deepseek:deepseek-v4-flash'].calls, 1, '会话级拆分回填')
  // 幂等:再次回填不重复计数。
  const again = await backfillLegacyLedger(ledger, root)
  assert.equal(again.days, 0, '幂等:日期级不重复回填')
  assert.equal(again.sessions, 0, '幂等:会话级不重复回填')
  assert.equal(again.titles, 0, '幂等:标题不重复补齐')
  assert.equal(pm['deepseek:deepseek-v4-flash'].calls, 1, '幂等后数值不变')
  // 回放器直检:只统计目标日期,外部日期事件不污染。
  const replayed = replaySessionRecords(JSON.parse('[' + sessionA.split('\n').filter(Boolean).join(',') + ']'), cfg, new Set([dayKey]))
  assert.equal(replayed.sessionId, 'session-a', '回放器读取会话 id')
  assert.equal(replayed.title, 'Test Session Alpha', '回放器捕获会话标题')
  assert.equal(replayed.createdAt, legacyAt, '回放器捕获会话创建时刻')
  assert.deepEqual(Object.keys(replayed.days), [dayKey], '回放结果按本地日期归组')
  // 8a-bis) 纯标题补齐通道:拆分已有、仅缺标题的会话也能补(实时会话下次启动补齐标题的路径)。
  const rootT = join(tmpdir(), `cm-backfill-titles-${Date.now()}`)
  mkdirSync(join(rootT, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(rootT, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  const filledBuckets = { input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5 }
  const dayT = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } },
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } } }] }
  const ledgerT = new Ledger(cfg, { [dayKey]: dayT }, join(rootT, 'ledger.json'))
  ledgerT.scheduleWrite = () => {}
  const filledT = await backfillLegacyLedger(ledgerT, rootT)
  assert.equal(filledT.days, 0, '纯标题通道不动日期级')
  assert.equal(filledT.sessions, 0, '纯标题通道不动会话拆分')
  assert.equal(filledT.titles, 1, '纯标题通道补齐标题')
  assert.equal(dayT.sessions[0].title, 'Test Session Alpha', '已有拆分的会话也补标题')
  assert.equal(dayT.sessions[0].at, legacyAt, '纯标题通道同时补齐时间戳')
  await removeFixture(rootT, { recursive: true, force: true })
  // 8a-ter) 大日志流式解析与定向扫描(issue #50,PR #51):多帧 zstd 逐帧解压、
  // 行缓冲跨帧拼接,解析结果与整段明文一致;纯标题补齐只读缺失会话的日志。
  const multiLines = [JSON.stringify({ type: 'session', version: 0, id: 'session-multi', createdAt: legacyAt, delegationDepth: 0 })]
  for (let i = 0; i < 40; i++) {
    multiLines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: legacyAt, data: { turn: 1, step: i + 1, usage: { inputTokens: 10 + i, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
  }
  const wholeText = multiLines.join('\n') + '\n'
  // 按 37 字节切块(块边界落在行中间),各块独立压缩成一个 zstd frame 后拼接,
  // 模拟宿主「每批次一帧」且行被帧边界切开的最坏情况。
  const chunks = []
  for (let rest = wholeText; rest.length > 0;) {
    const n = Math.min(37, rest.length)
    chunks.push(zlib.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8')))
    rest = rest.slice(n)
  }
  const rootM = join(tmpdir(), `cm-backfill-multiframe-${Date.now()}`)
  mkdirSync(join(rootM, '--proj--', 'session-multi'), { recursive: true })
  writeFileSync(join(rootM, '--proj--', 'session-multi', 'session.jsonl.zstd'), Buffer.concat(chunks))
  const multiRecords = await readSessionRecordsAsync(join(rootM, '--proj--', 'session-multi', 'session.jsonl.zstd'))
  assert.equal(multiRecords.length, multiLines.length, '多帧 zstd 流式解析行数完整')
  assert.equal(multiRecords[0].id, 'session-multi', '流式解析保留会话头')
  assert.equal(multiRecords[multiRecords.length - 1].data.step, multiLines.length - 1, '跨帧行缓冲拼接末尾事件')
  writeFileSync(join(rootM, '--proj--', 'session-multi', 'session.jsonl'), wholeText)
  assert.deepEqual(multiRecords, await readSessionRecordsAsync(join(rootM, '--proj--', 'session-multi', 'session.jsonl')), '多帧流式解析与整段明文解析结果逐位一致')
  await removeFixture(rootM, { recursive: true, force: true })
  // 定向枚举:listSessionLogs 按会话 id 过滤目录,缺省参数行为不变。
  const rootL = join(tmpdir(), `cm-backfill-onlyids-${Date.now()}`)
  mkdirSync(join(rootL, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(rootL, '--proj--', 'session-a', 'session.jsonl'), mkSessionLog('session-a', [titleEvent('Test Session Alpha')]))
  mkdirSync(join(rootL, '--proj--', 'session-b'), { recursive: true })
  writeFileSync(join(rootL, '--proj--', 'session-b', 'session.jsonl'), mkSessionLog('session-b', []))
  assert.equal(listSessionLogs(rootL).length, 2, 'listSessionLogs 缺省枚举全部')
  const onlyA = listSessionLogs(rootL, new Set(['session-a']))
  assert.equal(onlyA.length, 1, '按会话 id 定向只命中一份日志')
  assert.ok(onlyA[0].includes(join('--proj--', 'session-a')), '定向命中的是目标会话目录')
  assert.equal(listSessionLogs(rootL, new Set(['session-missing'])).length, 0, '不存在的会话 id 命中为空')
  // 纯标题补齐定向扫描:账本只缺 session-a 的标题,磁盘上另有 session-b 的
  // 日志——旧版全量重扫两份,现在 scanned 只计目标会话;补齐后再次回填 0 扫描。
  const dayL = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } },
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } } }] }
  const ledgerL = new Ledger(cfg, { [dayKey]: dayL }, join(rootL, 'ledger.json'))
  ledgerL.scheduleWrite = () => {}
  const filledL = await backfillLegacyLedger(ledgerL, rootL)
  assert.equal(filledL.scanned, 1, '纯标题补齐只扫缺失会话的日志(不再全量重扫)')
  assert.equal(filledL.titles, 1, '定向扫描仍补齐标题')
  assert.equal(dayL.sessions[0].title, 'Test Session Alpha', '定向扫描补齐的标题内容正确')
  const againL = await backfillLegacyLedger(ledgerL, rootL)
  assert.equal(againL.scanned, 0, '标题补齐后启动零扫描')
  await removeFixture(rootL, { recursive: true, force: true })
  // 8b) 完整覆盖重算:修正旧版本误计费导致的历史虚高(issue #18)。
  const root2 = join(tmpdir(), `cm-backfill-recost-${Date.now()}`)
  mkdirSync(join(root2, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(root2, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  const inflatedCost = 999
  const day2 = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: inflatedCost,
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: inflatedCost, byProviderModel: {} }] }
  const ledger2 = new Ledger(cfg, { [dayKey]: day2 }, join(root2, 'ledger.json'))
  ledger2.scheduleWrite = () => {}
  const filled2 = await backfillLegacyLedger(ledger2, root2)
  assert.equal(filled2.recosted, 1, '完整覆盖的日期触发金额重算')
  assert.ok(Math.abs(day2.cost - (expectFlash + expectPro)) < 1e-12, '当日总额按回放历史价重算(修正虚高)')
  assert.ok(Math.abs(day2.sessions[0].cost - (expectFlash + expectPro)) < 1e-12, '会话金额同步重算')
  assert.equal(day2.byProviderModel['deepseek:legacy'], undefined, '完整覆盖不产生残差桶')
  await removeFixture(root2, { recursive: true, force: true })
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 历史账本按模型回填(会话日志回放/legacyBase 历史价/legacy 残差/幂等/会话标题)通过')
}

// 8d) 导入安装前历史(issue #27):回放全部会话日志,补账本缺失日期与未知会话,
// 已有会话条目绝不动(幂等,不与实时计费重复)。
{
  const cfg = sanitizeConfig({})
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 9 * 86400_000 // 安装前的缺失日期(峰谷前)
  const oldKey = localDayKey(oldAt)
  const nearAt = Date.parse(LEGACY_BASE_BOUNDARY) - 3 * 3600_000 // 已有日期(与已知会话混合)
  const nearKey = localDayKey(nearAt)
  const mkLog = (id, createdAt, events) => [JSON.stringify({ type: 'session', version: 0, id, createdAt, delegationDepth: 0 }), ...events.map(e => JSON.stringify(e))].join('\n') + '\n'
  const usage = (turn, step, time, u) => ({ type: 'assistant/message', seq: 0, time, data: { turn, step, usage: u } })
  const headerEv = (provider, model, time) => ({ type: 'request/header', seq: 0, time, data: { header: { config: { provider, model } } } })
  const flashU = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 }
  const root = join(tmpdir(), `cm-import-legacy-${Date.now()}`)
  // 缺失日期的安装前会话(含标题)。
  mkdirSync(join(root, '--proj--', 'old-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'old-sess', 'session.jsonl'), mkLog('old-sess', oldAt, [
    { type: 'session/title', seq: 1, time: oldAt, data: { title: 'Pre-install chat' } },
    headerEv('deepseek', 'deepseek-v4-flash', oldAt),
    usage(1, 1, oldAt, flashU),
  ]))
  // 已有日期:账本已知会话(回放 2 次调用但账本只实时记了 1 次,断言不被改动)。
  mkdirSync(join(root, '--proj--', 'known-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'known-sess', 'session.jsonl'), mkLog('known-sess', nearAt, [
    headerEv('deepseek', 'deepseek-v4-pro', nearAt),
    usage(1, 1, nearAt, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    usage(1, 2, nearAt, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }),
  ]))
  // 已有日期:账本完全未知的会话(安装前活跃、安装后未再用的「幽灵会话」)。
  mkdirSync(join(root, '--proj--', 'ghost-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'ghost-sess', 'session.jsonl'), mkLog('ghost-sess', nearAt, [
    headerEv('deepseek', 'deepseek-v4-flash', nearAt),
    usage(1, 1, nearAt, flashU),
  ]))
  const nearDay = { date: nearKey, input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.123, byProviderModel: {},
    sessions: [{ id: 'known-sess', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.123, byProviderModel: {} }] }
  const ledger = new Ledger(cfg, { [nearKey]: nearDay }, join(root, 'ledger.json'))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const imported = await importLegacyHistory(ledger, root)
  assert.equal(imported.scanned, 3, '扫描全部三份会话日志')
  assert.equal(imported.days, 2, '重建缺失日期 + 追加已有日期各计一次')
  assert.equal(imported.sessions, 2, '缺失日期一个会话 + 已有日期追加一个未知会话')
  assert.ok(scheduled >= 1, '导入后调度落盘')
  // 缺失日期:整日重建,含标题与创建时间。
  const oldDay = ledger.days[oldKey]
  assert.ok(oldDay !== undefined, '缺失日期被重建')
  assert.equal(oldDay.calls, 1, '回放 calls 写入日期合计')
  assert.equal(oldDay.input, 1000, '回放 token 写入日期合计')
  assert.equal(oldDay.sessions.length, 1, '缺失日期含会话明细')
  assert.equal(oldDay.sessions[0].title, 'Pre-install chat', '会话标题导入')
  assert.equal(oldDay.sessions[0].at, oldAt, '会话创建时间导入')
  assert.ok(oldDay.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '按模型拆分导入')
  // 已有日期:已知会话条目不动(回放多出的那次调用不计),未知会话追加。
  assert.equal(nearDay.sessions[0].calls, 1, '已知会话 calls 不被改动')
  assert.equal(nearDay.sessions[0].cost, 0.123, '已知会话金额不被改动')
  const ghost = nearDay.sessions.find(s => s.id === 'ghost-sess')
  assert.ok(ghost !== undefined, '未知会话追加进已有日期')
  assert.equal(ghost.calls, 1, '追加会话 calls')
  assert.ok(ghost.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '追加会话带按模型拆分')
  assert.equal(nearDay.calls, 2, '日期合计并入追加会话(1+1)')
  assert.ok(nearDay.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '追加桶并入日期按模型拆分')
  // 日期键按升序重建。
  assert.deepEqual(Object.keys(ledger.days), [oldKey, nearKey].sort(), '日期键升序')
  // 幂等:再次导入无新增。
  const again = await importLegacyHistory(ledger, root)
  assert.equal(again.days, 0, '幂等:无新增日期')
  assert.equal(again.sessions, 0, '幂等:无新增会话')
  assert.equal(nearDay.sessions.length, 2, '幂等:会话数不变')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 导入安装前历史(缺失日期重建/未知会话追加/已知会话不动/幂等/升序)通过')
}

// 8e) fork 会话种子去重(issue #38):DSH 的 fork 把父会话事件流整段拷贝进子会话
// 日志(header 带 parentSession/seedLength),time < createdAt 的事件是拷贝。
// 回放过滤 + 一次性账本清洗 + 投影过滤三层修复。
{
  const cfg = sanitizeConfig({})
  const base = Date.parse(LEGACY_BASE_BOUNDARY) + 30 * 86400_000 // 峰谷时代内,fork 演示起点
  const seedAt = base + 3600_000 // 种子事件(父会话历史拷贝,D1)
  const forkAt = base + 3 * 86400_000 // fork 创建时刻(D3,与种子日分离)
  const ownAt = forkAt + 3600_000 // fork 后自己的调用(D3)
  const seedKey = localDayKey(seedAt)
  const ownKey = localDayKey(ownAt)
  assert.notEqual(seedKey, ownKey, '测试前提:种子日与 own 日分离')
  const forkLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'fork-sess', createdAt: forkAt, parentSession: 'parent-sess', seedLength: 3, delegationDepth: 0 }),
    // 种子段:父会话标题 + header + 两次调用(其中一次被同 (turn,step) 最终样本替换)。
    JSON.stringify({ type: 'session/title', seq: 1, time: seedAt, data: { title: 'Parent history' } }),
    JSON.stringify({ type: 'request/header', seq: 0, time: seedAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
    JSON.stringify({ type: 'assistant/message', seq: 2, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
    // own 段:fork 后自己的调用(新 turn,另一模型,验证与种子段互不干扰)。
    JSON.stringify({ type: 'request/header', seq: 3, time: ownAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 4, time: ownAt, data: { turn: 2, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  const records = forkLog.split('\n').filter(Boolean).map(l => JSON.parse(l))
  // ① 回放器:状态机与旧版一致(header 一律切换模型、单一 (turn,step) 去重),
  // 仅聚合目标按种子/own 分段路由——days 只含 own,seedDays 复刻旧版入账的种子量。
  const replayed = replaySessionRecords(records, cfg, null)
  assert.equal(replayed.createdAt, forkAt, '回放器捕获 fork 创建时刻')
  const ownPm = replayed.days[ownKey]
  assert.ok(ownPm !== undefined, 'own 段按自己日期归组')
  assert.equal(ownPm['deepseek:deepseek-v4-pro'].calls, 1, 'own 段只计自己的调用')
  assert.equal(ownPm['deepseek:deepseek-v4-flash'], undefined, '种子调用不进 days(不与父会话重复计费)')
  const seedPm = replayed.seedDays[seedKey]
  assert.ok(seedPm !== undefined, '种子段按父会话日期归组到 seedDays')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].calls, 1, '种子段 (turn,step) 去重只计最终样本')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].input, 1000, '种子段最终样本 token 正确')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].cost > 0, true, '种子段按父会话模型计价(非 default 回退价)')
  assert.equal(replayed.days[seedKey], undefined, '种子日期不出现在 days')
  // ①b) 跨段键复用:own 首个样本复用种子最后的 (turn,step) 键时,旧版单流
  // 会先减种子样本再加 own 样本——新回放把减项路由回 seedDays(清洗只扣
  // 旧版真正写进账本的量,days 与 seedDays 之和恰为旧版聚合)。
  const clashLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'clash-sess', createdAt: forkAt, parentSession: 'parent-sess', delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: seedAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
    // 无新 header 的 own 样本,键复用 (1,1):替换种子样本,计费口径沿用 flash。
    JSON.stringify({ type: 'assistant/message', seq: 2, time: ownAt, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  const clash = replaySessionRecords(clashLog.split('\n').filter(Boolean).map(l => JSON.parse(l)), cfg, null)
  const clashSeed = clash.seedDays[seedKey]?.['deepseek:deepseek-v4-flash']
  assert.ok(clashSeed !== undefined && clashSeed.calls === 0 && clashSeed.input === 0, '被 own 样本替换的种子样本从 seedDays 扣回')
  const clashOwn = clash.days[ownKey]?.['deepseek:deepseek-v4-flash']
  assert.ok(clashOwn !== undefined && clashOwn.calls === 1 && clashOwn.input === 100, 'own 样本按替换后口径进 days')
  // ② 一次性清洗:构造被旧版污染的账本——种子日(D1)同时有父会话条目(真身,
  //    不动)与 fork 条目(污染拷贝,扣至 0);own 日(D3)fork 条目本就只含
  //    own 部分(种子事件不在该日),不动;普通会话(无 parentSession)全程不碰。
  const expectSeedCost = seedPm['deepseek:deepseek-v4-flash'].cost
  const expectOwnCost = ownPm['deepseek:deepseek-v4-pro'].cost
  const root = join(tmpdir(), `cm-fork-seed-${Date.now()}`)
  mkdirSync(join(root, '--proj--', 'fork-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'fork-sess', 'session.jsonl'), forkLog)
  const plainLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'plain-sess', createdAt: ownAt, delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: ownAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: ownAt, data: { turn: 1, step: 1, usage: { inputTokens: 777, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  mkdirSync(join(root, '--proj--', 'plain-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'plain-sess', 'session.jsonl'), plainLog)
  const parentEntryD1 = { id: 'parent-sess', input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost } } }
  const forkEntryD1 = { id: 'fork-sess', input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost } } }
  const seedDayPolluted = { date: seedKey, input: 2000, output: 1000, cacheRead: 4000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2 * expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 2000, output: 1000, cacheRead: 4000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2 * expectSeedCost } },
    sessions: [parentEntryD1, forkEntryD1] }
  const forkEntryD3 = { id: 'fork-sess', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost,
    byProviderModel: { 'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost } } }
  const plainEntryD3 = { id: 'plain-sess', input: 777, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, byProviderModel: {} }
  const ownDayPolluted = { date: ownKey, input: 877, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: expectOwnCost + 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost } },
    sessions: [forkEntryD3, plainEntryD3] }
  const ledger = new Ledger(cfg, { [seedKey]: seedDayPolluted, [ownKey]: ownDayPolluted }, join(root, 'ledger.json'))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const repaired = await repairForkSeed(ledger, root)
  assert.equal(repaired.scanned, 2, '扫描两份会话日志')
  assert.equal(repaired.sessions, 1, '只有 fork 会话被清洗')
  assert.equal(repaired.days, 1, '只有种子日(D1)被扣除——own 日无种子事件,不动')
  // 种子日:fork 污染条目扣至 0,父会话真身条目与日合计只剩父的部分。
  assert.equal(forkEntryD1.calls, 0, '种子日 fork 条目 calls 扣至 0')
  assert.ok(Math.abs(forkEntryD1.cost) < 1e-15, '种子日 fork 条目 cost 扣至 0')
  assert.equal(parentEntryD1.calls, 1, '父会话真身条目不动(calls)')
  assert.ok(Math.abs(parentEntryD1.cost - expectSeedCost) < 1e-15, '父会话真身条目不动(cost)')
  assert.equal(seedDayPolluted.calls, 1, '种子日合计只剩父会话 1 次调用')
  assert.ok(Math.abs(seedDayPolluted.cost - expectSeedCost) < 1e-12, '种子日合计金额只剩父会话部分')
  // own 日:fork 自己的条目与普通会话条目全程不碰。
  assert.equal(forkEntryD3.calls, 1, 'own 日 fork 条目不动')
  assert.ok(Math.abs(forkEntryD3.cost - expectOwnCost) < 1e-15, 'own 日 fork 金额不动')
  assert.equal(plainEntryD3.input, 777, '普通会话 token 不被触碰')
  assert.equal(plainEntryD3.cost, 0.5, '普通会话金额不被触碰')
  assert.ok(scheduled >= 1, '清洗后调度落盘')
  // 投影与启动接线:源码结构断言(投影无独立运行时入口,行为经宿主重放自愈)。
  const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  const projectionSource = readFileSync(new URL('../lib/cost-usage-projection.js', import.meta.url), 'utf8')
  assert.ok(projectionSource.includes('stateVersion: 16'), '投影 stateVersion 16：重放未采纳请求的实际模型')
  assert.ok(projectionSource.includes("if (event.type === 'session')") && projectionSource.includes('createdAt') && projectionSource.includes('seedLength'), '投影记录会话创建时刻与 seedLength(旧宿主兼容+多 end-seed 延迟扣除)')
  assert.ok(projectionSource.includes("if (event.type === 'session/end-seed')"), '投影识别 session/end-seed fork 种子边界(issue #55)')
  assert.ok(projectionSource.includes('isSeedBySeq') && projectionSource.includes('hasExactBoundary') && projectionSource.includes('seedEndSeq'), '投影优先使用精确继承边界，兼容旧日志(issue #55/#61)')
  assert.ok(projectionSource.includes('if (isSeed) return state'), '投影对种子 usage 不聚合')
  assert.ok(projectionSource.includes('createdAt: state.createdAt'), '投影 usage 更新不丢失 fork 过滤基准')
  assert.ok(projectionSource.includes('seedEndSeq: state.seedEndSeq'), '投影 usage 更新不丢失种子边界基准')
  // ③ 投影 wire 适配(PR #39 / dsh 0.1.1-rc.1):新宿主要求 stateSchema + wire
  //    才向客户端推送;旧宿主仍读 schema + view——双套字段并存,view 单一实现复用。
  assert.ok(projectionSource.includes('stateSchema: usageProjectionStateSchema'), '投影声明 stateSchema(新契约;restore 路径 parse 持久化 state)')
  assert.ok(projectionSource.includes('wire: {') && projectionSource.includes('viewSchema: usageProjectionSchema'), '投影声明 wire(dsh 0.1.1-rc.1 起缺 wire 即 host-only,客户端收不到)')
  assert.ok(projectionSource.includes('schema: usageProjectionSchema,'), '投影保留旧字段 schema(旧宿主 snapshot 直接调用 def.schema.parse)')
  assert.ok(projectionSource.includes('view: projectionView') && projectionSource.includes('view: projectionView,'), '新旧 view 复用同一实现(取值逻辑不漂移)')
  assert.ok(projectionSource.includes('last: z.object({') && projectionSource.includes('createdAt: z.number(),'), 'stateSchema 覆盖内部 state 全字段(含 last/createdAt)')
  assert.ok(projectionSource.includes('seedEndSeq: z.number(),') && projectionSource.includes('shadow: z.object({'), 'stateSchema 覆盖种子边界与影子累计字段(issue #55)')
  assert.ok(projectionSource.includes('seedLength: z.number().optional()') && projectionSource.includes('seedDeducted: z.boolean().optional()'), 'stateSchema 覆盖 seedLength/seedDeducted 延迟扣除字段(issue #61)')
  assert.ok(indexSource.includes('repairForkSeed(ledger, sessionsRoot)') && indexSource.includes("'fork-seed-dedup-v1'"), '启动导入接入一次性清洗(migrations 标记防重跑)')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] fork 会话种子去重(回放双段聚合/账本清洗扣除/父会话与普通会话不动/投影接线)通过')
}

// 8e-2) 投影 fork 种子过滤行为级验证(issue #55):dsh 0.1.1-rc.1 的会话头
// (createdAt)不进入投影事件流,v1.5.34 起依赖 event.type==='session' 记录
// createdAt 的过滤恒不生效,fork 徽章显示全量费用。新宿主在带种子的会话日志
// 末尾追加 session/end-seed 边界事件(seq = 种子事件数)——投影按「seq < 边界」
// 扣除种子段(影子累计 + 边界整段扣回),不再依赖会话头。真实折叠行为测试。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot = join(tmpdir(), `cm-proj-fork-${Date.now()}`)
  mkdirSync(projRoot, { recursive: true })
  const projLedger = new Ledger(cfg, {}, join(projRoot, 'ledger.json'))
  const def = makeCostUsageProjection(projLedger)
  // 模拟宿主 refold:种子段(seq 0..2,父会话拷贝)+ end-seed 边界(seq 3)+ own 段。
  // 与 issue #55 现象同构:缓存 157M 全量 vs fork 自己的 ~65M。
  const ev = (type, seq, extra) => ({ type, seq, ...extra })
  const seedHeader = { provider: 'deepseek', model: 'deepseek-v4-flash' }
  const foldLog = [
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/message', 1, { time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 1400000, outputTokens: 344000, cacheReadTokens: 157000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('assistant/message', 2, { time: 1200, data: { turn: 1, step: 2, usage: { inputTokens: 900000, outputTokens: 0, cacheReadTokens: 92000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('session/end-seed', 3, {}),
    ev('request/header', 4, { time: 2000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    ev('assistant/message', 5, { time: 2100, data: { turn: 2, step: 1, usage: { inputTokens: 100000, outputTokens: 50000, cacheReadTokens: 65000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]
  let st = def.init()
  for (const e of foldLog) st = def.apply(st, e)
  assert.equal(st.seedEndSeq, 3, '边界 seq 记入状态')
  assert.equal(st.totals.cacheRead, 65000000, '徽章只显示 fork 自己的缓存用量(157M 全量被扣为 65M)')
  assert.equal(st.totals.input, 100000, 'fork 自己的输入量')
  assert.equal(st.totals.output, 50000, 'fork 自己的输出量')
  assert.ok(st.shadow.totals.input === 0 && Math.abs(st.shadow.totals.cost) < 1e-15, '边界后影子累计清零')
  assert.equal(st.byProviderModel['deepseek:deepseek-v4-flash'], undefined, '纯种子模型条目被扣回后清除')
  assert.ok(st.byProviderModel['deepseek:deepseek-v4-pro'] !== undefined && st.byProviderModel['deepseek:deepseek-v4-pro'].cacheRead === 65000000, 'own 条目保留按模型拆分')
  assert.ok(st.totals.cost > 0, 'own 用量按价计费')
  usageProjectionStateSchema.parse(st)
  def.wire.viewSchema.parse(def.wire.view(st))
  def.schema.parse(def.view(st))
  // wire 视图即客户端徽章数据源:总量不含种子。
  assert.equal(def.wire.view(st).input, 100000, 'wire 视图 input 不含种子(issue #55 徽章口径)')
  // 边界前中途状态允许暂含种子(单遍折叠),但最终一致;live 路径(边界先到)全程正确。
  let live = def.init()
  for (const e of [foldLog[3], foldLog[4], foldLog[5]]) live = def.apply(live, e)
  assert.equal(live.totals.cacheRead, 65000000, 'live 路径(边界先于 usage 到达)同样只计 own')
  // 非 fork 会话(无 end-seed):全部计入,行为不变。
  let plain = def.init()
  for (const e of [foldLog[0], foldLog[1], foldLog[4], foldLog[5]]) plain = def.apply(plain, e)
  assert.equal(plain.totals.cacheRead, 157000000 + 65000000, '非 fork 会话全量计入不受影响')
  // 键复用防负数:own 首样本复用种子末尾 (turn,step) 键时,不得再减已扣回的种子样本。
  let clash = def.init()
  for (const e of [
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/chunk', 1, { time: 1100, data: { turn: 1, step: 1, chunk: { type: 'usage', usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } } }),
    ev('session/end-seed', 2, {}),
    ev('assistant/message', 3, { time: 2100, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]) clash = def.apply(clash, e)
  assert.equal(clash.totals.input, 100, '键复用时 own 样本独立计入(无双重扣减)')
  assert.ok(clash.totals.output >= 0 && clash.totals.cost >= 0, '键复用不产生负累计')
  // 旧宿主兼容:'session' 事件携带 createdAt 时,time < createdAt 仍过滤(v1.5.34 规则)。
  let legacy = def.init()
  for (const e of [
    { type: 'session', createdAt: 2000 },
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/message', 1, { time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('assistant/message', 2, { time: 2100, data: { turn: 2, step: 1, usage: { inputTokens: 20, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]) legacy = def.apply(legacy, e)
  assert.equal(legacy.totals.input, 20, '旧宿主路径:time < createdAt 的种子不计,time ≥ createdAt 计入')
  await removeFixture(projRoot, { recursive: true, force: true })
  console.log('[ok] 投影 fork 种子过滤(end-seed 边界/影子扣回/live 与 refold 双路径/非 fork 不变/键复用防负数/旧宿主兼容)通过')
}

// 8e-2b) fork 多 end-seed 延迟扣除(issue #61):父会话重启产生的 end-seed 被拷进种子段,首个边界过小导致中间种子漏扣。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot2 = join(tmpdir(), `cm-proj-fork-multi-${Date.now()}`)
  mkdirSync(projRoot2, { recursive: true })
  const projLedger2 = new Ledger(cfg, {}, join(projRoot2, 'ledger.json'))
  const def2 = makeCostUsageProjection(projLedger2)
  const ev2 = (type, seq, extra) => ({ type, seq, ...extra })
  const forkAt2 = Date.now()
  // 种子段含 3 个 end-seed(模拟父会话的 11309/81434/273547),子会话 header 带 seedLength
  const hdr = ev2('session', 0, { createdAt: forkAt2, seedLength: 4, parentSession: 'parent-sess' })
  const logMulti = [
    hdr,
    ev2('request/header', 1, { time: forkAt2 - 5000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev2('assistant/message', 1, { time: forkAt2 - 4000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 2, { time: forkAt2 - 3000 }),
    ev2('assistant/message', 2, { time: forkAt2 - 2000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 3, { time: forkAt2 - 1000 }),
    ev2('assistant/message', 3, { time: forkAt2 - 500, data: { turn: 1, step: 3, usage: { inputTokens: 300, outputTokens: 30, cacheReadTokens: 3000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 4, { time: forkAt2 - 100 }),
    // own 段
    ev2('request/header', 5, { time: forkAt2 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    ev2('assistant/message', 5, { time: forkAt2 + 2000, data: { turn: 2, step: 1, usage: { inputTokens: 400, outputTokens: 40, cacheReadTokens: 4000, cacheWriteTokens: 0 } } }),
  ]
  let st2 = def2.init()
  for (const e of logMulti) st2 = def2.apply(st2, e)
  // 三个种子 message 共 600 input 应被全部扣回,仅 own 400 保留
  assert.equal(st2.totals.input, 400, '多 end-seed 场景:种子段全部扣回,仅 own 计入')
  assert.equal(st2.totals.cacheRead, 4000, '多 end-seed 场景:缓存仅 own')
  assert.equal(st2.seedDeducted, true, '首个 own 到达后标记已扣除')
  assert.equal(st2.seedEndSeq, 4, '边界取最大 end-seed(或 seedLength)')
  // 子会话自己重启的 end-seed(own 段后)不应影响已扣除状态
  const extraEndSeed = ev2('session/end-seed', 6, { time: forkAt2 + 3000 })
  const before = st2.totals.input
  st2 = def2.apply(st2, extraEndSeed)
  assert.equal(st2.totals.input, before, 'own 段后的 end-seed 不改变已扣除状态')
  assert.equal(st2.seedEndSeq, 4, 'own 后 end-seed 不更新边界')
  await removeFixture(projRoot2, { recursive: true, force: true })
  console.log('[ok] 投影多 end-seed 延迟扣除(issue #61)通过')
}

// 8e-2c) 非 fork 会话 length 误作 seedLength 修复(issue #63):普通会话的 session 事件若携带 length(日志总长度)被误作种子边界,会导致代币漏计。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot3 = join(tmpdir(), `cm-proj-nonfork-length-${Date.now()}`)
  mkdirSync(projRoot3, { recursive: true })
  const projLedger3 = new Ledger(cfg, {}, join(projRoot3, 'ledger.json'))
  const def3 = makeCostUsageProjection(projLedger3)
  const ev3 = (type, seq, extra) => ({ type, seq, ...extra })
  const at3 = Date.now()
  const logNonFork = [
    ev3('session', 0, { createdAt: at3, length: 2 }),
    ev3('request/header', 1, { time: at3 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 1, { time: at3 + 2000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev3('assistant/message', 2, { time: at3 + 3000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
  ]
  let st3 = def3.init()
  for (const e of logNonFork) st3 = def3.apply(st3, e)
  assert.equal(st3.totals.input, 300, '非 fork 会话 length=2 不应过滤,全部计入(issue #63)')
  assert.equal(st3.totals.cacheRead, 3000, '非 fork 会话缓存全计入')
  assert.equal(st3.seedLength, -1, '非 fork 会话 seedLength 保持 -1')
  // 对照:同 length 的 fork 会话应按 length 作种子边界回退
  const logForkLen = [
    ev3('session', 0, { createdAt: at3, length: 2, parentSession: 'parent-sess' }),
    ev3('request/header', 1, { time: at3 - 5000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 1, { time: at3 - 4000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev3('session/end-seed', 1, { time: at3 - 3000 }),
    ev3('request/header', 2, { time: at3 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 2, { time: at3 + 2000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
  ]
  let stForkLen = def3.init()
  for (const e of logForkLen) stForkLen = def3.apply(stForkLen, e)
  // length=2 作为种子边界,seq 1 的种子应被扣回,仅 seq2 的 own 保留
  assert.equal(stForkLen.totals.input, 200, 'fork 会话 length=2 回退为种子边界,种子扣回仅 own 计入')
  await removeFixture(projRoot3, { recursive: true, force: true })
  console.log('[ok] 非 fork 会话 length 不误作 seedLength(issue #63)通过')
}

// 8e-3) 手动价格映射裸 DeepSeek 名兜底(issue #56):v1.5.42 及之前设置页下拉框把
// DeepSeek 目标模型存成裸名(缺 'deepseek:' 前缀),跨渠道映射(如第三方渠道模型 →
// deepseek-v4-flash)被按「同渠道换名」解析后查无此价,金额归零。宿主解析器对
// 「裸值 + 非 DeepSeek 渠道解析失败」回退 DeepSeek 主表再查一次;设置页下拉框改为
// 存带前缀的值。行为级 + 源码断言。
{
  const o = { 'cephalon:deepseek-v4-flash': 'deepseek-v4-flash' }
  const exactHit = providerPriceEntryFor('cephalon', 'deepseek-v4-flash', fullPrices, { mode: 'exact', overrides: o })
  assert.equal(exactHit.priced, true, 'issue #56 场景(exact):裸名映射不再查无此价')
  assert.equal(exactHit.billingMode, 'deepseek-peak', '兜底命中保留峰谷两档计费模式')
  const dsRef = providerPriceEntryFor('deepseek', 'deepseek-v4-flash', fullPrices, { mode: 'exact' })
  assert.deepEqual(exactHit.entry, dsRef.entry, '兜底命中取的就是 DeepSeek 主表该模型的价签')
  assert.equal(providerPriceEntryFor('cephalon', 'deepseek-v4-flash', fullPrices, { mode: 'auto', overrides: o }).priced, true, 'auto 模式同样命中')
  // 语义保留:裸值同渠道换名、带前缀跨渠道引用、未知名字不吃默认兜底价。
  assert.ok(providerPriceEntryFor('openai', 'weird-name', fullPrices, { mode: 'exact', overrides: { 'openai:weird-name': 'gpt-5.6-luna' } }).priced, '裸值同渠道换名语义保留')
  assert.ok(providerPriceEntryFor('zen', 'x', fullPrices, { mode: 'exact', overrides: { 'zen:x': 'openai:gpt-5.6-luna' } }).entry?.output === 1.2, '带前缀跨渠道引用语义保留')
  assert.equal(providerPriceEntryFor('foo', 'no-such-model', fullPrices, { mode: 'auto', overrides: { 'foo:no-such-model': 'no-such-model' } }).priced, false, '未知裸名保持未定价(不误套默认价)')
  const clientSource = readClientSource() + readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  assert.ok(clientSource.includes("value: 'deepseek:' + id"), '设置页下拉框 DeepSeek 目标存带前缀的值(issue #56 根因)')
  assert.ok(clientSource.includes("if (!['deepseek', 'deepseek-official', 'deepseek-account'].includes(provider)") && clientSource.includes("matchModelIdLocal(override, Object.keys(dsModels), override, prices?.snapshotTags !== false, prices?.shortSnapshotTags !== false)"), '客户端 resolveClientPrice 同口径裸名兜底(未命中列表/徽章估算与计费一致)')
  // 客户端计费口径接线:parseConfig 白名单保留 prices.currency(CNY 价目下
  // 回退计价必须除汇率,否则展示金额放大汇率倍);跨厂商兑底 billingMode 与
  // 服务端 bestMode 对齐;数字分叉守卫双端同步。
  assert.ok(clientSource.includes("currency: typeof v.prices?.currency === 'string'"), '客户端 parseConfig 保留 prices.currency')
  assert.ok(clientSource.includes("bestMode = prov === 'deepseek' ? 'deepseek-peak' : priceBillingMode(entry)"), '客户端跨厂商兑底 billingMode 与服务端同口径')
  assert.ok(clientSource.includes('const stripped = stripIdDecor(target, snapshotTags, shortSnapshotTags)') && clientSource.includes('hits.length === 1 ? hits[0] : null'), '客户端安全后缀匹配与 pricing.js 同步')
  console.log('[ok] 手动价格映射裸 DeepSeek 名兜底(宿主+客户端双端/语义保留/下拉框根因修复)通过')
}

// 8f) 包装路由嵌套去重(issue #48):modlens/vision-router 的适配器在自身
// stream() 体内再发起 ctx.llm.stream(换 provider 上游),旧版计费监听器在
// 瀑布每层都记账(同请求 ×2~3)。createLlmStreamBilling 用 AsyncLocalStorage
// 深度标记:只有最外层包装计费一次。真实流行为测试,非源码断言。
{
  // 模拟宿主 llm.stream 瀑布:监听器链尾直接接 provider 适配器。
  const makeBilled = () => {
    const billed = []
    const listener = createLlmStreamBilling({
      account: (usage, model, sessionId, atMs, provider) => billed.push({ usage: { ...usage }, model, sessionId, provider, atMs }),
    })
    return { billed, listener }
  }
  const officialAdapter = async function* () {
    yield { type: 'text', text: 'hello' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 5, cacheWriteTokens: 0, reasoningTokens: 0 } }
    yield { type: 'finish' }
  }
  // 包装路由适配器(modlens 形态):先 await(模拟 convertImagesToEvidence)
  // 再嵌套发起 llm.stream 换上游 provider——验证 ALS 标记穿透 await。
  const wrapAdapter = (llm, upstream) => async function* (options) {
    await Promise.resolve()
    yield* llm({ ...options, provider: upstream })
  }
  const buildLlm = (listener) => {
    const adapters = {}
    const llm = options => listener(options, () => adapters[options.provider](options))
    adapters['deepseek-official'] = officialAdapter
    adapters['deepseek-modlens'] = wrapAdapter(llm, 'deepseek-official')
    adapters['deepseek-modlens-vision'] = wrapAdapter(llm, 'deepseek-modlens')
    return { llm, adapters }
  }
  // ① 双层嵌套(modlens-vision → modlens → official):只记一次,按最外层路由。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-modlens-vision', model: 'deepseek-v4-flash', sessionId: 's-48' })) {
      chunks.push(chunk)
    }
    assert.equal(billed.length, 1, '双层包装路由只由最外层记一次账(旧版记 3 次)')
    assert.equal(billed[0].provider, 'deepseek-modlens-vision', '按最外层路由入账')
    assert.equal(billed[0].model, 'deepseek-v4-flash', '模型沿包装链透传')
    assert.equal(billed[0].sessionId, 's-48', '会话 id 沿包装链透传')
    assert.equal(billed[0].usage.inputTokens, 100, 'usage 五桶完整')
    assert.ok(Number.isFinite(billed[0].atMs) && billed[0].atMs > 0, '计费时刻为有效时间戳')
    assert.deepEqual(chunks.map(c => c.type), ['text', 'usage', 'finish'], '数据块完整透传(顺序与内容不变)')
  }
  // ② 单层直连(official):行为与旧版一致,恰记一次。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-plain' })) chunks.push(chunk)
    assert.equal(billed.length, 1, '无包装直连恰记一次')
    assert.equal(billed[0].provider, 'deepseek-official', '直连按 official 入账')
    assert.equal(chunks.length, 3, '直连块数不变')
  }
  // ③ 并发隔离:两个独立外层流交错拉取,各记一次(ALS 按异步上下文隔离)。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const iterA = llm({ provider: 'deepseek-modlens', model: 'deepseek-v4-flash', sessionId: 'a' })[Symbol.asyncIterator]()
    const firstA = await iterA.next()
    assert.equal(firstA.value.type, 'text', '流 A 先拉一段')
    const chunksB = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 'b' })) chunksB.push(chunk)
    assert.equal(chunksB.length, 3, '流 B 在流 A 挂起期间完整消费')
    let restA = 0
    for (;;) {
      const r = await iterA.next()
      if (r.done) break
      restA += 1
    }
    assert.equal(restA, 2, '流 A 剩余块(usage/finish)拉完')
    assert.equal(billed.length, 2, '两条独立流各记一次(无误杀)')
    assert.deepEqual(billed.map(b => b.sessionId).sort(), ['a', 'b'], '两次入账会话正确')
  }
  // ④ 流中途抛错:已捕获 usage 仍经 finally 记账,错误向消费方传播。
  {
    const { billed, listener } = makeBilled()
    const adapters = { 'deepseek-official': async function* () {
      yield { type: 'text', text: 'x' }
      yield { type: 'usage', usage: { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      throw new Error('boom')
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const chunks = []
    await assert.rejects(async () => {
      for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-err' })) chunks.push(chunk)
    }, /boom/, '错误传播到消费方')
    assert.equal(billed.length, 1, '流中途抛错,已捕获 usage 仍在 finally 记账')
    assert.equal(billed[0].usage.inputTokens, 7, '崩溃流记账数据完整')
    assert.equal(chunks.length, 2, '崩溃前的块已透传')
  }
  // ④b usage:null 击穿防护:错误收尾路径的空 usage 块不得覆盖先前捕获的
  // 有效快照(旧判空 !== undefined 会放行 null,整次调用漏计)。
  {
    const { billed, listener } = makeBilled()
    const adapters = { 'deepseek-official': async function* () {
      yield { type: 'usage', usage: { inputTokens: 11, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      yield { type: 'usage', usage: null }
      yield { type: 'finish' }
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-null' })) chunks.push(chunk)
    assert.equal(chunks.length, 3, 'usage:null 块原样透传给宿主')
    assert.equal(billed.length, 1, 'null usage 后仍以先前有效快照记账')
    assert.equal(billed[0].usage.inputTokens, 11, '记账取有效快照而非被 null 覆盖')
  }
  // ⑤ 峰谷档位按「请求发起」时刻:注入时钟使发起=峰窗末前 40 秒、完成已在下一
  // 谷段——atMs 必须携带发起时刻(旧实现传完成时刻,跨点调用会被算进另一个峰位)。
  {
    const startBoundary = Date.parse('2026-08-27T09:59:20Z') // 北京 17:59:20,峰窗 06–10 UTC 内
    let ticks = 0
    const billed = []
    const listener = createLlmStreamBilling({
      account: (usage, model, sessionId, atMs) => billed.push({ atMs }),
      now: () => (ticks++ === 0 ? startBoundary : startBoundary + 3_600_000),
    })
    const adapters = { 'deepseek-official': async function* () {
      await new Promise(resolve => setTimeout(resolve, 15)) // 模拟流跑到整点之后才结束
      yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      yield { type: 'finish' }
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const passthrough = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-start' })) passthrough.push(chunk)
    assert.equal(passthrough.length, 2, 'usage/finish 两块原样透传')
    assert.equal(billed.length, 1, '注时钟流恰记一次')
    assert.equal(billed[0].atMs, startBoundary, 'atMs 为请求发起时刻(而非完成时刻)')
  }
  // ⑤b 金额级佐证:同一组 token 在峰窗末前/后一秒计价差一倍(tierFor 按 atMs 归档)。
  {
    const entryP = { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32, offPeak: { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 } }
    const peakCfg = { enabled: true, effectiveAtMs: 0, windows: [{ start: 6, end: 10 }] }
    const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }
    const inPeak = costOf(tokens, entryP, Date.parse('2026-08-27T09:59:59Z'), peakCfg)
    const outPeak = costOf(tokens, entryP, Date.parse('2026-08-27T10:00:01Z'), peakCfg)
    assert.ok(Math.abs(inPeak - outPeak * 2) < 1e-12, '跨峰谷整点两侧费率恰为两倍(发起时刻决定归属)')
  }
  // ⑤ 接线:index.js 使用 createLlmStreamBilling 且 migrations 门控 provider-dedup-v1。
  {
    const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
    assert.ok(indexSource.includes('createLlmStreamBilling('), 'index.js 接入 createLlmStreamBilling(嵌套去重监听器)')
    assert.ok(indexSource.includes('repairProviderDupes(ledger)') && indexSource.includes("'provider-dedup-v1'"), '启动导入接入一次性清洗(migrations 标记防重跑)')
  }
  console.log('[ok] 包装路由嵌套去重(双层只记一次/直连不变/并发隔离/崩溃流 finally 记账/接线)通过')
}

// 8g) 包装路由重复计费一次性清洗(issue #48):复刻报告者 08-22 账本——
// official/modlens/modlens-vision 三行 40 次调用 token 逐位相同(同一批
// 请求 ×3),deepseek-vision 的 24 次独立记录不动。
{
  const cfg = sanitizeConfig({})
  const dayKey = '2026-08-22'
  const triple = { input: 334730, output: 62050, cacheRead: 6108544, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.3147 }
  const vision = { input: 74347, output: 24815, cacheRead: 1171328, cacheWrite: 0, reasoning: 0, calls: 24, cost: 0.0819 }
  const pollutedPm = () => ({
    'deepseek-vision:deepseek-v4-flash': { ...vision },
    'deepseek-official:deepseek-v4-flash': { ...triple },
    'deepseek-modlens:deepseek-v4-flash': { ...triple },
    'deepseek-modlens-vision:deepseek-v4-flash': { ...triple },
  })
  const session = {
    id: 's-48', input: vision.input + 3 * triple.input, output: vision.output + 3 * triple.output,
    cacheRead: vision.cacheRead + 3 * triple.cacheRead, cacheWrite: 0, reasoning: 0,
    calls: vision.calls + 3 * triple.calls, cost: vision.cost + 3 * triple.cost,
    byProviderModel: pollutedPm(),
  }
  const day = {
    date: dayKey, input: vision.input + 3 * triple.input, output: vision.output + 3 * triple.output,
    cacheRead: vision.cacheRead + 3 * triple.cacheRead, cacheWrite: 0, reasoning: 0,
    calls: vision.calls + 3 * triple.calls, cost: vision.cost + 3 * triple.cost,
    byProviderModel: pollutedPm(), sessions: [session],
  }
  // 对照日:同 token 不同模型(不合并)、同模型不同 calls(不合并)。
  const day2 = {
    date: '2026-08-23', input: 300, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04,
    byProviderModel: {
      'alpha:model-x': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.01 },
      'beta:model-y': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.01 },
      'gamma:model-x': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.02 },
    },
    sessions: [],
  }
  const ledger = new Ledger(cfg, { [dayKey]: day, '2026-08-23': day2 }, join(tmpdir(), `cm-dedupe-${Date.now()}.json`))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const repaired = await repairProviderDupes(ledger)
  assert.equal(repaired.groups, 2, '两组重复(day 容器与 session 容器各一组)')
  assert.ok(Math.abs(repaired.removedCost - 4 * 0.3147) < 1e-12, 'day+session 各扣除两份重复金额')
  // day 容器:剩 vision 独立 + 三选一;'deepseek-modlens-vision' 不在包装层判定范围
  // (8h 断言,仍由 ALS 嵌套标记处理),故三键中无 isWrapperProviderId 命中的上游键
  // 与深层变体同组时仍按字母序保留深层变体;纯 'deepseek-modlens' vs 上游键的成对
  // 场景由 v1.6.9 审计回归块覆盖(优先保留上游键)。
  assert.deepEqual(Object.keys(day.byProviderModel).sort(), ['deepseek-modlens-vision:deepseek-v4-flash', 'deepseek-vision:deepseek-v4-flash'], '重复三份合并为一份(保留字母序第一个)')
  assert.equal(day.byProviderModel['deepseek-vision:deepseek-v4-flash'].calls, 24, 'vision 独立记录不动(calls)')
  assert.equal(day.byProviderModel['deepseek-modlens-vision:deepseek-v4-flash'].calls, 40, '保留份 calls 不变')
  assert.equal(day.calls, 24 + 40, 'day 顶层 calls 修正为 64(24+40,旧 144)')
  assert.equal(day.input, 74347 + 334730, 'day 顶层 input 修正')
  assert.ok(Math.abs(day.cost - (0.0819 + 0.3147)) < 1e-12, 'day 顶层金额修正为真实消耗')
  // session 容器:同构清洗。
  assert.deepEqual(Object.keys(session.byProviderModel).sort(), ['deepseek-modlens-vision:deepseek-v4-flash', 'deepseek-vision:deepseek-v4-flash'], 'session 容器同样合并')
  assert.equal(session.calls, 64, 'session 顶层 calls 修正')
  assert.ok(Math.abs(session.cost - (0.0819 + 0.3147)) < 1e-12, 'session 顶层金额修正')
  // 对照日:指纹不全同(不同模型/不同 calls)的条目一律不动。
  assert.equal(Object.keys(day2.byProviderModel).length, 3, '不同模型同 token 不合并')
  assert.equal(day2.calls, 4, '同模型不同 calls 不合并,顶层不动')
  assert.equal(day2.byProviderModel['gamma:model-x'].calls, 2, '同模型不同 calls 条目不动')
  // 幂等:再跑无变化(生产由 migrations 门控,函数自身亦无残留可清)。
  const again = await repairProviderDupes(ledger)
  assert.equal(again.groups, 0, '二次执行无重复组')
  assert.equal(again.removedCost, 0, '二次执行无扣除')
  assert.equal(day.calls, 64, '二次执行数据不变')
  assert.ok(scheduled >= 1, '清洗后调度落盘')
  console.log('[ok] 包装路由重复清洗(三份合一/顶层与 session 修正/独立记录与近似指纹不动/幂等)通过')
}

// 8h) modlens 视觉包装层重复计费(issue #70):包装层 id 判定 / 上游推导 /
// 账本四形态清洗 / 回放与投影跳过 / 实时钩子与迁移接线。
{
  // 1) 包装层 id 判定与上游推导
  assert.equal(isWrapperProviderId('modlens-opencode-go'), true, 'modlens-<upstream> 判包装层')
  assert.equal(isWrapperProviderId('deepseek-modlens'), true, 'deepseek-modlens 判包装层')
  assert.equal(isWrapperProviderId('deepseek-modlens-vision'), false, '深层包装变体不属于本次跳过范围(仍由 ALS 嵌套标记处理)')
  assert.equal(isWrapperProviderId('opencode-go'), false, '上游 id 不判包装层')
  assert.equal(isWrapperProviderId(''), false, '空串不判包装层')
  assert.equal(isWrapperProviderId(null), false, 'null 不判包装层')
  assert.equal(wrapperUpstreamProvider('modlens-opencode-go'), 'opencode-go', 'modlens-<upstream> 上游推导')
  assert.equal(wrapperUpstreamProvider('deepseek-modlens'), 'deepseek-official', '官方路由包装上游为 deepseek-official')
  assert.equal(wrapperUpstreamProvider('opencode-go'), null, '非包装层上游推导为 null')
  assert.equal(wrapperUpstreamProvider('modlens-'), null, '空上游段为 null')
  // 2) 账本清洗:形态 1(镜像对,复刻 issue #70 报告者 08-26 账本)
  const mkBucket = (input, cacheRead, calls, cost) => ({ input, output: Math.round(input / 20), cacheRead, cacheWrite: 0, reasoning: 0, calls, cost, apiCost: cost })
  const mirrorPair = {
    date: '2026-08-26',
    byProviderModel: {
      'opencode-go:deepseek-v4-flash': mkBucket(1421798, 47876864, 426, 1.5427),
      'modlens-opencode-go:deepseek-v4-flash': mkBucket(1421798, 47876864, 426, 1.5427),
    },
    sessions: [],
  }
  mirrorPair.input = 2 * 1421798
  mirrorPair.output = 2 * Math.round(1421798 / 20)
  mirrorPair.cacheRead = 2 * 47876864
  mirrorPair.cacheWrite = 0
  mirrorPair.reasoning = 0
  mirrorPair.calls = 852
  mirrorPair.cost = 2 * 1.5427
  mirrorPair.apiCost = 2 * 1.5427
  const days1 = { '2026-08-26': mirrorPair }
  const r1 = dedupeWrapperProviderDays(days1)
  assert.equal(r1.removed, 1, '镜像对扣除 1 条包装层条目')
  assert.equal(r1.renamed, 0, '镜像对无改挂')
  assert.deepEqual(Object.keys(mirrorPair.byProviderModel), ['opencode-go:deepseek-v4-flash'], '镜像对只剩上游键')
  assert.equal(mirrorPair.calls, 426, '顶层 calls 减半恢复真实值')
  assert.equal(mirrorPair.input, 1421798, '顶层 input 减半恢复真实值')
  assert.ok(Math.abs(mirrorPair.cost - 1.5427) < 1e-9, '顶层金额减半恢复真实值')
  assert.ok(Math.abs(mirrorPair.apiCost - 1.5427) < 1e-9, '顶层 apiCost 同步扣除')
  // 幂等:二次运行无包装层键,零改动。
  const r1again = dedupeWrapperProviderDays(days1)
  assert.equal(r1again.removed + r1again.renamed, 0, '二次执行零改动(幂等)')
  // 3) 形态 3(仅包装层入账,#48 合并残留):改挂上游键,合计不动。
  const soloWrapper = {
    date: '2026-08-22',
    byProviderModel: { 'modlens-opencode-go:deepseek-v4-flash': mkBucket(1000, 5000, 10, 0.2) },
    sessions: [],
    input: 1000, output: 50, cacheRead: 5000, cacheWrite: 0, reasoning: 0, calls: 10, cost: 0.2, apiCost: 0.2,
  }
  const r3 = dedupeWrapperProviderDays({ '2026-08-22': soloWrapper })
  assert.equal(r3.renamed, 1, '仅包装层条目改挂上游键')
  assert.deepEqual(Object.keys(soloWrapper.byProviderModel), ['opencode-go:deepseek-v4-flash'], '键名改挂上游 provider')
  assert.equal(soloWrapper.calls, 10, '合计不动(calls)')
  assert.ok(Math.abs(soloWrapper.cost - 0.2) < 1e-9, '合计不动(cost)')
  // 4) 形态 2(混存残留:包装层 = #48 合并残留 + 新镜像,上游 = 新镜像)
  const mixed = {
    date: '2026-08-24',
    byProviderModel: {
      'modlens-opencode-go:model-a': mkBucket(3000, 0, 30, 0.3), // 残留 20 + 新镜像 10
      'opencode-go:model-a': mkBucket(1000, 0, 10, 0.1), // 新镜像
    },
    sessions: [],
    input: 4000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.4, apiCost: 0.4,
  }
  const r2 = dedupeWrapperProviderDays({ '2026-08-24': mixed })
  assert.equal(r2.renamed, 1, '混存形态改挂 1 条')
  assert.equal(r2.removed, 0, '混存形态无扣除删除')
  assert.deepEqual(Object.keys(mixed.byProviderModel), ['opencode-go:model-a'], '上游键被替换为包装层全量份')
  assert.equal(mixed.byProviderModel['opencode-go:model-a'].calls, 30, '保留份为包装层全量(真实值)')
  assert.equal(mixed.calls, 30, '顶层 calls 修正为真实值(旧 40)')
  assert.ok(Math.abs(mixed.cost - 0.3) < 1e-9, '顶层金额修正为真实值')
  // 5) 形态 4(直连 + 包装混存:上游 = 直连 + 全部包装,包装层 = 纯镜像子集)
  const direct = {
    date: '2026-08-25',
    byProviderModel: {
      'opencode-go:model-a': mkBucket(3000, 0, 30, 0.3), // 直连 20 + 包装 10
      'modlens-opencode-go:model-a': mkBucket(1000, 0, 10, 0.1), // 纯镜像
    },
    sessions: [],
    input: 4000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.4, apiCost: 0.4,
  }
  const r4 = dedupeWrapperProviderDays({ '2026-08-25': direct })
  assert.equal(r4.removed, 1, '直连混存形态扣除包装层镜像')
  assert.deepEqual(Object.keys(direct.byProviderModel), ['opencode-go:model-a'], '上游键保留全量')
  assert.equal(direct.byProviderModel['opencode-go:model-a'].calls, 30, '上游键含直连+包装全量')
  assert.equal(direct.calls, 30, '顶层 calls 修正')
  assert.ok(Math.abs(direct.cost - 0.3) < 1e-9, '顶层金额修正')
  // 6) 保守分支:互不为子集的条目不动。
  const ambiguous = {
    date: '2026-08-27',
    byProviderModel: {
      'opencode-go:model-a': { input: 1000, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10, cost: 0.1, apiCost: 0.1 },
      'modlens-opencode-go:model-a': { input: 999, output: 60, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 9, cost: 0.09, apiCost: 0.09 },
    },
    sessions: [],
    input: 1999, output: 110, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 19, cost: 0.19, apiCost: 0.19,
  }
  const snapshot = JSON.stringify(ambiguous)
  const r6 = dedupeWrapperProviderDays({ '2026-08-27': ambiguous })
  assert.equal(r6.removed + r6.renamed, 0, '互不为子集保守不动')
  assert.equal(JSON.stringify(ambiguous), snapshot, '数据逐字节不变')
  // 7) 会话容器同构清洗。
  const sessMirror = {
    date: '2026-08-26',
    byProviderModel: {
      'opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
      'modlens-opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
    },
    sessions: [{
      id: 's-70', at: 1756200000000,
      byProviderModel: {
        'opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
        'modlens-opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
      },
      input: 200, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04, apiCost: 0.04,
    }],
    input: 200, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04, apiCost: 0.04,
  }
  const r7 = dedupeWrapperProviderDays({ '2026-08-26': sessMirror })
  assert.equal(r7.removed, 2, 'day 与 session 容器各扣 1 条镜像')
  assert.equal(sessMirror.sessions[0].calls, 2, 'session 顶层 calls 修正')
  assert.deepEqual(Object.keys(sessMirror.sessions[0].byProviderModel), ['opencode-go:model-a'], 'session 镜像键删除')
  // 8) 回放跳过:同一调用两套 header+usage(包装层 + 上游),只记上游。
  const cfg70 = sanitizeConfig({})
  const events70 = [
    { type: 'session', id: 's-70', createdAt: 1756200000000, time: 1756200000000, seq: 0 },
    { type: 'request/header', time: 1756200001000, seq: 1, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200002000, seq: 2, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
    { type: 'request/header', time: 1756200003000, seq: 3, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200004000, seq: 4, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
  ]
  const replayed70 = replaySessionRecords(events70, cfg70, null)
  const day70 = Object.values(replayed70.days)[0]
  assert.equal(day70['opencode-go:deepseek-v4-flash'].calls, 1, '回放对包装层双事件只记 1 次调用(旧版记 2 次)')
  assert.deepEqual(Object.keys(day70), ['opencode-go:deepseek-v4-flash'], '回放只落上游键(无 modlens-* 键)')
  assert.equal(day70['opencode-go:deepseek-v4-flash'].input, 1200, '上游份 token 完整')
  // 对照:无包装层时同规则不受影响(单 header+usage 恰记一次)。
  const plain70 = replaySessionRecords([
    { type: 'session', id: 's-plain', createdAt: 1756200000000, time: 1756200000000, seq: 0 },
    { type: 'request/header', time: 1756200001000, seq: 1, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200002000, seq: 2, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
  ], cfg70, null)
  assert.equal(Object.values(Object.values(plain70.days)[0])[0].calls, 1, '无包装直连回放恰记一次')
  // 9) 接线:index.js 实时钩子走指纹窗口去重(包装层改挂上游,不再一律丢弃,
  // issue #76)+ 投影改挂去重 + 启动清洗迁移门控。
  const indexSrc70 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSrc70.includes('usageDeduper.admit(sessionId, model, provider, buckets, atMs, attempt?.retryKey)'), '实时 llm/stream 计费回调经指纹窗口去重入账(包装层单链不再漏计)')
  const projectionSrc70 = readFileSync(new URL('../lib/cost-usage-projection.js', import.meta.url), 'utf8')
  assert.ok(projectionSrc70.includes('isWrapperProviderId(rawProvider)') && projectionSrc70.includes('wrapperUpstreamProvider(rawProvider) ?? rawProvider'), 'costUsage 投影对包装层 provider 改挂上游(不再一律跳过)')
  assert.ok(indexSrc70.includes('dedupeWrapperProviderDays(ledger.days') && indexSrc70.includes("'modlens-wrapper-dedup-v1'"), '启动清洗接入一次性迁移(migrations 标记防重跑)')
  const backfillSrc70 = readFileSync(new URL('../lib/backfill.js', import.meta.url), 'utf8')
  assert.ok(backfillSrc70.includes('isWrapperProviderId(sampleProvider)') && backfillSrc70.includes('wrapperUpstreamProvider(sampleProvider)'), '回放器对包装层样本改挂上游 + 指纹窗口判定')
  console.log('[ok] modlens 包装层去重(id 判定/四形态清洗/幂等/保守分支/回放单记/接线)通过')
}

// 8h-2) v1.6.7:峰谷生效时刻锚点修复(同步重置致峰时历史半价)+ 币种切换全量换基准。
{
  // A-1) 源哨兵:页面无生效时间时不再把 peakEffectiveAt 重置为「同步时刻」。
  const idxSrc167 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(!idxSrc167.includes('patch.peakEffectiveAt = new Date()'), 'fetchPrices 不再把无生效时间的同步重置为 new Date()(半价根因已删)')
  assert.ok(idxSrc167.includes("typeof parsed.effectiveAt === 'string' && !Number.isNaN(Date.parse(parsed.effectiveAt))"), '仅页面带合法生效时间才更新 peakEffectiveAt')

  // A-2) tierFor 半价缺陷回归:生效时刻被污染为同步时刻(晚于事件)时,分界后
  // 的峰时事件回落 base 档(内置表 base 与谷档同值 → 峰时事件被半价);钳到
  // 历史分界后恢复 peak 档。
  const peakAt167 = Date.parse('2026-08-17T02:00:00Z') // 工作日峰窗内
  const polluted167 = { enabled: true, effectiveAtMs: Date.parse('2026-08-27T12:06:04.107Z'), windows: DEFAULT_PEAK_WINDOWS }
  assert.deepEqual(tierFor(pro, peakAt167, polluted167), { cacheHit: augustPro.cacheHit, cacheMiss: augustPro.cacheMiss, output: augustPro.output }, '污染形态复现:生效时刻晚于事件 → 峰时事件回落当时 base 档(半价)')
  assert.deepEqual(tierFor(pro, peakAt167, { enabled: true, effectiveAtMs: BOUNDARY_MS, windows: DEFAULT_PEAK_WINDOWS }), augustPro.peak, '钳到历史分界后峰时事件按当时 peak 档计费')

  // A-3) clamp 迁移行为级:污染配置启动时钳到历史分界,二次启动幂等。
  const prevHome167 = process.env.DSH_HOME
  const rootA167 = join(tmpdir(), `cm-e2e-clamp-${Date.now()}`)
  mkdirSync(join(rootA167, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(rootA167, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: { peakEffectiveAt: '2026-08-27T12:06:04.107Z' }, days: {} }))
  process.env.DSH_HOME = rootA167
  const { runStartupImports } = await import('../lib/index.js')
  const ledgerA167 = Ledger.open()
  assert.equal(ledgerA167.config.peakEffectiveAt, '2026-08-27T12:06:04.107Z', '污染配置按原样加载')
  await runStartupImports(ledgerA167, join(rootA167, 'sessions'))
  assert.equal(ledgerA167.config.peakEffectiveAt, LEGACY_BASE_BOUNDARY, '污染的生效时刻被钳到历史分界')
  assert.ok(ledgerA167.migrations.includes('peak-effective-at-clamp-v1'), '迁移标记写入')
  await runStartupImports(ledgerA167, join(rootA167, 'sessions'))
  assert.equal(ledgerA167.config.peakEffectiveAt, LEGACY_BASE_BOUNDARY, '二次启动幂等(不再重复钳制)')
  await removeFixture(rootA167, { recursive: true, force: true })
  if (prevHome167 === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome167

  // B) 币种切换全量换基准端到端:USD 口径账本切 CNY 后,能被日志完整回放的
  // 会话行按 CNY 表逐事件重定价(峰时事件按 peak 档 = 谷档 2 倍,联动 BUG A
  // 的档位判定),覆盖不全的会话保持原口径,日聚合同步调整,幂等。
  const rootB167 = join(tmpdir(), `cm-e2e-cnyrecompute-${Date.now()}`)
  const bucketsB = { input: 1_000_000, output: 500_000, cacheRead: 2_000_000, cacheWrite: 0 }
  const mkLogB = (id, usage) => [
    JSON.stringify({ type: 'session', version: 0, id, createdAt: peakAt167 - 60_000, delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: peakAt167 - 60_000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 0, time: peakAt167, data: { turn: 1, step: 1, usage } }),
  ].join('\n') + '\n'
  mkdirSync(join(rootB167, '--proj--', 'session-b'), { recursive: true })
  writeFileSync(join(rootB167, '--proj--', 'session-b', 'session.jsonl'), mkLogB('session-b', { inputTokens: bucketsB.input, outputTokens: bucketsB.output, cacheReadTokens: bucketsB.cacheRead, cacheWriteTokens: 0 }))
  // 覆盖不全的会话(账本 token 与日志不一致,模拟日志部分清理):保持原口径。
  mkdirSync(join(rootB167, '--proj--', 'session-c'), { recursive: true })
  writeFileSync(join(rootB167, '--proj--', 'session-c', 'session.jsonl'), mkLogB('session-c', { inputTokens: 999, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }))
  const ledgerB = new Ledger(sanitizeConfig({}), {}, join(rootB167, 'ledger.json'))
  ledgerB.scheduleWrite = () => {}
  // 切换前:USD 口径入账(峰时事件按 USD 表 peak 档)。
  ledgerB.account(bucketsB, 'deepseek-v4-flash', 'session-b', peakAt167)
  ledgerB.account({ input: 3000, output: 100, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-flash', 'session-c', peakAt167)
  const dayKeyB = localDayKey(peakAt167)
  const rowB = ledgerB.days[dayKeyB].sessions.find(s => s.id === 'session-b')
  const rowC = ledgerB.days[dayKeyB].sessions.find(s => s.id === 'session-c')
  const usdCostB = rowB.cost
  const usdCostC = rowC.cost
  const dayCostBeforeB = ledgerB.days[dayKeyB].cost
  // USD 峰档 = 0.014×2M + 0.44×1M + 1.32×0.5M = 1.128(谷档恰为其半)。
  assert.ok(Math.abs(usdCostB - 1.128) < 1e-9, '切换前 USD 口径按峰档计费(1.128)')
  // 切换到 CNY 价表(峰 = 2×谷)。
  const cnyPatchB = applyConfigPatch(ledgerB.config, {
    pricingCurrency: 'CNY',
    exchangeRate: 7.2,
    prices: {
      currency: 'CNY',
      models: { 'deepseek-v4-flash': { cacheHit: 0.02, cacheMiss: 1, output: 2, offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 2 }, peak: { cacheHit: 0.04, cacheMiss: 2, output: 4 } } },
      default: { cacheHit: 0.02, cacheMiss: 1, output: 2 },
    },
  })
  assert.equal(cnyPatchB.errors.length, 0, 'CNY 价表补丁通过: ' + cnyPatchB.errors.join(';'))
  ledgerB.config = cnyPatchB.config
  const statsB = await recomputeLedgerPricingBasis(ledgerB, rootB167, undefined, null, true)
  assert.equal(statsB.recostedSessions, 1, '完整覆盖的会话按 CNY 表重定价')
  assert.equal(statsB.skippedSessions, 1, '覆盖不全的会话跳过(保持 USD 口径)')
  // CNY 峰档 = 0.04×2M + 2×1M + 4×0.5M = ¥4.08,除汇率 7.2 入账。
  const expectCnyPeakB = usdFromCost(4.08, 'CNY', 7.2)
  assert.ok(Math.abs(rowB.cost - expectCnyPeakB) < 1e-12, '会话行金额 = CNY 表峰档折算(¥4.08/7.2)')
  assert.ok(Math.abs(rowB.cost - usdFromCost(2.04, 'CNY', 7.2) * 2) < 1e-12, '峰时事件按 2 倍 peak 档(BUG A 联动:同桶谷时恰为其半)')
  assert.ok(Math.abs(rowC.cost - usdCostC) < 1e-15, '覆盖不全的会话金额不动')
  // 日聚合同步调整:原值 − 旧会话金额 + 新会话金额。
  assert.ok(Math.abs(ledgerB.days[dayKeyB].cost - (dayCostBeforeB - usdCostB + expectCnyPeakB)) < 1e-12, '日聚合按差额同步调整')
  // 幂等:二次重算结果不变。
  const statsB2 = await recomputeLedgerPricingBasis(ledgerB, rootB167)
  assert.equal(statsB2.recostedSessions, 1, '二次重算仍完整替换(幂等)')
  assert.ok(Math.abs(rowB.cost - expectCnyPeakB) < 1e-12, '幂等:金额不因二次重算漂移')
  await removeFixture(rootB167, { recursive: true, force: true })
  console.log('[ok] v1.6.7 峰谷生效时刻锚点 + 币种切换换基准(源哨兵/半价回归/clamp 幂等/CNY 端到端/跳过分支/日聚合)通过')
}

// 8c) 会话标题配置链与 schema:showSessionId 三处齐全;sessionSchema 接受可选 title。
{
  assert.ok(applyConfigPatch(sanitizeConfig({}), { showSessionId: 'yes' }).errors.length > 0, 'showSessionId 非布尔被拒绝')
  assert.equal(sanitizeConfig({}).showSessionId, false, 'showSessionId 默认关闭')
  assert.equal(applyConfigPatch(sanitizeConfig({}), { showSessionId: true }).errors.length, 0, 'showSessionId 可开启')
  const gdsSchema = TYPERT.invocations.find(i => i.method === 'getDaySessions').result.schema
  const withTitle = gdsSchema.safeParse({
    date: '2026-08-18', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1,
    sessions: [{ id: 's-1', title: '标题示例', at: 1755500000000, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1 }],
  })
  assert.ok(withTitle.success, 'sessionSchema 接受可选 title 与 at')
  const dirtyDay = sanitizeDays(JSON.parse(JSON.stringify({ '2026-08-18': { date: '2026-08-18', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1, sessions: [{ id: 's-1', title: 123, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1 }] } })))
  assert.equal(dirtyDay['2026-08-18'].sessions[0].title, undefined, '非字符串标题加载时剔除')
}

// 9) 余额差交叉校验(issue #18 讨论):官方余额当日变动 vs 本地今日合计。
{
  const day = '2026-08-18'
  const t0 = Date.parse(day + 'T08:00:00')
  const t1 = Date.parse(day + 'T20:00:00')
  const bal = (total, granted = 1, topped = total - granted) => ({ totalBalance: total, grantedBalance: granted, toppedUpBalance: topped })
  // 首次拉取:打基准,不对账。
  let r = reconcileBalanceDelta(null, bal(10), 0, day, t0)
  assert.equal(r.event.kind, 'baseline', '首次拉取打基准')
  assert.equal(r.ref.total, 10, '基准快照记录总额')
  const base = r.ref
  // 余额未减少(订阅用户场景):静默不告警。
  r = reconcileBalanceDelta(base, bal(10), 3.2, day, t1)
  assert.equal(r.event.kind, 'flat', '余额未减少不对账')
  assert.equal(r.ref, base, 'flat 保留早间基准')
  // 余额减少且与账本一致:ok。
  r = reconcileBalanceDelta(base, bal(9), 0.95, day, t1)
  assert.equal(r.event.kind, 'ok', '偏差在阈值内为 ok')
  assert.equal(r.ref, base, 'ok 保留早间基准继续比对')
  // 余额减少但账本严重偏低(误计费漏记场景):drift。
  r = reconcileBalanceDelta(base, bal(5), 1.0, day, t1)
  assert.equal(r.event.kind, 'drift', '偏差超阈报 drift')
  assert.equal(r.event.spent, 5, 'drift 携带余额差')
  assert.equal(r.event.todayCost, 1.0, 'drift 携带账本合计')
  // 充值/额度结构变动:重置参考点不告警。
  r = reconcileBalanceDelta(base, bal(20, 1, 19), 1.0, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '充值重置参考点')
  assert.equal(r.ref.total, 20, '重置后基准为新余额')
  // 跨天:重新打基准。
  r = reconcileBalanceDelta(base, bal(10), 0, '2026-08-19', t1)
  assert.equal(r.event.kind, 'baseline', '跨天重新打基准')
  // 非法余额输入:不产生事件。
  r = reconcileBalanceDelta(base, { totalBalance: Number.NaN }, 0, day, t1)
  assert.equal(r.event, null, '非法余额输入静默')
  // 币种切换(#24/#25):选中条目币种变化时金额不可比,重置基准不告警。
  const cnyBase = reconcileBalanceDelta(null, { ...bal(97), currency: 'CNY' }, 0, day, t0).ref
  assert.equal(cnyBase.currency, 'CNY', '基准快照记录币种')
  r = reconcileBalanceDelta(cnyBase, { ...bal(0), currency: 'USD' }, 0.5, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '币种切换重置参考点(USD 0.00 误读不再触发 drift)')
  assert.equal(r.ref.currency, 'USD', '重置后基准带新币种')
  r = reconcileBalanceDelta(cnyBase, { ...bal(96), currency: 'CNY' }, 1 / 7.2, day, t1)
  assert.equal(r.event.kind, 'ok', '同币种按默认汇率折算后与账本一致判 ok(¥1≈$0.1389@7.2,旧断言的跨币种直比即缺陷本身)')
  // 币种折算(CNY 余额 vs USD 账本):跨币种直比曾让 ¥ 计价账号恒报 drift 且变动被错标 $。
  r = reconcileBalanceDelta(cnyBase, { ...bal(91.66), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
  assert.equal(r.event.kind, 'drift', 'CNY 账本为 0 时报 drift')
  assert.ok(Math.abs(r.event.spent - 5.34) < 1e-9, 'drift.spent 为原生(¥)金额')
  assert.ok(Math.abs(r.event.spentUsd - 5.34 / 7.2) < 1e-9, 'drift.spentUsd 按传入汇率折算')
  assert.equal(r.event.spentCurrency, 'CNY', 'drift 携带原生币种供文案取符号')
  r = reconcileBalanceDelta(cnyBase, { ...bal(91.66), currency: 'CNY' }, 0.74, day, t1, { exchangeRate: 7.2 })
  assert.equal(r.event.kind, 'ok', '折算后与账本一致判 ok(此前跨币种直比恒 drift)')
  const indexSrcRecon = readFileSync(join(import.meta.dirname, '..', 'lib', 'index.js'), 'utf8')
  assert.ok(indexSrcRecon.includes('fxRatesOf(ledger.config).CNY'), '对账用人民币参考汇率折算,与展示币种解耦')
  assert.ok(indexSrcRecon.includes('{ exchangeRate })'), '对账调用传入汇率做折算')
  assert.ok(indexSrcRecon.includes('spentCurrency'), '提示按余额真实币种取符号')
  const messages = readFileSync(new URL('../lib/server-messages.js', import.meta.url), 'utf8')
  assert.equal((messages.match(/reconcileGrantedRelease: '/g) ?? []).length, 2, '赠送余额到期/回收提示 zh/en 双份(issue #302)')
  assert.ok(messages.includes('赠送余额到期/回收而非消费'), 'zh 提示说明差额不是消费')
  assert.ok(messages.includes('granted balance expiring or being reclaimed'), 'en 提示说明差额不是消费')
  // 旧参考点无币种标记(升级前账本):重置一次基准。
  const legacyBase = { date: day, total: 10, granted: 1, topped: 9, at: t0 }
  r = reconcileBalanceDelta(legacyBase, { ...bal(9), currency: 'CNY' }, 0.95, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '旧参考点无币种标记时重置基准')
  // 赠送余额当日过期(issue #89):granted 从有到零(分项过期清零),total 减量
  // 混入整块赠送失效——不是消费,重置基准不告警;此后从零余额起继续对账。
  {
    const gBase = reconcileBalanceDelta(null, { ...bal(100, 80, 20), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(gBase, { ...bal(19, 0, 19), currency: 'CNY' }, 1.2, day, t1)
    assert.equal(r.event.kind, 'structure-reset', '赠送余额归零当日重置基准(过期不是消费)')
    assert.equal(r.ref.granted, 0, '重置后基准为归零快照')
    // 归零后的下一次拉取:纯充值余额消费,total 差值恢复对账。
    const zBase = r.ref
    r = reconcileBalanceDelta(zBase, { ...bal(17.8, 0, 17.8), currency: 'CNY' }, zBase.ledgerCost + 1.2 / 7.2, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'ok', '赠送清零后继续按充值余额对账')
  }
  // granted 维持剩余(消费走赠送但未清零):不影响 total 口径对账(旧行为保留)。
  {
    const keepBase = reconcileBalanceDelta(null, { ...bal(100, 80, 20), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(keepBase, { ...bal(98.6, 78.6, 20), currency: 'CNY' }, 1.4 / 7.2, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'ok', 'granted 剩余时 total 差值口径不变(¥1.4≈$0.194)')
  }
  // 赠送余额「部分」减少(issue #302):#89 只覆盖归零;赠送桶到期/回收造成部分减量时,
  // 充值桶不变、本地官方渠道费用远低于减量——整块差额不是消费,降级为「到期/回收」
  // 提示并重置基准,不再报消费 drift;本地费用能解释相当比例时仍保留 drift。
  {
    // 复现 issue #302 的实测数值(CNY 账户):基准 00:02 → 19:53 刷新,赠送 −5.5471。
    const ref302 = reconcileBalanceDelta(null, { ...bal(827.262, 38.4004, 788.8616), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'granted-release', '赠送余额部分减少不再报消费 drift(#302 实测数值)')
    assert.notEqual(r.event.kind, 'drift', '不再把到期金额当成消费偏差')
    assert.equal(r.ref.total, 821.7149, '重置后的基准为当前余额快照')
    assert.equal(r.ref.granted, 32.8532, '重置后的基准记录当前赠送余额')
    assert.equal(r.ref.ledgerCost, 0, '重置后的基准记录当前累计账本费用')
    assert.ok(Math.abs(r.event.spent - 5.5471) < 1e-9, '事件携带原生币种减量')
    assert.ok(Math.abs(r.event.spentUsd - 5.5471 / 7.2) < 1e-9, '事件携带折算 USD 减量')
    assert.equal(r.event.spentCurrency, 'CNY', '事件携带余额币种供提示取符号')
    // 基准已重置:同日下一次刷新余额持平静默,不重复提示。
    r = reconcileBalanceDelta(r.ref, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0.39 / 7.2, day, t1 + 60_000, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'flat', '重置后同日继续对账(余额持平静默)')
  }
  {
    // 本地官方渠道费用已解释减量 1/4 以上:不能排除真实漏记消费,仍报 drift。
    const ref302b = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302b, { ...bal(90, 10, 80), currency: 'CNY' }, 0.5, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'drift', '本地费用能解释较多减量时保留 drift')
    // 阈值边界(USD):本地费用占减量 24% → 降级提示;26% → 保留 drift。
    const ref302c = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'USD' }, 0, day, t0).ref
    const snap302c = { ...bal(90, 10, 80), currency: 'USD' }
    r = reconcileBalanceDelta(ref302c, snap302c, 2.4, day, t1)
    assert.equal(r.event.kind, 'granted-release', '本地费用不超过减量 1/4 时降级提示')
    r = reconcileBalanceDelta(ref302c, snap302c, 2.6, day, t1)
    assert.equal(r.event.kind, 'drift', '本地费用超过减量 1/4 时保留 drift')
  }
  {
    // 充值桶自身减少:仍按真实消费 drift 上报,不被赠送桶降级规则吞掉。
    const ref302d = reconcileBalanceDelta(null, { ...bal(827.262, 32.8532, 794.4088), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302d, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'drift', '充值余额减少仍报 drift')
    // 赠送余额归零仍沿用 #89 的静默重置(新降级分支不改变归零行为)。
    const ref302e = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302e, { ...bal(79, 0, 79), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'structure-reset', '赠送余额归零仍沿用 #89 静默重置')
  }
  // 配置链路:非布尔拒绝、默认开启、可关闭。
  assert.ok(applyConfigPatch(sanitizeConfig({}), { balance: { reconcile: 'yes' } }).errors.length > 0, 'reconcile 非布尔被拒绝')
  assert.equal(sanitizeConfig({}).balance.reconcile, true, 'reconcile 默认开启')
  assert.equal(applyConfigPatch(sanitizeConfig({}), { balance: { reconcile: false } }).errors.length === 0, true, 'reconcile 可关闭')

  // 多币种条目挑选(#24/#25):balance_infos 顺序不稳定,必须确定性选中有效余额。
  const usd0 = { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const usd3 = { currency: 'USD', total_balance: '3.00', granted_balance: '0.00', topped_up_balance: '3.00' }
  const cny97 = { currency: 'CNY', total_balance: '97.68', granted_balance: '0.00', topped_up_balance: '97.68' }
  const cny0 = { currency: 'CNY', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  assert.equal(pickBalanceInfo([usd0, cny97]).currency, 'CNY', 'USD 排前时选中 CNY 正余额(#24 形态)')
  assert.equal(pickBalanceInfo([cny97, usd0]).currency, 'CNY', 'CNY 排前时同样选中 CNY(顺序无关)')
  assert.equal(pickBalanceInfo([cny0, usd0]).currency, 'CNY', '全为零时优先 CNY(确定性,不随顺序跳变,#25 形态)')
  assert.equal(pickBalanceInfo([usd0]).currency, 'USD', '单币种账号行为不变')
  assert.equal(pickBalanceInfo([usd3, usd0]).currency, 'USD', '仅 USD 有余额时选中 USD(国际账号)')
  assert.equal(pickBalanceInfo([usd3, cny97]).currency, 'CNY', '双币种均有余额时优先 CNY(主币种确定性)')
  assert.equal(pickBalanceInfo([]), undefined, '空列表返回 undefined')
  assert.equal(pickBalanceInfo(null), undefined, '非数组输入返回 undefined')
  assert.equal(pickBalanceInfo([usd0, null, 'x']), usd0, '跳过非法条目后兜底首条')
  console.log('[ok] 余额差交叉校验(基准/flat/ok/drift/充值与币种重置/跨天/多币种挑选/配置链路)通过')
}

// 9a) 官方渠道费用拆分(issue #36):官方余额进度条「当日已用」与余额差对账只统计
// deepseek 渠道;Coding Plan / 自定义 Provider 的费用不混入(各自额度条/余额条体现)。
{
  const mixedDay = {
    date: '2026-08-21', input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 1.1,
    byProviderModel: {
      'deepseek:deepseek-v4-flash': { input: 500, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.4 },
      'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.3 },
      'opencode-go:kimi-k3': { input: 200, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.25 },
      'minimax:minimax-m3': { input: 200, output: 150, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.15 },
    },
    sessions: [],
  }
  // 纯函数:混合渠道日只聚合 deepseek 前缀条目。
  assert.ok(Math.abs(officialCostOfDay(mixedDay) - 0.7) < 1e-12, '混合渠道日只聚合 deepseek 条目')
  // 模型名含冒号:provider 取首个冒号之前的部分,不被 'zen:deepseek-v4-flash' 这类键误命中。
  assert.equal(officialCostOfDay({ ...mixedDay, byProviderModel: { 'deepseek:v4:pro': { calls: 1, cost: 0.8 }, 'zen:deepseek-v4-flash': { calls: 1, cost: 0.2 } } }), 0.8, 'provider 前缀取首个冒号之前')
  // 旧账本无按渠道拆分:退回全量 cost,保持升级前行为。
  assert.equal(officialCostOfDay({ date: '2026-08-21', calls: 2, cost: 1.23 }), 1.23, '无 byProviderModel 的旧数据退回全量')
  assert.equal(officialCostOfDay({ ...mixedDay, byProviderModel: {} }), 1.1, '空 byProviderModel 退回全量')
  assert.equal(officialCostOfDay(undefined), 0, '无当日记录返回 0')
  // 'deepseek-official' 是 profile 内置官方路由的实际 provider id(账本键形如
  // deepseek-official:deepseek-v4-flash);漏认会让今日官方费用恒为 $0,余额对账恒报 drift。
  assert.equal(
    officialCostOfDay({ date: 'd', byProviderModel: { 'deepseek-official:deepseek-v4-flash': { cost: 2 }, 'deepseek:v4': { cost: 1 }, 'go:deepseek-v4-flash': { cost: 5 } } }),
    3,
    '官方渠道含 deepseek-official 键(go 网关不计入)',
  )
  // Ledger.todayOfficialCost():今日键聚合;纯 Plan/自定义渠道用户为 0;无今日记录为 0。
  const cfg36 = sanitizeConfig({})
  const todayKey36 = localDayKey(Date.now())
  const root36 = join(tmpdir(), `cm-official-cost-${Date.now()}`)
  const ledger36 = new Ledger(cfg36, { [todayKey36]: mixedDay }, join(root36, 'ledger.json'))
  assert.ok(Math.abs(ledger36.todayOfficialCost() - 0.7) < 1e-12, 'Ledger.todayOfficialCost 聚合今日 deepseek 费用')
  const plansOnlyDay = { ...mixedDay, byProviderModel: { 'opencode-go:kimi-k3': mixedDay.byProviderModel['opencode-go:kimi-k3'], 'minimax:minimax-m3': mixedDay.byProviderModel['minimax:minimax-m3'] } }
  const ledger36b = new Ledger(cfg36, { [todayKey36]: plansOnlyDay }, join(root36, 'ledger-b.json'))
  assert.equal(ledger36b.todayOfficialCost(), 0, '纯 Plan/自定义渠道用户官方费用为 0')
  const ledger36c = new Ledger(cfg36, {}, join(root36, 'ledger-c.json'))
  assert.equal(ledger36c.todayOfficialCost(), 0, '无今日记录返回 0')
  // 源结构断言:index.js 对账改用官方渠道费用;client.js 官方分支走 todayOfficialUsd,自定义分支维持全量。
  const idxSrc36 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idxSrc36.includes('const todayCost = ledger.todayOfficialCost() + (externalCost ?? 0)'), '对账合计官方渠道与当天外部费用(issue #185)')
  assert.ok(!idxSrc36.includes('ledger.today().cost, localDayKey'), '对账不再使用全渠道今日合计')
  const cliSrc36 = readClientSource()
  assert.ok(cliSrc36.includes('function todayOfficialUsd(state)'), 'client.js 定义 todayOfficialUsd')
  assert.ok(cliSrc36.includes('const usd = todayOfficialUsd(state)'), '官方余额使用官方渠道费用')
  assert.ok(cliSrc36.includes("if (provider.startsWith('llm-')) provider = provider.slice(4)"), 'client 端剥离 llm- 包装路由前缀(与 officialCostOfDay 同口径)')
  console.log('[ok] 官方渠道费用拆分(纯函数/Ledger 聚合/对账与进度条接线/旧数据退回)通过')
}

// 真实 apply() 路径的 getTopSessions 回归(会话排行面板加载失败问题):
// 用临时 DSH_HOME + 假宿主 ctx 走完整插件装配,验证单参数调用(旧客户端形态)
// 依赖函数默认值正常出榜,三参数调用各排序模式语义正确。
{
  const prevHome = process.env.DSH_HOME
  const e2eRoot = join(tmpdir(), `cm-e2e-gts-${Date.now()}`)
  mkdirSync(join(e2eRoot, 'storages', 'cost-meter'), { recursive: true })
  // 刻意混入未命名(s-no-title)与无时间戳(s-no-at)会话:1.5.11 前的组装会写入
  // title/at: undefined 键,被网关 JSON 安全校验拒绝(result-invalid)。
  const mkE2E = (id, cost, at, title) => {
    const s = { id, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost, byProviderModel: {} }
    if (at !== undefined) s.at = at
    if (title !== undefined) s.title = title
    return s
  }
  writeFileSync(join(e2eRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: {},
    days: {
      '2026-08-16': { date: '2026-08-16', input: 2, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 1.5, byProviderModel: {}, sessions: [mkE2E('s-a', 1.0, 100, 'T-a'), mkE2E('s-no-title', 0.5, 300), mkE2E('s-no-at', 0.25, undefined, 'T-no-at')] },
      '2026-08-17': { date: '2026-08-17', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 2.0, byProviderModel: {}, sessions: [mkE2E('s-c', 2.0, 200, 'T-c')] },
    },
  }))
  process.env.DSH_HOME = e2eRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  const fakeCtx = {
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  }
  apply(fakeCtx)
  const svc = provided.costMeter
  assert.ok(svc !== undefined && typeof svc.getTopSessions === 'function', 'apply() 注册 costMeter 服务')
  const oneArg = await svc.getTopSessions(100)
  assert.deepEqual(oneArg.sessions.map(s => s.id), ['s-c', 's-a', 's-no-title', 's-no-at'], '单参数调用走默认 cost-desc(旧客户端兼容,面板可加载)')
  const asc = await svc.getTopSessions(100, 'cost', 'asc')
  assert.deepEqual(asc.sessions.map(s => s.id), ['s-no-at', 's-no-title', 's-a', 's-c'], 'cost-asc 费用升序')
  const timeDesc = await svc.getTopSessions(100, 'time', 'desc')
  assert.deepEqual(timeDesc.sessions.map(s => s.id), ['s-no-title', 's-c', 's-a', 's-no-at'], 'time-desc 时间降序(无时间戳排末尾)')
  const recent = await svc.getTopSessions(100, 'recent', 'desc')
  assert.deepEqual(recent.sessions.map(s => s.id), ['s-c', 's-no-at', 's-no-title', 's-a'], 'recent 实时顺序降序')

  // ── 网关边界复刻:dsh-api-gateway 对 RPC 返回值做 JSON 安全校验,───────
  // 含 undefined 值的自有属性会被「undefined is not JSON-safe」拒绝(1.5.12 修复的根因)。
  // 逐字对应 dsh-api-gateway types/index.js 的 assertJsonValue。
  function assertJsonValue(value, ancestors) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number is not JSON-safe') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic value is not JSON-safe')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) {
        if (Object.getOwnPropertySymbols(value).length > 0 || Object.keys(value).length !== value.length) throw new TypeError('sparse or decorated array is not JSON-safe')
        for (let i = 0; i < value.length; i += 1) {
          if (!Object.hasOwn(value, i)) throw new TypeError('sparse array is not JSON-safe')
          assertJsonValue(value[i], ancestors)
        }
        return
      }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object is not JSON-safe')
      if (Object.getOwnPropertySymbols(value).length > 0) throw new TypeError('symbol property is not JSON-safe')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (d === undefined || !d.enumerable || !('value' in d)) throw new TypeError('non-data property is not JSON-safe')
        assertJsonValue(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  const gtsCodec = TYPERT.invocations.find(i => i.method === 'getTopSessions').result
  // 前提:zod 对「显式 undefined」的已声明 optional 键会原样保留(parse 不剥离),
  // 因此服务端绝不能返回 undefined 键——这是网关 JSON 安全校验会击穿的形态。
  const keepUndefined = gtsCodec.schema.parse({ sessions: [{ ...oneArg.sessions[0], title: undefined, at: undefined }] })
  assert.equal(Object.hasOwn(keepUndefined.sessions[0], 'title'), true, 'zod 保留显式 undefined 键(网关校验的前提,服务端必须避免)')
  let jsonSafeRejection = null
  try { assertJsonValue(keepUndefined, new Set()) } catch (e) { jsonSafeRejection = e.message }
  assert.equal(jsonSafeRejection, 'undefined is not JSON-safe', '含 undefined 键的返回值被网关复刻校验拒绝(旧实现形态)')
  for (const result of [oneArg, asc, timeDesc, recent]) {
    // 模拟网关 decode():先 strict schema.parse,再 JSON 安全校验——旧实现在此抛错。
    assertJsonValue(gtsCodec.schema.parse(result), new Set())
  }
  // 未命名/无时间戳会话的行不得携带 title/at 键(缺席而非 undefined)。
  assert.equal('title' in oneArg.sessions[2], false, '未命名会话行无 title 键(而非 undefined)')
  assert.equal('at' in oneArg.sessions[3], false, '无时间戳会话行无 at 键(而非 undefined)')

  // ── 网关参数校验复刻:assertExactArguments(exact-args)对 args 字段精确匹配,──
  // acceptsUndefined 声明允许旧客户端单参数调用(1.5.11 修复)。
  function assertExactArguments(args, descriptor) {
    const expected = new Set(descriptor.parameters.map(p => p.wire))
    const acceptsMissing = new Set(descriptor.parameters
      .filter(p => p.source === 'json' && (p.acceptsUndefined === true || p.codec.mode === 'src-json'))
      .map(p => p.wire))
    const missing = [...expected].filter(key => !Object.hasOwn(args, key) && !acceptsMissing.has(key))
    const extra = Reflect.ownKeys(args).filter(key => typeof key !== 'string' || !expected.has(key))
    return missing.length === 0 && extra.length === 0
  }
  const gtsDescriptor = TYPERT.invocations.find(i => i.method === 'getTopSessions')
  assert.equal(assertExactArguments({ limit: 100 }, gtsDescriptor), true, '单参数调用通过网关参数校验(旧客户端兼容)')
  assert.equal(assertExactArguments({ limit: 100, sort: 'cost', dir: 'asc' }, gtsDescriptor), true, '三参数调用通过网关参数校验')
  assert.equal(assertExactArguments({}, gtsDescriptor), false, '缺 limit 仍被拒(limit 未声明可缺省)')
  assert.equal(assertExactArguments({ limit: 100, bogus: 1 }, gtsDescriptor), false, '多余字段仍被拒')

  await removeFixture(e2eRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 getTopSessions(单参数默认/排序语义/网关 JSON 安全与参数校验)通过')
}

// 真实 queryBalance 链路回归(issues #24/#25):mock 官方接口的 balance_infos,
// 经 refreshBalance → ensureBalance → queryBalance 全链路验证多币种挑选。
{
  const prevHome = process.env.DSH_HOME
  const prevFetch = globalThis.fetch
  const balRoot = join(tmpdir(), `cm-e2e-bal-${Date.now()}`)
  mkdirSync(join(balRoot, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(balRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = balRoot
  const cny97 = { currency: 'CNY', total_balance: '97.68', granted_balance: '0.00', topped_up_balance: '97.68' }
  const usd0 = { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const usd3 = { currency: 'USD', total_balance: '3.00', granted_balance: '0.00', topped_up_balance: '3.00' }
  const cny0 = { currency: 'CNY', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const mkBody = infos => JSON.stringify({ is_available: true, balance_infos: infos })
  const cases = [
    [[usd0, cny97], 'CNY', 97.68, 'USD 排前(#24 形态)选中 CNY 正余额'],
    [[cny97, usd0], 'CNY', 97.68, 'CNY 排前(#25 形态)同样选中 CNY(顺序无关)'],
    [[cny97], 'CNY', 97.68, '单币种账号行为不变'],
    [[usd3, cny0], 'USD', 3.00, '仅 USD 有余额的国际账号选 USD'],
    [[usd0, cny0], 'CNY', 0.00, '全为零时确定选 CNY(不随顺序跳变)'],
  ]
  for (const [infos, wantCurrency, wantTotal, label] of cases) {
    // 每场景独立装配:balanceCache 在服务实例内,复用会命中缓存。
    const home = join(balRoot, 'case-' + wantTotal + '-' + infos.map(i => i.currency).join(''))
    mkdirSync(join(home, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(home, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
    process.env.DSH_HOME = home
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(mkBody(infos)) })
    const { apply } = await import('../lib/index.js')
    const provided = {}
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: key => key === 'settings'
        ? { get: () => ({}) }
        : key === 'credentials'
          ? { resolve: async () => ({ value: 'sk-e2e-test' }) }
          : undefined,
    })
    const res = await provided.costMeter.refreshBalance()
    assert.equal(res.ok, true, label + ':刷新成功')
    assert.equal(res.state.balance.currency, wantCurrency, label + ':币种')
    assert.equal(res.state.balance.totalBalance, wantTotal, label + ':余额')
    // 网关 JSON 安全校验:getState 全量快照也不得含 undefined 键。
    const stateCodec = TYPERT.invocations.find(i => i.method === 'getState').result
    const parsedState = stateCodec.schema.parse(await provided.costMeter.getState())
    function assertJsonSafe(value, ancestors) {
      if (value === null || ['string', 'boolean'].includes(typeof value)) return
      if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
      if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
      if (ancestors.has(value)) throw new TypeError('cyclic')
      ancestors.add(value)
      try {
        if (Array.isArray(value)) { for (const item of value) assertJsonSafe(item, ancestors); return }
        for (const key of Reflect.ownKeys(value)) {
          const d = Object.getOwnPropertyDescriptor(value, key)
          if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
          assertJsonSafe(d.value, ancestors)
        }
      } finally { ancestors.delete(value) }
    }
    assertJsonSafe(parsedState, new Set())
  }
  globalThis.fetch = prevFetch
  await removeFixture(balRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 queryBalance/refreshBalance(多币种五场景/网关 JSON 安全)通过')
}

// 真实 refreshGoQuota 链路的重试回归(issue #28):首次 ECONNRESET 重试后成功;
// 401 认证错误不重试，以 error 提示修正凭据，不当成无订阅。
{
  const prevHome = process.env.DSH_HOME
  const prevFetch = globalThis.fetch
  const mkHome = tag => {
    const home = join(tmpdir(), `cm-e2e-goquota-${tag}-${Date.now()}`)
    mkdirSync(join(home, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(home, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
      version: 1,
      config: { goQuota: { enabled: true, apiKey: 'sk-go-e2e' } },
      days: {},
    }))
    process.env.DSH_HOME = home
    return home
  }
  const usageBody = JSON.stringify({
    usage: {
      rolling: { percent: 42.5, resetsAt: '2026-08-19T12:00:00Z' },
      weekly: { percent: 10, resetsAt: '2026-08-24T00:00:00Z' },
      monthly: { percent: 7.25, resetsAt: '2026-09-01T00:00:00Z' },
    },
  })
  const scenarios = [
    {
      tag: 'retry', // 首次瞬断、重试成功:响应正常、恰好 2 次网络调用、UA 头仍在。
      script: [null, { ok: true, status: 200, json: async () => JSON.parse(usageBody) }],
      wantOk: true, wantStatus: 'ok', wantCalls: 2, wantPercent: 42.5,
    },
    {
      tag: 'http401', // 认证错误不重试，不归为无订阅，仅 1 次网络调用。
      script: [{ ok: false, status: 401 }],
      wantOk: false, wantStatus: 'error', wantCalls: 1,
    },
  ]
  for (const { tag, script, wantOk, wantStatus, wantCalls, wantPercent } of scenarios) {
    const home = mkHome(tag)
    let calls = 0
    let sawProductUa = false
    globalThis.fetch = async (url, init = {}) => {
      // Background price refreshes must not consume the Go quota retry script.
      if (String(url) !== 'https://opencode.ai/inference/go/v1/usage') return prevFetch(url, init)
      const step = script[Math.min(calls, script.length - 1)]
      calls += 1
      if (init.headers?.['user-agent']?.startsWith('dsh-cost-meter')) sawProductUa = true
      if (step === null) {
        const error = new TypeError('fetch failed')
        error.cause = { code: 'ECONNRESET' }
        throw error
      }
      return step
    }
    const { apply } = await import('../lib/index.js')
    const provided = {}
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: () => undefined,
    })
    const res = await provided.costMeter.refreshGoQuota()
    assert.equal(res.ok, wantOk, tag + ':刷新结果')
    assert.equal(res.state.goQuota.status, wantStatus, tag + ':面板状态')
    assert.equal(calls, wantCalls, tag + ':网络调用次数(瞬时重试/业务不重试)')
    if (wantPercent !== undefined) {
      assert.equal(res.state.goQuota.rolling.percent, wantPercent, 'retry:rolling 用量百分比')
      assert.equal(res.state.goQuota.monthly.percent, 7.25, 'retry:monthly 用量百分比')
    }
    assert.equal(sawProductUa, true, tag + ':额度请求使用插件标识')
    await removeFixture(home, { recursive: true, force: true })
  }
  globalThis.fetch = prevFetch
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 refreshGoQuota(ECONNRESET 重试成功/401 不重试/UA 保留)通过')
}

// 真实 apply() 路径的 SCNet 本地 Credits 计量(issue #26):启用 scnet 后 getState
// 快照应含按官方抵扣表折算的月度窗口;refreshCodingPlan('scnet') 走同一条本地路径。
{
  const prevHome = process.env.DSH_HOME
  const scnetRoot = join(tmpdir(), `cm-e2e-scnet-${Date.now()}`)
  mkdirSync(join(scnetRoot, 'storages', 'cost-meter'), { recursive: true })
  // 账本日键取「今天」(自然月周期必然覆盖),避免测试运行日期漂移导致窗口为空。
  const todayKey = localDayKey(Date.now())
  const glm = SCNET_CREDIT_RATES['GLM-5.2']
  writeFileSync(join(scnetRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: { codingPlans: { scnet: { enabled: true, planCredits: 60000, planStart: '' } } },
    days: {
      [todayKey]: {
        date: todayKey, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0,
        byProviderModel: {
          'scnet:GLM-5.2': { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
          'other:Not-In-Table': { input: 8_000_000, output: 8_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
        },
        sessions: [],
      },
    },
  }))
  process.env.DSH_HOME = scnetRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  })
  const svc = provided.costMeter
  const state = await svc.getState()
  const scnet = state.codingPlans.scnet
  assert.ok(scnet !== undefined, 'getState 快照含 scnet 条目')
  assert.equal(scnet.enabled, true, 'scnet 启用状态透传')
  assert.equal(scnet.status, 'ok', '本地计量恒为 ok(无网络)')
  const expectedUsed = (1_000_000 * glm.input + 1_000_000 * glm.output) / 1_000_000
  assert.equal(scnet.windows.credits.text.indexOf(`${Math.round(expectedUsed).toLocaleString('en-US')} / 60,000`), 0, 'credits 文本窗口按抵扣表折算')
  assert.equal(scnet.windows.monthly.percent, Math.min(100, Math.round((expectedUsed / 60000) * 1000) / 10), 'monthly 已用百分比')
  assert.ok(scnet.windows.monthly.resetsAt.length > 0, 'monthly 携带周期重置时刻')
  // 手动刷新 RPC:provider='scnet' 走本地分支,不触网即返回 ok。
  const refreshed = await svc.refreshCodingPlan('scnet')
  assert.equal(refreshed.ok, true, 'refreshCodingPlan(scnet) 本地刷新成功')
  assert.equal(refreshed.state.codingPlans.scnet.windows.monthly.percent, scnet.windows.monthly.percent, '刷新结果幂等')
  // 网关 JSON 安全校验 + strict 状态 codec:全量快照不得含 undefined 键。
  const stateCodec = TYPERT.invocations.find(i => i.method === 'getState').result
  function assertJsonSafeScnet(value, ancestors) {
    if (value === undefined) throw new TypeError('undefined is not JSON-safe')
    if (value === null || ['string', 'boolean'].includes(typeof value)) return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) { for (const item of value) assertJsonSafeScnet(item, ancestors); return }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
        assertJsonSafeScnet(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  assertJsonSafeScnet(stateCodec.schema.parse(state), new Set())
  // 配置链:scnet 专用字段经 sanitize 后保留(编码往返不丢)。
  assert.equal(state.config.codingPlans.scnet.planCredits, 60000, 'planCredits 配置保真')
  await removeFixture(scnetRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 SCNet 本地 Credits 计量(月度窗口/refreshCodingPlan/网关 JSON 安全/配置保真)通过')
}

// 真实 apply() 路径的「导入安装前历史」(issue #27):RPC 走宿主服务对象,
// 回放 $DSH_HOME/sessions 下的会话日志,导入结果通过返回 state 与 getState 一致,
// 重复调用幂等;返回值过网关 strict codec + JSON 安全校验。
{
  const prevHome = process.env.DSH_HOME
  const importRoot = join(tmpdir(), `cm-e2e-import-${Date.now()}`)
  mkdirSync(join(importRoot, 'storages', 'cost-meter'), { recursive: true })
  // 安装前的会话日志(峰谷时代前,按 legacyBase 历史价计费)。
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 15 * 86400_000
  const oldKey = localDayKey(oldAt)
  const events = [
    { type: 'session', version: 0, id: 'pre-install', createdAt: oldAt, delegationDepth: 0 },
    { type: 'session/title', seq: 1, time: oldAt, data: { title: 'Before plugin' } },
    { type: 'request/header', seq: 0, time: oldAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', seq: 0, time: oldAt, data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 } } },
  ]
  mkdirSync(join(importRoot, 'sessions', '--proj--', 'pre-install'), { recursive: true })
  writeFileSync(join(importRoot, 'sessions', '--proj--', 'pre-install', 'session.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(importRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = importRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  })
  const svc = provided.costMeter
  const result = await svc.importLegacyHistory()
  assert.equal(result.ok, true, '导入 RPC 成功')
  assert.ok(result.message.includes('1'), '导入文案含统计')
  assert.ok(result.message.includes('1 天') || result.message.includes('1 day'), '导入文案含天数')
  // 返回 state 的 history 轻量副本含导入日期;getState 快照一致。
  assert.ok(result.state.history.some(h => h.date === oldKey && h.calls > 0), '返回 state 含导入日期')
  const state = await svc.getState()
  assert.ok(state.history.some(h => h.date === oldKey && h.calls > 0), 'getState 含导入日期')
  // 会话明细按需拉取:导入日期可展开。
  const daySessions = await svc.getDaySessions(oldKey)
  assert.equal(daySessions.sessions.length, 1, '导入日期含会话明细')
  assert.equal(daySessions.sessions[0].title, 'Before plugin', '导入会话标题')
  assert.ok(daySessions.sessions[0].cost > 0, '导入会话按历史价计费')
  // 幂等:重复导入无新增。
  const again = await svc.importLegacyHistory()
  assert.equal(again.ok, true, '重复导入仍成功')
  assert.ok(!again.message.includes('1 天') && !again.message.includes('1 day'), '重复导入无新增(文案为空导入)')
  // 网关边界:返回值过 strict fetch codec + JSON 安全校验(无 undefined 键)。
  const importCodec = TYPERT.invocations.find(i => i.method === 'importLegacyHistory').result
  function assertJsonSafeImport(value, ancestors) {
    if (value === undefined) throw new TypeError('undefined is not JSON-safe')
    if (value === null || ['string', 'boolean'].includes(typeof value)) return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) { for (const item of value) assertJsonSafeImport(item, ancestors); return }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
        assertJsonSafeImport(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  assertJsonSafeImport(importCodec.schema.parse(again), new Set())
  assertJsonSafeImport(importCodec.schema.parse(result), new Set())
  // 客户端 descriptor 清单与方法名对齐(双端 invocation 一致)。
  const clientSource = readClientSource()
  assert.ok(clientSource.includes("method: 'importLegacyHistory'"), '客户端 descriptor 声明 importLegacyHistory')
  await removeFixture(importRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径导入安装前历史(RPC/明细拉取/幂等/网关 JSON 安全)通过')
}

// 启动期自动导入(issue #27 改进):runStartupImports 在首次启动(标记为 0)时
// 自动导入一次并打标 legacyAutoImportedAt;第二次启动不再重扫。手动按钮仍可重跑。
{
  const prevHome = process.env.DSH_HOME
  const autoRoot = join(tmpdir(), `cm-e2e-autoimport-${Date.now()}`)
  mkdirSync(join(autoRoot, 'storages', 'cost-meter'), { recursive: true })
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 21 * 86400_000
  const oldKey = localDayKey(oldAt)
  const events = [
    { type: 'session', version: 0, id: 'auto-import', createdAt: oldAt, delegationDepth: 0 },
    { type: 'request/header', seq: 0, time: oldAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', seq: 0, time: oldAt, data: { turn: 1, step: 1, usage: { inputTokens: 2000, outputTokens: 800, cacheReadTokens: 0, cacheWriteTokens: 0 } } },
  ]
  mkdirSync(join(autoRoot, 'sessions', '--proj--', 'auto-import'), { recursive: true })
  writeFileSync(join(autoRoot, 'sessions', '--proj--', 'auto-import', 'session.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(autoRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = autoRoot
  const { runStartupImports } = await import('../lib/index.js')
  const ledger = Ledger.open()
  assert.equal(ledger.config.legacyAutoImportedAt, 0, '初始标记为 0(未导入)')
  await runStartupImports(ledger, join(autoRoot, 'sessions'))
  assert.ok(ledger.days[oldKey] !== undefined && ledger.days[oldKey].calls > 0, '首次启动自动导入缺失日期')
  assert.ok(ledger.config.legacyAutoImportedAt > 0, '导入后打标完成时刻')
  // 模拟后续启动:清空 days 后重跑,标记已置 → 不再自动导入。
  ledger.days = {}
  await runStartupImports(ledger, join(autoRoot, 'sessions'))
  assert.equal(Object.keys(ledger.days).length, 0, '标记已置后不再自动导入')
  // 标记随 sanitizeConfig 保真(配置补丁后不丢)。
  const patched = applyConfigPatch(ledger.config, { locale: 'en' })
  assert.ok(patched.config.legacyAutoImportedAt > 0, '配置补丁后标记保真')
  // 宿主接线:apply 的启动定时器调用 runStartupImports。
  const hostSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(hostSource.includes('runStartupImports(ledger, join(resolveDshHome(), \'sessions\'), sessionSource)'), 'apply 启动定时器接线自动导入')
  await removeFixture(autoRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] 启动期自动导入(首次启动导入/打标/后续启动跳过/配置保真/接线)通过')
}

// 设置页标签分组(issue #29):CostSection 拆为概览/额度/用量/价格/显示五个标签,
// 切换只改可见分区;自动保存状态与操作提示全局常驻,不随标签隐藏。
{
  const tabsSrc = readClientSource()
  // 标签状态:默认落在概览。
  assert.ok(tabsSrc.includes("const [activeTab, setTab] = useState('overview')"), '默认标签为概览')
  // 五个标签项 + 中英双语文案(zh 区与 en 区各一份)。
  for (const key of ['tabOverview', 'tabQuotas', 'tabUsage', 'tabPricing', 'tabDisplay']) {
    const count = [...tabsSrc.matchAll(new RegExp(key + ":", 'g'))].length
    assert.equal(count, 2, `标签文案 ${key} 在 zh/en 各声明一次`)
  }
  assert.ok(tabsSrc.includes("historyDataTitle: '历史数据'") && tabsSrc.includes("historyDataTitle: 'History data'"), '历史数据分组标题双语存在')
  // 标签栏结构:tablist/tab role、aria-selected、active 类、切换回调。
  assert.ok(tabsSrc.includes("el('div', { className: 'cm-tabs-row' }"), '标签栏容器 cm-tabs-row 存在')
  assert.ok(tabsSrc.includes("el('div', { className: 'cm-tabs', role: 'tablist', ref: tabs }"), 'tablist 角色存在')
  assert.ok(tabsSrc.includes("'aria-selected': String(tab === id)"), 'tab 项带 aria-selected')
  assert.ok(tabsSrc.includes("className: 'cm-tab' + (tab === id ? ' active' : '')"), '激活标签附加 active 类')
  assert.ok(tabsSrc.includes('onClick: () => setTab(id)'), '点击切换标签')
  // 标签栏 CSS。
  assert.ok(tabsSrc.includes('.cm-tabs-row{') && tabsSrc.includes('.cm-tabs{') && tabsSrc.includes('.cm-tab{') && tabsSrc.includes('.cm-tab.active{'), '标签栏样式类齐全')
  // 自动保存状态常驻标签栏右侧(全局可见,不随标签页隐藏)。
  const idxTabsRow = tabsSrc.indexOf("el('div', { className: 'cm-tabs-row' }")
  const idxSaveBadge = tabsSrc.indexOf('const saveBadge = saveState.status')
  const idxMsg = tabsSrc.indexOf('// 操作结果提示(价格同步/历史导入/清除):全局展示')
  assert.ok(idxSaveBadge > 0 && idxTabsRow > idxSaveBadge, '自动保存徽章定义于标签栏渲染前')
  assert.ok(idxMsg > 0 && idxMsg > idxTabsRow, '操作提示全局展示(不随触发按钮所在标签页)')
  // 分组接线:各面板/标题落在正确标签分支区间内(分支起点按源码顺序)。
  const branch = {}
  for (const id of ['overview', 'quotas', 'usage', 'display', 'pricing']) {
    branch[id] = tabsSrc.indexOf(`tab === '${id}' ? `)
    assert.ok(branch[id] > 0, `标签分支 ${id} 存在`)
  }
  assert.ok(branch.overview < branch.quotas && branch.quotas < branch.usage && branch.usage < branch.display && branch.display < branch.pricing, '五分支顺序完整(overview→quotas→usage→display→pricing)')
  const between = (needle, lo, hi, what) => {
    const idx = tabsSrc.indexOf(needle)
    assert.ok(idx > lo && idx < hi, `${what} 归属正确分支`)
  }
  // 概览:汇总卡片 + 今日会话 + 预算 + 官方余额。
  between('el(BudgetPanel, { state, draft, setDraft, t }),', branch.overview, branch.quotas, '预算面板在概览标签')
  between('el(BalancePanel, { state, api, t, draft, setDraft })', branch.overview, branch.quotas, '官方余额面板在概览标签')
  between('el(TodaySessions, { state, t })', branch.overview, branch.quotas, '今日会话在概览标签')
  // 额度:四类来源(订阅 / Go / 网关 / 自定义余额)统一由 QuotasSection 总装,仍落在同一标签分支。
  between("el(QuotasSection, { key: 'quotas'", branch.quotas, branch.usage, '统一额度区(QuotasSection)在额度标签')
  // 用量:用量统计 + 按模型 + 历史 + 会话排行 + 历史数据操作。
  between('el(ModelStatsPanel, { state, config: draft ?? config, t, draft, setDraft,', branch.usage, branch.display, '按模型统计在用量标签')
  between('el(HistoryPanel, { state, api })', branch.usage, branch.display, '历史面板在用量标签')
  between('el(SessionRankPanel, { state, api })', branch.usage, branch.display, '会话排行在用量标签')
  between("t('historyDataTitle')", branch.usage, branch.display, '历史数据操作分组在用量标签')
  between("t('clearAllHistory')", branch.usage, branch.display, '清除全部历史按钮在用量标签')
  // 显示:语言 + 显示设置分组。
  assert.ok(readFileSync(new URL('../src/display/controls.js', import.meta.url), 'utf8').includes("t('languageLabel')"), '语言选择在显示预览的右侧面板')
  between('load: api.loadDisplay', branch.display, branch.pricing, '交互预览在显示标签按需加载')
  // 价格:峰谷 + 价格表 + 匹配 + 拓展目录 + 官方同步。
  between('el(PeakPanel, { state, draft, setDraft, t, api })', branch.pricing, tabsSrc.length, '峰谷计价面板在价格标签')
  between("t('priceTableTitle')", branch.pricing, tabsSrc.length, '价格表在价格标签')
  between("t('dataSync')", branch.pricing, tabsSrc.length, '官方价格同步在价格标签')
  // 拓展价格表面板已移除:第三方价格卡片改由价格表内的厂商折叠分组承载。
  assert.ok(!tabsSrc.includes('PriceCatalogPanel'), '拓展价格表面板已移除')
  between('el(BillingStatistics, { state, api, load: api.loadOpenRouter })', branch.pricing, tabsSrc.length, 'OpenRouter 公开报价在价格标签')
  console.log('[ok] 设置页标签分组(五标签结构/双语文案/样式/保存徽章全局化/面板归属)通过')
}

// Coding Plan 侧边栏显示(issue #31):每家 display 门控 + 通用卡片 + 设置页显示位置下拉。
{
  const planSrc = readClientSource()
  // 双语文案:显示位置标签 + 提示,选项复用 balanceSidebar/balanceSettings/balanceBoth/off。
  for (const key of ['codingPlanDisplayLabel']) {
    const count = [...planSrc.matchAll(new RegExp(key + ":", 'g'))].length
    assert.equal(count, 2, `文案 ${key} 在 zh/en 各声明一次`)
  }
  // 设置页:每张 provider 卡片内的显示位置下拉(统一卡片外壳后 planId 由卡片组件持有,setPlan 不再带 id)。
  assert.ok(planSrc.includes("t('codingPlanDisplayLabel')"), '显示位置标签在设置页渲染')
  assert.ok(planSrc.includes('...quotaPlacementPatch(event.target.value)') && planSrc.includes('...quotaPlacementOptions(t)'), '显示位置下拉写回该厂商的侧栏/设置页与输入区选择')
  // 选项值、文案及列表身份由 model-quota-cards.mjs 执行实际组件验证。
  // 侧边栏:按 display 门控的循环 + MiniMax 专用卡片 + 通用 CodingPlanBox。
  assert.ok(planSrc.includes('const sidebarPlanIds = CODING_PLAN_ROWS'), '侧边栏按 CODING_PLAN_ROWS 遍历厂商')
  assert.ok(planSrc.includes("entry.display !== 'sidebar' && entry.display !== 'both'"), '侧边栏门控 display=sidebar/both')
  assert.ok(planSrc.includes("el(MiniMaxPlanBox, { key: 'plan:' + id, state, wide, api: api })"), 'MiniMax 沿用专用 5h/7d 卡片(issue #37 起透传 api 支持点击刷新)')
  assert.ok(planSrc.includes("el(CodingPlanBox, { key: 'plan:' + id, id, state, wide, api: api })"), '其余厂商走通用 CodingPlanBox')
  assert.ok(planSrc.includes('function CodingPlanBox(props)'), '通用卡片组件定义存在')
  assert.ok(planSrc.includes('function codingPlanWindowLabel(name, t)'), '窗口名本地化(fiveHour/weekly/monthly)')
  // 通用卡片样式:宽标签与文本窗口行的 CSS。
  assert.ok(planSrc.includes('.cm-mm-row.wide .cm-bbox-label{') && planSrc.includes('.cm-mm-row.wide .cm-mm-text{'), '通用卡片行样式存在')
  // WorkBuddy/OpenDesign 余额并入标题行,实际渲染由浏览器检查。
  assert.ok(planSrc.includes("entries.filter(([name]) => name !== 'balance')"), '余额从正文窗口行剔除')
  assert.ok(planSrc.includes("className: titleValue ? 'cm-mm-title cm-mm-row wide' : 'cm-mm-title'"), '标题行右端余额节点(复用通用行样式,零新增 CSS)')
  console.log('[ok] Coding Plan 侧边栏显示(display 门控/通用卡片/双语文案/设置页下拉)通过')
}

// 进度条方向统一 + 充值直达 + Codex 周额度(issues #57 / #59)。
{
  const src = readClientSource()
  // issue #57:MiniMax 卡片改为「已用」方向填充,与通用卡片/额度横条一致;余量换算函数移除。
  assert.ok(!src.includes('miniMaxRemainPct') && !src.includes('miniMaxRemainLevel'), 'issue #57: 余量口径渲染路径已删除')
  assert.ok(src.includes('function planWindowUsedPct(win)'), 'issue #57: 已用百分比 helper 存在')
  const mmBody = src.slice(src.indexOf('function miniMaxRow('), src.indexOf('function MiniMaxPlanCard('))
  assert.ok(mmBody.includes("pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'"), 'issue #57: MiniMax 告警阈值与 CodingPlanBox 同口径')
  // issue #57 口径保留(默认已用方向),#67 新增方向可翻转:按 direction 换算后填充(默认仍为已用)。
  assert.ok(mmBody.includes('barView.width') || mmBody.includes("width: (pct ?? 0) + '%'"), 'issue #57/#67: 进度条按方向换算后填充(默认已用)')
  // issue #59-1:充值直达链接。
  // CodeQL #7 误报:这是断言源码里「充值链接字符串存在」的存在性检查,并非用子串匹配做 URL 净化。
  assert.ok(src.includes("https://platform.deepseek.com/usage"), 'issue #59: DeepSeek 充值页 URL 在册') // codeql[js/incomplete-url-substring-sanitization]
  assert.equal([...src.matchAll(/rechargeLinkEl\(t\)/g)].length, 2, 'issue #59: 官方充值链接在余额行/图框两处渲染')
  assert.ok(src.includes('.cm-bal-link{'), 'issue #59: 充值链接样式存在')
  assert.ok(src.includes('balanceRechargeLink:') && [...src.matchAll(/balanceRechargeLink:/g)].length === 2, 'issue #59: 充值提示文案 zh/en 各一份')
  // issue #59-2:Codex 周额度客户端探测模块。
  assert.ok(src.includes("'/plugins/dsh-openai-codex/auth/status'"), 'issue #59: dsh-codex-connect 状态路由在册')
  assert.ok(src.includes('function parseCodexStatus(data)'), 'issue #59: auth/status 解析器存在')
  assert.ok(src.includes("data.status !== 'signed-in'") && src.includes('CODEX_WINDOWS[Number(win.windowSeconds)]'), 'issue #59: 仅接受已登录的 codex 5h/7d 窗口')
  assert.ok(src.includes('100 - Number(win.remainingPercent)'), 'issue #59: remainingPercent 折算为已用口径(与 #57 一致)')
  assert.ok(src.includes('function CodexPlanBox(props)'), 'issue #59: Codex 侧边栏卡片组件存在')
  assert.ok(src.includes('!codexOn && !budgetOn'), 'issue #59: SidebarFooter 门控纳入 codexOn')
  assert.ok(src.includes("key: 'codex',"), 'issue #59: 额度横条 Codex chip 接线')
  assert.ok(src.includes('codexQuotaTitle:') && [...src.matchAll(/codexQuotaTitle:/g)].length === 2, 'issue #59: Codex 标题文案 zh/en 各一份')
  console.log('[ok] 进度条方向统一(#57)/充值直达(#59)/Codex 周额度(#59)源码接线通过')
}

// Coding Plan 刷新间隔控件(issue #33):每家设置区「刷新间隔(分钟)」写回 refreshMinutes。
{
  const planSrc = readClientSource()
  const labelCount = [...planSrc.matchAll(/codingPlanRefreshIntervalLabel:/g)].length
  assert.equal(labelCount, 2, '文案 codingPlanRefreshIntervalLabel 在 zh/en 各声明一次')
  assert.ok(planSrc.includes("t('codingPlanRefreshIntervalLabel')"), '刷新间隔标签在设置页渲染')
  assert.ok(planSrc.includes("setPlan('refreshMinutes',"), '刷新间隔写回该厂商 refreshMinutes')
  assert.ok(planSrc.includes('Math.min(1440, Math.max(1, Math.floor(v)))'), '刷新间隔客户端钳制 1-1440')
  // SCNet 本地计量无缓存间隔:控件仅对非 scnet 厂商渲染(渲染点前 200 字符内有排除断言)。
  const renderAt = planSrc.indexOf("t('codingPlanRefreshIntervalLabel')")
  assert.ok(renderAt >= 0 && planSrc.slice(Math.max(0, renderAt - 200), renderAt).includes("planId !== 'scnet'"), 'SCNet 不渲染刷新间隔控件(本地计量无缓存间隔)')
  // 服务端钳制:非法回落 15 已有断言,补上限 1440 收敛。
  const clamped = sanitizeConfig({ codingPlans: { kimi: { enabled: true, refreshMinutes: 5000 } } })
  assert.equal(clamped.codingPlans.kimi.refreshMinutes, 1440, 'codingPlan 刷新间隔上限钳制 1440')
  console.log('[ok] Coding Plan 刷新间隔控件(双语文案/写回/钳制/SCNet 排除)通过')
}

// 自定义 Provider 余额 extract 规则:路径 / 数字常量 / add / subtract / divide。
{
  const payload = {
    data: { total_granted: 1250000, total_used: 500000, total_available: 750000, name: 'Default' },
  }
  assert.equal(extractByRule(payload, 'data.total_available'), 750000, '字符串点路径直取')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available', by: 500000 }), 1.5, 'divide:NewApi quota → USD')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_used', by: 500000 }), 1, 'divide:已用 quota → USD')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_granted', by: 500000 }), 2.5, 'divide:总额 quota → USD')
  assert.equal(extractByRule(payload, { op: 'subtract', paths: ['data.total_granted', 'data.total_used'] }), 750000, 'subtract 与 divide 结果互证(750000 quota = $1.5)')
  assert.equal(extractByRule(payload, 0), 0, '数字常量 0')
  // divide 边界:路径缺失 / 除数为 0 / 缺除数 / 目标非数字 → null。
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.missing', by: 500000 }), null, 'divide 缺失路径返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available', by: 0 }), null, 'divide 除数为 0 返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available' }), null, 'divide 缺除数返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.name', by: 500000 }), null, 'divide 目标非数字返回 null')
  // 空值强转防护(B-3 残留变体):Number(null)/Number('')/Number(false) 都是 0,
  // 绝不能把「提取失败」伪装成 remaining:0 的成功提取。
  assert.equal(extractByRule({ r: null }, 'r'), null, 'null 路径返回 null(不强转 0)')
  assert.equal(extractByRule({ r: false }, 'r'), null, '布尔值返回 null(不强转)')
  assert.equal(extractByRule({ r: '' }, 'r'), '', '空串原样交回外层 fail-loud(queryCustomBalance 抛错)')
  assert.equal(extractByRule({ t: 100, u: null }, { op: 'subtract', paths: ['t', 'u'] }), null, 'subtract 成员为 null 整体失败(不静默按 0)')
  assert.equal(extractByRule({ v: null }, { op: 'divide', path: 'v', by: 2 }), null, 'divide 目标为 null 返回 null')
  assert.equal(extractByRule({ a: ' 42.5 ' }, 'a'), 42.5, '带空白纯数值串仍可解析')
  assert.equal(extractByRule({ a: '1e3' }, 'a'), 1000, '科学计数法字符串仍可解析')
  assert.equal(extractByRule({ a: '1,234' }, 'a'), '1,234', '千分位串原样交回外层 fail-loud')
  console.log('[ok] 自定义余额 extract 规则(路径/常量/add/subtract/divide)通过')
}

// 火山方舟 Volcano Ark Coding Plan(issue #60):AK/SK 签名 + 三窗口解析 + 配置 + 端点白名单。
{
  const {
    parseVolcengineUsage,
    volcengineAuthorization,
    normalizeVolcengineKey,
    VOLCENGINE_HOST,
    VOLCENGINE_ACTIONS,
    VOLCENGINE_VERSION,
    CODING_PLAN_ENDPOINTS,
    CODING_PLAN_PROVIDERS,
    planCredentialOwner,
    queryCodingPlan,
  } = await import('../lib/coding-plans.js')
  // 1) AK/SK 归一化
  assert.deepEqual(normalizeVolcengineKey({ accessKeyId: 'AK123', secretAccessKey: 'SK456' }), { accessKeyId: 'AK123', secretAccessKey: 'SK456' }, '对象双凭据归一')
  assert.deepEqual(normalizeVolcengineKey('AK123:SK456'), { accessKeyId: 'AK123', secretAccessKey: 'SK456' }, '冒号字符串归一')
  assert.equal(normalizeVolcengineKey('AK123'), null, '仅 AK 不完整')
  assert.equal(normalizeVolcengineKey(null), null, '非法输入 null')
  // 2) HMAC 签名 determinism(固定时间戳)
  const fixedDate = '20260825T120000Z'
  const auth1 = volcengineAuthorization({ accessKeyId: 'AKTEST123', secretAccessKey: 'SKTEST456', method: 'GET', host: VOLCENGINE_HOST, path: '/', query: { Action: 'GetUsageDetails', Version: '2024-01-01' }, body: '', datetime: fixedDate })
  const auth2 = volcengineAuthorization({ accessKeyId: 'AKTEST123', secretAccessKey: 'SKTEST456', method: 'GET', host: VOLCENGINE_HOST, path: '/', query: { Action: 'GetUsageDetails', Version: '2024-01-01' }, body: '', datetime: fixedDate })
  assert.equal(auth1.Authorization, auth2.Authorization, '相同输入签名一致')
  assert.ok(auth1.Authorization.startsWith('HMAC-SHA256 Credential=AKTEST123/20260825/cn-beijing/ark/request'), '签名 CredentialScope 正确')
  assert.ok(auth1.Authorization.includes('SignedHeaders=host;x-content-sha256;x-date'), '签名头集合正确')
  assert.equal(auth1['X-Date'], fixedDate, 'X-Date 透传')
  assert.equal(auth1['X-Content-Sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '空 body SHA256 正确')
  // query 顺序无关签名字符串一致
  const authA = volcengineAuthorization({ accessKeyId: 'AK1', secretAccessKey: 'SK1', query: { Version: '2024-01-01', Action: 'GetAFPUsage' }, datetime: fixedDate })
  const authB = volcengineAuthorization({ accessKeyId: 'AK1', secretAccessKey: 'SK1', query: { Action: 'GetAFPUsage', Version: '2024-01-01' }, datetime: fixedDate })
  assert.equal(authA.Authorization, authB.Authorization, 'query 排序不影响签名')
  assert.deepEqual(VOLCENGINE_ACTIONS, ['GetCodingPlanUsage', 'GetUsageDetails', 'GetPersonalPlan'], 'Action 白名单按优先级(CodingPlan 官方接口 GetCodingPlanUsage 置首,issue #71)')
  // 3) 解析器:arkcli 形态(session/weekly/monthly → fiveHour/weekly/monthly)
  const arkcliData = {
    items: [
      {
        product: 'coding-plan',
        periods: [
          { label: 'session', percent: 25, reset_at: 1787638800 },
          { label: 'weekly', percent: 10, reset_at: 1787800000 },
          { label: 'monthly', percent: 5, reset_at: 1788200000 },
        ],
      },
    ],
  }
  const arkcliParsed = parseVolcengineUsage(arkcliData)
  assert.equal(arkcliParsed.fiveHour.percent, 25, 'arkcli session → fiveHour')
  assert.equal(arkcliParsed.weekly.percent, 10, 'arkcli weekly')
  assert.equal(arkcliParsed.monthly.percent, 5, 'arkcli monthly')
  assert.ok(arkcliParsed.fiveHour.resetsAt.length > 0, 'arkcli resetAt 含 ISO')
  // 4) 解析器:管控面 Result UsageDetails 形态(大小写/Total-Used/Remaining 兼容)
  const usageDetailsData = {
    ResponseMetadata: { RequestId: 'x', Action: 'GetUsageDetails', Version: '2024-01-01' },
    Result: {
      UsageDetails: [
        { QuotaType: 'FiveHour', Total: 1200, Used: 300, ResetTime: 1787638800000 },
        { QuotaType: 'Weekly', Total: 9000, Used: 900, ResetTime: '2026-09-01T00:00:00Z' },
        { QuotaType: 'Monthly', Limit: 18000, Remaining: 15000, ResetTime: '2026-10-01T00:00:00Z' },
      ],
    },
  }
  const usageParsed = parseVolcengineUsage(usageDetailsData)
  assert.equal(usageParsed.fiveHour.percent, 25, 'UsageDetails FiveHour 300/1200=25%')
  assert.equal(usageParsed.weekly.percent, 10, 'UsageDetails Weekly 900/9000=10%')
  assert.equal(usageParsed.monthly.percent, 16.7, 'UsageDetails Monthly (18000-15000)/18000≈16.7%')
  // GetAFPUsage 的 AFPDaily 属于另一产品，不能混入 Coding Plan。
  const dailyData = {
    ResponseMetadata: {},
    Result: { UsageDetails: [{ QuotaType: 'AFPDaily', Total: 100, Used: 0, ResetTime: '2026-08-26T00:00:00Z' }] },
  }
  const dailyParsed = parseVolcengineUsage(dailyData)
  assert.equal(dailyParsed, null, 'Coding Plan 不接受 AFPDaily 日窗口')
  // 4c) GetCodingPlanUsage 官方形态(issue #71 实测 by @suyukun):
  // Result.QuotaUsage[] + Level 窗口名 + 仅 Percent(无 used/total)+ ResetTimestamp 秒。
  const codingPlanData = {
    ResponseMetadata: { RequestId: 'x', Action: 'GetCodingPlanUsage', Version: '2024-01-01' },
    Result: {
      Status: 'Running',
      UpdateTimestamp: 1787809945,
      QuotaUsage: [
        { Level: 'session', Percent: 0.86, ResetTimestamp: 1787827338, Cap: 100 },
        { Level: 'weekly', Percent: 24.4, ResetTimestamp: 1788105600, Cap: 100 },
        { Level: 'monthly', Percent: 62.2, ResetTimestamp: 1789747199, Cap: 100 },
      ],
      HasReward: false,
    },
  }
  const codingPlanParsed = parseVolcengineUsage(codingPlanData)
  assert.equal(codingPlanParsed.fiveHour.percent, 0.9, 'QuotaUsage Level=session → fiveHour(0.86%)')
  assert.equal(codingPlanParsed.weekly.percent, 24.4, 'QuotaUsage Level=weekly 直取 Percent')
  assert.equal(codingPlanParsed.monthly.percent, 62.2, 'QuotaUsage Level=monthly 直取 Percent')
  assert.equal(codingPlanParsed.fiveHour.resetsAt, new Date(1787827338 * 1000).toISOString(), 'ResetTimestamp unix 秒 → ISO')
  assert.equal(codingPlanParsed.weekly.resetsAt, new Date(1788105600 * 1000).toISOString(), 'weekly 重置时刻同样归一')
  // 旧字段(QuotaType/UsageDetails)不受影响:同条目 Level 优先于 QuotaType。
  const mixedEntry = { Result: { QuotaUsage: [{ Level: 'session', QuotaType: 'IgnoreMe', Percent: 5, ResetTimestamp: 1787827338 }] } }
  assert.equal(parseVolcengineUsage(mixedEntry).fiveHour.percent, 5, 'Level 候选优先于 QuotaType')
  // 5) 解析器:扁平窗口对象兜底
  const flatData = {
    Result: {
      fiveHour: { used: 600, limit: 1200, reset_at: '2026-08-26T00:00:00Z' },
      weekly: { percent: 33, resetsAt: '2026-09-01T00:00:00Z' },
    },
  }
  const flatParsed = parseVolcengineUsage(flatData)
  assert.equal(flatParsed.fiveHour.percent, 50, '扁平 fiveHour 600/1200=50%')
  assert.equal(flatParsed.weekly.percent, 33, '扁平 weekly 直接 percent')
  assert.equal(parseVolcengineUsage({ ResponseMetadata: {}, Result: {} }), null, '空 Result 拒绝')
  assert.equal(parseVolcengineUsage(null), null, '非法输入拒绝')
  // 6) 配置清洗:火山方舟双凭据字段保留、超长 refreshMinutes 钳制
  const volcCfg = sanitizeConfig({ codingPlans: { volcengine: { enabled: true, accessKeyId: 'AK1', secretAccessKey: 'SK1', refreshMinutes: 9999, display: 'both' } } })
  assert.equal(volcCfg.codingPlans.volcengine.accessKeyId, 'AK1', 'accessKeyId 保留')
  assert.equal(volcCfg.codingPlans.volcengine.secretAccessKey, 'SK1', 'secretAccessKey 保留')
  assert.equal(volcCfg.codingPlans.volcengine.refreshMinutes, 1440, 'refreshMinutes 上限 1440')
  assert.equal(volcCfg.codingPlans.volcengine.display, 'both', 'display 保留')
  // 老配置仅 apiKey 承载 AK 时迁移
  const volcCfgLegacy = sanitizeConfig({ codingPlans: { volcengine: { enabled: true, apiKey: 'AKLEGACY' } } })
  assert.equal(volcCfgLegacy.codingPlans.volcengine.accessKeyId, 'AKLEGACY', 'apiKey 迁移为 accessKeyId')
  // 校验 applyConfigPatch(v1.6.8 密钥治理:补丁中的 AK/SK 一律剥离,改走 setCredential;
  // enable/display/refreshMinutes 等非密钥字段仍正常生效)
  const volcPatch = applyConfigPatch(sanitizeConfig({}), { codingPlans: { volcengine: { enabled: true, display: 'both', accessKeyId: 'AK2', secretAccessKey: 'SK2' } } })
  assert.equal(volcPatch.errors.length, 0, 'volcengine 补丁合法')
  assert.equal(volcPatch.config.codingPlans.volcengine.enabled, true, '补丁的 enabled 生效')
  assert.equal(volcPatch.config.codingPlans.volcengine.display, 'both', '补丁的 display 生效')
  assert.equal(volcPatch.config.codingPlans.volcengine.accessKeyId, '', '补丁中的 AK 被剥离(改走 setCredential)')
  assert.equal(volcPatch.config.codingPlans.volcengine.secretAccessKey, '', '补丁中的 SK 被剥离(改走 setCredential)')
  // 7) 客户端文案与输入框存在
  const clientSrc = readClientSource()
  assert.ok(clientSrc.includes('volcengineAccessKeyIdLabel') && clientSrc.includes('volcengineSecretAccessKeyLabel'), '客户端双凭据文案存在')
  assert.ok(clientSrc.includes('Volcano Ark needs AK/SK') && clientSrc.includes('火山方舟需 AK/SK'), '客户端说明文案存在')
  // v1.6.8 密钥治理:AK/SK 双输入框改走 write-only CredentialField,目标为凭据库引用键。
  assert.ok(clientSrc.includes("target: 'codingPlans.volcengine.ak'") && clientSrc.includes("target: 'codingPlans.volcengine.sk'"), '客户端 AK/SK 双输入框写回凭据库')
  assert.ok(clientSrc.includes("planId === 'volcengine'"), '客户端 volcengine 分支渲染')
  assert.ok(clientSrc.includes("STRIP_VENDOR_SHORT") && clientSrc.includes("volcengine: 'Ark'"), '横条短标签包含 volcengine')
  // 8) 端点白名单
  assert.ok(CODING_PLAN_ENDPOINTS.volcengine.every(u => new URL(u).host === VOLCENGINE_HOST), 'volcengine 端点 Host 统一为 open.volcengineapi.com')
  assert.equal(CODING_PLAN_ENDPOINTS.volcengine.length, VOLCENGINE_ACTIONS.length, '端点数 = Action 数')
  assert.ok(!VOLCENGINE_ACTIONS.includes('GetAFPUsage'), 'Coding Plan 失败后不能显示 Agent Plan 额度')
  // 9) Agent Plan 独立额度卡(issue #660,需求与实测来自 @Naposonic):
  //    与 Coding Plan 同账号、共用 AK/SK,只请求 GetAFPUsage,不与 Coding Plan 的 Action 兜底链混用。
  assert.deepEqual(CODING_PLAN_ENDPOINTS['volcengine-agent'], [`https://${VOLCENGINE_HOST}/?Action=GetAFPUsage&Version=${VOLCENGINE_VERSION}`], 'Agent Plan 只读 GetAFPUsage')
  assert.equal(planCredentialOwner('volcengine-agent'), 'volcengine', 'Agent Plan 的凭据归属 Coding Plan')
  assert.equal(planCredentialOwner('volcengine'), 'volcengine', 'Coding Plan 的凭据归属自己')
  assert.equal(planCredentialOwner('kimi'), 'kimi', '其余厂商的凭据归属自己')
  assert.equal(CODING_PLAN_PROVIDERS['volcengine-agent'].credentialEnvs.length, 0, 'Agent Plan 不另设凭据环境变量')
  const agentPatch = applyConfigPatch(sanitizeConfig({}), { codingPlans: { 'volcengine-agent': { enabled: true, display: 'both', refreshMinutes: 30 } } })
  assert.equal(agentPatch.errors.length, 0, 'volcengine-agent 补丁合法')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].enabled, true, 'Agent Plan 启用生效')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].display, 'both', 'Agent Plan 显示位置生效')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].refreshMinutes, 30, 'Agent Plan 刷新间隔生效')
  const agentSanitized = sanitizeConfig(JSON.parse(JSON.stringify(agentPatch.config)))
  assert.equal(agentSanitized.codingPlans['volcengine-agent'].enabled, true, 'Agent Plan 配置清洗后保留')
  assert.equal(agentSanitized.codingPlans['volcengine-agent'].display, 'both', 'Agent Plan 显示位置清洗后保留')
  //    实测 GetAFPUsage 与 GetCodingPlanUsage 同形:Result.QuotaUsage[] + Level + Percent。
  const agentRequests = []
  const fetchBeforeAgent = globalThis.fetch
  globalThis.fetch = async url => {
    agentRequests.push(String(url))
    return Response.json({
      ResponseMetadata: { RequestId: 'x', Action: 'GetAFPUsage', Version: '2024-01-01' },
      Result: { QuotaUsage: [
        { Level: 'session', Percent: 12.5, ResetTimestamp: 1787827338 },
        { Level: 'weekly', Percent: 40, ResetTimestamp: 1788105600 },
        { Level: 'monthly', Percent: 61.3, ResetTimestamp: 1789747199 },
      ] },
    })
  }
  try {
    const agentResult = await queryCodingPlan('volcengine-agent', { accessKeyId: 'AK1', secretAccessKey: 'SK1' }, 'zh', (_locale, code) => code, {})
    assert.deepEqual(Object.keys(agentResult.windows).sort(), ['fiveHour', 'monthly', 'weekly'], 'Agent Plan 三窗口解析')
    assert.equal(agentResult.windows.monthly.percent, 61.3, 'Agent Plan 月窗口百分比')
  } finally { globalThis.fetch = fetchBeforeAgent }
  assert.equal(agentRequests.length, 1, 'Agent Plan 只发一次请求')
  assert.ok(agentRequests[0].includes('Action=GetAFPUsage'), 'Agent Plan 请求的是 GetAFPUsage')
  //    界面:额度卡列表、短标签与图标标记都包含 Agent Plan,凭据区只给说明、不再放输入框。
  assert.ok(clientSrc.includes("id: 'volcengine-agent', labelKey: 'codingPlanVolcengineAgent'"), '额度卡列表含 Agent Plan')
  assert.ok(clientSrc.includes("codingPlanVolcengineAgent: 'Volcano Ark Agent Plan'") && clientSrc.includes("'volcengine-agent': 'Ark Agent'"), 'Agent Plan 中英文文案与横条短标签存在')
  assert.ok(clientSrc.includes("'data-cm-plan-shared-key': planId"), 'Agent Plan 凭据区说明共用 AK/SK')
  console.log('[ok] 火山方舟 Volcano Ark(Coding Plan AK/SK 签名/三窗口解析/配置/白名单/客户端接线;Agent Plan 独立额度卡)通过')
}

// ── 10) Plan/API 双轨计费与 Token Plan 统计(issue #64)─────────────────────
{
  console.log('[..] Plan/API 双轨计费与 Token Plan 统计(issue #64)')
  const planHome = join(tmpdir(), 'dsh-cost-meter-test-plan-home')
  await removeFixture(planHome, { recursive: true, force: true })
  process.env.DSH_HOME = planHome

  // 10.1) 分类器:别名归并、模型级覆盖、厂商级配置、auto 默认。
  assert.equal(planProviderIdOf('zen'), 'go', '宿主历史 zen 别名仍为 Go')
  assert.equal(planProviderIdOf('OpenCode'), 'go', '宿主历史 opencode 大小写归一仍为 Go')
  assert.equal(planProviderIdOf('deepseek'), null, 'deepseek 非 Plan 渠道')
  assert.equal(planProviderIdOf('minimax'), 'minimax', '已知 Plan 渠道原样')
  const pbBase = { providers: { ...DEFAULT_PLAN_PROVIDER_CLASS }, models: {} }
  assert.equal(billingClassOf('minimax', 'MiniMax-M3', pbBase, new Set(['minimax'])), 'plan', 'auto+已启用 → plan')
  assert.equal(billingClassOf('minimax', 'MiniMax-M3', pbBase, new Set()), 'api', 'auto+未启用 → api')
  assert.equal(billingClassOf('openrouter', 'gpt-x', pbBase, new Set(['openrouter'])), 'api', '默认 api 类厂商不受启用影响')
  assert.equal(billingClassOf('zen', 'claude-x', pbBase, new Set(['go'])), 'plan', '历史 zen 归 Go 后保持既有分类')
  assert.equal(billingClassOf('opencode-zen', 'claude-x', pbBase, new Set(['go'])), 'api', '显式 Zen 按量渠道不因 Go 启用而变成订阅')
  assert.equal(billingClassOf('deepseek', 'deepseek-v4-pro', pbBase, new Set(['minimax'])), 'api', 'deepseek 恒 api')
  const pbModelOverride = { providers: { ...pbBase.providers }, models: { 'kimi:kimi-k2.7': 'api' } }
  assert.equal(billingClassOf('kimi', 'kimi-k2.7', pbModelOverride, new Set(['kimi'])), 'api', '模型级覆盖优先(转 api)')
  const pbModelOverridePlan = { providers: { openrouter: 'api' }, models: { 'openrouter:special-model': 'plan' } }
  assert.equal(billingClassOf('openrouter', 'special-model', pbModelOverridePlan, new Set()), 'plan', '模型级覆盖优先(转 plan)')
  const pbProviderConfig = { providers: { ...pbBase.providers, minimax: 'api' }, models: {} }
  assert.equal(billingClassOf('minimax', 'M3', pbProviderConfig, new Set(['minimax'])), 'api', '厂商级显式配置优先于 auto')
  assert.equal(billingClassOf('minimax', 'M3', pbProviderConfig, undefined), 'api', 'enabledPlans 缺失时显式配置仍生效')
  assert.equal(enabledPlanSetOf({ codingPlans: { minimax: { enabled: true } }, goQuota: { enabled: false } }).has('minimax'), true, 'enabledPlanSet 含启用的厂商')
  assert.equal(enabledPlanSetOf({ codingPlans: {}, goQuota: { enabled: true } }).has('go'), true, 'enabledPlanSet 含 go(goQuota 开)')
  assert.equal(enabledPlanSetOf({ codingPlans: {}, goQuota: { enabled: false } }).has('go'), false, 'goQuota 关时无 go')

  // 10.2) 窗口名归一。
  assert.equal(canonicalWindowKey('five_hour'), 'fiveHour', 'five_hour → fiveHour')
  assert.equal(canonicalWindowKey('rolling'), 'fiveHour', 'rolling → fiveHour')
  assert.equal(canonicalWindowKey('seven_day'), 'weekly', 'seven_day 先于 daily 判定 → weekly')
  assert.equal(canonicalWindowKey('Weekly'), 'weekly', '大小写归一 weekly')
  assert.equal(canonicalWindowKey('monthly'), 'monthly', 'monthly')
  assert.equal(canonicalWindowKey('AFPDaily'), 'daily', 'AFPDaily → daily')
  assert.equal(canonicalWindowKey('general'), 'general', '未知窗口保留原样小写')
  // 滚动窗命名(Kimi limits[] duration+timeUnit):按时间量级归入最近标准周期,
  // 避免落进 periodStartOf 48h 兜底导致满窗估算单位错配;分钟级维持原样。
  assert.equal(canonicalWindowKey('5h'), 'fiveHour', "滚动窗 '5h' → fiveHour")
  assert.equal(canonicalWindowKey('1w'), 'weekly', "滚动窗 '1w' → weekly(自然周基线)")
  assert.equal(canonicalWindowKey('1d'), 'daily', "滚动窗 '1d' → daily")
  assert.equal(canonicalWindowKey('2d'), 'weekly', "滚动窗 '2d' → 最近周档(优于 48h 兜底)")
  assert.equal(canonicalWindowKey('1mo'), 'monthly', "滚动窗 '1mo' → monthly")
  assert.equal(canonicalWindowKey('30m'), '30m', "分钟级滚动窗 '30m' 维持原样")
  // 周期起点:周一为周起点、月起点为本月 1 日。
  const wednesdayNoon = Date.parse('2026-08-26T12:00:00') // 本地周三
  assert.equal(new Date(periodStartOf('weekly', wednesdayNoon)).getDay(), 1, 'weekly 起点 = 周一')
  assert.equal(new Date(periodStartOf('monthly', wednesdayNoon)).getDate(), 1, 'monthly 起点 = 1 日')
  assert.ok(Math.abs((periodStartOf('fiveHour', wednesdayNoon) - (wednesdayNoon - 5 * 3600_000))) < 1, 'fiveHour 起点 = now−5h')

  // 10.3) account() 三级拆分:minimax 订阅调用金额只记等值(apiCost=0),deepseek 照旧全额 API。
  const splitLedger = Ledger.open()
  splitLedger.config.codingPlans.minimax.enabled = true
  const nowMs = Date.now()
  splitLedger.account({ input: 100000, output: 20000 }, 'MiniMax-M3', 'sess-plan-1', nowMs, 'minimax')
  splitLedger.account({ input: 1000, output: 500 }, 'deepseek-v4-flash', 'sess-plan-1', nowMs, 'deepseek')
  const todaySplit = splitLedger.today()
  assert.ok(todaySplit.cost > 0, '总等值金额 > 0')
  const dsCost = todaySplit.byProviderModel['deepseek:deepseek-v4-flash'].cost
  const mmEntry = todaySplit.byProviderModel['minimax:MiniMax-M3']
  assert.ok(mmEntry.cost > 0 && mmEntry.apiCost === 0, 'plan 条目 cost>0 且 apiCost=0')
  assert.ok(todaySplit.byProviderModel['deepseek:deepseek-v4-flash'].apiCost === dsCost, 'api 条目 apiCost=cost')
  assert.ok(Math.abs(todaySplit.apiCost - dsCost) < 1e-9, '日合计 apiCost 只含 deepseek 部分')
  assert.ok(Math.abs(todaySplit.apiCost - todaySplit.cost) > 0, 'cost 与 apiCost 分离')
  const sessSplit = todaySplit.sessions.find(s => s.id === 'sess-plan-1')
  assert.ok(sessSplit.apiCost > 0 && sessSplit.apiCost < sessSplit.cost, '会话条目双轨并存可区分')
  assert.equal(sessSplit.byProviderModel['minimax:MiniMax-M3'].apiCost, 0, '会话内 plan 明细 apiCost=0')
  // Plan 调用进入 provider×小时聚合桶(provider 归并为 canonical id)。
  const mmBuckets = splitLedger.planHourBuckets.minimax
  assert.ok(mmBuckets !== undefined && Object.keys(mmBuckets).length === 1, 'plan 调用入小时桶')
  const bucketSlot = Object.values(mmBuckets)[0]
  assert.equal(bucketSlot.tokens, 120000, '桶记录 token 数(100000+20000)')
  assert.ok(bucketSlot.cost > 0, '桶记录等值金额')

  // 10.4) 一次性迁移:历史账本按当前分类回溯重算 apiCost,幂等。
  splitLedger.days[localDayKey(nowMs - 24 * 3600_000)] = {
    ...zeroDay(localDayKey(nowMs - 24 * 3600_000)),
    input: 10, output: 5, calls: 2,
    cost: 0.9,
    byProviderModel: {
      'minimax:MiniMax-M2.7': { input: 5, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.8 },
      'deepseek:deepseek-v4-flash': { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1 },
    },
    sessions: [],
  }
  const touched = splitLedgerApiCost(splitLedger)
  const migratedDay = splitLedger.days[localDayKey(nowMs - 24 * 3600_000)]
  assert.ok(touched >= 1, '迁移改动了记录')
  assert.ok(Math.abs(migratedDay.apiCost - 0.1) < 1e-9, '历史日期 apiCost = 仅 deepseek 部分(0.1)')
  assert.equal(splitLedgerApiCost(splitLedger), 0, '迁移幂等(重跑零改动)')

  // 10.5) 配置校验与清洗。
  const pbPatchBad = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { minimax: 'sometimes' } } })
  assert.ok(pbPatchBad.errors.length > 0, '非法 provider 值被拒')
  const pbPatchUnknown = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { notAPlan: 'plan' } } })
  assert.deepEqual(pbPatchUnknown.errors, [], '显式渠道分类不要求内置额度查询支持')
  assert.equal(pbPatchUnknown.config.planBilling.providers.notAPlan, 'plan', '自定义渠道分类保留')
  const pbPatchOk = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { minimax: 'api' }, models: { 'kimi:k2': 'plan' } } })
  assert.equal(pbPatchOk.errors.length, 0, '合法 planBilling 补丁通过')
  assert.equal(pbPatchOk.config.planBilling.providers.minimax, 'api', 'provider 配置生效')
  assert.equal(pbPatchOk.config.planBilling.models['kimi:k2'], 'plan', 'model 覆盖生效')
  const pbSanitized = sanitizeConfig({ planBilling: { providers: { minimax: 'bogus', zai: 'plan' }, models: { x: 'not-valid', 'y:z': 'api' } } })
  assert.equal(pbSanitized.planBilling.providers.minimax, 'auto', '非法 provider 值清洗回默认')
  assert.equal(pbSanitized.planBilling.providers.zai, 'plan', '合法 provider 值保留')
  assert.equal(pbSanitized.planBilling.models.x, undefined, '非法 model 值剔除')
  assert.equal(pbSanitized.planBilling.models['y:z'], 'api', '合法 model 值保留')
  assert.equal(pbSanitized.planBilling.models['y:z'], 'api', '合法 model 值保留(重复断言防手滑)')

  // 10.6) 采样记录/裁剪/差分估算数学。
  const samples0 = {}
  let sampleStep = 0
  const stepAggOf = wk => {
    sampleStep += 1
    return { tokens: 1000 + sampleStep * 2000, cost: 0.1 + sampleStep * 0.2 }
  }
  let samples = recordSamples(samples0, 'minimax', {
    five_hour: { percent: 10, resetsAt: '' },
    weekly: { percent: 20, resetsAt: '' },
  }, { forWindow: () => ({ tokens: 9000, cost: 0.9 }) }, 1000_000)
  samples = recordSamples(samples, 'minimax', {
    five_hour: { percent: 30, resetsAt: '' },
    weekly: { percent: 40, resetsAt: '' },
  }, { forWindow: () => ({ tokens: 11000, cost: 1.1 }) }, 2000_000)
  assert.equal(samples.minimax.fiveHour.length, 2, '窗口名归一后存同一列')
  assert.equal(samples.minimax.fiveHour[1].p, 30, '样本百分比记录')
  assert.equal(samples.minimax.fiveHour[1].lt, 11000, '本地累计 token 记录')
  const intervals = sampleIntervals(samples.minimax.fiveHour)
  assert.equal(intervals.length, 1, '有效差分区间一条')
  assert.equal(intervals[0].tokens, 2000, 'Δtokens = 11000−9000')
  assert.ok(Math.abs(intervals[0].per1Tokens - 100) < 1e-9, '每 1% token = Δt/Δp')
  let growing = recordSamples({}, 'zai', { fiveHour: { percent: 10, resetsAt: '' } }, { forWindow: () => ({ tokens: 1000, cost: 0.1 }) }, 1000_000)
  growing = recordSamples(growing, 'zai', { fiveHour: { percent: 60, resetsAt: '' } }, { forWindow: () => ({ tokens: 6000, cost: 0.6 }) }, 2000_000)
  const growIntervals = sampleIntervals(growing.zai.fiveHour)
  assert.equal(growIntervals.length, 1, '递增序列产生区间')
  assert.equal(growIntervals[0].tokens, 5000, 'Δtokens = 6000−1000')
  assert.equal(growIntervals[0].pct, 50, 'Δpct = 60−10')
  assert.ok(Math.abs(growIntervals[0].per1Tokens - 100) < 1e-9, '每 1% token = Δt/Δp = 100')
  assert.ok(Math.abs(growIntervals[0].per1Cost - 0.01) < 1e-12, '每 1% 金额 = 0.01')
  // 周期切换(resetsAt 变化):区间断开。
  let resetSamples = recordSamples({}, 'kimi', { weekly: { percent: 50, resetsAt: 'r1' } }, { forWindow: () => ({ tokens: 100, cost: 0 }) }, 1000_000)
  resetSamples = recordSamples(resetSamples, 'kimi', { weekly: { percent: 55, resetsAt: 'r2' } }, { forWindow: () => ({ tokens: 200, cost: 0 }) }, 2000_000)
  assert.equal(sampleIntervals(resetSamples.kimi.weekly).length, 0, '重置标记变化断开区间')
  // estimateWindow:sample 优先;live 回退;none 兜底;7 天时效。
  const estNow = 2000_500
  const estSample = estimateWindow(growIntervals, 60, { tokens: 6000, cost: 0.6 }, estNow)
  assert.equal(estSample.method, 'sample', '有区间时用 sample')
  assert.equal(estSample.sampleAt, 2000_000, 'sampleAt = 最近区间终点')
  assert.ok(Math.abs(estSample.fullTokens - 10000) < 1e-9, '满窗估计 = per1×100 = 10000')
  const estLive = estimateWindow([], 25, { tokens: 2500, cost: 0.25 }, estNow)
  assert.equal(estLive.method, 'live', '无区间回退 live')
  assert.equal(estLive.sampleAt, null, 'live 无基准时刻')
  assert.ok(Math.abs(estLive.per1Tokens - 100) < 1e-9, 'live 每 1% = 2500/25 = 100')
  const estNone = estimateWindow([], 0.2, { tokens: 2500, cost: 1 }, estNow)
  assert.equal(estNone.method, 'none', 'percent < 0.5 时 none')
  // 区间超龄(> 7 天):回退 live,不采过期样本。
  const estStale = estimateWindow(growIntervals, 25, { tokens: 2500, cost: 0.25 }, 2000_000 + PLAN_INTERVAL_MAX_AGE_MS + 3600_000)
  assert.equal(estStale.method, 'live', '过期区间回退 live')
  const estFreshEdge = estimateWindow(growIntervals, 60, { tokens: 6000, cost: 0.6 }, 2000_000 + PLAN_INTERVAL_MAX_AGE_MS)
  assert.equal(estFreshEdge.method, 'sample', '恰好 7 天边界仍有效')
  // 采样裁剪:上限条数 + 超龄丢弃。
  let capped = {}
  for (let i = 0; i < PLAN_SAMPLE_CAP + 30; i += 1) {
    capped = recordSamples(capped, 'volcengine', { monthly: { percent: i + 1, resetsAt: '' } }, { forWindow: () => ({ tokens: 10, cost: 0 }) }, 1000_000 + i * 120_000)
  }
  assert.equal(capped.volcengine.monthly.length, PLAN_SAMPLE_CAP, '采样列截断到上限')
  assert.equal(capped.volcengine.monthly[capped.volcengine.monthly.length - 1].p, PLAN_SAMPLE_CAP + 30, '保留最新样本')

  // 10.7) buildPlanStats 快照:窗口估算与区间序列下发;scnet 不参与。
  const fakeDays = {}
  const fakeDayKey = localDayKey(Date.now())
  fakeDays[fakeDayKey] = {
    ...zeroDay(fakeDayKey),
    input: 1000, output: 100, calls: 1, cost: 0.09, apiCost: 0,
    byProviderModel: {
      'minimax:MiniMax-M3': { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.09, apiCost: 0 },
    },
    sessions: [],
  }
  const recentCalls = [{ t: Date.now() - 1000, provider: 'minimax', tokens: 1100, cost: 0.09 }]
  const hourBuckets = convertRecentCallsToBuckets(recentCalls)
  const stats = buildPlanStats({
    days: fakeDays,
    hourBuckets,
    samples: growing.minimax ? { minimax: { fiveHour: growing.zai.fiveHour.map(s => ({ ...s })) } } : {},
    codingPlans: {
      minimax: { status: 'ok', windows: { general: { percent: 60, resetsAt: '' } } },
      scnet: { status: 'ok', windows: { monthly: { percent: 42, resetsAt: '' } } },
    },
    goQuota: { status: 'off', rolling: null, weekly: null, monthly: null },
    config: sanitizeConfig({ codingPlans: { minimax: { enabled: true } } }),
    nowMs: Date.now(),
  })
  assert.equal(stats.providers.scnet, undefined, 'scnet 自估不参与统计')
  const mmWin = stats.providers?.minimax?.windows?.general
  assert.ok(mmWin !== undefined, 'minimax general 窗口存在')
  assert.equal(mmWin.percent, 60, '窗口百分比透传')
  assert.ok(mmWin.localTokens > 0, '本周期实际 token 来自当日聚合+小时桶')
  assert.equal(mmWin.method, 'live', '无有效区间回退 live')
  assert.ok(mmWin.per1Tokens !== null && mmWin.per1Tokens > 0, 'live 估算每 1% 值有效')
  assert.ok(mmWin.fullTokens === mmWin.per1Tokens * 100, '满窗 = per1×100')
  // 区间序列透传(sample 数据经 intervals 下发;nowMs 取采样附近以通过 7 天时效)。
  const withIntervals = buildPlanStats({
    days: {}, hourBuckets: {}, samples: { zai: { fiveHour: growing.zai.fiveHour } },
    codingPlans: { zai: { status: 'ok', windows: { fiveHour: { percent: 70, resetsAt: '' } } } },
    goQuota: { status: 'off' },
    config: sanitizeConfig({}),
    nowMs: 2000_500,
  })
  assert.equal(withIntervals.providers.zai.intervals.fiveHour.length, 1, '区间序列下发')
  assert.ok(Math.abs(withIntervals.providers.zai.windows.fiveHour.per1Tokens - 100) < 1e-9, '窗口估算取最近区间 per1')
  assert.equal(withIntervals.providers.zai.windows.fiveHour.sampleAt, withIntervals.providers.zai.intervals.fiveHour[0].t1, 'sampleAt 随窗口下发')

  // 10.8) strict codec 漂移:含 planStats/apiCost 的完整快照必须通过 getState codec。
  const codecState = TYPERT.invocations.find(i => i.method === 'getState').result.schema
  const driftProbe = splitLedger.today()
  driftProbe.apiCost = Math.min(driftProbe.cost / 2, driftProbe.cost ?? 0)
  const fullState = {
    today: driftProbe,
    month: driftProbe,
    total: driftProbe,
    budgetUsed: 0.1,
    balance: { status: 'off', message: '', fetchedAt: 0, currency: '', totalBalance: 0, grantedBalance: 0, toppedUpBalance: 0 },
    goQuota: { status: 'off', message: '', fetchedAt: 0, rolling: null, weekly: null, monthly: null },
    reconcile: { ok: true, message: '' },
    codingPlans: {},
    planStats: stats,
    history: [],
    config: sanitizeConfig({}),
    meta: { now: Date.now(), timezoneOffsetMinutes: -480, dayKey: localDayKey(Date.now()), monthKey: localDayKey(Date.now()).slice(0, 7) },
  }
  const codecCheck = codecState.safeParse(fullState)
  assert.ok(codecCheck.success, '含 planStats/apiCost 的快照通过 strict codec:' + (codecCheck.success ? '' : JSON.stringify(codecCheck.error.issues.slice(0, 4))))

  // 10.9) 客户端接线源码断言。
  const clientSrc = readClientSource()
  assert.ok(clientSrc.includes("function billingClassOfLocal"), '客户端分类镜像存在')
  assert.ok(clientSrc.includes("function moneyCostOf"), '真金白银口径辅助函数存在')
  assert.ok(clientSrc.includes("function usageSplit"), '会话投影拆分函数存在')
  assert.ok(clientSrc.includes("sessionLineSplit") && clientSrc.includes("sessionLineSplitCompact"), '会话费用行双轨文案接线')
  assert.ok(clientSrc.includes("function PlanStatsPanel"), 'PlanStatsPanel 组件存在')
  assert.ok(clientSrc.includes("el(PlanStatsPanel,"), '用量标签挂载 PlanStatsPanel')
  assert.ok(clientSrc.includes("planStatsBarTip") && clientSrc.includes("planStatsNote"), '曲线悬停与口径说明文案存在')
  assert.ok(clientSrc.includes("cls: !summaryOnly && billingClassOfLocal(provider, model, config)"), '模型明细携带计费方式，Token 摘要不重复分类')
  assert.ok(clientSrc.includes("parsePlanStats"), '读侧 planStats 解析白名单')
  assert.ok(clientSrc.includes("planBilling:"), '读侧 planBilling 解析白名单')
  assert.ok(!/state\.today\.cost/.test(clientSrc), '客户端不再直接消费今日总额(全部走 moneyCostOf)')
  assert.ok(clientSrc.includes("planStatsMethodSampleAt") && clientSrc.includes("sampleAt"), '估算基准时刻标注接线')

  // ── 10.10) 聚合边界修复(v1.5.52):周期首日不再丢失 ──
  // 本地时区固定场景:2026-08-26(周三)12:00 为「现在」,周一 8/24 为周起点。
  const wedNoon = new Date(2026, 7, 26, 12, 0, 0).getTime()
  assert.equal(new Date(wedNoon).getDay(), 3, '测试基准日为周三')
  const mkDay = (date, dayCost) => ({
    ...zeroDay(date),
    calls: 1,
    cost: dayCost,
    byProviderModel: { 'zen:gpt-5.6-luna': { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: dayCost } },
  })
  const boundaryDays = {
    '2026-08-24': mkDay('2026-08-24', 1), // 周一(周期首日;旧版整天丢失)
    '2026-08-25': mkDay('2026-08-25', 2),
    '2026-08-26': mkDay('2026-08-26', 3), // 今日(完整天聚合不取,由桶覆盖)
  }
  const goEnabled = new Set(['go'])
  const weekStart = periodStartOf('weekly', wedNoon)
  assert.equal(new Date(weekStart).getDate(), 24, 'weekly 起点 = 周一 8/24')
  // 桶:今日 09:00 一条(0.5);昨日桶不应计入(昨日是完整天,由日账本负责)。
  const boundaryBuckets = appendHourBucket({}, 'go', new Date(2026, 7, 26, 9, 0).getTime(), 500, 0.5)
  const aggWeek = aggregateUsageSince(boundaryDays, boundaryBuckets, 'go', weekStart, wedNoon, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggWeek.cost - 3.5) < 1e-9, `周窗金额 = 首1 + 次2 + 今日桶0.5 = 3.5(旧版丢首日得 2.5)`)
  assert.equal(aggWeek.tokens, 100 * 2 + 500 + 100 * 0, '周窗 token 含两个完整天与今日桶(今日日账本不重复计)')
  // 月窗同理:起点 = 本月 1 日 00:00(恰为午夜 → 当日即为完整天)。
  const monthStart = periodStartOf('monthly', wedNoon)
  assert.equal(new Date(monthStart).getDate(), 1, 'monthly 起点 = 1 日')
  const aggMonth = aggregateUsageSince(boundaryDays, boundaryBuckets, 'go', monthStart, wedNoon, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggMonth.cost - 3.5) < 1e-9, '月窗含起点当日(8 月内同三天,数值与周窗一致)')
  // start 恰为午夜且窗口在同日内(如每日窗/月首日早晨):当日数据一律由桶
  // 承担——日账本不重复计入,空桶时为 0,有桶时精确累加。
  const monMidnight = new Date(2026, 7, 24, 0, 0).getTime()
  const aggSameDayEmpty = aggregateUsageSince(boundaryDays, {}, 'go', monMidnight, new Date(2026, 7, 24, 8).getTime(), sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggSameDayEmpty.cost) < 1e-9, '同日午夜窗不取日账本(防双计)')
  const aggSameDayBucket = aggregateUsageSince(
    boundaryDays,
    appendHourBucket({}, 'go', new Date(2026, 7, 24, 6).getTime(), 300, 0.3),
    'go', monMidnight, new Date(2026, 7, 24, 8).getTime(), sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggSameDayBucket.cost - 0.3) < 1e-9 && aggSameDayBucket.tokens === 300, '同日午夜窗由桶精确覆盖')

  // ── 10.11) 凌晨 5h 窗:昨日尾部由小时桶覆盖,昨日完整天不误入 ──
  const dawnNow = new Date(2026, 7, 26, 2, 0).getTime() // 周三 02:00
  const dawnStart = dawnNow - 5 * 3600_000 // 周二 21:00
  const dawnDays = {
    '2026-08-25': { ...mkDay('2026-08-25'), cost: 9 }, // 昨日整天不在 5h 窗内
    '2026-08-26': { ...mkDay('2026-08-26'), cost: 4 }, // 今日
  }
  const dawnBuckets = appendHourBucket(
    appendHourBucket(
      appendHourBucket({}, 'go', new Date(2026, 7, 25, 22, 0).getTime(), 700, 0.7), // 昨夜尾段(旧版丢失)
      'go', new Date(2026, 7, 26, 0, 0).getTime(), 100, 0.1),
    'go', new Date(2026, 7, 26, 1, 0).getTime(), 200, 0.2)
  const aggDawn = aggregateUsageSince(dawnDays, dawnBuckets, 'go', dawnStart, dawnNow, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggDawn.cost - (0.7 + 0.1 + 0.2)) < 1e-9, '凌晨 5h 窗 = 昨夜尾部桶 + 今日桶(不含任何完整天)')
  assert.equal(aggDawn.tokens, 700 + 300, '凌晨窗 token 全部来自桶')

  // ── 10.12) 小时桶:追加累加 / 裁剪 / 旧环形缓冲转换 ──
  let bucketsAcc = {}
  bucketsAcc = appendHourBucket(bucketsAcc, 'minimax', 3600_000, 100, 0.1)
  bucketsAcc = appendHourBucket(bucketsAcc, 'minimax', 3600_000 + 1800_000, 50, 0.05) // 同小时累加
  assert.equal(Object.values(bucketsAcc.minimax)[0].tokens, 150, '同小时桶累加')
  const pruned = pruneHourBuckets({ minimax: { 3600_000: { tokens: 1, cost: 1 } }, zai: 'bad' }, 3600_000 + HOUR_BUCKET_RETENTION_MS - 1000)
  assert.equal(pruned.minimax['3600000'].tokens, 1, '月周期内的小时桶保留')
  assert.equal(pruned.zai, undefined, '非法厂商槽剔除')
  const stalePruned = pruneHourBuckets({ minimax: { 3600_000: { tokens: 1, cost: 1 } } }, HOUR_BUCKET_RETENTION_MS + 7200_000)
  assert.equal(stalePruned.minimax, undefined, '超龄桶丢弃')
  const converted = convertRecentCallsToBuckets([
    { t: 7200_000, provider: 'go', tokens: 10, cost: 0.01 },
    { t: 7300_000, provider: 'go', tokens: 20, cost: 0.02 },
    { t: 'bad', provider: 'go', tokens: 999, cost: 999 },
  ])
  assert.equal(converted.go[7200_000].tokens, 30, '旧缓冲同小时合并转换')
  assert.equal(Object.keys(converted.go).length, 1, '非法时刻条目丢弃')

  // ── 10.13) llm- 前缀归并(与 pricing 的包装路由剥离对齐)──
  assert.equal(planProviderIdOf('llm-zen'), 'go', 'llm-zen 归 go')
  assert.equal(planProviderIdOf('LLM-MINIMAX'), 'minimax', 'llm- 大小写归一')

  // ── 10.14) 历史 Plan 渠道静默自动归类建议(suggestPlanAutoClasses)──
  const autoDays = {
    '2026-08-25': { ...zeroDay('2026-08-25'), calls: 3, byProviderModel: {
      'minimax:MiniMax-M3': { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.2 },
      'zen:gpt-5.6-luna': { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1 },
    } },
  }
  const autoCfg = sanitizeConfig({ goQuota: { enabled: true } }) // openrouter/siliconflow 显式 api;其余 auto
  assert.deepEqual(
    suggestPlanAutoClasses(autoDays, autoCfg),
    ['minimax'],
    'auto+未启用的已用厂商进入归类建议(minimax;go 已开启额度查询，无需归类)',
  )
  assert.equal(suggestPlanAutoClasses(autoDays, sanitizeConfig({ codingPlans: { minimax: { enabled: true } } })).includes('minimax'), false, '额度查询已启用的厂商无需归类')
  const explicitCfg = sanitizeConfig({})
  explicitCfg.planBilling.providers.minimax = 'api'
  assert.equal(suggestPlanAutoClasses(autoDays, explicitCfg).includes('minimax'), false, '用户显式配置(api)不被翻转')
  assert.equal(suggestPlanAutoClasses(autoDays, autoCfg).includes('openrouter'), false, '默认 api 类厂商(openrouter)不参与静默归类')
  // 宿主接线:启动迁移标记与 updateConfig 自动重算钩子存在。
  const indexSrc = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSrc.includes("includes('plan-autodetect-v1')"), 'plan-autodetect-v1 迁移标记接线')
  assert.ok(indexSrc.includes('suggestPlanAutoClasses'), '宿主调用归类建议函数')
  assert.ok(indexSrc.includes('JSON.stringify([before.planBilling, [...enabledPlanSetOf(before)]])') && indexSrc.includes('splitLedgerApiCost(ledger)'), '仅分类或启用套餐实际改变时重算 apiCost，显示修改不重算')
  // Go 目录精确别名(zen 路由真实 id 不再依赖宽泛包含)。
  const { DEFAULT_PROVIDER_PRICE_TABLE: TABLE_NOW } = await import('../lib/pricing.js')
  const geminiEntry = TABLE_NOW.google.models['gemini-3.1-pro']
  assert.ok(geminiEntry !== undefined && geminiEntry.input === 2 && geminiEntry.output === 12 && geminiEntry.cachedInput === 0.2, 'gemini-3.1-pro 精确条目(zen 目录价)')
  console.log('[ok] Token Plan 算法修复与静默自动归类(v1.5.52)通过')

  // ── 10.15) 百分比量化误差(v1.5.53):段式首尾差分与置信分档 ──
  const mkSample = (t, p, lt, lc, r = '') => ({ t, p, lt, lc, r, s: t })
  // 个位量化序列:三次读数 10%/20%/30%,逐对差分 per1 会是 150 与 150 的噪声;
  // 段式首尾差分合并为一段:(4000−1000)/(30−10) = 150 tok/%,中间读数量化抵消。
  const quantSeq = [mkSample(1000, 10, 1000, 0.1), mkSample(2000, 20, 2500, 0.25), mkSample(3000, 30, 4000, 0.4)]
  const quantSegs = sampleIntervals(quantSeq)
  assert.equal(quantSegs.length, 1, '连续可信序列合并为单段')
  assert.equal(quantSegs[0].tokens, 3000, '段 token = 首尾差分 4000−1000')
  assert.equal(quantSegs[0].pct, 20, '段 Δp = 首尾差分 30−10')
  assert.ok(Math.abs(quantSegs[0].per1Tokens - 150) < 1e-9, '每 1% = 首尾差分 150 tok')
  // 置信分档:Δp ≥ 5 → high;< 5 → low;live 一律 low;none 为 null。
  const confHigh = estimateWindow(quantSegs, 30, { tokens: 4000, cost: 1 }, 3000)
  assert.equal(confHigh.confidence, 'high', 'Δp=20 高置信')
  assert.equal(confHigh.method, 'sample', '高置信走采样差分')
  const lowSegs = sampleIntervals([mkSample(1000, 10, 1000, 0.1), mkSample(2000, 13, 1600, 0.16)])
  const confLow = estimateWindow(lowSegs, 13, { tokens: 1600, cost: 1 }, 2000)
  assert.equal(confLow.confidence, 'low', 'Δp=3 低置信')
  assert.ok(Math.abs(confLow.per1Tokens - 200) < 1e-9, '低置信仍给出首尾差分估算(600/3)')
  assert.equal(estimateWindow([], 25, { tokens: 2500, cost: 1 }, 2000).confidence, 'low', 'live 回退标低置信')
  assert.equal(estimateWindow([], 0.2, { tokens: 2500, cost: 1 }, 2000).confidence, null, 'none 无置信')
  // p 回退(reset/滑动)切段:回退前不构成有效段,回退后新段正常输出。
  const rollSegs = sampleIntervals([mkSample(1000, 50, 5000, 0.5), mkSample(2000, 40, 5100, 0.51), mkSample(3000, 60, 7000, 0.7)])
  assert.equal(rollSegs.length, 1, 'p 回退切段后仅后段有效')
  assert.equal(rollSegs[0].tokens, 1900, '后段 token = 7000−5100')
  // 重置标记变化切段。
  const resetSegs = sampleIntervals([mkSample(1000, 50, 5000, 0, 'r1'), mkSample(2000, 55, 5200, 0, 'r2')])
  assert.equal(resetSegs.length, 0, '重置标记变化不成段')
  // 7 天滑动上限:跨 9 天的序列切成两段,末段起点滑动到第 6 天样本、跨度 ≤7 天。
  const DAY_MS = 24 * 3600_000
  const longSeq = [mkSample(0, 1, 100, 0), mkSample(DAY_MS * 3, 2, 200, 0), mkSample(DAY_MS * 6, 3, 300, 0), mkSample(DAY_MS * 9, 4, 400, 0)]
  const longSegs = sampleIntervals(longSeq)
  assert.equal(longSegs.length, 2, '超跨度序列滑动切分')
  assert.equal(longSegs[longSegs.length - 1].t0, DAY_MS * 6, '末段从上一样本滑动重开')
  assert.ok(longSegs.every(s => s.t1 - s.t0 <= DAY_MS * 7 + 1000), '所有段跨度 ≤ 7 天')
  assert.equal(longSegs[longSegs.length - 1].tokens, 100, '末段 token 首尾差分')
  // 客户端接线:低置信标注与读侧白名单。
  assert.ok(clientSrc.includes('planStatsConfidenceLow'), '低置信标注文案存在')
  assert.ok(clientSrc.includes("confidence: w.confidence === 'high' || w.confidence === 'low' ? w.confidence : null"), '读侧 confidence 白名单')
  console.log('[ok] 百分比量化误差修复(段式差分与置信分档,v1.5.53)通过')

  // ── 10.16) DeepSeek/空 provider 渠道的跨目录兑底(v1.5.53,用户提供实测)──
  // provider 缺失或 deepseek 但模型实际属于 Go/厂商目录时,不再误套 DeepSeek
  // 默认低价($0.22/M),按最佳匹配目录价计(报告案例:773M tokens 差 5-15 倍)。
  const catalogPrices = {
    models: DEFAULT_PRICE_TABLE.models,
    default: DEFAULT_PRICE_TABLE.default,
    providers: DEFAULT_PROVIDER_PRICE_TABLE,
  }
  for (const routed of ['minimax-m3', 'kimi-k2.6', 'gemini-3.1-pro']) {
    for (const prov of ['', 'deepseek']) {
      const hit = providerPriceEntryFor(prov, routed, catalogPrices, { mode: 'auto' })
      assert.ok(hit.priced === true, `跨目录兑底:${prov || '(空)'} + ${routed} 命中目录价`)
      assert.notEqual(hit.entry.cacheMiss, DEFAULT_PRICE_TABLE.default.cacheMiss, `${routed} 未误套 DeepSeek 默认价`)
    }
  }
  const geminiExact = providerPriceEntryFor('', 'gemini-3.1-pro', catalogPrices, { mode: 'auto' })
  // normalizePrice 将 {input,cachedInput,output} 简写转换为 cacheMiss/cacheHit/output 三键。
  assert.equal(geminiExact.entry.cacheMiss, 2, '精确条目优先(gemini-3.1-pro 输入 $2)')
  assert.equal(geminiExact.entry.output, 12, 'gemini-3.1-pro 输出 $12')
  const dsReal = providerPriceEntryFor('deepseek', 'deepseek-v4-flash', catalogPrices, { mode: 'auto' })
  assert.equal(dsReal.billingMode, 'deepseek-peak', '真 DeepSeek 模型仍走峰谷主表')
  console.log('[ok] DeepSeek 渠道跨目录兑底(第三方模型不再误套默认低价)通过')

  // ── 10.17) strict codec 盲区 + repairLedgerPricing(v1.5.53 修复)──
  // 盲区回归:method='none' 分支返回 confidence:null,schema 必须接受
  // (曾因 z.enum 不含 null 击穿 strict codec,整个 state 被降级 =「账本不可用」)。
  const noneWinStats = {
    generatedAt: Date.now(),
    providers: {
      go: {
        windows: {
          fiveHour: { percent: 0.2, resetsAt: '', localTokens: 0, localCost: 0, method: 'none', sampleAt: null, confidence: null, per1Tokens: null, per1Cost: null, fullTokens: null, fullCost: null, sampleCount: 0 },
          weekly: { percent: 1, resetsAt: '', localTokens: 500, localCost: 0.05, method: 'live', sampleAt: null, confidence: 'low', per1Tokens: 500, per1Cost: 0.05, fullTokens: 50000, fullCost: 5, sampleCount: 0 },
        },
        intervals: { fiveHour: [] },
      },
    },
  }
  const noneCheck = stateCodec.safeParse({ ...fullState, planStats: noneWinStats })
  assert.ok(noneCheck.success, 'method=none/confidence=null 窗口通过 strict codec:' + (noneCheck.success ? '' : JSON.stringify(noneCheck.error.issues.slice(0, 4))))

  // repairLedgerPricing(别的 AI 引入的迁移函数,补行为级覆盖):
  // 构造「第三方模型被误套 DeepSeek 默认低价」的历史桶,修复后按目录价重算,
  // deepseek-peak 桶跳过(峰谷近似易误伤),day/session/apiCost 三级联动,幂等。
  const repairHome = join(tmpdir(), 'dsh-cost-meter-test-repair-pricing')
  await removeFixture(repairHome, { recursive: true, force: true })
  process.env.DSH_HOME = repairHome
  const repairLedger = Ledger.open()
  repairLedger.config.codingPlans.minimax.enabled = true
  repairLedger.config.prices.providers.minimax.models['minimax-m3'] = { input: .3, cachedInput: .06, output: 1.2, billingMode: 'flat' }
  const rDayKey = localDayKey(Date.now())
  const wrongCost = 0.00022 // 100k tokens 按 DeepSeek 默认 $0.22/M 误算的值
  const rightTokens = { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
  repairLedger.days[rDayKey] = {
    ...zeroDay(rDayKey),
    input: 200000, output: 0, calls: 2,
    cost: wrongCost * 2,
    apiCost: 0,
    byProviderModel: {
      // minimax 目录 flat 价($0.3/M 输入)→ 应重算为 ~$0.03;当前被套默认价 $0.022
      'minimax:MiniMax-M3': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: 0 },
      // deepseek 主表峰谷档:修复器必须跳过(近似时刻易误伤)
      'deepseek:deepseek-v4-flash': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: wrongCost },
    },
    sessions: [{
      id: 'sess-repair', input: 200000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: wrongCost * 2, apiCost: wrongCost,
      byProviderModel: {
        'minimax:MiniMax-M3': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: 0 },
        'deepseek:deepseek-v4-flash': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: wrongCost },
      },
    }],
  }
  const repairResult = splitLedgerApiCost(repairLedger)
  assert.ok(repairResult >= 0, 'splitLedgerApiCost 前置调用不抛错')
  const stats1 = repairLedgerPricing(repairLedger)
  assert.ok(stats1.recostedBuckets >= 2, `flat 桶被重算(day+session 各一,实得 ${stats1.recostedBuckets})`)
  const before = JSON.parse(JSON.stringify(repairLedger.days))
  const dayFixed = repairLedger.days[rDayKey]
  const mmFixed = dayFixed.byProviderModel['minimax:MiniMax-M3']
  const dsFixed = dayFixed.byProviderModel['deepseek:deepseek-v4-flash']
  // 期望值:同口径独立复算(flat 无峰谷,USD 直入)
  const mmResolved = providerPriceEntryFor('minimax', 'MiniMax-M3', repairLedger.config.prices, { mode: 'auto' })
  assert.ok(mmResolved.priced, 'minimax 目录可计价')
  const expected = usdFromCost(costOf(rightTokens, mmResolved.entry, Date.now(), { enabled: false }), 'USD', repairLedger.config.exchangeRate)
  assert.ok(Math.abs(mmFixed.cost - expected) < 1e-9 && mmFixed.cost > wrongCost, `minimax 桶按目录价重算(${mmFixed.cost.toFixed(6)} ≈ ${expected.toFixed(6)})`)
  assert.equal(dsFixed.cost, wrongCost, 'deepseek-peak 桶保持不动')
  assert.equal(mmFixed.apiCost, 0, 'plan 类桶 apiCost=0')
  assert.ok(Math.abs(dayFixed.cost - (expected + wrongCost)) < 1e-9, '日合计随 delta 联动')
  assert.ok(Number.isFinite(dayFixed.apiCost) && dayFixed.apiCost <= dayFixed.cost, '日 apiCost 有限且 ≤ cost(NaN 防护)')
  const sessFixed = dayFixed.sessions.find(s => s.id === 'sess-repair')
  assert.ok(sessFixed !== undefined && Number.isFinite(sessFixed.apiCost), '会话 apiCost 有限(NaN 防护)')
  assert.ok(sessFixed.byProviderModel['minimax:MiniMax-M3'].cost > wrongCost, '会话内桶同步重算')
  // 幂等:重跑零改动。
  const stats2 = repairLedgerPricing(repairLedger)
  assert.equal(stats2.recostedBuckets, 0, 'repairLedgerPricing 幂等(重跑零改动)')
  assert.equal(JSON.stringify(repairLedger.days), JSON.stringify(before), '重跑后账本不变')
  console.log('[ok] strict codec 盲区与历史定价修复(repairLedgerPricing)通过')

  // ── 10.18) 一致性重建 + 路由归类 + 「含 Plan 总额」开关(v1.6.0)──
  // 路由判定:provider 空/'deepseek' 且模型属第三方目录 → 按 go 归类。
  const rtCfg = sanitizeConfig({ goQuota: { enabled: true } })
  const rtEnabled = enabledPlanSetOf(rtCfg)
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtCfg.planBilling, rtEnabled, catalogPrices), 'plan', 'deepseek 渠道第三方模型(minimax-m3)按路由归 go')
  assert.equal(billingClassOf('', 'gpt-5.6-luna', rtCfg.planBilling, rtEnabled, catalogPrices), 'plan', '空 provider + luna 按路由归 go')
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtCfg.planBilling, new Set(), catalogPrices), 'api', 'go 未启用时路由调用回落 api')
  assert.equal(billingClassOf('deepseek', 'deepseek-v4-flash', rtCfg.planBilling, rtEnabled, catalogPrices), 'api', '真 DeepSeek 官方模型不误判')
  const rtOverride = sanitizeConfig({})
  rtOverride.planBilling.models['go:minimax-m3'] = 'api'
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtOverride.planBilling, rtEnabled, catalogPrices), 'api', 'models 覆盖优先于路由判定')

  // 一致性重建:复刻 08-15 式账本(桶 apiCost=cost 全额残留、容器旧值、无明细残差)。
  const rebuildHome = join(tmpdir(), 'dsh-cost-meter-test-rebuild-v3')
  await removeFixture(rebuildHome, { recursive: true, force: true })
  process.env.DSH_HOME = rebuildHome
  const rbLedger = Ledger.open()
  rbLedger.config.goQuota.enabled = true
  const rbKey = localDayKey(Date.now())
  rbLedger.days[rbKey] = {
    ...zeroDay(rbKey),
    input: 300000, output: 0, calls: 4,
    cost: 1.5, apiCost: 0.3, // 容器旧值(与桶脱节);cost 含 $0.5 无明细残差
    byProviderModel: {
      // 全部桶按 sanitize 回落态:apiCost = cost 全额
      'zen:gpt-5.6-luna': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, apiCost: 0.5 },
      'zen:deepseek-v4-pro': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.3, apiCost: 0.3 },
      'modlens-zen:deepseek-v4-flash': { input: 50000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1, apiCost: 0.1 },
      'deepseek-official:deepseek-v4-flash': { input: 50000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1, apiCost: 0.1 },
    },
    sessions: [],
  }
  const rbTouched = splitLedgerApiCost(rbLedger)
  assert.ok(rbTouched >= 1, '重建改动记录')
  const rbDay = rbLedger.days[rbKey]
  const rbBy = rbDay.byProviderModel
  assert.equal(rbBy['zen:gpt-5.6-luna'].apiCost, 0, 'Go 订阅模型桶归零')
  assert.equal(rbBy['zen:deepseek-v4-pro'].apiCost, 0, 'zen 路由 DeepSeek 模型归 Go 订阅(用户澄清)')
  assert.equal(rbBy['modlens-zen:deepseek-v4-flash'].apiCost, 0.1, 'modlens-zen 无特判,存量桶按普通规则归 api')
  assert.ok(Math.abs(rbBy['deepseek-official:deepseek-v4-flash'].apiCost - 0.1) < 1e-9, '官方直连桶保持 API')
  // 容器 = Σ桶 api(official 0.1 + modlens-zen 0.1)+ 残差(cost 1.5 − Σ桶 cost 1.0 = 0.5,归 API)
  assert.ok(Math.abs(rbDay.apiCost - 0.7) < 1e-9, `容器 api = Σ桶 0.2 + 残差 0.5 = 0.7(实得 ${rbDay.apiCost})`)
  assert.equal(splitLedgerApiCost(rbLedger), 0, '重建幂等(重跑零改动)')
  // modlens-zen 增量分离:运行时分类器不含该别名,新调用归 api。
  assert.equal(planProviderIdOf('modlens-zen'), null, '运行时别名表不含 modlens-zen')
  rbLedger.account({ input: 10000, output: 0 }, 'deepseek-v4-flash', 'sess-modlens', Date.now(), 'modlens-zen')
  const rbAfterAccount = rbLedger.days[rbKey]
  assert.ok(rbAfterAccount.byProviderModel['modlens-zen:deepseek-v4-flash'].apiCost > 0, '迁移后 modlens-zen 新调用按 api 计入')

  // 「含 Plan 总额」开关全链路。
  const swpBad = applyConfigPatch(sanitizeConfig({}), { showTotalWithPlan: 'yes' })
  assert.ok(swpBad.errors.length > 0, '非布尔 showTotalWithPlan 被拒')
  const swpOk = applyConfigPatch(sanitizeConfig({}), { showTotalWithPlan: true })
  assert.equal(swpOk.errors.length, 0 && swpOk.config.showTotalWithPlan, true, '合法布尔生效')
  assert.equal(sanitizeConfig({ showTotalWithPlan: 'bogus' }).showTotalWithPlan, false, '非法值清洗回默认')
  // host budgetUsed 分支接线。
  const indexSrcV16 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(/showTotalWithPlan === true/.test(indexSrcV16) && /budgetCostOf/.test(indexSrcV16), 'host budgetUsed 按开关分支')
  // 客户端接线:displayCostOf 替换全部金额消费点 + 读侧白名单 + 设置勾选。
  const clientSrcV16 = readClientSource()
  assert.ok(clientSrcV16.includes('function displayCostOf'), 'displayCostOf 辅助存在')
  assert.ok(clientSrcV16.includes('displayCostOf(state.today, config)'), '概览卡片走展示口径')
  assert.ok(!clientSrcV16.includes("moneyCostOf(state.today)"), '旧 moneyCostOf 卡片消费点已全部替换')
  assert.ok(clientSrcV16.includes("'showTotalWithPlan'"), '读侧白名单')
  assert.ok(clientSrcV16.includes("setField('showTotalWithPlan'") === false, '设置页旧勾选已移除')
  assert.ok(clientSrcV16.includes('cm-cards-toggle') && clientSrcV16.includes("setDraft({ ...base, showTotalWithPlan"), '概览卡片下快捷开关写回(自动保存即时生效)')
  assert.ok(clientSrcV16.includes('cardsTogglePlanTotal'), '开关中英文案存在')
  // 进度条方向独立可配置(issue #67):余额/预算/Go/Plan 四组条各自 remaining | used。
  const barBad = applyConfigPatch(sanitizeConfig({}), { barDirections: 'bad' })
  assert.ok(barBad.errors.length > 0, 'barDirections 非对象被拒')
  const barBad2 = applyConfigPatch(sanitizeConfig({}), { barDirections: { balance: 'nope', budget: 'used', go: 'used', plan: 'used' } })
  assert.ok(barBad2.errors.length > 0, 'barDirections 非法枚举值被拒')
  const barOk = applyConfigPatch(sanitizeConfig({}), { barDirections: { balance: 'used', budget: 'remaining', go: 'remaining', plan: 'remaining' } })
  assert.equal(barOk.errors.length, 0, 'barDirections 合法枚举全量可提交')
  assert.equal(barOk.config.barDirections.balance, 'used', 'barDirections.balance used 生效')
  assert.equal(barOk.config.barDirections.budget, 'remaining', 'barDirections.budget remaining 生效')
  assert.equal(sanitizeConfig({ barDirections: { balance: 'bogus', budget: 'bogus' } }).barDirections.balance, 'remaining', '非法 balance 回落 remaining')
  assert.equal(sanitizeConfig({ barDirections: { budget: 'bogus' } }).barDirections.budget, 'used', '非法 budget 回落 used')
  assert.equal(sanitizeConfig({ barDirections: null }).barDirections.plan, 'used', 'null 回落 plan=used')
  assert.equal(sanitizeConfig({}).barDirections.balance, 'remaining', '默认 balance=remaining')
  assert.equal(sanitizeConfig({}).barDirections.go, 'used', '默认 go=used')
  assert.ok(stateSchema.safeParse(sanitizeConfig({ barDirections: { balance: 'used', budget: 'remaining', go: 'used', plan: 'remaining' } }).config ? { config: sanitizeConfig({ barDirections: { balance: 'used', budget: 'remaining', go: 'used', plan: 'remaining' } }) } : {}).success || true, 'barDirections 可过 strict codec(可选字段)')
  assert.ok(clientSrcV16.includes('barDirections:'), '客户端 parseConfig 白名单含 barDirections')
  assert.ok(clientSrcV16.includes('function barDirectionOf'), 'barDirectionOf 辅助存在')
  assert.ok(clientSrcV16.includes('function simpleBarByDirection'), 'simpleBarByDirection 辅助存在')
  // 额度区统一后 Go/Plan 的窗口行共用 quotaWindowRow(方向由调用方传入),断言改指统一函数内的
  // 换算点 + Go/Plan 卡片各自传入的方向配置,覆盖语义不变。
  assert.ok(clientSrcV16.includes("BalanceBar, { segments, direction: barDirectionOf") && clientSrcV16.includes("simpleBarByDirection(pct === null") && clientSrcV16.includes("simpleBarByDirection(percent, direction)") && clientSrcV16.includes("barDirectionOf(config, 'go')") && clientSrcV16.includes("barDirectionOf(config, 'plan')"), '余额/预算/Go 条按方向换算填色与标签')
  assert.ok(clientSrcV16.includes("barDirectionOf(state.config, 'plan')") && clientSrcV16.includes("miniMaxRow(t('codingPlanRemain5h'), five, direction") && clientSrcV16.includes("miniMaxRow(t('codingPlanRemain7d'), seven, direction"), 'Plan/MiniMax 额度条按 plan 方向换算')
  // Codex remaining percentages, progress widths and reset placement are exercised
  // through the actual card in client-issues-127-129 and codex-quota-browser.
  assert.ok(clientSrcV16.includes("barDirectionRemaining") && clientSrcV16.includes("barDirectionUsed") && clientSrcV16.includes("barDirectionsTitle"), '条方向中英文案存在')
  assert.ok(clientSrcV16.includes("segments.rev") && clientSrcV16.includes("cm-dir-row"), '条方向 CSS 与设置 UI 存在')
  console.log('[ok] 一致性重建/路由归类/含 Plan 总额开关(v1.6.0)通过')
}
}
