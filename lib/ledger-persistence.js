import { readLedgerConfigBackup } from './ledger-config-backup.js'
/** Cross-process ledger transactions. Runtime secrets never enter these snapshots. */
import { withoutRequestUserInfo } from './balance-request-url.js'
import { addAttempts } from './attempt-totals.js'
import { recordQuote } from './dynamic-pricing.js'
import { FX_FIELDS } from './exchange-rates.js'
import { totalUsageTokens } from './usage-totals.js'
import { mkdirSync, readdirSync, writeFileSync, readFileSync, readSync, renameSync, unlinkSync, rmdirSync, statSync, fstatSync, copyFileSync, openSync, fsyncSync, closeSync, constants } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { repairDailySessionTotals } from './ledger-totals.js'
import { isDeepStrictEqual as equal } from 'node:util'
import { appendHourBucket, pruneHourBuckets, planUsageFingerprint, PLAN_SAMPLE_CAP, PLAN_SAMPLE_MAX_AGE_MS } from './plan-billing.js'
import { ledgerLockOwner, staleLedgerLockOwner } from './ledger-lock-owner.js'
import { MANUAL_INITIAL_PRICING, advancePricingHistory, mergePricingHistory, copyPricingHistory, encodePricingHistory } from './billing-history.js'

const fields = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost', ...FX_FIELDS]
const safe = key => !['__proto__', 'constructor', 'prototype'].includes(key)
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clone = value => value === undefined ? undefined : structuredClone(value)

/**
 * Legacy ledger rows only carry USD amounts until `freezeLegacyAmounts()` backfills
 * the frozen FX fields in memory at load time (v1.8.29+, issue #300). A baseline
 * cloned after that freeze claims those fields were already persisted, so a
 * three-way merge that trusts the baseline would first drop them while adopting the
 * on-disk copy and then re-derive them (or read 0) on every flush. Compare the
 * baseline against the rows actually on disk and remove any frozen amount the file
 * never stored, so the merge keeps the in-memory backfill as a local value.
 */
function alignFrozenRow(base, disk) {
  if (!object(base)) return
  if (!object(disk)) { for (const key of FX_FIELDS) delete base[key]; return }
  for (const key of FX_FIELDS) if (!Number.isFinite(disk[key])) delete base[key]
  for (const [key, bucket] of Object.entries(base.byProviderModel ?? {})) alignFrozenRow(bucket, disk.byProviderModel?.[key])
  if (Array.isArray(base.sessions)) {
    const diskSessions = new Map((Array.isArray(disk.sessions) ? disk.sessions : [])
      .filter(row => object(row) && typeof row.id === 'string').map(row => [row.id, row]))
    for (const session of base.sessions) if (object(session) && diskSessions.has(session.id)) alignFrozenRow(session, diskSessions.get(session.id))
  }
}

function alignFrozenBaseline(rows, diskRows) {
  if (!object(rows) || !object(diskRows)) return rows
  for (const [date, base] of Object.entries(rows)) if (object(base)) alignFrozenRow(base, diskRows[date])
  return rows
}

/** True when two rows differ only by frozen FX amounts (derived, not persisted). */
function equalWithoutFrozen(left, right) {
  if (left === right) return true
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((value, index) => equalWithoutFrozen(value, right[index]))
  }
  if (!object(left) || !object(right)) return false
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    if (FX_FIELDS.includes(key)) continue
    if (!equalWithoutFrozen(left[key], right[key])) return false
  }
  return true
}

/**
 * Adopt the disk copy of an otherwise-unchanged row while three-way merging the
 * derived frozen FX amounts: the on-disk copy may predate the load-time backfill,
 * yet adopting it verbatim is what keeps the file's session order intact.
 */
function mergeFrozenRow(target, base, local) {
  if (!object(target)) return target
  for (const key of FX_FIELDS) {
    const value = merge(base?.[key], local?.[key], target[key], true)
    if (value === undefined) delete target[key]
    else target[key] = value
  }
  for (const [key, bucket] of Object.entries(target.byProviderModel ?? {})) {
    mergeFrozenRow(bucket, base?.byProviderModel?.[key], local?.byProviderModel?.[key])
  }
  if (Array.isArray(target.sessions)) {
    const byId = rows => new Map((Array.isArray(rows) ? rows : [])
      .filter(row => object(row) && typeof row.id === 'string').map(row => [row.id, row]))
    const baseSessions = byId(base?.sessions), localSessions = byId(local?.sessions)
    for (const session of target.sessions) if (object(session) && typeof session.id === 'string') {
      mergeFrozenRow(session, baseSessions.get(session.id), localSessions.get(session.id))
    }
  }
  return target
}
export function cloneLedgerSnapshot(value) {
  const { pricingHistory, ...rest } = value
  return { ...structuredClone(rest), ...(pricingHistory ? { pricingHistory: copyPricingHistory(pricingHistory) } : {}) }
}
const pause = new Int32Array(new SharedArrayBuffer(4))
const meterSource = key => typeof key === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}:[a-f\d]{64}$/i.test(key)
export const cleanUsageCursors = values => Object.fromEntries(Object.entries(object(values) ? values : {}).filter(([key, value]) => meterSource(key) && Number.isSafeInteger(value) && value >= 0))
export const cleanWriteReceipts = values => [...new Set((Array.isArray(values) ? values : []).filter(value => typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)))].slice(-128)

/** mkdir is exclusive on Windows and POSIX. A matching live owner is never expired. */
export function withLedgerLock(path, action, timeoutMs = 5000, ownerId = randomUUID(), guiProbe) {
  mkdirSync(dirname(path), { recursive: true })
  const lock = `${path}.lock`
  const owner = `${process.pid}-${ownerId}`
  const record = ledgerLockOwner()
  const identities = new Map()
  let lastOwner
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      mkdirSync(lock)
      try { writeFileSync(join(lock, owner), record, { flag: 'wx' }) } catch (error) {
        try { unlinkSync(join(lock, owner)) } catch {}
        rmdirSync(lock)
        throw error
      }
      break
    } catch (error) {
      // Windows can briefly report EPERM while another process finishes removing
      // a directory whose last read handle has only just closed.
      if (!['EEXIST', 'EPERM'].includes(error.code)) throw error
      try {
        const names = readdirSync(lock)
        const previous = names.length === 1 && names[0].match(/^(\d+)-[a-f0-9-]+$/)
        if (previous) {
          // A replacement owner may have the same PID. Its birth time must
          // never be tested against a result cached for the previous lock.
          if (lastOwner !== names[0]) {
            identities.clear()
            lastOwner = names[0]
          }
          // Only the contender that removes this unique owner file may remove the
          // directory. Other contenders cannot accidentally unlink a new lock.
          if (staleLedgerLockOwner(join(lock, names[0]), Number(previous[1]), identities, undefined, timeoutMs === 0, guiProbe)) {
            unlinkSync(join(lock, names[0])); rmdirSync(lock); continue
          }
        } else if (names.length === 0 && Date.now() - statSync(lock).mtimeMs > 30_000) {
          rmdirSync(lock) // Also recovers a process killed between mkdir and owner creation.
          continue
        }
      } catch (probe) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM'].includes(probe.code)) throw probe
      }
      if (timeoutMs === 0 || Date.now() >= deadline) {
        const message = 'Ledger is busy; preserving pending changes for retry. '
          + `Stop all writers and confirm the owner is gone before moving the lock directory ${lock}.`
        throw Object.assign(new Error(message), { code: 'EBUSY', path: lock })
      }
      Atomics.wait(pause, 0, 0, 10)
    }
  }
  try { return action() } finally {
    unlinkSync(join(lock, owner))
    rmdirSync(lock)
  }
}

export function readLedger(path) {
  let text
  try { text = readFileSync(path, 'utf8') } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  const value = JSON.parse(text)
  if (!object(value) || value.version !== 1) throw new Error('Unsupported ledger format')
  return value
}

// Ledger snapshots are plain JSON. Bound each allocation during routine writes
// and synchronous shutdown, including when a long field contains surrogate pairs.
export function writeJsonChunks(value, write, writeVersions) {
  const active = new Set()
  const limit = 32768
  let buffer = ''
  function flush() {
    if (buffer) write(buffer)
    buffer = ''
  }
  function append(text) {
    buffer += text
    if (buffer.length >= limit) flush()
  }
  function string(value) {
    if (value.length <= limit) return append(JSON.stringify(value))
    append('"')
    for (let start = 0; start < value.length;) {
      let end = Math.min(start + limit, value.length)
      if (end < value.length && /[\ud800-\udbff]/.test(value[end - 1])) end--
      append(JSON.stringify(value.slice(start, end)).slice(1, -1))
      start = end
    }
    append('"')
  }
  function visit(item) {
    if (typeof item === 'string') return string(item)
    if (item === null || typeof item !== 'object') return append(JSON.stringify(item) ?? 'null')
    if (active.has(item)) throw new TypeError('Circular ledger record')
    active.add(item)
    if (Array.isArray(item)) {
      append('[')
      for (let i = 0; i < item.length; i++) {
        if (i) append(',')
        visit(item[i])
      }
      append(']')
    } else {
      append('{')
      let comma = false
      for (const key of Object.keys(item)) {
        const child = item[key]
        if (child === undefined || typeof child === 'function' || typeof child === 'symbol') continue
        if (comma) append(',')
        comma = true
        string(key)
        append(':')
        if (writeVersions && item === value.pricingHistory && key === 'versions') {
          flush()
          writeVersions(() => { visit(child); flush() })
        } else visit(child)
      }
      append('}')
    }
    active.delete(item)
  }
  visit(value)
  flush()
}

// Only the writer holding the lock, after matching the exact disk revision,
// may copy the previously committed versions. Never load offsets from disk.
function copyPriceVersions(path, output, { offset, length }) {
  const input = openSync(path, 'r')
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024)
    for (let copied = 0; copied < length;) {
      const size = readSync(input, chunk, 0, Math.min(chunk.length, length - copied), offset + copied)
      if (!size) throw new Error('Incomplete ledger pricing history')
      writeFileSync(output, chunk.subarray(0, size))
      copied += size
    }
  } finally { closeSync(input) }
}

/** Flush the new file before replacement; never truncate the live copy. */
export function writeDurableJson(path, value, background) {
  const temp = `${path}.${process.pid}-${background?.lockId ?? randomUUID()}.tmp`
  let range
  const fd = openSync(temp, 'wx', 0o600)
  try {
    try {
      writeJsonChunks(value, chunk => writeFileSync(fd, chunk, 'utf8'), background && value.pricingHistory && (serialize => {
        const offset = fstatSync(fd).size
        if (background.reuse) copyPriceVersions(path, fd, background.reuse)
        else serialize()
        range = { offset, length: fstatSync(fd).size - offset }
      }))
      fsyncSync(fd)
    }
    finally { closeSync(fd) }
    // A Windows reader may still hold the target open. Retry only the
    // atomic replacement in the worker, without replaying or blocking the host.
    for (let attempt = 0; ; attempt++) {
      try { renameSync(temp, path); break }
      catch (error) {
        if (!background || attempt >= 3 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error
        Atomics.wait(pause, 0, 0, 10 * (2 ** attempt))
      }
    }
    // POSIX also requires the directory entry to be flushed after rename.
    // Windows does not support opening directories this way; the file was flushed above.
    if (process.platform !== 'win32') {
      const dir = openSync(dirname(path), 'r')
      try { fsyncSync(dir) }
      finally { closeSync(dir) }
    }
    return range
  } finally {
    try { unlinkSync(temp) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

export { readLedgerConfigBackup }

// Only source definitions from the secret-free config are retained. Restoring a
// gateway's original id also reconnects it to its existing credential-store key.
function removedQuotaSources(previous, config) {
  const gateway = cfg => Array.isArray(cfg?.gatewayQuotas?.sources) ? cfg.gatewayQuotas.sources.filter(object) : []
  const custom = cfg => Array.isArray(cfg?.customBalances) ? cfg.customBalances.filter(object) : []
  const identity = row => JSON.stringify([row.adapter ?? '', row.label ?? '', row.request?.url ?? '', row.request?.method ?? 'GET'])
  const collect = (list, key, includeEdits) => {
    const current = list(config), old = list(previous?.config), saved = list(previous?.quotaRecovery)
    const active = new Set(current.map(key)), unique = new Map()
    const removed = includeEdits || current.length < old.length ? old : []
    for (const source of [...removed, ...saved]) {
      const id = key(source)
      if (!active.has(id) && !unique.has(id)) unique.set(id, source)
    }
    return [...unique.values()].slice(0, 12)
  }
  const sources = collect(gateway, row => row.id, true), customBalances = collect(custom, identity, false)
  return sources.length || customBalances.length ? { gatewayQuotas: { sources }, customBalances } : null
}

/** Call under the ledger lock, using the same secret-free config as the ledger. */
export function writeLedgerConfigBackup(path, state, background) {
  const value = { version: 1, config: state.config, migrations: state.migrations ?? [] }
  let previous
  try { previous = readLedgerConfigBackup(path) }
  catch (error) { if (error.code) throw error } // A malformed backup can be replaced from a healthy ledger.
  const saved = previous?.quotaRecovery?.customBalances
  const cleanRecovery = Array.isArray(saved) ? saved.map(withoutRequestUserInfo) : []
  const recoveryChanged = cleanRecovery.some((row, index) => row !== saved[index])
  if (recoveryChanged) previous.quotaRecovery = { ...previous.quotaRecovery, customBalances: cleanRecovery }
  if (previous && !recoveryChanged && equal(previous.config, value.config) && equal(previous.migrations, value.migrations)) return
  const recovery = removedQuotaSources(previous, state.config)
  if (recovery) recovery.customBalances = recovery.customBalances.map(withoutRequestUserInfo)
  if (recovery) value.quotaRecovery = recovery
  if (recoveryChanged || !equal(previous, value)) writeDurableJson(`${path}.config-bak`, value, background)
}

export function writeLedger(path, state, backupHistory = false) {
  writeEncodedLedger(path, { ...state, pricingHistory: encodePricingHistory(state.pricingHistory) }, backupHistory)
}

export function writeEncodedLedger(path, state, backupHistory = false, background) {
  if (backupHistory) {
    try { copyFileSync(path, `${path}.pricing-history-v1.bak`, constants.COPYFILE_EXCL) }
    catch (error) { if (!['EEXIST', 'ENOENT'].includes(error.code)) throw error }
  }
  // Settings are recoverable even if power is lost during the following ledger write.
  writeLedgerConfigBackup(path, state, background)
  return writeDurableJson(path, state, background)
}

const empty = () => Object.fromEntries(fields.map(key => [key, 0]))
function add(target, values) {
  addAttempts(target, values)
  for (const key of fields) target[key] = (Number(target[key]) || 0) + (values[key] ?? 0)
}

/** Replay a priced call, not a snapshot: two equal calls are still two calls. */
export function applyAccount(state, entry) {
  if (entry.meter) {
    const { source, seq } = entry.meter
    if (!meterSource(source) || !Number.isSafeInteger(seq) || seq < 1) throw Error('Invalid metered call identity')
    if ((state.usageCursors?.[source] ?? 0) >= seq) return false
    state.usageCursors ??= {}
    state.usageCursors[source] = seq
    if (entry.skip) return true
  }
  const { date, sessionId, atMs, providerKey, values, planId } = entry
  if (!object(state.days[date])) state.days[date] = { date, ...empty(), byProviderModel: {}, sessions: [] }
  const day = state.days[date]
  recordQuote(day, entry)
  if (!Array.isArray(day.sessions)) day.sessions = []
  const containers = [day]
  if (typeof sessionId === 'string' && sessionId.length > 0) {
    let session = day.sessions.find(s => s.id === sessionId)
    if (!session) {
      session = { id: sessionId, at: atMs, ...empty(), byProviderModel: {} }
      day.sessions.push(session)
    }
    containers.push(session)
  }
  for (const container of containers) {
    add(container, values)
    container.byProviderModel ??= {}
    const bucket = container.byProviderModel[providerKey] ??= empty()
    add(bucket, values)
  }
  if (planId !== null) state.planHourBuckets = appendHourBucket(state.planHourBuckets, planId, atMs,
    totalUsageTokens(values), values.cost)
  return true
}

/** Three-way merge for settings and maintenance; unchanged local fields retain disk values. */
function merge(base, local, disk, numeric = false) {
  if (equal(local, base)) return clone(disk)
  if (equal(disk, base) || equal(local, disk)) return clone(local)
  if (object(local) && object(disk)) {
    const out = {}
    for (const key of new Set([...Object.keys(base ?? {}), ...Object.keys(local), ...Object.keys(disk)])) {
      if (!safe(key)) continue
      const value = merge(base?.[key], local[key], disk[key], numeric && (object(local[key]) || fields.includes(key) || key === 'tokens' || key === 'unknown' || key === 'unpriced'))
      if (value !== undefined) out[key] = value
    }
    return out
  }
  if (numeric && typeof local === 'number' && typeof disk === 'number') {
    return Math.max(0, disk + local - (Number(base) || 0))
  }
  return clone(local)
}

const sessionMap = day => Object.fromEntries((day?.sessions ?? []).filter(s => safe(s.id)).map(s => [s.id, s]))
function rowDelta(current, previous) {
  const delta = Object.fromEntries(fields.map(field => [field, Math.max(0, (current[field] ?? 0) - (previous?.[field] ?? 0))]))
  addAttempts(delta, current)
  return addAttempts(delta, previous, -1)
}

function mergeDays(base, local, disk) {
  const out = {}
  for (const date of new Set([...Object.keys(local), ...Object.keys(disk)])) {
    if (!safe(date)) continue
    const b = base[date], l = local[date], d = disk[date]
    // A local row untouched since the baseline may still carry frozen FX amounts
    // backfilled in memory only; adopt the disk row but merge that backfill in.
    if (equalWithoutFrozen(b, l)) { if (d !== undefined) out[date] = mergeFrozenRow(clone(d), b, l); continue }
    if (!l || !d) { if (l) out[date] = clone(l); continue }
    if (equal(l, d)) { out[date] = clone(d); continue }
    const merged = merge(b, l, d, true)
    const bs = sessionMap(b), ls = sessionMap(l), ds = sessionMap(d)
    const sessions = merge(bs, ls, ds, true)
    // Rebase aggregate deltas instead of rebuilding totals from the retained
    // sessions. Identical numbers can describe different imported sessions.
    // Subtract only after reconciling overlapping session changes. Otherwise
    // removing the same session in both branches can temporarily go below zero.
    const removals = []
    const adjustAttempts = (target, plus, minus) => {
      if (plus?.attempts) addAttempts(target, plus)
      if (minus?.attempts) removals.push([target, minus])
    }
    const totals = (base, local, disk, target = {}) => {
      for (const key of fields) target[key] = (disk?.[key] ?? 0) + (local?.[key] ?? 0) - (base?.[key] ?? 0)
      delete target.attempts
      adjustAttempts(target, disk, base)
      adjustAttempts(target, local)
      return target
    }
    totals(b, l, d, merged)
    merged.byProviderModel = {}
    for (const key of new Set([...Object.keys(b?.byProviderModel ?? {}), ...Object.keys(l.byProviderModel ?? {}), ...Object.keys(d.byProviderModel ?? {})])) {
      if (safe(key)) merged.byProviderModel[key] = totals(b?.byProviderModel?.[key], l.byProviderModel?.[key], d.byProviderModel?.[key])
    }
    // A date repair may remove a session while another host adds calls to
    // it. Keep those new calls on the original date, with their model rows.
    // Otherwise the day keeps the numeric delta but loses its session owner.
    for (const id of new Set([...Object.keys(bs), ...Object.keys(ls)])) {
      const before = bs[id], left = ls[id], right = ds[id]
      if (equal(before, left) || equal(before, right)) continue
      if (before && Boolean(left) !== Boolean(right)) {
        const surviving = left ?? right
        const added = rowDelta(surviving, before)
        if (added.calls > 0 || added.attempts) {
          const models = {}
          for (const [key, bucket] of Object.entries(surviving.byProviderModel ?? {})) {
            const delta = rowDelta(bucket, before.byProviderModel?.[key])
            if (delta.calls > 0 || delta.attempts) models[key] = delta
          }
          sessions[id] = { ...surviving, ...added, byProviderModel: models }
          if (!added.attempts) delete sessions[id].attempts
        } else delete sessions[id]
      }
      // Replace both branches' session deltas with the single merged delta.
      // Aggregate-only usage outside those sessions remains in the totals.
      const retained = sessions[id]
      const reconcile = (target, baseRow, localRow, diskRow, mergedRow) => {
        adjustAttempts(target, mergedRow, localRow)
        adjustAttempts(target, baseRow, diskRow)
        for (const field of fields) target[field] += (mergedRow?.[field] ?? 0) + (baseRow?.[field] ?? 0)
          - (localRow?.[field] ?? 0) - (diskRow?.[field] ?? 0)
      }
      reconcile(merged, before, left, right, retained)
      const keys = new Set([before, left, right].flatMap(row => Object.keys(row?.byProviderModel ?? {})))
      for (const key of keys) {
        if (safe(key) && merged.byProviderModel[key]) reconcile(merged.byProviderModel[key],
          before?.byProviderModel?.[key], left?.byProviderModel?.[key], right?.byProviderModel?.[key], retained?.byProviderModel?.[key])
      }
    }
    for (const [target, row] of removals) addAttempts(target, row, -1)
    for (const container of [merged, ...Object.values(merged.byProviderModel)]) {
      for (const key of fields) container[key] = Math.max(0, container[key])
    }
    merged.sessions = Object.values(sessions).sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    out[date] = merged
  }
  return out
}

function mergeSamples(base, local, disk, now) {
  const out = {}
  for (const provider of new Set([...Object.keys(local), ...Object.keys(disk)])) {
    if (!safe(provider)) continue
    out[provider] = {}
    for (const window of new Set([...Object.keys(local[provider] ?? {}), ...Object.keys(disk[provider] ?? {})])) {
      if (!safe(window)) continue
      const byTime = list => Object.fromEntries((Array.isArray(list) ? list : []).filter(s => s && Number.isFinite(s.t)).map(s => [s.t, s]))
      const samples = merge(byTime(base[provider]?.[window]), byTime(local[provider]?.[window]), byTime(disk[provider]?.[window]))
      out[provider][window] = Object.values(samples).filter(s => s.t >= now - PLAN_SAMPLE_MAX_AGE_MS)
        .sort((a, b) => a.t - b.t).slice(-PLAN_SAMPLE_CAP)
    }
  }
  return out
}

// Replay pending calls into both the baseline and current disk snapshot. The
// remaining local-versus-baseline diff contains only edits/imports/repairs, so
// repeated flushes cannot add an already committed call or hourly bucket twice.
export function mergeLedger(base, local, disk, pending, now = Date.now(), hourRepairs = [], options = {}) {
  // 快路径:调用方持有的 local 若是自建快照(snapshot()),可把所有权移交给合并结果,
  // 省掉一次全账本 structuredClone;本进程缓存与磁盘同版本时 disk === base,
  // 两条基线初始值一致,共享同一份克隆(pending 只重放一次)。
  const ownLocal = options.ownLocal === true
  const sameDisk = disk !== undefined && disk === base
  const b = cloneLedgerSnapshot(base)
  const d = sameDisk ? b : cloneLedgerSnapshot(disk ?? base)
  const l = ownLocal ? local : cloneLedgerSnapshot(local)
  // Only the host that saw a new, empty ledger can propose an initial wallet
  // price. Inspect the other host before replaying local pending calls into d.
  const localWallet = l.pricingHistory?.changes?.wallet, diskWallet = d.pricingHistory?.changes?.wallet
  const peer = localWallet && !diskWallet ? d : diskWallet && !localWallet ? l : null
  const localBilled = !!localWallet && Object.keys(l.days).length > 0
  const diskBilled = !!diskWallet && Object.keys(d.days).length > 0
  const peerBilled = peer && Object.keys(peer.days).length > 0
  // An explicit default has no numeric diff. Prefer a manual choice, then
  // the first persisted wallet. Never merge numbers across two currencies.
  let initialTable
  if (!b.pricingHistory?.changes?.wallet && (localWallet || diskWallet)) {
    if (l.migrations?.includes(MANUAL_INITIAL_PRICING)) initialTable = l.config
    else if (d.migrations?.includes(MANUAL_INITIAL_PRICING) || (localWallet && diskWallet)) initialTable = d.config
  }
  // The baseline is our last known persisted state, but frozen FX fields can have
  // been backfilled in memory only; never let that backfill look like stale data.
  alignFrozenBaseline(b.days, d.days)
  const localReset = !equal(l.historyReset, b.historyReset)
  const remoteReset = !equal(d.historyReset, b.historyReset)
  const adoptRemoteReset = remoteReset && !localReset
  const reset = localReset ? l.historyReset : d.historyReset
  if (localReset || remoteReset) {
    for (const state of [b, ...(localReset ? [d] : [l])]) {
      state.days = {}; state.planSamples = {}; state.planHourBuckets = {}; state.balanceRef = null
    }
  }
  for (const entry of pending) {
    if (adoptRemoteReset && entry.recordedAt <= (reset?.at ?? 0)) continue
    // An in-flight writer may be rebasing calls received after dispatch.
    // Only keep calls that still belong to the new baseline for its next save.
    options.retainedPending?.push(entry)
    applyAccount(b, entry)
    if (d !== b) applyAccount(d, entry)
  }
  if (adoptRemoteReset) {
    // The local cursor already covers pending calls. Reuse the replayed
    // baseline so those calls cannot look like local deletions after a reset.
    l.days = b.days
    l.planHourBuckets = b.planHourBuckets
  }
  const out = {
    version: 1,
    // Only completed writes issue receipts. A stale host's local history
    // must never evict the most recent transactions from the bounded log.
    writeReceipts: cleanWriteReceipts(d.writeReceipts),
    config: mergeRuntimeConfig(b.config, l.config, d.config, initialTable),
    days: mergeDays(b.days, l.days, d.days),
    balanceRef: equal(b.balanceRef, l.balanceRef) ? d.balanceRef
      : equal(b.balanceRef, d.balanceRef) ? l.balanceRef
        // Explicit account/credential resets must not resurrect an older disk baseline.
        // Concurrent reset versus new sample is also incomparable; establish a fresh baseline.
        : l.balanceRef == null || d.balanceRef == null ? null
          : (d.balanceRef?.at ?? 0) > (l.balanceRef?.at ?? 0) ? d.balanceRef : l.balanceRef,
    migrations: [...new Set([...(d.migrations ?? []), ...(l.migrations ?? [])])],
    planSamples: mergeSamples(b.planSamples, l.planSamples, d.planSamples, now),
    planHourBuckets: pruneHourBuckets(merge(b.planHourBuckets, l.planHourBuckets, d.planHourBuckets, true), now),
    openrouterPriceHashes: merge(b.openrouterPriceHashes, l.openrouterPriceHashes, d.openrouterPriceHashes),
    pricingHistory: mergePricingHistory(l.pricingHistory, d.pricingHistory),
    historyReset: reset ?? null,
  }
  // A losing wallet may already have billed calls. Keep its time interval
  // and apply the winner prospectively, without rewriting the recorded days.
  if (initialTable && localWallet && diskWallet && !diskBilled && (localBilled || initialTable === l.config)) {
    out.pricingHistory.changes.wallet = localWallet
  }
  const wallet = out.pricingHistory?.changes?.wallet
  if (peer && wallet?.at === 0 && Number.isFinite(wallet.selectedAt) && !localBilled && !diskBilled) {
    if (out.pricingHistory.versions[wallet.version]?.prices?.currency !== out.config.prices?.currency) {
      delete out.pricingHistory.changes.wallet
    } else if (peerBilled) {
      out.pricingHistory.changes.wallet = { ...wallet, at: wallet.selectedAt }
    }
  }
  if (initialTable) advancePricingHistory(out.pricingHistory, out.config, now)
  const cursors = cleanUsageCursors(l.usageCursors)
  for (const [key, value] of Object.entries(cleanUsageCursors(d.usageCursors))) cursors[key] = Math.max(cursors[key] ?? 0, value)
  if (Object.keys(cursors).length) out.usageCursors = cursors
  const providerHashes = merge(b.providerPriceHashes, l.providerPriceHashes, d.providerPriceHashes)
  if (providerHashes && Object.keys(providerHashes).length) out.providerPriceHashes = providerHashes
  const dates = Object.keys(out.days).sort()
  const keep = Math.max(7, Math.min(3650, Number(out.config.historyDays) || 180))
  while (dates.length > keep) delete out.days[dates.shift()]
  if (repairDailySessionTotals(out.days).includes(out.balanceRef?.date)) out.balanceRef = null
  applyPlanHourRepairs(out, hourRepairs)
  return out
}

/** A complete replay must still match the merged ledger under the write lock. */
export function applyPlanHourRepairs(state, repairs) {
  const sameUsage = (left, right) => fields.filter(key => key !== 'apiCost').every(key =>
    Math.abs((Number(left?.[key]) || 0) - (Number(right?.[key]) || 0)) < 1e-9)
  for (const repair of repairs) {
    if (planUsageFingerprint(state.config) !== repair.fingerprint || !equal(state.historyReset ?? null, repair.historyReset)) continue
    const actual = state.days?.[repair.date], expected = repair.expected
    if (!actual || !sameUsage(actual, expected)) continue
    const keys = new Set([...Object.keys(actual.byProviderModel ?? {}), ...Object.keys(expected.byProviderModel ?? {})])
    if ([...keys].some(key => !sameUsage(actual.byProviderModel?.[key], expected.byProviderModel?.[key]))) continue
    for (const id of new Set([...Object.keys(state.planHourBuckets ?? {}), ...Object.keys(repair.buckets)])) {
      if (!safe(id)) continue
      const current = state.planHourBuckets?.[id] ?? {}
      const before = Object.fromEntries(Object.entries(current).filter(([hour]) => +hour >= repair.start && +hour < repair.end))
      const after = repair.buckets[id] ?? {}
      if (equal(before, after)) continue
      state.planHourBuckets[id] = { ...Object.fromEntries(Object.entries(current).filter(([hour]) => +hour < repair.start || +hour >= repair.end)), ...after }
      // A changed local baseline must not turn old usage into a new per-1% sample.
      if (state.planSamples) delete state.planSamples[id]
    }
  }
}

export function mergeRuntimeConfig(base, local, persisted, selected) {
  const result = merge(base, local, persisted)
  // A stale client or a pre-upgrade snapshot must not undo a dismissal.
  if (result && [base, local, persisted].some(config => config?.chesoDismissed === true)) result.chesoDismissed = true
  const unit = config => config?.prices?.currency ?? 'USD'
  if (!base?.prices || !local?.prices || !persisted?.prices || unit(local) === unit(persisted)) return result
  // A simultaneous edit in the original unit must stay with its entire table.
  // Combining numbers field by field across units silently changes their value.
  // Provider-specific tables and unrelated settings still merge independently.
  const unchangedUnit = unit(local) === unit(base) ? local : persisted
  const changedUnit = unchangedUnit === local ? persisted : local
  const edited = !equal(unchangedUnit.prices.default, base.prices.default) || !equal(unchangedUnit.prices.models, base.prices.models)
  const original = selected ?? (edited ? unchangedUnit : changedUnit)
  for (const key of ['currency', 'default', 'models']) {
    if (Object.hasOwn(original.prices, key)) result.prices[key] = clone(original.prices[key])
    else delete result.prices[key]
  }
  for (const key of ['pricingCurrency', 'priceSource', 'fetchedAt']) result[key] = original[key]
  return result
}
