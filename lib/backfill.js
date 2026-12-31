/**
 * 历史账本按模型回填:按模型统计(byProviderModel)上线之前的账本只有
 * 每日/会话合计,没有 provider:model 拆分。本模块回放宿主会话日志
 * ($DSH_HOME/sessions/<项目>/<会话>/session[.vN].jsonl[.zstd]),按与 costUsage
 * 投影一致的逻辑逐次重建用量,并按事件时刻的档位(峰谷时代前按
 * legacyBase 历史价)计算费用,回填到账本中 byProviderModel 为空的
 * 日期与会话条目。
 *
 * 幂等:只填补空 byProviderModel 的日期/会话;已有记录的日期不改动,
 * 避免与实时计费重复计数。会话日志是宿主的只读数据,本模块从不写入。
 */

import { FX_FIELDS, frozenAmounts, frozenFields, addFrozen, fxHistoryRatesOf } from './exchange-rates.js'
import { isDeepStrictEqual } from 'node:util'
import { copyFileSync, constants, statSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import { open } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { applyAccount, cloneLedgerSnapshot, withLedgerLock, readLedger, writeDurableJson, writeLedger } from './ledger-persistence.js'
import { StringDecoder } from 'node:string_decoder'
import { totalUsageTokens } from './usage-totals.js'
import * as zlib from 'node:zlib'
import { hasRecordedQuotes, findRecordedQuote } from './dynamic-pricing.js'
import { attemptUsage, createAttemptTracker, inheritedPrefixLength, sessionBillingHeader, DS_BOT_USAGE_EVENT } from './session-billing-events.js'
import { addAttempts, recordAttempt } from './attempt-totals.js'
import { planRetryDay, safeRetryLog, trustedTimeline, verifiedDay } from './retry-history.js'
import { billingSessionRecord } from './session-storage-compat.js'
import { tierFor, costOf, providerPriceEntryFor, usdFromCost, isWrapperProviderId, wrapperUpstreamProvider, responseModelOfEvent, resolveResponseModelFallback } from './pricing.js'
import { Ledger, sanitizeConfig, localDayKey, zeroDay, splitLedgerApiCost, repairProviderDay, adjustRecordedBucket } from './store.js'
import { billingClassOf, enabledPlanSetOf, planProviderIdOf, isRoutedThirdPartyCall, appendHourBucket, planUsageFingerprint, HOUR_BUCKET_RETENTION_MS, localMidnightMs } from './plan-billing.js'
import { USAGE_DEDUP_WINDOW_MS, usageFingerprint } from './usage-dedup.js'
import { isNativeSearchUsageEvent } from './native-search-events.js'
import { isWebRequestModel, requestFeeCostCny } from './web-request-pricing.js'
import { listSessionLogFiles } from './session-log-files.js'
import { listNativeSearchHistory, readNativeSearchHistory, nativeSearchRecordsFor } from './native-search-history.js'
import { BILLION_USAGE_EVENT, billionRecordsFor, billionSourcePaths, excludeBillionReportedUsage, listBillionFiles, iterateBillionCalls } from './billion-context-history.js'
import { bindPricingHistory, normalizePricingHistory, encodePricingHistory, pricingConfigAt, recordPricingRevision, hasUnloggedResidualRevision, currentPricingConfig, pricingSnapshot, pricingHistoryFingerprint } from './billing-history.js'

const ZSTD_MAGIC = 4247762216
/** 打包行(文本/推理/工具调用增量游程)不含 header 与 usage,回放时跳过。 */
const PACKED_ROW_TYPES = new Set(['text-chunks', 'reasoning-chunks', 'tool-call-chunks'])

// ── 内存与事件循环守卫(v1.7.7,issue #88) ───────────────────────────────
//
// 用户实测:一份 168MB(压缩后)的 session.jsonl.zstd 在启动回填时把 Electron
// 主进程堆耗尽(STATUS_BREAKPOINT 崩溃),且同步解压全程占住事件循环(agent
// 界面整体卡死)。旧缓解(逐帧解压代替全文拼接)只压住了解压峰值,仍有两个
// 洞:records 数组物化全部解压后事件(堆)与巨长打包行的 JSON.parse(瞬时峰值)。
// 现三层防御:
//   · 打包行探针:超 4096 字节的行先看头部 512 字符,命中打包行模式直接跳过,
//     不再付出 JSON.parse 的整行解析峰值(探针只做加速,短行/未命中仍走解析+过滤,
//     行为不变);
//   · 流式迭代器 iterateSessionRecords:分块读文件 + 增量扫描帧边界,逐帧解压
//     逐行产出记录,任一时刻只持有单帧解压结果;配合定期 setImmediate 让出,
//     回填期间宿主 UI 不再被卡死;
//   · 解压预算:单文件累计解压字节数超上限(默认 4GB,防解压炸弹)抛错,
//     调用方按「单文件损坏」跳过该文件,绝不把主进程拖崩。

// A v2+ assistant event can contain packed deltas in data.stream followed by
// billable usage. Only skip a top-level packed record before JSON.parse.
const PACKED_ROW_PROBE = /^\s*\{[^{}\[\]]*"type"\s*:\s*"(?:text|reasoning|tool-call)-chunks"/
const PACKED_ROW_PROBE_HEAD = 512
const PACKED_ROW_PROBE_MIN_LINE = 4096
/** 单文件解压累计上限(防解压炸弹;正常会话日志解压后数百 MB~2GB)。 */
const MAX_DECOMPRESSED_PER_FILE = 4 * 1024 * 1024 * 1024
/** 流式读文件的分块大小。 */
const READ_CHUNK_BYTES = 8 * 1024 * 1024
const MAX_FRAME_BYTES = 64 * 1024 * 1024
const MAX_LINE_BYTES = 32 * 1024 * 1024
const MAX_EVENTS = 1_000_000
// Only let the host materialize a small, known-size cold log. Replays that need
// multiple passes have a separate budget for the projected billing fields.
const NATIVE_LOG_BYTES = 4 * 1024 * 1024
const MAX_BILLING_BYTES = 32 * 1024 * 1024
/** 每 N 帧解压/每 N 条事件让出一次事件循环(保持宿主 UI 响应)。 */
const YIELD_EVERY_FRAMES = 64
const YIELD_EVERY_EVENTS = 4096

/** 巨长行探针判定(仅加速路径,未命中仍走 JSON.parse + 类型过滤)。 */
function lineLooksPacked(line) {
  if (line.length <= PACKED_ROW_PROBE_MIN_LINE) return false
  return PACKED_ROW_PROBE.test(line.slice(0, PACKED_ROW_PROBE_HEAD))
}

/**
 * 解析单行日志为事件对象;空行、打包行与坏行返回 null。
 * 短行走「解析后按类型丢弃」;巨长行先探针,命中打包行直接跳过(免解析峰值)。
 * @param {string} line
 * @returns {object | null}
 */
export function parseRecordLine(line, strict = false) {
  if (line.length === 0) return null
  if (lineLooksPacked(line)) return null
  try {
    const rec = JSON.parse(line)
    // 打包行(text/reasoning/tool-call 增量游程)在解析入口就丢弃:它们是
    // 大日志的体积主体,回放阶段反正会跳过,提前过滤才能兑现 OOM 缓解。
    if (strict && typeof rec?.type !== 'string') throw Error('会话日志记录缺少事件类型')
    if (rec !== null && typeof rec === 'object' && !PACKED_ROW_TYPES.has(rec.type)) return rec
    return null
  } catch (error) {
    if (strict && line.trim()) throw error
    // 坏行跳过:回放是尽力而为,不让单行损坏阻断整个会话。
    return null
  }
}

/**
 * 结构化扫描拼接的 Zstandard frame 边界(不解压块内容),与宿主
 * dsh-session-persistence-jsonl 的容器格式一致:每个追加批次一个独立
 * 带校验和的 frame。残缺尾帧(崩溃截断)直接忽略。
 * @param buffer - 会话日志原始字节。
 * @returns 完整 frame 的字节区间数组。
 */
function scanZstdFrame(buffer, start = 0) {
  let offset = start
  const incomplete = { status: 'incomplete' }, invalid = { status: 'invalid' }
  if (buffer.length - offset < 4) return incomplete
  if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) return invalid
  offset += 4
  if (offset === buffer.length) return incomplete
  const descriptor = buffer.readUInt8(offset)
  offset += 1
  if ((descriptor & 24) !== 0) return invalid
  const contentSizeFlag = descriptor >>> 6
  const singleSegment = (descriptor & 32) !== 0
  const checksum = (descriptor & 4) !== 0
  const dictionaryFlag = descriptor & 3
  const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
  const contentSizeBytes = contentSizeFlag === 0 ? (singleSegment ? 1 : 0) : 1 << contentSizeFlag
  const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
  if (buffer.length - offset < remainingHeaderBytes) return incomplete
  offset += remainingHeaderBytes
  // A two-byte Zstandard Frame_Content_Size stores the decoded size minus 256.
  const contentSize = contentSizeBytes === 0 ? undefined
    : contentSizeBytes === 8 ? Number(buffer.readBigUInt64LE(offset - 8))
    : buffer.readUIntLE(offset - contentSizeBytes, contentSizeBytes) + (contentSizeBytes === 2 ? 256 : 0)
  // Some DSH writers omit the size. Each compressed block then contributes at
  // most 128 KiB, including the last block of a recoverable interrupted append.
  incomplete.decodedBound = contentSize ?? 0
  for (;;) {
    if (buffer.length - offset < 3) return incomplete
    const blockHeader = buffer.readUIntLE(offset, 3)
    offset += 3
    const lastBlock = (blockHeader & 1) !== 0
    const blockType = (blockHeader >>> 1) & 3
    const blockSize = blockHeader >>> 3
    if (blockType === 3) return invalid
    if (contentSize === undefined) incomplete.decodedBound += blockType === 2 ? 128 * 1024 : blockSize
    const payloadBytes = blockType === 1 ? 1 : blockSize
    if (buffer.length - offset < payloadBytes) return incomplete
    offset += payloadBytes
    if (lastBlock) break
  }
  if (checksum) {
    if (buffer.length - offset < 4) return incomplete
    offset += 4
  }
  return { status: 'complete', end: offset, decodedBound: incomplete.decodedBound }
}

export function scanZstdFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const frame = scanZstdFrame(buffer, offset)
    if (frame.status !== 'complete') break
    frames.push({ start: offset, end: frame.end })
    offset = frame.end
  }
  return frames
}

/**
 * 流式逐行读取一份会话日志(异步生成器,v1.7.7 issue #88 的核心原语)。
 *
 * zstd 容器按帧边界增量扫描:分块读入原始字节(READ_CHUNK_BYTES),已确认完整的
 * 帧立即解压并逐行产出、随后释放引用——任一时刻只持有「单帧解压结果 + 尾部
 * 跨块/跨帧的行缓冲 + 当前记录」,不再积攒整批解析结果。巨长打包行经探针
 * 跳过(免 JSON.parse 峰值)。每 YIELD_EVERY_FRAMES 帧让出一次事件循环。
 *
 * 单文件累计解压字节数超过 maxDecompressed(默认 4GB,防解压炸弹)抛
 * RangeError,调用方按单文件损坏处理。
 * @param path - session.jsonl.zstd 或 session.jsonl 路径。
 * @param options - { maxDecompressed?: number, yieldEvery?: number, signal?: AbortSignal,
 *   committedOnly?: boolean }。官方 JSONL 只接受换行完整的记录，并恢复截断尾帧中的完整行。
 * @yields {object} 逐行解析出的记录(空行/打包行/坏行已过滤)。
 */
export async function* iterateSessionRecords(path, options = {}) {
  options.signal?.throwIfAborted()
  const maxDecompressed = Number(options.maxDecompressed) > 0 ? Number(options.maxDecompressed) : MAX_DECOMPRESSED_PER_FILE
  const yieldEvery = Number(options.yieldEvery) > 0 ? Number(options.yieldEvery) : YIELD_EVERY_FRAMES
  const maxFrameBytes = Number(options.maxFrameBytes) > 0 ? Number(options.maxFrameBytes) : MAX_FRAME_BYTES
  const maxLineBytes = Number(options.maxLineBytes) > 0 ? Number(options.maxLineBytes) : MAX_LINE_BYTES
  const maxEvents = Number(options.maxEvents) > 0 ? Number(options.maxEvents) : MAX_EVENTS
  const isZstd = path.endsWith('.zstd')
  if (isZstd && typeof zlib.zstdDecompressSync !== 'function') {
    if (options.strict) throw Error('读取压缩会话日志需要支持 Zstandard 的 Node.js')
    return
  }
  const handle = await open(path, 'r')
  try {
    let pending = '' // 跨块/跨帧行缓冲:上一段末尾未换行的残行拼接进下一段首行。
    let tail = Buffer.alloc(0) // 压缩字节尾部缓冲:块边界落在帧中间时拼接后继续扫。
    let decompressedTotal = 0
    let framesSinceYield = 0
    let events = 0
    let droppingPacked = false
    const decoder = new StringDecoder('utf8')
    const budgetExceeded = () => new RangeError(`session log decompress budget exceeded (${maxDecompressed} bytes): ${path}`)
    function decompressFrame(input, recoverTail = false) {
      const remaining = maxDecompressed - decompressedTotal
      if (remaining <= 0) throw budgetExceeded()
      try {
        return zlib.zstdDecompressSync(input, {
          maxOutputLength: Math.min(remaining, maxFrameBytes),
          ...(recoverTail ? { finishFlush: zlib.constants.ZSTD_e_flush } : {}),
        })
      } catch (error) {
        if (error.code !== 'ERR_BUFFER_TOO_LARGE') throw error
        if (remaining <= maxFrameBytes) throw budgetExceeded()
        throw new RangeError(`Session log decompressed frame exceeds byte limit (${maxFrameBytes})`)
      }
    }
    const consumeBytes = bytes => {
      decompressedTotal += bytes.length
      if (decompressedTotal > maxDecompressed) throw budgetExceeded()
      return consumeText(decoder.write(bytes))
    }
    async function* consumeText(text) {
      if (text.length === 0) return
      let start = 0
      for (let end; (end = text.indexOf('\n', start)) !== -1;) {
        options.signal?.throwIfAborted()
        const line = pending + text.slice(start, end)
        pending = ''
        start = end + 1
        if (droppingPacked) { droppingPacked = false; continue }
        if (Buffer.byteLength(line) > maxLineBytes) {
          if (PACKED_ROW_PROBE.test(line.slice(0, PACKED_ROW_PROBE_HEAD))) continue
          throw new RangeError('Session log line exceeds byte limit')
        }
        const rec = parseRecordLine(line, options.strict)
        if (rec !== null) {
          if (++events > maxEvents) throw new RangeError('Session log exceeds event limit')
          yield rec
          if (events % YIELD_EVERY_EVENTS === 0) await new Promise(resolve => setImmediate(resolve))
        }
      }
      if (droppingPacked) return
      pending += text.slice(start)
      if (Buffer.byteLength(pending) > maxLineBytes) {
        if (!PACKED_ROW_PROBE.test(pending.slice(0, PACKED_ROW_PROBE_HEAD))) throw new RangeError('Session log line exceeds byte limit')
        droppingPacked = true; pending = ''
      }
    }
    // Only invalid frame structure stops the scan; an incomplete frame keeps reading.
    let stopped = false
    for (;;) {
      options.signal?.throwIfAborted()
      const chunk = await handle.read(Buffer.allocUnsafe(READ_CHUNK_BYTES), 0, READ_CHUNK_BYTES, null)
      options.signal?.throwIfAborted()
      if (chunk.bytesRead === 0) break
      const data = tail.length > 0 ? Buffer.concat([tail, chunk.buffer.subarray(0, chunk.bytesRead)]) : chunk.buffer.subarray(0, chunk.bytesRead)
      tail = Buffer.alloc(0)
      if (stopped) continue
      if (!isZstd) {
        yield* consumeBytes(data)
        continue
      }
      // 增量消费完整帧:从 data 头部起逐帧取边界(帧区间相对 subarray 起点),
      // 解压→逐行→释放引用;剩余不完整帧(块边界截断)留在 tail 等下一块。
      let offset = 0
      while (offset < data.length) {
        options.signal?.throwIfAborted()
        const frame = scanZstdFrame(data, offset)
        if (frame.status !== 'complete') {
          if (frame.status === 'invalid') {
            if (options.strict) throw Error('会话日志含无效的压缩帧')
            stopped = true
          }
          else {
            if (data.length - offset > maxFrameBytes) throw new RangeError('Session log compressed frame exceeds byte limit')
            tail = Buffer.from(data.subarray(offset))
          }
          break
        }
        if (frame.end - offset > maxFrameBytes) throw new RangeError('Session log compressed frame exceeds byte limit')
        yield* consumeBytes(decompressFrame(data.subarray(offset, frame.end)))
        framesSinceYield += 1
        offset = frame.end
        if (framesSinceYield >= yieldEvery) {
          framesSinceYield = 0
          await new Promise(resolve => setImmediate(resolve))
        }
      }
    }
    // Native JSONL recovers complete lines from a torn append. Never suppress
    // checksum errors on complete frames, or join a broken row across a gap.
    if (options.strict && tail.length && !options.committedOnly) throw Error('会话日志含不完整的压缩帧')
    if (options.committedOnly && isZstd) {
      if (pending || droppingPacked || decoder.lastNeed) throw Error('完整压缩帧中存在未结束的会话记录')
      if (tail.length) yield* consumeBytes(decompressFrame(tail, true))
    }
    yield* consumeText(decoder.end())
    options.signal?.throwIfAborted()
    if (pending.length > 0 && !options.committedOnly) {
      const rec = parseRecordLine(pending, options.strict)
      if (rec !== null) {
        if (++events > maxEvents) throw new RangeError('Session log exceeds event limit')
        yield rec
      }
    }
  } finally {
    await handle.close()
  }
}

/**
 * 读取一份会话日志的全部事件行(zstd 逐 frame 解压;明文直接按行)。
 * 同步兼容包装:逐行收集成数组。新的回填路径应改用流式 iterateSessionRecords
 * (issue #88:records 数组本身在大日志下仍是堆压力,收集形态只留给需要数组
 * 随机访问的调用方)。
 * @param path - session.jsonl.zstd 或 session.jsonl 路径。
 * @returns 逐行 JSON.parse 后的记录数组(坏行跳过)。
 */
export async function readSessionRecordsAsync(path, options = {}) {
  const records = []
  for await (const rec of iterateSessionRecords(path, options)) records.push(rec)
  return records
}

// DSH 0.3 JSONL open('read') restores and caches the entire log before read()
// slices it. Retain native validation for small current-generation snapshots.
// A compressed file can be tiny on disk even when it expands to hundreds of MB.
export async function fitsNativeSessionRead(path, signal) {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    if (size > NATIVE_LOG_BYTES) return false
    if (!path.endsWith('.zstd')) return true
    const { buffer, bytesRead } = await file.read(Buffer.allocUnsafe(size), 0, size, 0)
    if (bytesRead !== size) return false
    let remaining = NATIVE_LOG_BYTES
    for (let offset = 0; offset < size;) {
      signal?.throwIfAborted()
      const frame = scanZstdFrame(buffer, offset)
      if (frame.decodedBound === undefined || frame.decodedBound > remaining) return false
      if (frame.status === 'incomplete') break
      remaining -= frame.decodedBound
      offset = frame.end
    }
    return true
  } finally {
    await file.close()
  }
}

/** Keep at most the header and last nonblank title for metadata-only reads.
 * Otherwise project before retaining anything for the two billing passes. */
export async function readBillingSessionFile(path, options = {}) {
  const records = []
  let title, bytes = 0
  const retain = record => {
    bytes += Buffer.byteLength(JSON.stringify(record))
    if (bytes > MAX_BILLING_BYTES) throw new RangeError('Session billing records exceed byte limit')
    records.push(record)
  }
  let hasHeader = false
  for await (const row of iterateSessionRecords(path, options)) {
    if (row.type === 'session') {
      if (hasHeader) throw Error('Duplicate session log header')
      retain(sessionBillingHeader(row.id, row))
      hasHeader = true
      continue
    }
    if (options.committedOnly && !hasHeader) throw Error('Missing session log header')
    if (row.type === 'session/title') {
      const value = row.data?.title
      if (typeof value === 'string' && value.trim()) title = billingSessionRecord(row)
      continue
    }
    if (options.titleOnly) continue
    const record = billingSessionRecord(row)
    if (record) retain(record)
  }
  if (title) retain(title)
  return records
}

/**
 * 枚举每个会话最高数字代际的日志路径(session[.vN].jsonl[.zstd])。
 * @param root - 会话根目录。
 * @param onlySessionIds - 可选:仅枚举这些会话目录(Set<会话 id>)。纯标题/时间戳
 *   补齐时按缺失会话定向,避免为补齐一两个标题全量读取全部会话日志(其中可能
 *   含解压后数百 MB 的大文件)。null = 全部。
 */
export function listSessionLogs(root, onlySessionIds = null) {
  return listSessionLogFiles(root, onlySessionIds)
}

/**
 * Merge the plugin journal before replay, so UUID dedup also covers repaired v1.7.21 logs.
 * @param sessionSource - 可选的统一会话记录源(T3):非空时用
 *   `listSessions(onlySessionIds)` 枚举 + `readRecords(id)` 读取(JSONL 文件或 SQLite
 *   由适配器自动选择);为空时保持原有 `listSessionLogs` 文件枚举路径不变。
 */
function checkBackfillActive(ledger, sessionSource) {
  sessionSource?.signal?.throwIfAborted()
  if (ledger.closed) throw new DOMException('Ledger closed', 'AbortError')
}

async function* sessionBillingRecords(ledger, sessionsRoot, onlySessionIds = null, sessionSource = null, titleOnlyIds = null) {
  checkBackfillActive(ledger, sessionSource)
  const signal = sessionSource?.signal
  const seen = new Set()
  const hasSource = sessionSource !== null && sessionSource !== undefined
  const sessions = hasSource ? await sessionSource.listSessions(onlySessionIds) : null
  const paths = hasSource ? null : listSessionLogs(sessionsRoot, onlySessionIds)
  for (const entry of sessions ?? paths) {
    checkBackfillActive(ledger, sessionSource)
    let records
    const listedId = hasSource ? entry?.id : basename(dirname(entry))
    if (typeof listedId !== 'string' || !listedId) continue
    const titleOnly = titleOnlyIds?.has(listedId)
    try {
      records = hasSource ? await sessionSource.readRecords(listedId, { entry, titleOnly })
        : await readBillingSessionFile(entry, { titleOnly })
    } catch (error) {
      checkBackfillActive(ledger, sessionSource)
      if (error?.code === 'CM_SQLITE_HISTORY_READ') throw error
      // A rejected log still exists. Importing only its journals would make a
      // later complete retry skip the session as already recorded for the day.
      if (error?.code !== 'ENOENT') seen.add(listedId)
      yield null
      continue
    }
    checkBackfillActive(ledger, sessionSource)
    if (!Array.isArray(records)) { yield null; continue }
    const id = hasSource ? listedId : records.find(record => record.type === 'session')?.id
    if (typeof id === 'string') {
      seen.add(id)
      // Plugin journals can supply usage timestamps but never session titles.
      if (titleOnly) { yield records; continue }
      try { for (const record of await nativeSearchRecordsFor(ledger.path, id, signal)) records.push(record) } catch { checkBackfillActive(ledger, sessionSource) }
      try { records.push(...await billionRecordsFor(ledger.path, id, signal)) } catch { checkBackfillActive(ledger, sessionSource) }
    }
    checkBackfillActive(ledger, sessionSource)
    yield records
  }
  if (onlySessionIds && titleOnlyIds?.size === onlySessionIds.size) return
  for (const id of titleOnlyIds ?? []) seen.add(id)
  // A deleted/missing host log must not discard the plugin's surviving search history.
  for (const path of listNativeSearchHistory(ledger.path, seen, onlySessionIds)) {
    checkBackfillActive(ledger, sessionSource)
    let history
    try { history = await readNativeSearchHistory(path, undefined, signal) } catch { checkBackfillActive(ledger, sessionSource); continue }
    checkBackfillActive(ledger, sessionSource)
    const id = history.sessionId
    if (!id || seen.has(id) || (onlySessionIds !== null && !onlySessionIds.has(id))) continue
    seen.add(id)
    const extra = await billionRecordsFor(ledger.path, id, signal)
    checkBackfillActive(ledger, sessionSource)
    yield [{ type: 'session', id, createdAt: 0 }, ...history.records, ...extra]
  }
  for (const file of listBillionFiles(ledger.path)) for await (const { row } of iterateBillionCalls(file, 0, signal)) {
    checkBackfillActive(ledger, sessionSource)
    const id = row.sessionId
    if (!seen.has(id) && (onlySessionIds === null || onlySessionIds.has(id))) {
      seen.add(id)
      const extra = await billionRecordsFor(ledger.path, id, signal)
      checkBackfillActive(ledger, sessionSource)
      yield [{ type: 'session', id, createdAt: 0 }, ...extra]
    }
    break
  }
  checkBackfillActive(ledger, sessionSource)
}

/**
 * Recover only recent, fully covered days. Neither calls nor recorded costs change.
 * @param sessionSource - 可选统一会话记录源(T3);为空时走原 JSONL 文件枚举。
 */
export async function repairPlanHourBuckets(ledger, sessionsRoot, { nowMs = Date.now(), isActive = () => true } = {}, sessionSource = null) {
  const config = structuredClone(ledger.config), fingerprint = planUsageFingerprint(config)
  const historyReset = structuredClone(ledger.historyReset ?? null)
  const from = nowMs - HOUR_BUCKET_RETENTION_MS
  const sessionIds = new Set(), dates = new Set()
  for (const [date, day] of Object.entries(ledger.days ?? {})) {
    if (date < localDayKey(from) || date > localDayKey(nowMs)) continue
    dates.add(date)
    for (const session of day.sessions ?? []) if (typeof session.id === 'string') sessionIds.add(session.id)
  }
  if (!sessionIds.size || !isActive() || ledger.closed) return { days: 0 }
  const byDay = new Map(), enabled = enabledPlanSetOf(config)
  for await (const records of sessionBillingRecords(ledger, sessionsRoot, sessionIds, sessionSource)) {
    if (!isActive() || ledger.closed || planUsageFingerprint(ledger.config) !== fingerprint) return { days: 0 }
    if (!records) continue
    const replay = replaySessionRecords(records, config, dates, true)
    for (const [date, models] of Object.entries(replay.days)) {
      if (!dates.has(date)) continue
      const entry = byDay.get(date) ?? { expected: zeroDay(date), buckets: {} }
      mergeBucketsInto(entry.expected.byProviderModel, models)
      for (const values of Object.values(models))
        for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost']) entry.expected[key] += Number(values[key]) || 0
      byDay.set(date, entry)
    }
    for (const call of replay.samples ?? []) {
      if (call.seed || call.pricedAtMs < from || call.pricedAtMs > nowMs || !dates.has(call.date)
        || billingClassOf(call.provider, call.model, config.planBilling, enabled, config.prices) !== 'plan') continue
      const id = planProviderIdOf(call.provider, config.planBilling, call.model)
        ?? (isRoutedThirdPartyCall(call.provider, call.model, config.prices) ? 'go' : null)
      const entry = byDay.get(call.date)
      if (id && entry) entry.buckets = appendHourBucket(entry.buckets, id, call.pricedAtMs,
        totalUsageTokens(call.buckets), call.cost)
    }
  }
  if (!isActive() || ledger.closed) return { days: 0 }
  const repairs = [...byDay].map(([date, entry]) => {
    const start = localMidnightMs(Date.parse(date + 'T12:00:00'))
    const end = new Date(new Date(start).getFullYear(), new Date(start).getMonth(), new Date(start).getDate() + 1).getTime()
    return { date, start, end, ...entry, fingerprint, historyReset }
  })
  ledger.repairPlanHours(repairs)
  return { days: repairs.length }
}

/**
 * 回放单个会话的事件流,重建逐次用量。与 costUsage 投影同规则:
 * request/header 切换当前 provider/model;usage 块按 (turn, step) 去重,
 * 同键最终样本替换流式样本(先减后加);按事件时刻计价。
 *
 * fork 种子分段(issue #38):DSH 的 fork 把父会话事件流整段拷贝进子会话
 * 日志(header 带 parentSession / seedLength),拷贝事件的时间戳早于
 * header.createdAt。回放时把 time < createdAt 的种子事件单独聚合进
 * seedDays(供一次性清洗扣账),不再计入 days——父会话已计过,重复计费
 * 即虚高。非 fork 会话 createdAt 早于全部事件,判定不生效,无回归影响。
 *
 * 状态机与旧版逐字一致(header 一律切换 provider/model、单一 (turn,step)
 * 去重跨种子/own 段连续生效),仅聚合目标按事件分段路由:旧版把种子段
 * 写进账本的量与新算的 seedDays 逐字段相等,清洗扣账才不偏不漏;若 own
 * 段样本复用了种子段最后的 (turn,step) 键,先减项路由回 seedDays,days
 * 只含 own 部分——同样与旧版账本内容对齐。
 *
 * @param records - readSessionRecords 的输出。
 * @param config - 账本配置(prices / peak* / priceMatch / priceOverrides)。
 * @param wantDates - 只统计这些日期键(YYYY-MM-DD)内的调用;null = 全部。
 * @returns { sessionId, title, createdAt, days, seedDays, unknownAttempts }。
 */
export function replaySessionRecords(records, config, wantDates = null, collectSamples = false, missingCalls = null, receiptDays = null, historyCheck = null) {
  records = excludeBillionReportedUsage(records)
  const samples = collectSamples ? new Map() : null
  const unknownAttempts = []
  // One replay has fixed classification settings. Price versions can differ per
  // call: reuse a lookup only while its exact catalog and override objects match.
  const enabledPlans = enabledPlanSetOf(config), classifications = new Map(), prices = new Map()
  const resolvePrice = (provider, model, pricing) => {
    const key = JSON.stringify([provider, model]), mode = pricing?.priceMatch === 'exact' ? 'exact' : 'auto'
    let saved = prices.get(key)
    if (!saved || saved.catalog !== pricing?.prices || saved.overrides !== pricing?.priceOverrides || saved.mode !== mode) {
      saved = { catalog: pricing?.prices, overrides: pricing?.priceOverrides, mode,
        value: providerPriceEntryFor(provider, model, pricing?.prices, { mode, overrides: pricing?.priceOverrides }) }
      prices.set(key, saved)
    }
    return saved.value
  }
  const isPlan = (provider, model) => {
    const key = JSON.stringify([provider, model])
    if (!classifications.has(key)) classifications.set(key, billingClassOf(provider, model, config?.planBilling, enabledPlans, config?.prices) === 'plan')
    return classifications.get(key)
  }
  const zeroBuckets = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 })
  const num = value => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  let sessionId = ''
  let title = ''
  // A fork can inherit part of an open turn. Keep both passes on the same
  // event boundary even if parent and child timestamps are identical.
  const header = records.find(event => event?.type === 'session' && typeof event.id === 'string')
  const seedLength = header ? inheritedPrefixLength(header, records) : null
  const createdAt = num(header?.createdAt)
  const isInherited = (event, time) => seedLength !== null && Number.isSafeInteger(event.seq) && event.seq >= 0
    ? event.seq < seedLength
    : seedLength !== 0 && createdAt > 0 && time > 0 && time < createdAt
  let provider = 'deepseek'
  let model = 'default'
  let last = null
  const days = {}
  const seedDays = {}
  const firstAtByDay = {}
  const receiptPairs = receiptDays ? new Map() : null
  const shift = (sample, sign, target, pruneEmpty = false, date = sample.date) => {
    const dayMap = target[date] ?? (target[date] = {})
    const current = dayMap[sample.providerKey] ?? zeroBuckets()
    const next = {
      ...addFrozen({ ...frozenFields(current) }, sample, sign),
      input: current.input + sign * sample.buckets.input,
      output: current.output + sign * sample.buckets.output,
      cacheRead: current.cacheRead + sign * sample.buckets.cacheRead,
      cacheWrite: current.cacheWrite + sign * sample.buckets.cacheWrite,
      reasoning: current.reasoning + sign * sample.buckets.reasoning,
      calls: current.calls + sign,
      cost: current.cost + sign * sample.cost,
      apiCost: (current.apiCost ?? 0) + sign * (sample.apiCost ?? sample.cost),
    }
    addAttempts(next, current)
    addAttempts(next, sample, sign)
    if (pruneEmpty && sign < 0 && next.calls === 0 && !next.attempts && next.input === 0 && next.output === 0 && next.cacheRead === 0
      && next.cacheWrite === 0 && next.reasoning === 0 && next.cost === 0 && next.apiCost === 0) {
      delete dayMap[sample.providerKey]
      if (Object.keys(dayMap).length === 0) delete target[date]
    } else {
      dayMap[sample.providerKey] = next
    }
  }
  // Only ledgers with old off-date rows need the original receipt-day allocation.
  const shiftReceipt = (sample, sign) => {
    shift(sample, sign, receiptDays, true, sample.receiptDate)
    const key = sample.date + '/' + sample.receiptDate
    const count = (receiptPairs.get(key) ?? 0) + sign
    if (count) receiptPairs.set(key, count)
    else receiptPairs.delete(key)
  }
  // 两遍扫预扫描(issue #76):按与主循环一致的 header 状态机,收集全部非包装
  // provider 的 (model, 五桶) 指纹及其事件时刻。主循环遇到包装层 provider 的
  // usage 时,仅当窗口内不存在相同指纹的非包装样本才改挂上游计入——上游真实
  // 流无论出现在包装层事件之前还是之后,转发对都只计一次(与实时投影/账本
  // 入账钩子的指纹窗口去重同语义,保证回放与实时逐位一致)。
  // A forwarded copy can only duplicate a call in the same session segment.
  const plainFingerprints = new Map()
  const fingerprint = (seed, model, buckets, provider, attempt) =>
    (seed ? 'parent:' : 'own:') + (attempt?.index ?? 0) + ':' + usageFingerprint(model, buckets, provider)
  const trackAttempt = createAttemptTracker(), attempts = new Map()
  let preSessionId = ''
  let preProvider = 'deepseek'
  let preModel = 'default'
  for (const [index, event] of records.entries()) {
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'session' && typeof event.id === 'string') { preSessionId = event.id; continue }
    if (event.type === 'session/title') continue
    if (PACKED_ROW_TYPES.has(event.type)) continue
    if (event.type === 'request/header') {
      const m = event.data?.header?.config?.model
      const p = event.data?.header?.config?.provider
      preModel = typeof m === 'string' && m.length > 0 ? m : 'default'
      preProvider = typeof p === 'string' && p.length > 0 ? p : 'deepseek'
      continue
    }
    const at = Number(event.time)
    const seed = isInherited(event, at)
    const attempt = trackAttempt(event, seed, index)
    if (attempt) attempts.set(index, attempt)
    let u = null
    if (event.type === 'assistant/chunk' && event.data?.chunk?.type === 'usage' && attempt) u = event.data.chunk.usage
    else if (event.type === 'assistant/message' || event.type === 'assistant/attempt') u = attemptUsage(event.data)
    if (!u) continue
    const source = event.type === 'assistant/message' ? event.data?.message?.source : null
    const sampleProvider = typeof source?.provider === 'string' && source.provider.length > 0 ? source.provider : preProvider
    let sampleModel = typeof source?.model === 'string' && source.model.length > 0 ? source.model : preModel
    if (isWrapperProviderId(sampleProvider)) continue
    if (!Number.isFinite(at) || at <= 0) continue
    const preBuckets = {
      input: num(u.inputTokens), output: num(u.outputTokens), cacheRead: num(u.cacheReadTokens),
      cacheWrite: num(u.cacheWriteTokens), reasoning: num(u.reasoningTokens),
    }
    const sampleResponseModel = event.type === 'assistant/chunk' ? '' : responseModelOfEvent(event)
    if (sampleResponseModel) {
      const prePricing = pricingConfigAt(config, at, preSessionId, `${sampleProvider}:${sampleModel}`)
      const preResolved = resolvePrice(sampleProvider, sampleModel, prePricing)
      const preQuote = findRecordedQuote(config, localDayKey(at), preSessionId, `${sampleProvider}:${sampleModel}`, preBuckets, at, at)
      const preFallback = resolveResponseModelFallback({
        configuredModel: sampleModel,
        responseModel: sampleResponseModel,
        primaryResolved: preResolved,
        hasConfiguredQuote: Boolean(preQuote),
        resolveFallback: candidate => {
          const nextPricing = pricingConfigAt(config, at, preSessionId, `${sampleProvider}:${candidate}`)
          const nextQuote = findRecordedQuote(config, localDayKey(at), preSessionId, `${sampleProvider}:${candidate}`, preBuckets, at, at)
          return { pricing: nextPricing, resolved: resolvePrice(sampleProvider, candidate, nextPricing), quote: nextQuote || null }
        },
      })
      if (preFallback !== null) sampleModel = preFallback.model
    }
    const fp = fingerprint(seed, sampleModel, preBuckets, sampleProvider, attempt)
    const times = plainFingerprints.get(fp)
    if (times === undefined) plainFingerprints.set(fp, [at])
    else times.push(at)
  }
  // 本回放已计入的改挂样本(fp + 时刻):包装层重复分发(窗口内同指纹两次)只计一次。
  let remappedAdmitted = []
  const nativeSearchIds = new Set()
  const stepStarts = new Map()
  const requestStart = (seed, data, attempt, time) => {
    const key = `${seed}:${data?.turn ?? 0}:${data?.step ?? 0}`
    const start = attempt?.start ?? stepStarts.get(key)
    return start > 0 && start <= time && (seed || start >= createdAt) ? start : null
  }
  let firstUsage = null
  const install = historyCheck?.install
  const installSteps = install && new Set()
  let lastInstallSeq = -1
  // Successful Timeline report calls record a request before dispatch but no usage.
  // Pair them with a later model report so failed or duplicated records stay out.
  const timelineRequests = missingCalls ? [] : null
  for (const [index, event] of records.entries()) {
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'session' && typeof event.id === 'string') {
      sessionId = event.id
      continue
    }
    // 会话标题(宿主生成的 session/title 事件;同名多次时取最后一次)。
    if (event.type === 'session/title') {
      const nextTitle = event.data?.title
      if (typeof nextTitle === 'string' && nextTitle.trim().length > 0) title = nextTitle.trim()
      continue
    }
    if (PACKED_ROW_TYPES.has(event.type)) continue
    const eventMs = Number(event.time)
    const isSeed = isInherited(event, eventMs)
    const timing = !isSeed && historyCheck?.observe(event, eventMs)
    if (event.type === 'step/start' && eventMs > 0 && Number.isFinite(eventMs)) {
      stepStarts.set(`${isSeed}:${event.data?.turn ?? 0}:${event.data?.step ?? 0}`, eventMs)
    }
    if (event.type === 'plugin:timeline/request') {
      if (timelineRequests !== null && !isSeed && Number.isFinite(eventMs) && eventMs > 0) timelineRequests.push(event)
      continue
    }
    const attempt = attempts.get(index)
    const settlement = event.type === 'assistant/attempt' || event.type === 'assistant/message' || attempt?.finishAt === index
    const settledUsage = settlement ? attemptUsage(event.data) : null
    if (event.type === 'session/title-llm-request' || settlement && attempt?.failed && !settledUsage) {
      if (!Number.isFinite(eventMs) || eventMs <= 0 || attempt?.chunk) continue
      const route = settlement ? event.data?.message?.source : event.data?.route
      if (!settlement && (typeof route?.provider !== 'string' || typeof route.model !== 'string')) continue
      const origin = typeof route?.provider === 'string' && route.provider ? route.provider : provider
      const effective = settlement ? wrapperUpstreamProvider(origin) ?? origin : origin
      const name = typeof route?.model === 'string' && route.model ? route.model : model
      const providerKey = effective + ':' + name
      const pricedAtMs = settlement ? requestStart(isSeed, event.data, attempt, eventMs) ?? eventMs : eventMs
      const date = localDayKey(pricedAtMs)
      if (missingCalls && !isSeed) {
        const key = JSON.stringify([sessionId, date, providerKey])
        if (!missingCalls.has(key)) missingCalls.set(key, [])
        missingCalls.get(key).push(pricedAtMs)
      }
      if (settlement && (!wantDates || wantDates.has(date))) {
        const { turn, step } = event.data ?? {}
        unknownAttempts.push({ sessionId, atMs: eventMs, pricedAtMs, provider: effective, model: name, providerKey,
          turn: Number.isSafeInteger(turn) && turn >= 0 ? turn : null, step: Number.isSafeInteger(step) && step >= 0 ? step : null,
          seed: isSeed, failed: true, retry: attempt.index > 0 })
      }
      continue
    }
    if (event.type === 'request/header') {
      // header 一律更新计费口径(与旧版状态机一致):种子段用量必须按
      // 父会话当时的模型计价,seedDays 才能与旧版写入账本的污染量对齐,
      // 清洗扣账逐字段精确;fork 后自己首轮也几乎总带着新 header,不受影响。
      const nextModel = event.data?.header?.config?.model
      const nextProvider = event.data?.header?.config?.provider
      model = typeof nextModel === 'string' && nextModel.length > 0 ? nextModel : 'default'
      provider = typeof nextProvider === 'string' && nextProvider.length > 0 ? nextProvider : 'deepseek'
      continue
    }
    let usage = null
    let turn = 0
    let step = 0
    // compaction/summary(issue #77):压缩摘要调用是真实的一次 provider 计费,
    // 但事件为 log-only、不是循环步——不占 (turn, step),自带路由(provider/
    // model,两代宿主形态 data.message.source.{provider,model} 与
    // data.{provider,model} 都兼容),仅作用于本样本;去重键独立于循环步。
    let isCompaction = false
    const isNativeSearch = isNativeSearchUsageEvent(event)
    const isBillion = event.type === BILLION_USAGE_EVENT
    const isDsBot = event.type === DS_BOT_USAGE_EVENT
    const metered = isNativeSearch || isBillion || isDsBot
    // 判空与去重键缺省值与 index.js 投影完全同构(usage null 不入账;turn/step
    // 缺省 0,保证实时投影与回放对同一事件产生同一 (turn,step) 去重键)。
    if (event.type === 'assistant/chunk' && event.data?.chunk?.type === 'usage' && attempt) {
      usage = event.data.chunk.usage
      turn = event.data.turn ?? 0
      step = event.data.step ?? 0
    } else if (settledUsage) {
      usage = settledUsage
      turn = event.data.turn ?? 0
      step = event.data.step ?? 0
    } else if (metered && event.data?.usage != null && typeof event.data.requestId === 'string') {
      if (nativeSearchIds.has(event.data.requestId)) continue
      nativeSearchIds.add(event.data.requestId)
      usage = event.data.usage
      if (isBillion || isDsBot) isCompaction = event.data.kind === 'compaction'
    } else if (event.type === 'compaction/summary' && event.data?.usage != null) {
      usage = event.data.usage
      isCompaction = true
    } else {
      continue
    }
    const atMs = metered ? Number(event.data.startedAtMs) : eventMs
    if (!Number.isFinite(atMs) || atMs <= 0) continue
    // Live billing charges at request start. Old logs without step/start still have
    // a first usage receipt; later stream updates belong to the same request.
    let pricedAtMs = atMs
    if (!isCompaction && !metered) {
      const stepKey = `${turn}:${step}`
      const start = requestStart(isSeed, event.data, attempt, atMs)
      if (start !== null) pricedAtMs = start
      else if (firstUsage?.key === stepKey && firstUsage.seed === isSeed && firstUsage.attempt === attempt) pricedAtMs = Math.min(firstUsage.at, atMs)
      firstUsage = event.type === 'assistant/chunk' ? { key: stepKey, at: pricedAtMs, seed: isSeed, attempt } : null
    }
    if (!isSeed && historyCheck && pricedAtMs <= historyCheck.afterMs) continue
    const date = localDayKey(pricedAtMs)
    if (wantDates !== null && !wantDates.has(date)) continue
    const buckets = {
      input: num(usage.inputTokens),
      output: num(usage.outputTokens),
      cacheRead: num(usage.cacheReadTokens),
      cacheWrite: num(usage.cacheWriteTokens),
      reasoning: num(usage.reasoningTokens),
    }
    // 摘要样本的事件自带路由(header 状态不受影响,后续循环步仍按其 header 计费)。
    let sampleProvider = provider
    let sampleModel = model
    let sampleResponseModel = settledUsage ? responseModelOfEvent(event) : ''
    if (event.type === 'assistant/message') {
      const source = event.data?.message?.source
      if (typeof source?.provider === 'string' && source.provider.length > 0) sampleProvider = source.provider
      if (typeof source?.model === 'string' && source.model.length > 0) sampleModel = source.model
    }
    if (isCompaction || metered) {
      const source = event.data?.message?.source ?? {}
      if (typeof source.provider === 'string' && source.provider.length > 0) sampleProvider = source.provider
      else if (typeof event.data.provider === 'string' && event.data.provider.length > 0) sampleProvider = event.data.provider
      if (typeof source.model === 'string' && source.model.length > 0) sampleModel = source.model
      else if (typeof event.data.model === 'string' && event.data.model.length > 0) sampleModel = event.data.model
      if (isCompaction && !metered) sampleResponseModel = responseModelOfEvent(event)
    }
    // modlens 视觉包装层转发对去重(issue #70/#76):包装层样本先改挂上游 id
    // (与账本入账钩子/实时投影同口径),仅当窗口内既无相同 (model, 五桶) 的
    // 非包装样本(预扫描集)、也无本回放已计入的改挂样本时才计入——上游真实流
    // 先到或后到都只计一次。v1.6.10 及之前对包装层一律跳过,整条链路均为包装型
    // id 的转售路由(如 modlens-go-ds4f)因此整单漏计(账本 sessions=0)。
    // compaction/summary 豁免窗口去重:它是单源事件(摘要结果只写一条日志,
    // 没有包装转发对),与实时投影同口径(既不查窗也不入窗)。
    const effectiveProvider = isWrapperProviderId(sampleProvider)
      ? (wrapperUpstreamProvider(sampleProvider) ?? sampleProvider) : sampleProvider
    // 按事件时刻计费(历史正确):峰谷时代前用 legacyBase,之后按峰谷两档。
    // 计价/归类/归因一律用改挂后的 effectiveProvider(包装层转发对挂语义上游)。
    const requestFee = isNativeSearch ? event.data.requestFee : undefined
    let pricing = pricingConfigAt(config, pricedAtMs, sessionId, `${effectiveProvider}:${sampleModel}`)
    let resolved = requestFee ? { priced: true, entry: {}, currency: 'CNY', billingMode: 'flat' } : resolvePrice(effectiveProvider, sampleModel, pricing)
    let quote = !metered && !isSeed && findRecordedQuote(config, localDayKey(pricedAtMs), sessionId,
      effectiveProvider + ':' + sampleModel, buckets, pricedAtMs, atMs)
    if (!requestFee && !metered && sampleResponseModel) {
      const fallback = resolveResponseModelFallback({
        configuredModel: sampleModel,
        responseModel: sampleResponseModel,
        primaryResolved: resolved,
        hasConfiguredQuote: Boolean(quote),
        resolveFallback: candidate => {
          const nextPricing = pricingConfigAt(config, pricedAtMs, sessionId, `${effectiveProvider}:${candidate}`)
          const nextResolved = resolvePrice(effectiveProvider, candidate, nextPricing)
          const nextQuote = !isSeed && findRecordedQuote(config, localDayKey(pricedAtMs), sessionId,
            effectiveProvider + ':' + candidate, buckets, pricedAtMs, atMs)
          return { pricing: nextPricing, resolved: nextResolved, quote: nextQuote || null }
        },
      })
      if (fallback !== null) {
        sampleModel = fallback.model
        pricing = fallback.pricing
        resolved = fallback.resolved
        quote = fallback.quote || false
      }
    }
    if (isWrapperProviderId(sampleProvider) && !isCompaction && !metered) {
      const fp = fingerprint(isSeed, sampleModel, buckets, effectiveProvider, attempt)
      const plainTimes = plainFingerprints.get(fp)
      const plainHit = plainTimes !== undefined && plainTimes.some(t => Math.abs(atMs - t) <= USAGE_DEDUP_WINDOW_MS)
      if (plainHit || remappedAdmitted.some(entry => entry.fp === fp && Math.abs(atMs - entry.at) <= USAGE_DEDUP_WINDOW_MS)) continue
      remappedAdmitted.push({ fp, at: atMs })
      if (remappedAdmitted.length > 4096) remappedAdmitted.shift()
    }
    const key = metered ? `${isDsBot ? 'ds-bot' : isBillion ? 'billion' : 'search'}:${event.data.requestId}` : isCompaction
      ? `compaction:${Number.isFinite(Number(event.seq)) && Number(event.seq) >= 0 ? Number(event.seq) : 't' + String(event.time ?? '')}`
      : `${turn}:${step}`
    // An explicit fork boundary separates steps even when their numbers match.
    // Timestamp-only logs must reproduce the old replacement for ledger repair.
    const prev = last !== null && last.key === key && (last.attemptIndex ?? 0) === (attempt?.index ?? 0)
      && (seedLength === null || last.seed === isSeed) ? last : null
    if (install?.date === date && !isSeed && !metered) {
      // A duplicated older receipt would otherwise inflate both the prefix and
      // the replay by the same amount. Adjacent stream updates are one request.
      if (!prev && installSteps.has(key)) install.unsafe = true
      installSteps.add(key)
      if (Number.isSafeInteger(event.seq) && event.seq >= 0) {
        if (event.seq <= lastInstallSeq) install.unsafe = true
        lastInstallSeq = event.seq
      }
    }
    if (prev !== null && prev.seed === isSeed && prev.providerKey === `${effectiveProvider}:${sampleModel}`
      && prev.buckets.input === buckets.input && prev.buckets.output === buckets.output
      && prev.buckets.cacheRead === buckets.cacheRead && prev.buckets.cacheWrite === buckets.cacheWrite
      && prev.buckets.reasoning === buckets.reasoning) {
      continue
    }
    const peak = {
      enabled: ['deepseek-peak', 'utc-peak'].includes(resolved.billingMode) && pricing?.peakEnabled === true,
      effectiveAtMs: Date.parse(pricing?.peakEffectiveAt ?? ''),
      windows: pricing?.peakWindows,
      holidays: pricing?.peakHolidays,
    }
    // 官方价格币种为人民币(issue #47)时,DeepSeek 主表计出的成本为人民币,
    // 按展示汇率折算为美元入账——与 store.account() 完全同口径。
    const priced = requestFee ? requestFeeCostCny(requestFee, atMs) : resolved.priced ? costOf(buckets, resolved.entry, pricedAtMs, peak) : 0
    // 每个回放样本只带冻结金额用得到的汇率,不复制整张展示币种目录。
    const fxRates = quote?.fx ?? fxHistoryRatesOf(pricing)
    const canonical = quote ? quote.total / quote.fx[quote.currency] : usdFromCost(priced, resolved.currency, fxRates.CNY)
    // 冻结币种(CNY/EUR)用记录时的汇率折算;其余展示币种没有历史汇率,按 1 处理,
    // 由展示层乘回当前汇率——与 currencyLedger 的「美元等值」契约一致。
    const displayFactor = config._displayCurrency ? (fxRates[config._displayCurrency] ?? config.exchangeRate) / config.exchangeRate : 1
    const cost = canonical * displayFactor
    // Plan/API 双轨分类(issue #64):与 store.account() 同一分类器,回放条目
    // 的 apiCost 只含真金白银部分(plan 类金额仅记等值);传 prices 供路由判定。
    const plan = !requestFee && isPlan(effectiveProvider, sampleModel)
    const apiCost = plan ? 0 : cost
    const providerKey = `${effectiveProvider}:${sampleModel}`
    // 聚合目标按事件分段路由;被替换的旧样本从它当时所在的段扣回(与旧版
    // 单流先减后加的净效果一致,仅种子段的量落到 seedDays 而非 days)。
    if (prev !== null) {
      shift(prev, -1, prev.seed ? seedDays : days, !prev.seed && (prev.date !== date || prev.providerKey !== providerKey))
      if (receiptDays && !prev.seed) shiftReceipt(prev, -1)
      if (prev.beforeInstall) shift(prev, -1, historyCheck.install.prior, true)
    }
    const sample = { key, date, ...(receiptDays ? { receiptDate: localDayKey(atMs) } : {}), providerKey, buckets, cost, apiCost, ...frozenAmounts(cost, apiCost, quote ? { fxRates } : pricing), seed: isSeed }
    if (attempt?.failed || isBillion && event.data?.failed === true) sample.failed = true
    if (attempt?.index > 0 || isBillion && event.data?.retry === true) sample.retry = true
    if (timing && (sample.failed || sample.retry)) historyCheck.check(sessionId, timing, sample, pricedAtMs, atMs)
    if (samples) {
      if (prev) samples.delete(prev)
      samples.set(sample, { ...sample, ...(quote ? { quote } : {}), ...(requestFee ? { requestFee } : {}), ...(isNativeSearch && event.data.webSource ? { webSource: event.data.webSource } : {}), ...(isNativeSearch && event.data.webSelection ? { webSelection: event.data.webSelection } : {}), displayFactor, exchangeRate: fxRates.CNY, fxRates, pricedAtMs, atMs, logSeq: !metered && Number.isSafeInteger(event.seq) && event.seq >= 0 ? event.seq : null, provider: effectiveProvider, model: sampleModel, resolved: quote ? { ...resolved, priced: true } : resolved, peak, plan, kind: isCompaction ? 'compaction' : requestFee ? requestFee.kind : isNativeSearch ? 'search' : 'model',
        ...(isBillion ? { metering: event.data.metering } : {}),
        ...(isDsBot ? { dsBotLive: event.data.live } : {}),
        turn: Number.isSafeInteger(event.data?.turn) && event.data.turn >= 0 ? event.data.turn : null,
        step: Number.isSafeInteger(event.data?.step) && event.data.step >= 0 ? event.data.step : null })
    }
    if (sample.failed || sample.retry) recordAttempt(sample, sample, { ...sample, priced: !!quote || resolved.priced })
    if (attempt?.index) sample.attemptIndex = attempt.index
    shift(sample, 1, isSeed ? seedDays : days)
    if (!isSeed) {
      firstAtByDay[date] = Math.min(firstAtByDay[date] ?? pricedAtMs, pricedAtMs)
      if (receiptDays) shiftReceipt(sample, 1)
      // Live metering starts after step/start. Only receipts already complete
      // before the first live charge can belong to the missing prefix (#776).
      if (install?.date === date && atMs < install.cutoff) {
        if (metered || attempt?.failed || attempt?.index > 0) install.unsafe = true
        sample.beforeInstall = true
        shift(sample, 1, install.prior)
      }
    }
    if (!metered) last = sample
  }
  if (timelineRequests?.length) {
    const reports = new Map(), failures = new Set()
    const reportIsSeed = event => isInherited(event, Number(event.time))
    for (const event of records) {
      if (event === null || typeof event !== 'object') continue
      if (event.type === 'plugin:timeline/report') {
        const report = event.data?.report
        if (typeof report?.id !== 'string' || report.id.length === 0 || report.source !== 'model' || reportIsSeed(event)) continue
        const list = reports.get(report.id)
        if (list === undefined) reports.set(report.id, [event])
        else list.push(event)
      } else if (event.type === 'plugin:timeline/failure' && !reportIsSeed(event)) {
        const id = event.data?.id
        if (typeof id === 'string' && id.length > 0) failures.add(id)
      }
    }
    const seen = new Set()
    for (const event of timelineRequests) {
      const route = event.data?.request, id = event.data?.id
      if (typeof id !== 'string' || id.length === 0 || route?.purpose !== 'timeline-report'
        || typeof route.provider !== 'string' || route.provider.length === 0
        || typeof route.model !== 'string' || route.model.length === 0 || failures.has(id)) continue
      // One report id can legitimately cover two requests (format repair); a copied
      // request row keeps its id/time/route with another seq and must count once.
      const identity = JSON.stringify([id, Number(event.time), route.provider, route.model])
      if (seen.has(identity)) continue
      const paired = (reports.get(id) ?? []).some(report => Number.isFinite(Number(event.seq)) && Number.isFinite(Number(report.seq))
        ? Number(report.seq) > Number(event.seq) : Number(report.time) >= Number(event.time))
      if (!paired) continue
      seen.add(identity)
      const key = JSON.stringify([sessionId, localDayKey(Number(event.time)), route.provider + ':' + route.model])
      if (!missingCalls.has(key)) missingCalls.set(key, [])
      missingCalls.get(key).push(Number(event.time))
    }
  }
  return { sessionId, title, createdAt, days, seedDays, firstAtByDay, unknownAttempts, ...(receiptPairs ? { receiptPairs } : {}), ...(samples ? { samples: [...samples.values()] } : {}) }
}

/**
 * 扫描会话日志并回填账本中缺失的按模型统计。
 *  - 日期级:byProviderModel 为空且 calls > 0 的日期,整体写入回放聚合;
 *  - 会话级:byProviderModel 为空且 calls > 0 的会话条目,按会话 id + 日期
 *    写入该会话当日的回放拆分。
 * @param ledger - 已打开的账本。
 * @param sessionsRoot - 宿主会话根目录($DSH_HOME/sessions)。
 * @param sessionSource - 可选统一会话记录源(T3,better-session/RDB);为空时走原 JSONL 文件枚举。
 * @returns { days, sessions, scanned, titles } 实际填补的日期/会话数、扫描文件数与补齐的会话标题数。
 */
export async function backfillLegacyLedger(ledger, sessionsRoot, sessionSource = null) {
  const result = { days: 0, sessions: 0, scanned: 0, titles: 0 }
  const needDates = new Set()
  for (const [date, day] of Object.entries(ledger.days ?? {})) {
    if ((day?.calls ?? 0) > 0 && Object.keys(day?.byProviderModel ?? {}).length === 0) needDates.add(date)
  }
  // 日期级不缺的,会话级可能仍缺(补记录上线后当天更早的会话段)。
  let needSessionLevel = false
  for (const day of Object.values(ledger.days ?? {})) {
    for (const session of day?.sessions ?? []) {
      if ((session?.calls ?? 0) > 0 && Object.keys(session?.byProviderModel ?? {}).length === 0) {
        needSessionLevel = true
        const dates = collectSessionDates(ledger, session.id)
        for (const date of dates) needDates.add(date)
      }
    }
  }
  const bySession = new Map()
  const titles = new Map()
  const firstTimes = new Map()
  const replayDates = new Set(needDates)
  // 缺少计费时间的会话仍须按日回放。其他会话只缺标题时，不保留消息和用量。
  const onlySessionIds = needDates.size === 0 ? new Set() : null
  const needTimes = new Set()
  for (const [date, day] of Object.entries(ledger.days ?? {})) {
    for (const session of day?.sessions ?? []) {
      if (typeof session?.id !== 'string') continue
      if (!(Number(session.at) > 0)) {
        replayDates.add(date)
        needTimes.add(session.id)
        onlySessionIds?.add(session.id)
      }
      if (typeof session.title !== 'string' || session.title.length === 0) onlySessionIds?.add(session.id)
    }
  }
  if (onlySessionIds?.size === 0) return result
  const titleOnlyIds = onlySessionIds && new Set([...onlySessionIds].filter(id => !needTimes.has(id)))
  let scannedCount = 0
  for await (const records of sessionBillingRecords(ledger, sessionsRoot, onlySessionIds, sessionSource, titleOnlyIds)) {
    // 会话日志多时逐份解压会长时间占住事件循环:每 8 份让出一次,不卡宿主 UI;
    // 单文件内部亦为流式读取(v1.7.7,issue #88:解压期间周期性让出,大日志不再卡死宿主)。
    if ((scannedCount += 1) % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    result.scanned += 1
    let replayed
    try {
      if (records === null) continue
      replayed = replaySessionRecords(records, ledger.config, replayDates)
    } catch {
      continue // 单文件损坏(含解压预算超限)不阻断整体回填。
    }
    if (replayed.sessionId.length === 0) continue
    if (replayed.title.length > 0 && !titles.has(replayed.sessionId)) titles.set(replayed.sessionId, replayed.title)
    const dayTimes = firstTimes.get(replayed.sessionId) ?? {}
    for (const [date, at] of Object.entries(replayed.firstAtByDay)) dayTimes[date] = Math.min(dayTimes[date] ?? at, at)
    // A title-only surviving log can supply its creation time for that same day.
    if (replayed.createdAt > 0) dayTimes[localDayKey(replayed.createdAt)] ??= replayed.createdAt
    firstTimes.set(replayed.sessionId, dayTimes)
    if (needDates.size === 0) continue
    const existing = bySession.get(replayed.sessionId)
    if (existing === undefined) bySession.set(replayed.sessionId, replayed.days)
    else mergeDayMaps(existing, replayed.days)
  }
  for (const [date, day] of Object.entries(ledger.days ?? {})) {
    const dayIsEmpty = (day?.calls ?? 0) > 0 && Object.keys(day?.byProviderModel ?? {}).length === 0
    // 日期级聚合:跨全部会话汇总当日拆分(仅在日期级为空时写入)。
    if (dayIsEmpty) {
      const aggregate = {}
      for (const days of bySession.values()) {
        const pm = days[date]
        if (pm === undefined) continue
        mergeBucketsInto(aggregate, pm)
      }
      const replayed = sumDayMap(aggregate)
      // 回放完整覆盖当日全部调用与 token 时,按回放结果重算当日总额(issue #18):
      // 旧版本曾把订阅制模型模糊匹配到同家族付费价实时误计费,回放按事件时刻
      // 正确计价,重算可修正历史虚高;仅部分覆盖时保留原始记录,差额入 legacy 行。
      // reasoning 必须一并相等:旧样本缺失 reasoningTokens 时其余四桶仍可能恰好
      // 相等,漏判会以不含 reasoning 成本的回放值覆盖账本且无痕。
      if (replayed.calls === (day.calls ?? 0)
        && replayed.input === (day.input ?? 0) && replayed.output === (day.output ?? 0)
        && replayed.cacheRead === (day.cacheRead ?? 0) && replayed.cacheWrite === (day.cacheWrite ?? 0)
        && replayed.reasoning === (day.reasoning ?? 0)) {
        day.cost = replayed.cost
        if (!day.attempts) addAttempts(day, replayed)
        result.recosted = (result.recosted ?? 0) + 1
      }
      // 会话日志已被清理等无法回放的调用:用账本合计与回放结果的差额
      // 归入 deepseek:legacy 行(客户端有专门文案),保证按模型合计与总量对齐。
      if (replayed.calls < (day.calls ?? 0)) {
        aggregate['deepseek:legacy'] = {
          input: Math.max(0, (day.input ?? 0) - replayed.input),
          output: Math.max(0, (day.output ?? 0) - replayed.output),
          cacheRead: Math.max(0, (day.cacheRead ?? 0) - replayed.cacheRead),
          cacheWrite: Math.max(0, (day.cacheWrite ?? 0) - replayed.cacheWrite),
          reasoning: Math.max(0, (day.reasoning ?? 0) - replayed.reasoning),
          calls: (day.calls ?? 0) - replayed.calls,
          cost: Math.max(0, (day.cost ?? 0) - replayed.cost),
        }
      }
      if (Object.keys(aggregate).length > 0) {
        day.byProviderModel = aggregate
        result.days += 1
      }
    }
    // 会话级:按会话 id + 日期定向填补空条目;完整覆盖时同步重算会话金额。
    for (const session of day?.sessions ?? []) {
      if ((session?.calls ?? 0) <= 0) continue
      const pm = bySession.get(session.id)?.[date]
      if (pm === undefined || Object.keys(pm).length === 0) continue
      if (Object.keys(session.byProviderModel ?? {}).length === 0) {
        session.byProviderModel = cloneDayMap(pm)
        result.sessions += 1
      }
      const sTotals = sumDayMap(pm)
      if (sTotals.calls === (session.calls ?? 0)
        && dayIsEmpty
        && sTotals.input === (session.input ?? 0) && sTotals.output === (session.output ?? 0)
        && sTotals.cacheRead === (session.cacheRead ?? 0) && sTotals.cacheWrite === (session.cacheWrite ?? 0)
        && sTotals.reasoning === (session.reasoning ?? 0)) {
        session.cost = sTotals.cost
        if (!session.attempts) addAttempts(session, sTotals)
      }
    }
  }
  // 会话标题/时间戳补齐:只填缺失字段,不覆盖已有(幂等;实时新建的会话下次启动补齐)。
  if (titles.size > 0 || firstTimes.size > 0) {
    for (const [date, day] of Object.entries(ledger.days ?? {})) {
      for (const session of day?.sessions ?? []) {
        if (session === null || typeof session !== 'object') continue
        if ((typeof session.title !== 'string' || session.title.length === 0) && titles.size > 0) {
          const found = titles.get(session.id)
          if (found !== undefined) {
            session.title = found
            result.titles += 1
          }
        }
        if (!(Number(session.at) > 0)) {
          const foundAt = firstTimes.get(session.id)?.[date]
          if (foundAt !== undefined) {
            session.at = foundAt
            result.times = (result.times ?? 0) + 1
          }
        }
      }
    }
  }
  // 双轨口径一致性(B-4):上面的金额重算只改写了容器 cost,apiCost 仍是旧值;
  // 向下修正后会出现 apiCost > cost 的倒挂(净化过的旧条目默认 apiCost = cost,
  // 一次性迁移标记不会自愈)。按最新桶级分类重建全部容器的 apiCost——
  // store.splitLedgerApiCost 幂等且只读分类配置,store.js 不反向依赖本模块,无环。
  const apiTouched = splitLedgerApiCost(ledger)
  if (result.days > 0 || result.sessions > 0 || result.titles > 0 || result.times > 0 || apiTouched > 0) ledger.scheduleWrite()
  return result
}

/** 找到某会话在账本中出现过的全部日期(会话可跨天,每日一行)。 */
function collectSessionDates(ledger, sessionId) {
  const dates = new Set()
  for (const [date, day] of Object.entries(ledger.days ?? {})) {
    if ((day?.sessions ?? []).some(s => s?.id === sessionId)) dates.add(date)
  }
  return dates
}

/** 深合并回放结果(同会话出现在多个文件时)。 */
function mergeDayMaps(target, source) {
  for (const [date, pm] of Object.entries(source)) {
    const current = target[date]
    if (current === undefined) target[date] = cloneDayMap(pm)
    else mergeBucketsInto(current, pm)
  }
}

function mergeBucketsInto(target, source) {
  for (const [key, b] of Object.entries(source)) {
    const current = target[key] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 }
    target[key] = {
      ...addFrozen({ ...frozenFields(current) }, b),
      input: current.input + (b.input ?? 0),
      output: current.output + (b.output ?? 0),
      cacheRead: current.cacheRead + (b.cacheRead ?? 0),
      cacheWrite: current.cacheWrite + (b.cacheWrite ?? 0),
      reasoning: current.reasoning + (b.reasoning ?? 0),
      calls: current.calls + (b.calls ?? 0),
      cost: current.cost + (b.cost ?? 0),
      apiCost: (current.apiCost ?? 0) + (b.apiCost ?? b.cost ?? 0),
    }
    addAttempts(target[key], current)
    addAttempts(target[key], b)
  }
}

function cloneDayMap(pm) {
  const out = {}
  for (const [key, b] of Object.entries(pm)) {
    out[key] = {
      ...frozenFields(b),
      input: b.input ?? 0,
      output: b.output ?? 0,
      cacheRead: b.cacheRead ?? 0,
      cacheWrite: b.cacheWrite ?? 0,
      reasoning: b.reasoning ?? 0,
      calls: b.calls ?? 0,
      cost: b.cost ?? 0,
      apiCost: b.apiCost ?? b.cost ?? 0,
    }
    addAttempts(out[key], b)
  }
  return out
}

/** 汇总一组 provider:model 桶的合计(input/output/…/calls/cost/apiCost)。 */
function sumDayMap(pm) {
  return Object.values(pm).reduce((acc, b) => {
    acc.input += b.input ?? 0
    acc.output += b.output ?? 0
    acc.cacheRead += b.cacheRead ?? 0
    acc.cacheWrite += b.cacheWrite ?? 0
    acc.reasoning += b.reasoning ?? 0
    acc.calls += b.calls ?? 0
    addFrozen(acc, b)
    addAttempts(acc, b)
    acc.cost += b.cost ?? 0
    acc.apiCost += b.apiCost ?? b.cost ?? 0
    return acc
  }, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 })
}

/** 把合计桶累加到日期/会话条目的顶层字段上。 */
function addTotalsTo(target, totals) {
  target.input += totals.input
  target.output += totals.output
  target.cacheRead += totals.cacheRead
  target.cacheWrite += totals.cacheWrite
  target.reasoning += totals.reasoning
  target.calls += totals.calls
  addFrozen(target, totals)
  addAttempts(target, totals)
  target.cost += totals.cost
  target.apiCost = (target.apiCost ?? 0) + (totals.apiCost ?? 0)
}

/** 由回放结果构造账本会话条目(title/at 缺席时不写键,与 Typert schema 一致)。 */
function sessionEntryOf(sessionId, title, at, totals, pm) {
  const entry = {
    id: sessionId,
    ...frozenFields(totals),
    input: totals.input,
    output: totals.output,
    cacheRead: totals.cacheRead,
    cacheWrite: totals.cacheWrite,
    reasoning: totals.reasoning,
    calls: totals.calls,
    cost: totals.cost,
    apiCost: totals.apiCost ?? totals.cost,
    byProviderModel: cloneDayMap(pm),
  }
  addAttempts(entry, totals)
  if (typeof title === 'string' && title.length > 0) entry.title = title
  if (Number.isFinite(at) && at > 0) entry.at = at
  return entry
}

const usageFields = ['calls', 'input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']
const amountFields = ['cost', 'apiCost', ...FX_FIELDS]
const recordedFields = [...usageFields, ...amountFields]

function equalRecorded(a, b, fields) {
  return fields.every(field => {
    const left = a?.[field] ?? 0, right = b?.[field] ?? 0
    return left === right || (amountFields.includes(field) && Math.abs(left - right) <= 1e-10 * Math.max(1, left, right))
  })
}

function equalModels(a, b, fields) {
  return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].every(key => equalRecorded(a?.[key], b?.[key], fields))
}

function coversRecorded(total, part) {
  return total && recordedFields.every(field => (total[field] ?? 0) >= (part[field] ?? 0) || equalRecorded(total, part, [field]))
}

function subtractRecorded(total, part) {
  addAttempts(total, part, -1)
  for (const field of recordedFields) {
    if (field in total || field in part) total[field] = Math.max(0, (total[field] ?? 0) - (part[field] ?? 0))
  }
}

function validateDayModel(date, model) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
    || new Date(date).toISOString().slice(0, 10) !== date) throw Error('请指定有效的 --date YYYY-MM-DD')
  if (typeof model !== 'string' || !/^.+:.+$/.test(model)) throw Error('请指定 --model provider:model')
}

/**
 * Explicit JSONL repair. Only the operator can distinguish legitimate
 * sessionless calls from a stale daily remainder. Replay verifies the retained
 * session usage; prices and FX come from the recorded rows, never today's rates.
 */
export async function repairDailyModelRemainder(path, sessionsRoot, { date, model, apply = false }) {
  validateDayModel(date, model)
  const before = readLedger(path)
  const day = before?.days?.[date], bucket = day?.byProviderModel?.[model]
  if (!bucket || !Array.isArray(day.sessions)) throw Error('指定日期或模型没有账本记录')
  const ledger = new Ledger(sanitizeConfig(before.config), structuredClone(before.days), path, before.migrations, before)
  const logged = new Map(), dates = new Set([date])
  const logs = listSessionLogFiles(sessionsRoot, null, false, true)
  for (const file of logs) {
    const records = await readSessionRecordsAsync(file, { strict: true })
    const replay = replaySessionRecords(records, ledger.config, dates)
    if (!replay.sessionId) throw Error('会话日志缺少会话 ID')
    const usage = replay.days[date]?.[model]
    if (!usage?.calls) continue
    if (logged.has(replay.sessionId)) throw Error('多个日志包含同一会话的用量')
    logged.set(replay.sessionId, usage)
  }
  const sessionBuckets = []
  for (const row of day.sessions) {
    const saved = row.byProviderModel?.[model]
    if (!saved?.calls) continue
    if (!logged.has(row.id) || !equalRecorded(saved, logged.get(row.id), usageFields)) throw Error('会话用量与日志不一致，账本未修改')
    logged.delete(row.id)
    sessionBuckets.push(saved)
  }
  if (logged.size || !sessionBuckets.length) throw Error('日志与账本未能核实该模型的会话明细')
  const retained = {}, removed = {}
  for (const field of recordedFields) {
    if (FX_FIELDS.includes(field) && !(field in bucket) && !sessionBuckets.some(row => field in row)) continue
    const value = row => field === 'apiCost' ? row.apiCost ?? row.cost : row[field] ?? (usageFields.includes(field) ? 0 : NaN)
    const checked = row => {
      const n = value(row)
      if (!Number.isFinite(n) || n < 0) throw Error('账本字段不完整：' + field)
      return n
    }
    retained[field] = sessionBuckets.reduce((sum, row) => sum + checked(row), 0)
    if (retained[field] > checked(bucket) && !equalRecorded(retained, bucket, [field])) throw Error('会话合计超过日账模型用量')
    removed[field] = Math.max(0, checked(bucket) - retained[field])
    const remaining = checked(day) - removed[field]
    const assigned = day.sessions.reduce((sum, row) => sum + checked(row), 0)
    if (remaining < assigned && !equalRecorded({ [field]: remaining }, { [field]: assigned }, [field])) throw Error('日合计不足以扣除该模型差额')
  }
  const result = { date, model, beforeCalls: bucket.calls, afterCalls: retained.calls, removed, applied: false }
  if (!apply || !removed.calls) return result
  return withLedgerLock(path, () => {
    const current = readLedger(path)
    if (!isDeepStrictEqual(current?.days?.[date], day) || !isDeepStrictEqual(current.historyReset, before.historyReset)) {
      throw Error('核对日志期间账本已变化，请重新运行')
    }
    const backup = path + '.before-issue-620-' + randomUUID() + '.json'
    copyFileSync(path, backup, constants.COPYFILE_EXCL)
    Object.assign(current.days[date].byProviderModel[model], retained)
    subtractRecorded(current.days[date], removed)
    if (current.balanceRef?.date === date) current.balanceRef = null
    writeDurableJson(path, current)
    return { ...result, applied: true, backup }
  })
}

// Before retry starts were tracked, an import assigned resends to the step's
// original day. A missing row on the new day alone doesn't prove a missing call.
// Keep these checks out of read-only replay and the live stream.
function retryHistoryCheck(days, config, model = '', afterMs = 0) {
  const steps = new Map(), blocked = new Set()
  return {
    blocked, afterMs,
    observe(event, at) {
      const { type, data } = event
      if (type !== 'step/start' && type !== 'llm/retry-started' && type !== 'llm/retry'
        && type !== 'assistant/attempt' && type !== 'assistant/message' && type !== 'assistant/chunk') return
      const key = `${data?.turn ?? 0}:${data?.step ?? 0}`
      const clock = steps.get(key) ?? {}
      if (!(at > 0) || at < clock.last) clock.invalid = true
      clock.last = at
      if (type === 'step/start') clock.stepAt = at
      if (type === 'step/start' || type === 'llm/retry-started') clock.start = at
      // The current receipt still belongs to the request just closed.
      steps.set(key, type === 'assistant/attempt' || type === 'llm/retry' ? { ...clock, start: null } : clock)
      return clock
    },
    check(id, clock, sample, pricedAt, at) {
      const { date, providerKey, buckets } = sample
      if (model && model !== providerKey) return
      if (clock.invalid) { blocked.add(date); return }
      if (!sample.retry) return
      const oldDate = localDayKey(clock.stepAt || at)
      if (oldDate !== date && days[oldDate]?.sessions?.some(row => {
        if (row.id !== id || !row.calls) return false
        const saved = row.byProviderModel?.[providerKey] ?? row
        const one = { ...buckets, calls: 1 }
        return saved.calls === 1 ? equalRecorded(saved, one, usageFields)
          : usageFields.every(field => (saved[field] ?? 0) >= one[field])
      })) blocked.add(date)
      // An extension can resend without a start event. Never infer the tariff
      // from the first attempt across a peak, catalog or FX boundary. Unlike
      // an aggregate residual, this receipt has its own long-context length.
      if (!clock.start && pricedAt !== at) {
        const rate = time => {
          const { resolved, tier, rates } = historicalRateAt(config, id, providerKey, time)
          return [resolved.priced, resolved.currency, tier, rates]
        }
        if (date !== localDayKey(at) || !isDeepStrictEqual(rate(pricedAt), rate(at))) blocked.add(date)
      }
    },
  }
}

/** Restore only the logged suffix after a verified session/model prefix. */
export async function restoreDailyModelUsage(path, sessionsRoot, { date, model, apply = false }) {
  validateDayModel(date, model)
  const before = readLedger(path)
  if (!before) throw Error('找不到指定账本')
  const day = before.days?.[date]
  const ledger = new Ledger(sanitizeConfig(before.config), day ? { [date]: structuredClone(day) } : {}, path, before.migrations, before)
  const sessionRows = new Map()
  const assigned = {}
  for (const row of day?.sessions ?? []) {
    if (sessionRows.has(row.id)) throw Error('账本含重复会话条目')
    sessionRows.set(row.id, row)
    if (!equalRecorded(row, sumDayMap(row.byProviderModel ?? {}), usageFields)) throw Error('会话缺少完整模型明细，请先核对账本')
    if (row.byProviderModel?.[model]) mergeBucketsInto(assigned, { [model]: row.byProviderModel[model] })
  }
  if (day && (!equalRecorded(day, sumDayMap(day.byProviderModel ?? {}), usageFields)
    || !equalRecorded(day.byProviderModel?.[model], assigned[model], usageFields))) {
    throw Error('日账存在未归属用量，无法排除与日志重复')
  }

  const seen = new Set(), sessions = [], additions = []
  const dates = new Set([date])
  for (const file of listSessionLogFiles(sessionsRoot, null, false, true)) {
    const records = await readSessionRecordsAsync(file, { strict: true })
    const id = records.find(row => row.type === 'session')?.id
    if (typeof id !== 'string' || !id || seen.has(id)) throw Error('日志的会话 ID 缺失或重复')
    seen.add(id)
    for (const extra of await billionRecordsFor(path, id)) records.push(extra)
    for (const extra of await nativeSearchRecordsFor(path, id)) records.push(extra)
    const check = retryHistoryCheck(before.days, ledger.config, model)
    const replay = replaySessionRecords(records, ledger.config, dates, true, null, null, check)
    const calls = replay.samples.filter(call => !call.seed && call.providerKey === model && call.pricedAtMs > (before.historyReset?.at ?? 0))
    if (!calls.length) continue
    const saved = sessionRows.get(id)?.byProviderModel?.[model]
    const count = saved?.calls ?? 0
    const prefix = {}
    if (!Number.isSafeInteger(count) || count < 0 || count > calls.length) throw Error('会话调用次数与日志不符：' + id)
    for (const call of calls.slice(0, count)) mergeBucketsInto(prefix, { [model]: { ...call.buckets, calls: 1 } })
    if (!equalRecorded(saved, prefix[model], usageFields)) throw Error('已入账用量与日志前缀不符：' + id)
    if (count === calls.length) continue
    if (check.blocked.has(date)) throw Error('重试时间或历史归属无法核实，账本未修改：' + id)
    const delta = {}
    for (const call of calls.slice(count)) {
      // External journals have their own durable receipts and recovery.
      if (/^(?:search|billion|ds-bot):/.test(call.key)) throw Error('待补用量含独立计费日志，请先同步该日志：' + id)
      const values = { ...call.buckets, calls: 1, cost: call.cost, apiCost: call.apiCost, ...frozenFields(call) }
      if (call.failed || call.retry) recordAttempt(values, call, { ...values, priced: call.resolved.priced })
      const planId = call.plan ? (planProviderIdOf(call.provider, ledger.config.planBilling, call.model)
        ?? (isRoutedThirdPartyCall(call.provider, call.model, ledger.config.prices) ? 'go' : null)) : null
      additions.push({ date, sessionId: id, atMs: call.pricedAtMs, providerKey: model, values, planId })
      mergeBucketsInto(delta, { [model]: values })
    }
    sessions.push({ id, beforeCalls: count, afterCalls: calls.length, added: delta[model] })
  }
  const result = { date, model, scanned: seen.size, addedCalls: additions.length, sessions, applied: false }
  if (!apply || !additions.length) return result
  return withLedgerLock(path, () => {
    const current = readLedger(path)
    if (!isDeepStrictEqual(current, before)) throw Error('扫描期间账本已变化，请重新预览')
    const backup = path + '.before-restore-day-' + randomUUID() + '.json'
    copyFileSync(path, backup, constants.COPYFILE_EXCL)
    if (day) current.days[date] = ledger.days[date]
    for (const entry of additions) applyAccount(current, entry)
    if (current.balanceRef?.date === date) current.balanceRef = null
    writeDurableJson(path, current)
    return { ...result, applied: true, backup }
  })
}

/** Explicit local repair. Preview neither schedules writes nor changes the
 * ledger. Session ids stay internal, and the backup is an exact disk copy. */
export async function repairRetryHistory(ledger, sessionsRoot, sessionSource = null, { apply = false, date, sessionIds } = {}) {
  if (typeof apply !== 'boolean') throw Error('补记选项必须是布尔值')
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw Error('请指定有效的 --date YYYY-MM-DD')
  if (sessionIds != null && !(sessionIds instanceof Set || Array.isArray(sessionIds))) throw Error('会话范围无效')
  const selected = sessionIds == null ? null : new Set(sessionIds)
  const path = ledger.path
  const before = path ? readLedger(path) : null
  if (apply && (!before || ledger.pendingWrite || ledger.backgroundWrite)) throw Error('补记需要已保存的账本，请等待写入完成')
  const state = before ?? ledger.snapshot()
  const result = { scanned: 0, classified: 0, recovered: 0, unknown: 0, skipped: 0, applied: false,
    ...Object.fromEntries(recordedFields.filter(k => k !== 'calls').map(k => [k, 0])) }
  const targets = new Map(), changes = [], verified = new Map()
  for (const [dayKey, day] of Object.entries(state.days)) {
    if (date && dayKey !== date) continue
    for (const row of day.sessions ?? []) {
      if (!row.id || selected && !selected.has(row.id)) continue
      if (!targets.has(row.id)) targets.set(row.id, new Set())
      targets.get(row.id).add(dayKey)
    }
  }
  if (!targets.size) return result
  const ids = new Set(targets.keys()), sources = new Map()
  const entries = sessionSource ? await sessionSource.listSessions(ids) : listSessionLogFiles(sessionsRoot, ids, false, true)
  for (const entry of entries) {
    const id = sessionSource ? entry?.id : basename(dirname(entry))
    if (ids.has(id)) sources.set(id, sources.has(id) ? null : entry)
  }
  // Loading a live Ledger can append today's catalog. Use only the versions
  // and activation times saved on disk to reconstruct previous charges.
  const config = sanitizeConfig(state.config)
  const history = normalizePricingHistory(state.pricingHistory, config, undefined, true)
  const pricingOk = trustedTimeline(state.pricingHistory, history)
  bindPricingHistory(config, history)
  const revisions = new Map(), changed = new Set()
  const revision = file => { const stat = statSync(file); return [stat.size, stat.mtimeMs, stat.ino] }
  const fingerprint = records => {
    const hash = createHash('sha256')
    for (const row of records) hash.update(JSON.stringify(row)).update('\n')
    return hash.digest('hex')
  }
  const load = async (id, source) => {
    const records = []
    const stream = sessionSource ? await sessionSource.readRecords(id) : iterateSessionRecords(source, { strict: true })
    for await (const event of stream) {
      if (event?.type === 'session/title') continue
      const record = billingSessionRecord(event)
      if (record) records.push(record)
    }
    return records
  }
  const hasJournal = id => billionSourcePaths(path, id).length || listNativeSearchHistory(path, new Set(), new Set([id])).length
  for (const [id, dates] of targets) {
    checkBackfillActive(ledger, sessionSource)
    result.scanned++
    const source = sources.get(id)
    if (!source) { result.skipped += dates.size; continue }
    let records
    try {
      if (!sessionSource) revisions.set(id, revision(source))
      records = await load(id, source)
    } catch {
      checkBackfillActive(ledger, sessionSource)
      result.skipped += dates.size
      continue
    }
    const check = retryHistoryCheck(state.days, config)
    const replay = replaySessionRecords(records, config, null, true, null, null, check)
    const unknown = new Set()
    for (const attempt of replay.unknownAttempts) {
      const key = localDayKey(attempt.pricedAtMs)
      if (attempt.seed || !dates.has(key) || attempt.pricedAtMs <= (state.historyReset?.at ?? 0)) continue
      unknown.add(key)
      result.unknown++
    }
    if (!unknown.size && !replay.samples.some(s => !s.seed && dates.has(s.date) && (s.failed || s.retry))) continue
    const safe = pricingOk && safeRetryLog(records, id) && !hasJournal(id)
    for (const dayKey of dates) {
      const day = state.days[dayKey], row = day.sessions.find(r => r.id === id)
      const calls = replay.samples.filter(s => !s.seed && s.date === dayKey)
      if (!calls.some(c => c.failed || c.retry) && !unknown.has(dayKey)) continue
      if (!verified.has(dayKey)) verified.set(dayKey, verifiedDay(day))
      const actions = safe && !unknown.has(dayKey) && !check.blocked.has(dayKey) && verified.get(dayKey)
        ? planRetryDay(day, row, calls, state.historyReset?.at ?? 0) : null
      if (!actions) { result.skipped++; continue }
      if (actions.length && !changed.has(id)) {
        changed.add(id)
        if (sessionSource && apply) revisions.set(id, fingerprint(records))
      }
      for (const action of actions) {
        changes.push({ dayKey, id, ...action })
        result.classified += action.classified
        if (action.classified) addAttempts(result.alreadyCounted ??= {}, action.existing)
        for (const entry of action.recovered) {
          result.recovered++
          addAttempts(result, entry.values)
          for (const k of recordedFields) if (k !== 'calls') result[k] += entry.values[k]
        }
      }
    }
  }
  if (!apply || !changes.length) return result
  if (sessionSource) for (const id of changed) {
    if (fingerprint(await load(id, sources.get(id))) !== revisions.get(id)) throw Error('会话记录已变化，请重新预览')
  }
  return withLedgerLock(path, () => {
    checkBackfillActive(ledger, sessionSource)
    const current = readLedger(path)
    if (ledger.pendingWrite || ledger.backgroundWrite || !isDeepStrictEqual(current, before)
      || !isDeepStrictEqual(ledger.historyReset ?? null, before.historyReset ?? null)
      || !trustedTimeline(current.pricingHistory, history)
      || [...changed].some(id => hasJournal(id) || !sessionSource && !isDeepStrictEqual(revision(sources.get(id)), revisions.get(id)))) {
      throw Error('扫描期间账本或会话已变化，请重新预览')
    }
    for (const { dayKey, id, key, classified, existing, recovered } of changes) {
      const day = current.days[dayKey], row = day.sessions.find(r => r.id === id)
      if (classified) for (const target of [day, row, day.byProviderModel[key], row.byProviderModel[key]]) addAttempts(target, existing)
      for (const entry of recovered) applyAccount(current, entry)
      if (recovered.length && current.balanceRef?.date === dayKey) current.balanceRef = null
    }
    for (const key of new Set(changes.map(item => item.dayKey))) {
      if (!verifiedDay(current.days[key])) throw Error('补记后账本汇总未通过校验，未写入')
    }
    const backup = path + '.before-retry-history-' + randomUUID() + '.json'
    copyFileSync(path, backup, constants.COPYFILE_EXCL)
    writeDurableJson(path, current)
    ledger.adoptSnapshot(current)
    ledger.writeBase = ledger.snapshot()
    ledger.diskRevision = null
    return { ...result, backup, applied: true }
  })
}

function importedDayCandidates(days) {
  const ids = new Set()
  for (const [date, day] of Object.entries(days)) for (const row of day.sessions ?? []) {
    if (row.id && row.calls > 0 && row.at > 0 && localDayKey(row.at) !== date) ids.add(row.id)
  }
  return ids
}

// A live row can already cover requests subsequently imported again on the receipt day.
// Require a matching full allocation for every saved row and coverage of every logged
// start/receipt pair before subtracting an overlap. Equal token counts alone are ambiguous.
function hasVerifiedImportOverlap(rows, expected, info) {
  const startDates = new Set(), receiptDates = new Set()
  for (const [date, row] of rows) {
    const matches = pm => pm && equalRecorded(row, sumDayMap(pm), recordedFields) && equalModels(row.byProviderModel, pm, recordedFields)
    if (matches(expected[date])) startDates.add(date)
    else if (row.at === info.createdAt && matches(info.receiptDays?.[date])) receiptDates.add(date)
    else return false
  }
  let overlap = false
  for (const key of info.receiptPairs.keys()) {
    const [start, receipt] = key.split('/')
    if (!startDates.has(start) && !receiptDates.has(receipt)) return false
    if (start !== receipt && startDates.has(start) && receiptDates.has(receipt)) overlap = true
  }
  return overlap
}

// Reconcile against the latest ledger inside the write lock. Other sessions,
// anonymous usage and prices frozen in an earlier ledger must survive the repair.
function reconcileImportedDays(state, ids, bySession) {
  const rowsById = new Map()
  for (const [date, day] of Object.entries(state.days)) for (const row of day.sessions ?? []) {
    if (!ids.has(row.id)) continue
    let rows = rowsById.get(row.id)
    if (!rows) rowsById.set(row.id, rows = new Map())
    rows.set(date, rows.has(date) ? null : row) // Ambiguous same-day rows cannot be reassigned.
  }
  const result = { times: 0, moved: 0, skipped: new Set() }
  for (const [id, rows] of rowsById) {
    const info = bySession.get(id)
    if (!info || [...rows.values()].includes(null)) { result.skipped.add(id); continue }
    const offDate = [...rows].filter(([date, row]) => row.at > 0 && localDayKey(row.at) !== date)
    if (!offDate.length) continue
    if (!offDate.some(([, row]) => row.at === info.createdAt)) { result.skipped.add(id); continue }
    const expected = Object.fromEntries(Object.entries(info.days).filter(([, pm]) => hasActivity(sumDayMap(pm))))
    const dates = new Set([...rows.keys(), ...Object.keys(expected)])
    const different = []
    for (const date of dates) {
      const row = rows.get(date), pm = expected[date]
      if (!row || !pm || !equalRecorded(row, sumDayMap(pm), usageFields) || !equalModels(row.byProviderModel, pm, usageFields)) {
        different.push(date)
      } else if (row.at === info.createdAt && row.at !== info.firstAtByDay[date]) {
        row.at = info.firstAtByDay[date]
        result.times++
      }
    }
    if (!different.length) continue

    const saved = {}, wanted = {}
    let complete = true
    for (const date of different) {
      const row = rows.get(date), day = state.days[date]
      if (row) {
        const pm = row.byProviderModel ?? {}
        if (row.at !== info.createdAt || !equalRecorded(row, sumDayMap(pm), recordedFields)
          || !coversRecorded(day, row) || !Object.entries(pm).every(([key, bucket]) => coversRecorded(day.byProviderModel?.[key], bucket))) {
          complete = false
          break
        }
        mergeBucketsInto(saved, pm)
      }
      if (expected[date]) mergeBucketsInto(wanted, expected[date])
    }
    if (!complete || (!equalModels(saved, wanted, recordedFields) && !hasVerifiedImportOverlap(rows, expected, info))) {
      result.skipped.add(id)
      continue
    }

    for (const date of different) {
      const row = rows.get(date), pm = expected[date]
      const day = state.days[date] ??= zeroDay(date)
      if (row) {
        day.sessions.splice(day.sessions.indexOf(row), 1)
        subtractRecorded(day, row)
        for (const [key, bucket] of Object.entries(row.byProviderModel)) {
          subtractRecorded(day.byProviderModel[key], bucket)
          if (!day.byProviderModel[key].attempts && recordedFields.every(field => !day.byProviderModel[key][field])) delete day.byProviderModel[key]
        }
      }
      if (pm) {
        const totals = sumDayMap(pm)
        day.sessions.push(sessionEntryOf(id, row?.title || info.title, info.firstAtByDay[date], totals, pm))
        addTotalsTo(day, totals)
        mergeBucketsInto(day.byProviderModel, pm)
      }
      if (state.balanceRef?.date === date) state.balanceRef = null
    }
    result.moved++
  }
  return result
}

// Replace a fork's daily contribution only when every stored amount matches
// the old timestamp-based replay and the day contains the same model totals.
function correctImportedForks(state, bySession) {
  let corrected = 0
  for (const [id, info] of bySession) for (const [date, previous] of Object.entries(info.previousForkDays ?? {})) {
    const day = state.days[date]
    const rows = day?.sessions?.filter(row => row.id === id)
    if (rows?.length !== 1) continue
    const row = rows[0], own = info.days[date] ?? {}
    const totals = sumDayMap(own)
    if (totals.calls >= row.calls || !equalRecorded(row, sumDayMap(previous), recordedFields)
      || !equalModels(row.byProviderModel, previous, recordedFields) || !coversRecorded(day, row)
      || !Object.entries(row.byProviderModel ?? {}).every(([key, bucket]) => coversRecorded(day.byProviderModel?.[key], bucket))) continue

    subtractRecorded(day, row)
    for (const [key, bucket] of Object.entries(row.byProviderModel)) {
      subtractRecorded(day.byProviderModel[key], bucket)
      if (!day.byProviderModel[key].attempts && recordedFields.every(field => !day.byProviderModel[key][field])) delete day.byProviderModel[key]
    }
    if (hasActivity(totals)) {
      delete row.attempts
      Object.assign(row, sessionEntryOf(id, row.title || info.title, info.firstAtByDay[date], totals, own))
      addTotalsTo(day, totals)
      mergeBucketsInto(day.byProviderModel, own)
    } else {
      day.sessions.splice(day.sessions.indexOf(row), 1)
    }
    if (state.balanceRef?.date === date) state.balanceRef = null
    corrected++
  }
  return corrected
}

// Validate against the latest saved rows, including all model amounts and
// frozen currencies. Never replace live amounts with a replay of the full day.
function restoreInstallDay(state, bySession, skipped) {
  if (state.historyReset) return 0
  let restored = 0, rows
  for (const [id, info] of bySession) {
    const install = info.install
    if (!install || skipped.has(id)) continue
    const { date, firstCharge, prior } = install
    const day = state.days[date]
    if (!day || (!rows && !verifiedDay(day))) return 0
    rows ??= new Map(day.sessions.map(row => [row.id, row]))
    const row = rows.get(id), full = info.days[date], prefix = prior[date]
    if (!row || row.at !== firstCharge || row.attempts || !full || sumDayMap(full).attempts) continue
    const combined = cloneDayMap(row.byProviderModel)
    mergeBucketsInto(combined, prefix)
    if (!equalModels(combined, full, recordedFields)) continue
    const delta = sumDayMap(prefix)
    if (!delta.calls) continue
    for (const target of [day, row]) {
      addTotalsTo(target, delta)
      mergeBucketsInto(target.byProviderModel, prefix)
    }
    row.at = info.firstAtByDay[date]
    if (state.balanceRef?.date === date) state.balanceRef = null
    restored++
  }
  return restored
}

function repairSavedImport(ledger, candidates, bySession, resetId) {
  const reconcile = state => {
    const forks = correctImportedForks(state, bySession)
    const result = reconcileImportedDays(state, candidates, bySession)
    const restored = restoreInstallDay(state, bySession, result.skipped)
    return { ...result, forks, restored }
  }
  if (!ledger.path) return reconcile(ledger)
  ledger.flush(5000)
  if (ledger.pendingWrite || ledger.backgroundWrite) throw Error('Ledger is still being saved; retry history import')
  return withLedgerLock(ledger.path, () => {
    const before = ledger.readDiskSnapshot() ?? ledger.snapshot()
    if (before.historyReset?.id !== resetId) throw Error('History was reset during import')
    const state = cloneLedgerSnapshot(before)
    const result = reconcile(state)
    if (result.moved || result.times || result.forks || result.restored) {
      if (result.moved || result.forks || result.restored) {
        const reason = result.restored ? 'install-day' : result.forks ? 'dsh-023-fork' : 'issue-570'
        result.backup = `${ledger.path}.before-${reason}-${randomUUID()}.json`
        writeDurableJson(result.backup, { ...before, pricingHistory: encodePricingHistory(before.pricingHistory) })
      }
      writeLedger(ledger.path, state)
      ledger.adoptSnapshot(state)
      ledger.writeBase = ledger.snapshot()
      ledger.diskRevision = null
    }
    return result
  })
}

const hasActivity = row => row?.calls > 0 || row?.attempts?.unknown > 0

// Keep unknown failures out of monetary replay and quota sampling. Only an
// import creates a zero-usage row so the failure count survives in the ledger.
function includeUnknownAttempts(replay, resetAt = 0) {
  for (const attempt of replay.unknownAttempts) {
    if (attempt.seed || attempt.pricedAtMs <= resetAt) continue
    const date = localDayKey(attempt.pricedAtMs)
    const pm = replay.days[date] ??= {}
    const bucket = pm[attempt.providerKey] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 }
    recordAttempt(bucket, { unknown: true })
    replay.firstAtByDay[date] = Math.min(replay.firstAtByDay[date] ?? attempt.pricedAtMs, attempt.pricedAtMs)
  }
}

/**
 * 导入安装前历史(issue #27):回放全部会话日志,为账本中缺失的日期重建
 * 费用条目。与 backfillLegacyLedger 的区别:后者只补账本已有日期的按模型
 * 拆分,本函数面向「插件未运行时期」的日期,由设置页显式触发。
 *
 * 边界(幂等,绝不与实时计费重复计数):
 *  - 缺失日期(账本无条目,或为无任何用量的空日)→ 整日重建(合计 + 会话
 *    明细 + 按模型拆分),金额按事件时刻计价(replaySessionRecords 内完成);
 *  - 已有日期 → 追加未知会话。安装当天已有实时记录时，仅补入能与
 *    完整回放逐模型核对的早期调用。重置后的账本不做这项补记。
 * @param ledger - 已打开的账本。
 * @param sessionsRoot - 宿主会话根目录($DSH_HOME/sessions)。
 * @param sessionSource - 可选统一会话记录源(T3,better-session/RDB);为空时走原 JSONL 文件枚举。
 * @returns { days, sessions, scanned } 重建/追加的日期数、新增会话数与扫描文件数。
 */
export async function importLegacyHistory(ledger, sessionsRoot, sessionSource = null, {
  onlySessionIds = null, repairOnly = false,
  checkForks = !repairOnly && !onlySessionIds, checkInstall = !repairOnly && !onlySessionIds,
} = {}) {
  const result = { days: 0, sessions: 0, scanned: 0 }
  const firstImport = ledger.config.legacyAutoImportedAt
  const installDate = localDayKey(firstImport || Date.now())
  const installRows = new Map()
  let indexedRows, indexedCount = 0
  const indexInstallRows = () => {
    if (!checkInstall || ledger.historyReset) return
    const rows = ledger.days[installDate]?.sessions
    if (rows !== indexedRows) {
      indexedRows = rows
      indexedCount = 0
      installRows.clear()
    }
    while (indexedCount < (rows?.length ?? 0)) {
      const row = rows[indexedCount++]
      if (row.calls > 0 && row.at > 0 && localDayKey(row.at) === installDate) installRows.set(row.id, row)
    }
  }
  indexInstallRows()
  const candidates = onlySessionIds ? new Set() : importedDayCandidates(ledger.days)
  const savedIds = new Set()
  if (checkForks) for (const day of Object.values(ledger.days)) {
    for (const row of day.sessions ?? []) if (row.id && row.calls > 0) savedIds.add(row.id)
  }
  const scanIds = onlySessionIds ?? (repairOnly ? new Set([...candidates, ...savedIds, ...installRows.keys()]) : null)
  if (scanIds?.size === 0) return result
  const resetId = ledger.historyReset?.id
  // Opening a single session or repairing an old import must respect a reset.
  // An explicit full history import may restore pre-installation records.
  const resetAt = repairOnly || onlySessionIds ? ledger.historyReset?.at : 0
  const blocked = new Map()
  const bySession = new Map()
  let scannedCount = 0
  let hasForkCandidates = false, hasInstallDay = false, readSessions = 0
  const changed = new Set()
  async function* importRecords() {
    yield* sessionBillingRecords(ledger, sessionsRoot, scanIds, sessionSource)
    // Historical-only replays can be independent of an existing live ledger.
    // Do not refresh that file into a replay with no installation-day usage.
    if (!checkInstall || ledger.historyReset || !hasInstallDay) return
    // While B was being scanned, A may have acquired its first (or another)
    // live charge. Re-read only those sessions, at most once per import.
    ledger.refresh?.()
    indexInstallRows()
    for (const [id, row] of installRows) {
      const info = bySession.get(id)
      if (info && !info.duplicate && !candidates.has(id) && info.liveCalls !== row.calls) changed.add(id)
    }
    if (!changed.size) return
    for (const id of changed) bySession.delete(id)
    for await (const records of sessionBillingRecords(ledger, sessionsRoot, changed, sessionSource)) {
      if (!records || changed.has(records.find(row => row?.type === 'session')?.id)) yield records
    }
  }
  for await (const records of importRecords()) {
    if ((scannedCount += 1) % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    result.scanned += 1
    let replayed, receiptDays, previousForkDays, install, liveCalls
    try {
      if (records === null) continue
      const header = records.find(row => row?.type === 'session'), id = header?.id
      receiptDays = candidates.has(id) ? {} : null
      const check = retryHistoryCheck(ledger.days, ledger.config, '', resetAt)
      // A first live receipt can arrive while earlier sessions are being read.
      if (!firstImport) indexInstallRows()
      const { at: firstCharge, calls } = installRows.get(id) ?? {}
      liveCalls = calls
      if (firstCharge) check.install = {
        date: installDate, firstCharge, cutoff: Math.min(firstCharge, firstImport || firstCharge), prior: {},
      }
      replayed = replaySessionRecords(records, ledger.config, null, false, null, receiptDays, check)
      if (check.install?.prior[installDate] && !check.install.unsafe && !check.blocked.has(installDate)
        && !candidates.has(id) && !Object.keys(replayed.seedDays).length) install = check.install
      if (check.blocked.size) {
        if (!blocked.has(id)) blocked.set(id, new Set())
        for (const day of check.blocked) blocked.get(id).add(day)
      }
      includeUnknownAttempts(replayed, resetAt)
      // v4 JSONL headers have no seedLength. Older imports could count prefix
      // events at or after createdAt. Compare with exactly that historical replay.
      if (savedIds.has(id) && header.isSeeded === true && Object.keys(replayed.seedDays).length) {
        const cut = inheritedPrefixLength(header, records)
        if (cut > 0 && records.some(row => row?.seq < cut && row.time >= header.createdAt
          && (row.data?.usage || row.data?.chunk?.type === 'usage' || row.type === 'assistant/attempt'))) {
          const previousRecords = records.filter(row => row?.type !== 'session/end-seed')
            .map(row => row === header ? { ...header, isSeeded: undefined, seedLength: undefined } : row)
          previousForkDays = replaySessionRecords(previousRecords, ledger.config).days
          hasForkCandidates = true
        }
      }
    } catch {
      continue // 单文件损坏(含解压预算超限)不阻断整体导入。
    }
    if (replayed.sessionId.length === 0) continue
    readSessions++
    if (replayed.days[installDate]) hasInstallDay = true
    const existing = bySession.get(replayed.sessionId)
    if (existing === undefined) {
      bySession.set(replayed.sessionId, { title: replayed.title, createdAt: replayed.createdAt, days: replayed.days, firstAtByDay: replayed.firstAtByDay, receiptDays, receiptPairs: replayed.receiptPairs, previousForkDays, install, liveCalls })
      continue
    }
    // Duplicate logs cannot prove which events were already billed.
    existing.install = null
    existing.duplicate = true
    if (existing.ambiguous) continue
    // Identical replays are one bill. Different same-day copies could overlap,
    // so leave that session untouched rather than add their totals together.
    if (isDeepStrictEqual(existing.days, replayed.days)
      && isDeepStrictEqual(existing.firstAtByDay, replayed.firstAtByDay)
      && isDeepStrictEqual(existing.receiptDays, receiptDays)
      && isDeepStrictEqual(existing.receiptPairs, replayed.receiptPairs)) continue
    if (Object.keys(replayed.days).some(date => Object.hasOwn(existing.days, date))) {
      existing.ambiguous = true
      continue
    }
    mergeDayMaps(existing.days, replayed.days)
    if (receiptDays) {
      mergeDayMaps(existing.receiptDays, receiptDays)
      for (const [key, count] of replayed.receiptPairs) existing.receiptPairs.set(key, (existing.receiptPairs.get(key) ?? 0) + count)
    }
    for (const [date, at] of Object.entries(replayed.firstAtByDay)) existing.firstAtByDay[date] = Math.min(existing.firstAtByDay[date] ?? at, at)
  }
  if (readSessions < result.scanned) result.unread = result.scanned - readSessions
  if (ledger.historyReset?.id !== resetId) throw Error('History was reset during import')
  // A still-changing log gets another chance at startup without a busy loop.
  if (changed.size) {
    ledger.refresh?.()
    indexInstallRows()
    for (const id of changed) if (!bySession.get(id)?.install) result.pendingInstall = true
    for (const [id, row] of installRows) {
      const info = bySession.get(id)
      if (info && !info.duplicate && info.liveCalls !== row.calls) result.pendingInstall = true
    }
  }
  for (const [id, info] of bySession) if (info.ambiguous) {
    bySession.delete(id)
    // Reconciliation already counts candidates missing from bySession.
    if (!candidates.has(id)) result.skipped = (result.skipped ?? 0) + 1
  }
  if (bySession.size === 0) {
    if (candidates.size) result.skipped = (result.skipped ?? 0) + candidates.size
    return result
  }
  let installCount = 0
  for (const info of bySession.values()) if (info.install) installCount++
  if (candidates.size || hasForkCandidates || installCount) {
    // Let the helper deliver its receipt before the synchronous repair takes the lock.
    if (ledger.backgroundWrite) await ledger.backgroundWrite.promise
    checkBackfillActive(ledger, sessionSource)
    const repaired = repairSavedImport(ledger, candidates, bySession, resetId)
    result.repaired = repaired.moved
    if (repaired.forks) result.forks = repaired.forks
    if (repaired.restored) result.restored = repaired.restored
    if (repaired.moved || repaired.forks || repaired.restored) ledger.quotaStatsNeedRepair = true
    result.times = repaired.times
    result.skipped = (result.skipped ?? 0) + repaired.skipped.size + installCount - repaired.restored
    if (installCount > repaired.restored && (changed.size || !firstImport)) result.pendingInstall = true
    if (repaired.backup) result.backup = repaired.backup
    // Importing a second copy on a missing date would compound an unresolved mismatch.
    for (const id of repaired.skipped) bySession.delete(id)
  }
  if (repairOnly) return result
  // 未返回用量的失败请求也需要保留，不能把它算进已计费调用。
  const dateSessions = new Map()
  for (const [sessionId, info] of bySession) {
    for (const [date, pm] of Object.entries(info.days)) {
      if (blocked.get(sessionId)?.has(date)) {
        if (!ledger.days[date]?.sessions?.some(row => row.id === sessionId)) result.skipped = (result.skipped ?? 0) + 1
        continue
      }
      const totals = sumDayMap(pm)
      if (!hasActivity(totals)) continue
      let list = dateSessions.get(date)
      if (list === undefined) dateSessions.set(date, list = [])
      list.push({ sessionId, info, pm, totals })
    }
  }
  for (const [date, list] of dateSessions) {
    const day = ledger.days[date]
    const dayEmpty = day === undefined
      || (!hasActivity(day) && (!Array.isArray(day.sessions) || !day.sessions.some(hasActivity)))
    if (dayEmpty) {
      // 缺失/空日:整日重建(合计 + 每会话明细;空日残留的旧 sessions 一并丢弃)。
      const target = zeroDay(date)
      const aggregate = {}
      for (const entry of list) {
        target.sessions.push(sessionEntryOf(entry.sessionId, entry.info.title, entry.info.firstAtByDay[date], entry.totals, entry.pm))
        mergeBucketsInto(aggregate, entry.pm)
        addTotalsTo(target, entry.totals)
        result.sessions += 1
      }
      target.byProviderModel = aggregate
      ledger.days[date] = target
      result.days += 1
      continue
    }
    // 已有会话的安装日补记已在写锁内核对。这里仅追加未知会话。
    const known = new Set((Array.isArray(day.sessions) ? day.sessions : []).map(s => s?.id))
    for (const entry of list) {
      if (known.has(entry.sessionId)) continue
      day.sessions.push(sessionEntryOf(entry.sessionId, entry.info.title, entry.info.firstAtByDay[date], entry.totals, entry.pm))
      addTotalsTo(day, entry.totals)
      if (day.byProviderModel === null || typeof day.byProviderModel !== 'object') day.byProviderModel = {}
      mergeBucketsInto(day.byProviderModel, entry.pm)
      result.sessions += 1
      result.days += 1
    }
  }
  if (result.days > 0 || result.sessions > 0) {
    // 日期键按升序重建(账本原序即升序,保证历史记录视图整洁)。
    const ordered = {}
    for (const key of Object.keys(ledger.days).sort()) ordered[key] = ledger.days[key]
    ledger.days = ordered
    ledger.scheduleWrite()
  }
  return result
}

/**
 * 币种切换后的历史全量换基准(v1.6.7):回放全部会话日志,把账本中「能被回放
 * 完整覆盖」的会话行按当前价格表逐事件重定价,并同步调整日期聚合。
 *
 * 背景(用户实测:切人民币后「误差更大」):切换价格币种只换价格表(prices.models
 * + prices.currency),历史存储金额保持旧表口径;而投影 refold 用当前表重算 →
 * 会话徽章(新口径)与今日卡片/历史明细(旧口径)对同一天给出两套数,与官方账单
 * 对比时表现为偏差扩大。本函数把存储口径统一到当前表,消除双口径。
 *
 * 安全边界(纯重定价,绝不改变 token 计量):
 *  - 仅当回放桶与账本行键集合一致且逐键五桶相等才替换金额;按请求收费还需 calls 相等。不一致
 *    (日志缺失/新旧去重差异/数据异常)的会话保持旧口径,计入 skippedSessions;
 *  - 账本中不存在的会话不新增(避免与实时计费重复);回放不到的日期不动
 *    (日志已清理的历史保留原口径,作为残差);
 *  - day 顶层金额按被替换会话的差额调整;apiCost 由调用方末尾统一跑
 *    splitLedgerApiCost 重写(与 plan/api 分类口径对齐)。
 * @param ledger - 已打开的账本(config 已是目标币种价格表)。
 * @param sessionsRoot - 宿主会话根目录($DSH_HOME/sessions)。
 * @param includeBucket - 可选的 (providerModelKey, date) 过滤器，仅修复目标价格路径。
 * @param onlySessionIds - 可选:仅回放这些会话。
 * @param explicit - 是否显式重定价(设置页 RPC),会记录前后金额与历史快照。
 * @param model - 可选的单个 provider:model 键。
 * @param sessionSource - 可选统一会话记录源(T3,better-session/RDB);为空时走原 JSONL 文件枚举。
 * @returns {{ scanned, recostedSessions, skippedSessions, recostedDays }}。
 */
export async function recomputeLedgerPricingBasis(ledger, sessionsRoot, includeBucket, onlySessionIds = null, explicit = false, model = '', sessionSource = null) {
  const result = { scanned: 0, recostedSessions: 0, skippedSessions: 0, recostedDays: 0 }
  if (explicit) result.skippedDetails = []
  const pricingConfig = explicit ? currentPricingConfig(ledger.config) : ledger.config
  if (explicit && model) pricingConfig._repriceFxConfig = ledger.config
  const missingCalls = explicit ? new Map() : null
  const originalPricing = explicit ? JSON.stringify(pricingSnapshot(ledger.config)) : null
  const originalHistory = explicit ? pricingHistoryFingerprint(ledger.config) : null
  const reset = JSON.stringify(ledger.historyReset ?? null)
  const startedAt = Date.now()
  const bySession = new Map()
  for await (const records of sessionBillingRecords(ledger, sessionsRoot, onlySessionIds, sessionSource)) {
    if ((result.scanned += 1) % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    let replayed
    try {
      if (records === null) continue
      replayed = replaySessionRecords(records, pricingConfig, null, false, missingCalls)
      includeUnknownAttempts(replayed)
    } catch {
      continue // 单文件损坏(含解压预算超限)不阻断整体重算。
    }
    if (replayed.sessionId.length === 0) continue
    const existing = bySession.get(replayed.sessionId)
    if (existing === undefined) {
      bySession.set(replayed.sessionId, replayed.days)
      continue
    }
    mergeDayMaps(existing, replayed.days)
  }
  const touchedDates = new Set()
  if (explicit && ledger.backgroundWrite) await ledger.backgroundWrite.promise
  if (explicit) ledger.refresh?.()
  if (explicit && (ledger.closed || JSON.stringify(ledger.historyReset ?? null) !== reset
    || JSON.stringify(pricingSnapshot(ledger.config)) !== originalPricing || pricingHistoryFingerprint(ledger.config) !== originalHistory)) {
    throw new Error('价格或历史记录已在读取期间改变，本次未重算。请重新确认。')
  }
  const amount = day => model ? Number(day.byProviderModel?.[model]?.cost) || 0 : day.cost
  if (explicit) result.before = Object.values(ledger.days).reduce((sum, day) => sum + amount(day), 0)
  if (explicit && model) for (const [unit, field] of [['Cny', 'costCny'], ['Eur', 'costEur']]) result['before' + unit] = Object.values(ledger.days).reduce((sum, day) => sum + (Number(day.byProviderModel?.[model]?.[field]) || 0), 0)
  const tokenFields = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']
  const serverSearchOnly = model === 'deepseek-official:deepseek-search-server'
  const detail = (sessionId, date, model, reason, fields = []) => {
    if (explicit) result.skippedDetails.push({ sessionId, date, model, reason, fields })
  }
  for (const [sessionId, days] of bySession) {
    for (const [date, pm] of Object.entries(days)) {
      const day = ledger.days?.[date]
      const row = day === undefined ? undefined : (Array.isArray(day.sessions) ? day.sessions : []).find(s => s?.id === sessionId)
      if (row === undefined) continue // 账本无此会话行:不新增(与实时计费互斥)。
      const oldPm = row.byProviderModel !== null && typeof row.byProviderModel === 'object' ? row.byProviderModel : {}
      if (model && !Object.hasOwn(oldPm, model)) continue
      // An extra failure with no usage in an older log doesn't establish a
      // new ledger model or prevent repricing otherwise verified buckets.
      for (const [key, b] of Object.entries(pm)) if (!b.calls && b.attempts?.unknown && !oldPm[key]) delete pm[key]
      if (!Object.keys(pm).length) continue
      const newKeys = serverSearchOnly ? [model] : Object.keys(pm)
      const dayPm = day.byProviderModel !== null && typeof day.byProviderModel === 'object' ? day.byProviderModel : {}
      // Token 计价只要求五桶一致；按请求收费仍须核对 calls。重算只改金额，保留账本计量。
      let replaceable = serverSearchOnly || (newKeys.length > 0 && newKeys.length === Object.keys(oldPm).length)
      const residualModels = []
      for (const key of serverSearchOnly ? newKeys : new Set([...Object.keys(oldPm), ...newKeys])) {
        if ((!model || key === model) && hasRecordedQuotes(day, sessionId, key)) {
          replaceable = false
          detail(sessionId, date, key, 'dynamicQuote')
          continue
        }
        const oldBucket = oldPm[key]
        const dayBucket = dayPm[key]
        const newBucket = pm[key]
        if (oldBucket === undefined || newBucket === undefined || dayBucket === undefined) {
          replaceable = false
          detail(sessionId, date, key, oldBucket === undefined ? 'ledgerModelMissing' : newBucket === undefined ? 'logModelMissing' : 'dayModelMissing')
          continue
        }
        if (model && key !== model) continue
        const fields = [...tokenFields, 'calls'].map(field => ({ field, ledger: Number(oldBucket[field]) || 0, log: Number(newBucket[field]) || 0 }))
          .filter(row => row.ledger !== row.log)
        const colon = key.indexOf(':')
        const webRequest = isWebRequestModel(key.slice(0, colon), key.slice(colon + 1))
        if (fields.some(row => row.field !== 'calls' || webRequest)) {
          // 此前未定价(cost=0)的会话若仅有宿主未写入日志的附属调用残差(如自动标题生成，账本五桶 ≥ 日志五桶且日志有实际调用)，
          // 允许按已记录日志调用重算并在价格修订中登记该模型，避免整段历史与本会话明细永久卡在 0 + ?；已记过正数金额的桶仍严格保留原值。
          const wasUnpriced = ((Number(oldBucket.cost) || 0) === 0 && (Number(oldBucket.apiCost) || 0) === 0)
            || hasUnloggedResidualRevision(ledger.pricingHistory, sessionId, date, key)
          const logIsSubset = !webRequest && (Number(newBucket.calls) || 0) > 0
            && tokenFields.every(field => (Number(oldBucket[field]) || 0) >= (Number(newBucket[field]) || 0))
          const times = missingCalls?.get(JSON.stringify([sessionId, date, key]))
          if (logIsSubset && times && oldBucket.calls - newBucket.calls === times.length
            && priceMissingUsage(pricingConfig, sessionId, key, oldBucket, newBucket, times)) continue
          if (times?.length) {
            replaceable = false
            detail(sessionId, date, key, 'auxiliaryUsage', fields)
            continue
          }
          if (explicit && wasUnpriced && logIsSubset) {
            residualModels.push(key)
            continue
          }
          replaceable = false
          detail(sessionId, date, key, 'usage', fields)
        }
      }
      if (!replaceable) {
        result.skippedSessions += 1
        continue
      }
      const selected = newKeys.filter(key => (!model || key === model) && (!includeBucket || includeBucket(key, date)))
      if (selected.length === 0) continue
      // 只替换已验证的桶并逐差额调整容器；保留未选中模型和无明细残差。
      row.byProviderModel = cloneDayMap(oldPm)
      const previousAmount = { cost: row.cost, apiCost: row.apiCost }
      for (const key of selected) {
        const costDelta = (Number(pm[key].cost) || 0) - (Number(oldPm[key].cost) || 0)
        const apiDelta = (Number(pm[key].apiCost) || 0) - (Number(oldPm[key].apiCost) || 0)
        for (const field of FX_FIELDS) {
          const delta = (pm[key][field] ?? 0) - (oldPm[key][field] ?? 0)
          row[field] = (row[field] ?? 0) + delta; day[field] = (day[field] ?? 0) + delta
          dayPm[key][field] = (dayPm[key][field] ?? 0) + delta
        }
        row.byProviderModel[key] = { ...oldPm[key], cost: pm[key].cost, apiCost: pm[key].apiCost,
          ...Object.fromEntries(FX_FIELDS.map(field => [field, pm[key][field] ?? 0])) }
        row.cost = (Number(row.cost) || 0) + costDelta
        row.apiCost = (Number(row.apiCost) || 0) + apiDelta
        day.cost = (Number(day.cost) || 0) + costDelta
        day.apiCost = (Number(day.apiCost) || 0) + apiDelta
        const dayBucket = dayPm[key]
        dayBucket.cost = (Number(dayBucket.cost) || 0) + costDelta
        dayBucket.apiCost = (Number(dayBucket.apiCost) || 0) + apiDelta
        // Reprice verified attempt subsets together with their containing
        // bucket. A price change cannot establish new usage counts.
        const old = oldPm[key].attempts, next = pm[key].attempts
        if (old && ['failed', 'retried'].every(kind => old[kind]?.calls === next?.[kind]?.calls)) {
          const updated = row.byProviderModel[key]
          delete updated.attempts
          addAttempts(updated, { attempts: { ...next, unknown: old.unknown } })
          for (const target of [row, day, dayBucket]) {
            addAttempts(target, oldPm[key], -1)
            addAttempts(target, updated)
          }
        }
      }
      result.recostedSessions += 1
      touchedDates.add(date)
      const selectedResiduals = residualModels.filter(key => selected.includes(key))
      if (explicit && ledger.pricingHistory) recordPricingRevision(ledger.pricingHistory, pricingConfig, sessionId, date, startedAt, previousAmount, { cost: row.cost, apiCost: row.apiCost }, model, selectedResiduals)
    }
  }
  result.recostedDays = touchedDates.size
  if (explicit) {
    result.after = Object.values(ledger.days).reduce((sum, day) => sum + amount(day), 0)
    if (model) for (const [unit, field] of [['Cny', 'costCny'], ['Eur', 'costEur']]) result['after' + unit] = Object.values(ledger.days).reduce((sum, day) => sum + (Number(day.byProviderModel?.[model]?.[field]) || 0), 0)
    for (const [date, day] of Object.entries(ledger.days)) for (const row of day.sessions ?? []) {
      if ((!model || Object.hasOwn(row.byProviderModel ?? {}, model)) && !bySession.get(row.id)?.[date]) {
        result.skippedSessions++
        detail(row.id, date, model, 'logMissing')
      }
    }
  }
  return result
}

function historicalRateAt(config, sessionId, key, at) {
  const colon = key.indexOf(':'), provider = key.slice(0, colon), model = key.slice(colon + 1)
  const pricing = pricingConfigAt(config, at, sessionId, key)
  const resolved = providerPriceEntryFor(provider, model, pricing.prices, { mode: pricing.priceMatch, overrides: pricing.priceOverrides })
  const peak = { enabled: ['deepseek-peak', 'utc-peak'].includes(resolved.billingMode) && pricing.peakEnabled === true,
    effectiveAtMs: Date.parse(pricing.peakEffectiveAt), windows: pricing.peakWindows, holidays: pricing.peakHolidays }
  return { provider, model, pricing, resolved, peak, tier: tierFor(resolved.entry, at, peak), rates: fxHistoryRatesOf(pricing) }
}

// Ledger totals give the exact missing tokens. Use them only if every possible
// allocation across the logged requests has the same price and frozen FX rates.
function priceMissingUsage(config, sessionId, key, oldBucket, replay, times) {
  const tokens = Object.fromEntries(['input', 'cacheRead', 'cacheWrite', 'output', 'reasoning']
    .map(field => [field, (oldBucket[field] ?? 0) - (replay[field] ?? 0)]))
  let first, signature
  for (const at of times) {
    const { provider, model, pricing, resolved, peak, tier, rates } = historicalRateAt(config, sessionId, key, at)
    if (!resolved.priced) return false
    if (times.length > 1 && tier.longContext && tokens.input + tokens.cacheRead + tokens.cacheWrite > tier.longContext.aboveInputTokens) return false
    const next = JSON.stringify([tier, resolved.currency, rates])
    if (first && next !== signature) return false
    if (!first) {
      const cost = usdFromCost(costOf(tokens, resolved.entry, at, peak), resolved.currency, rates.CNY)
      const apiCost = billingClassOf(provider, model, config.planBilling, enabledPlanSetOf(config), config.prices) === 'plan' ? 0 : cost
      first = { cost, apiCost, ...frozenAmounts(cost, apiCost, pricing) }
      signature = next
    }
  }
  if (!first) return false
  for (const [field, amount] of Object.entries(first)) replay[field] = (replay[field] ?? 0) + amount
  return true
}

/** 从目标桶(可变)中减去源桶,逐字段 clamp ≥ 0(清洗不产生负数)。 */
function subtractBucketInto(target, source) {
  addAttempts(target, source, -1)
  target.input = Math.max(0, (target.input ?? 0) - (source.input ?? 0))
  target.output = Math.max(0, (target.output ?? 0) - (source.output ?? 0))
  target.cacheRead = Math.max(0, (target.cacheRead ?? 0) - (source.cacheRead ?? 0))
  target.cacheWrite = Math.max(0, (target.cacheWrite ?? 0) - (source.cacheWrite ?? 0))
  target.reasoning = Math.max(0, (target.reasoning ?? 0) - (source.reasoning ?? 0))
  target.calls = Math.max(0, (target.calls ?? 0) - (source.calls ?? 0))
  target.cost = Math.max(0, (target.cost ?? 0) - (source.cost ?? 0))
  if (target.apiCost !== undefined || source.apiCost !== undefined) {
    target.apiCost = Math.max(0, (target.apiCost ?? target.cost ?? 0) - (source.apiCost ?? source.cost ?? 0))
  }
}

/**
 * fork 种子重复计费一次性清洗(issue #38):旧版把 fork 会话日志里从父会话
 * 拷贝的种子事件(time < createdAt)也计入了账本(该会话条目与所在日期合
 * 计均虚高)。本函数扫描全部会话日志,对 header 带 parentSession 的 fork
 * 会话重算种子聚合(seedDays),从账本对应会话条目与日合计中扣除等量污染。
 *
 * 幂等由调用方用账本 migrations 标记(fork-seed-dedup-v1)保证只跑一次;
 * 减法逐字段 clamp ≥ 0,即使账本未被污染(种子量为 0)也无副作用。
 * @param ledger - 已打开的账本。
 * @param sessionsRoot - 宿主会话根目录($DSH_HOME/sessions)。
 * @param sessionSource - 可选统一会话记录源(T3,better-session/RDB);为空时走原 JSONL 文件枚举。
 * @returns { sessions, days, scanned } 受影响的 fork 会话数、扣除的日期数与扫描文件数。
 */
export async function repairForkSeed(ledger, sessionsRoot, sessionSource = null) {
  checkBackfillActive(ledger, sessionSource)
  const result = { sessions: 0, days: 0, scanned: 0 }
  const hasSource = sessionSource !== null && sessionSource !== undefined
  // 统一记录源(T3):RDB 下从数据库枚举会话;未传源时保持原 JSONL 文件枚举路径不变。
  const entries = hasSource ? await sessionSource.listSessions() : listSessionLogs(sessionsRoot)
  for (const entry of entries) {
    const id = typeof entry === 'string' ? entry : entry?.id
    if (typeof id !== 'string' || !id) continue
    // 全量同步扫描会长时间占住事件循环:每 8 份让出一次(与回填/导入同策略);
    // 单文件内部亦为流式读取(v1.7.7,issue #88)。
    if ((result.scanned += 1) % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    checkBackfillActive(ledger, sessionSource)
    let records
    try {
      records = hasSource ? await sessionSource.readRecords(id, { entry }) : await readBillingSessionFile(entry)
    } catch (error) {
      checkBackfillActive(ledger, sessionSource)
      if (error?.code === 'CM_SQLITE_HISTORY_READ') throw error
      result.unread = (result.unread ?? 0) + 1
      continue // 单文件损坏(含解压预算超限)不阻断整体清洗。
    }
    checkBackfillActive(ledger, sessionSource)
    if (!Array.isArray(records)) continue
    // 只处理 fork 会话(header 带 parentSession);普通会话日志无种子段。
    const header = records.find(r => r?.type === 'session')
    if (header === undefined || header === null || typeof header.parentSession !== 'string' || header.parentSession.length === 0) continue
    let replayed
    try {
      replayed = replaySessionRecords(records, ledger.config, null)
    } catch {
      continue
    }
    if (replayed.sessionId.length === 0) continue
    let touched = false
    for (const [date, pm] of Object.entries(replayed.seedDays)) {
      const totals = sumDayMap(pm)
      if (totals.calls <= 0) continue
      const day = ledger.days[date]
      if (day === null || typeof day !== 'object') continue
      const session = Array.isArray(day.sessions) ? day.sessions.find(s => s?.id === replayed.sessionId) : null
      if (session === undefined || session === null) continue
      // 会话条目:顶层字段与 byProviderModel 拆分同步扣除种子污染。
      subtractBucketInto(session, totals)
      if (session.byProviderModel !== null && typeof session.byProviderModel === 'object') {
        for (const [providerKey, bucket] of Object.entries(pm)) {
          const current = session.byProviderModel[providerKey]
          if (current !== null && typeof current === 'object') subtractBucketInto(current, bucket)
        }
      }
      // 日合计:顶层字段与 byProviderModel 同步扣除。
      subtractBucketInto(day, totals)
      if (day.byProviderModel !== null && typeof day.byProviderModel === 'object') {
        for (const [providerKey, bucket] of Object.entries(pm)) {
          const current = day.byProviderModel[providerKey]
          if (current !== null && typeof current === 'object') subtractBucketInto(current, bucket)
        }
      }
      touched = true
      result.days += 1
    }
    if (touched) {
      result.sessions += 1
      ledger.scheduleWrite()
    }
  }
  return result
}

/**
 * 包装路由重复计费一次性清洗(issue #48):modlens / vision-router 这类包装
 * 插件在自身 stream() 体内再发起 ctx.llm.stream(),旧版计费监听器在瀑布
 * 每层都记账,同一次请求在 byProviderModel 里留下 official / modlens /
 * modlens-vision 等多份 token 逐位相同的条目(报告者 08-22 账本:三行
 * 40 次调用 token 逐位相同)。本函数对每个日期与其下每个会话的
 * byProviderModel 按指纹分组——键的模型后缀(首个冒号之后,嵌套包装链
 * 每层透传同一 model)与六值桶(input/output/cacheRead/cacheWrite/
 * reasoning/calls)完全一致才算同组;每组保留**非包装层(上游真实)键**
 * (同包装层性时取字母序第一),其余条目从
 * 所在容器(day 或 session)的顶层合计(含 cost、calls)中扣除后删除。
 *
 * 幂等由调用方用账本 migrations 标记(provider-dedup-v1)保证只跑一次;
 * 扣除逐字段 clamp ≥ 0,指纹不全同的条目(不同 token 量的真实调用,如
 * 报告者 deepseek-vision 的 24 次独立记录)不碰。
 * @param ledger - 已打开的账本。
 * @returns { groups, removedCost } 合并的重复组数与扣除的金额合计(USD)。
 */
export async function repairProviderDupes(ledger) {
  const result = { groups: 0, removedCost: 0 }
  const dailyGroups = new Set()
  const repairContainer = (container, attributed, project) => {
    const pm = container?.byProviderModel
    if (pm === null || typeof pm !== 'object') return
    // 指纹 → 键列表。键形如 `${provider}:${model}`,provider 名不含冒号,
    // 首个冒号之后即模型 id;跨 provider 指纹相同且模型相同才是包装链重复。
    const groups = new Map()
    for (const [key, bucket] of Object.entries(pm)) {
      if (attributed?.has(key) || bucket === null || typeof bucket !== 'object') continue
      const model = key.slice(key.indexOf(':') + 1)
      const fingerprint = `${model}|${bucket.input ?? 0}|${bucket.output ?? 0}|${bucket.cacheRead ?? 0}|${bucket.cacheWrite ?? 0}|${bucket.reasoning ?? 0}|${bucket.calls ?? 0}`
      const list = groups.get(fingerprint)
      if (list === undefined) groups.set(fingerprint, [key])
      else list.push(key)
    }
    for (const keys of groups.values()) {
      if (keys.length < 2) continue
      // 保留键优选:非包装层(上游真实)键优先,同包装层性时保留字母序第一个。
      // 此前恒保留字母序第一,而 'deepseek-modlens:' 恰排在 'deepseek-official:'
      // 之前——官方键被删、包装层键存活,依赖后续 modlens-wrapper-dedup-v1 的
      // 形态 3 改挂才恢复正确;改为直接保住上游键,消除迁移间的配合依赖。
      keys.sort((a, b) => {
        const sepA = a.indexOf(':')
        const sepB = b.indexOf(':')
        const wrapA = isWrapperProviderId(sepA > 0 ? a.slice(0, sepA) : '') ? 1 : 0
        const wrapB = isWrapperProviderId(sepB > 0 ? b.slice(0, sepB) : '') ? 1 : 0
        if (wrapA !== wrapB) return wrapA - wrapB
        return a < b ? -1 : a > b ? 1 : 0
      })
      for (const key of keys.slice(1)) {
        const bucket = pm[key]
        if (project?.(key, bucket, { keep: keys[0] })) {
          dailyGroups.add(JSON.stringify(keys))
          result.removedCost += bucket.cost ?? 0
        }
        adjustRecordedBucket(container, bucket, -1)
        delete pm[key]
        result.removedCost += bucket.cost ?? 0
      }
      result.groups += 1
    }
  }
  let scannedContainers = 0
  for (const day of Object.values(ledger.days ?? {})) {
    // 大账本逐容器指纹分组是纯 CPU 工作:每 8 个容器让出一次事件循环。
    if ((scannedContainers += 1) % 8 === 0) await new Promise(resolve => setImmediate(resolve))
    if (day === null || typeof day !== 'object') continue
    dailyGroups.clear()
    repairProviderDay(day, repairContainer)
    result.groups += dailyGroups.size
  }
  if (result.groups) ledger.scheduleWrite()
  return result
}
