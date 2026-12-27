/** DSH side of the local billion-context metering bridge. No inference or HTTP polling. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { billionVersionSupported } from './billion-context-compatibility.js'
import { installBillionAuto } from './billion-context-auto.js'
import { journalInfoAsync, archiveUsageJournals, notifyJournalChange } from './journal-storage.js'
import { createBillionInventory } from './billion-context-inventory.js'
import { createBillionPeerLookup, hasBillionPeer } from './billion-context-peer.js'
import { ledgerLockOwner } from './ledger-lock-owner.js'
import { maintainBillionStorage, readBillionStreamArchive } from './billion-context-storage.js'
import { billionRoot, billionSessionKey, billionStreamPath, writeBillionJson, readBillionJson, listBillionFiles, iterateBillionCalls, readBillionStreamAsync,
  readBillionStreamFileAsync, billionAttempt, billionReportedUsage, billionProvider, usageOnly, usageBuckets, usageSignature, validUsage, validSessionId, billionCoverage, billionCoverageIndex, billionCoverageFromCounts, billionHostMeter, checkedBillionCoverage } from './billion-context-history.js'

const bridgeKey = Symbol.for('dsh-cost-meter.billion-context.v1'), bridges = new WeakMap()
// The transport receipt is durable before the agent accepts the response.
// Peers and restarts respect the same deadline if the step owner disappears.
const STEP_SETTLEMENT_MS = 30_000
const waitingForStep = stream => Number.isFinite(stream?.settleAfter) && stream.settleAfter > Date.now()
const plainId = value => typeof value === 'string' ? value.slice(0, 200) : ''
function stepIdentity(ctx, id) {
  try {
    const records = ctx?.get?.('sessions')?.get?.(id)?.snapshotEvents?.() ?? []
    let turn = null, step = null
    for (let i = records.length - 1; i >= 0; i--) {
      const row = records[i]
      if (row.type === 'step/start') { turn = row.data?.turn; step = row.data?.step; break }
      if (row.type === 'turn/start') { turn = row.data?.turn; break }
    }
    return { turn: Number.isSafeInteger(turn) && turn >= 0 ? turn : null, step: Number.isSafeInteger(step) && step >= 0 ? step : null }
  } catch { return { turn: null, step: null } }
}
export function installBillionContextBilling(ctx, ledger) {
  if (!ledger.path) return null
  const root = billionRoot(ledger.path), scope = new AsyncLocalStorage(), streams = new Map(), groups = new Map(), files = new Map()
  const retries = new Map(), pendingSettlements = new Set()
  const dirtyStreams = new Map(), retryStreams = new Map(), retryArchives = new Map(), inventory = createBillionInventory(ledger.path)
  const peerLookup = createBillionPeerLookup(ctx)
  let peerPresent = hasBillionPeer(ctx)
  const writer = { ...JSON.parse(ledgerLockOwner()), pid: process.pid }
  const lifetime = new AbortController(), queued = new Set()
  let stopped = false, pending = null, peerPending, releaseAuto
  const status = { protocol: 1, requests: 0, unreported: 0, partial: 0, uncovered: 0, connected: false, failed: false,
    detected: false, version: '', compatibility: 'unknown', noticeId: '', unresolved: 0 }
  const warned = new Set()
  const applyCoverage = (stream, coverage) => {
    coverage = checkedBillionCoverage(stream, coverage)
    stream.coverage = coverage
    if (coverage.mode !== 'proxy') { stream.covered = false; stream.hostSuppressed = true }
    if (coverage.mode === 'unresolved' && !warned.has(stream.streamId)) {
      warned.add(stream.streamId); status.unresolved++; status.uncovered++
    } else if (coverage.mode !== 'unresolved' && warned.delete(stream.streamId)) status.unresolved--
  }
  const importHost = stream => {
    if (checkedBillionCoverage(stream, stream.coverage)?.mode !== 'host' || !validUsage(stream.reported)) return
    const meter = billionHostMeter(stream)
    if ((ledger.usageCursors?.[meter.source] ?? 0) >= meter.seq) return
    if (stream.startedAtMs <= (ledger.historyReset?.at ?? 0)) ledger.advanceUsageCursor(meter)
    else ledger.account(usageBuckets(stream.reported), stream.model, stream.sessionId, stream.startedAtMs, stream.provider, meter, undefined, undefined, billionAttempt(stream))
  }
  const notice = reason => {
    status.compatibility = billionVersionSupported(status.version) === false ? 'needs_update' : reason
    status.noticeId = status.compatibility + ':' + (status.version || 'unknown')
  }
  const ready = () => {
    status.connected = true
    if (billionVersionSupported(status.version) === false) notice('needs_update')
    else { status.compatibility = 'ready'; status.noticeId = '' }
  }
  const refreshPeer = (force = false) => {
    if (stopped) return Promise.resolve()
    if (force) peerLookup.invalidate()
    if (peerPending) return peerPending
    peerPending = Promise.resolve().then(async () => {
      const peer = await peerLookup.read()
      if (stopped || peer === undefined) return
      if (!peer) {
        if (status.detected) { status.detected = false; status.version = ''; status.compatibility = 'unknown'; status.noticeId = ''; status.connected = false }
        return
      }
      status.detected = true
      const version = typeof peer.version === 'string' ? peer.version.slice(0, 100) : ''
      if (version !== status.version) {
        const upgrading = !!status.version
        status.version = version
        if (upgrading) { status.connected = false; status.compatibility = 'unknown'; status.noticeId = '' }
        else if (status.noticeId) notice(status.compatibility)
      }
      if (billionVersionSupported(version) === false) notice('needs_update')
    }).catch(() => {}).finally(() => { peerPending = null })
    return peerPending
  }
  const save = stream => {
    if (!stream.groups.length) return
    const metadata = structuredClone({
      protocol: 1, streamId: stream.streamId, sessionId: stream.sessionId, model: stream.model, provider: stream.provider,
      turn: stream.turn, step: stream.step, startedAtMs: stream.startedAtMs, covered: stream.covered ?? stream.lastAck === true,
      finished: !!stream.finishedAt, policies: stream.policies,
      ...(stream.finishedAt ? {} : { writer }),
      hostEligible: stream.hostEligible === true, ...billionAttempt(stream),
      ...(stream.settleAfter ? { settleAfter: stream.settleAfter } : {}),
      ...(stream.reported ? { reported: stream.reported } : {}), sourceSeqs: stream.sourceSeqs,
      ...(stream.coverage ? { coverage: stream.coverage, hostSuppressed: stream.hostSuppressed === true } : {}),
    })
    writeBillionJson(billionStreamPath(root, stream.sessionId, stream.streamId), metadata)
    stream.persisted = metadata
    dirtyStreams.set(stream.streamId, { path: billionStreamPath(root, stream.sessionId, stream.streamId), key: billionSessionKey(stream.sessionId), sessionId: stream.sessionId })
    if (stream.finishedAt) {
      notifyJournalChange(root)
    }
  }
  const ingest = (sessionId = null) => {
    if (stopped) return Promise.resolve()
    if (sessionId === null) queued.clear()
    if (!queued.has(null)) queued.add(sessionId)
    if (pending) return pending
    pending = (async () => {
      while (queued.size && !stopped) {
        const [target] = queued
        queued.delete(target)
        ledger.refresh()
        let work = 0, failed = false
        const legacyCoverage = new Map(), legacyStreams = new Map(), legacyStats = new Map(), archives = new Map()
        const key = target === null ? null : billionSessionKey(target)
        const found = key ? { calls: await inventory.callsFor(key, lifetime.signal), streams: [], archives: [] }
          : await inventory.poll(lifetime.signal)
        const callFiles = found.calls
        if (stopped) return
        const candidates = new Map(retryStreams)
        for (const [id, file] of dirtyStreams) if (!key || file.key === key) { candidates.set(file.path, file); dirtyStreams.delete(id) }
        for (const file of found.streams) candidates.set(file.path, file)
        if (found.retained) {
          for (const path of files.keys()) if (!found.retained.has(path)) files.delete(path)
          for (const path of retryStreams.keys()) if (!found.retained.has(path)) retryStreams.delete(path)
          for (const path of retryArchives.keys()) if (!found.retained.has(path)) retryArchives.delete(path)
        }
        for (const file of found.archives) retryArchives.set(file.path, file)
        for (const file of retryArchives.values()) {
          if (key && file.key !== key) continue
          if (stopped) return
          try {
            if (!files.has(file.path)) {
              for (const stream of await readBillionStreamArchive(file, lifetime.signal)) { applyCoverage(stream, stream.coverage); importHost(stream) }
              files.set(file.path, { archived: true })
            }
            retryArchives.delete(file.path)
          } catch (error) { if (error.code === 'ENOENT') retryArchives.delete(file.path); else failed = true }
        }
        // A completed stream can legitimately contain zero proxy call rows.
        // Discover its once-per-stream fallback independently of the call journal.
        for (const file of candidates.values()) {
          if (key && file.key !== key) continue
          if (stopped) break
          retryStreams.set(file.path, file)
          try {
            const cached = files.get(file.path)
            const owned = streams.get(basename(file.path, '.json'))
            let stream, info
            if (owned) {
              // Reuse only the successfully saved snapshot. Reading our active
              // file asynchronously can hold it open across a Windows rename.
              stream = owned.persisted
              if (!stream?.finished) continue
              if (cached?.snapshot === stream) { retryStreams.delete(file.path); continue }
            } else {
              try { info = await lstat(file.path) } catch (error) { if (error.code === 'ENOENT') { retryStreams.delete(file.path); continue }; throw error }
              if (!info.isFile() || info.isSymbolicLink()) { retryStreams.delete(file.path); continue }
              if (cached?.size === info.size && cached?.mtime === info.mtimeMs) { retryStreams.delete(file.path); continue }
              stream = await readBillionStreamFileAsync(file, lifetime.signal)
            }
            if (!stream) { retryStreams.delete(file.path); continue }
            if (!stream?.finished || waitingForStep(stream)) { retryStreams.set(file.path, file); continue }
            if (!stream.coverage) {
              if (!legacyStreams.has(stream.sessionId)) legacyStreams.set(stream.sessionId, new Map())
              legacyStreams.get(stream.sessionId).set(stream.streamId, stream)
              if (info) legacyStats.set(file.path, info)
              continue
            }
            applyCoverage(stream, stream.coverage)
            importHost(stream)
            files.set(file.path, owned ? { snapshot: stream } : { size: info.size, mtime: info.mtimeMs })
            retryStreams.delete(file.path)
          } catch { failed = true }
        }
        for (const [id, snapshots] of legacyStreams) {
          let coverage
          try { coverage = await billionCoverageIndex(ledger.path, id, lifetime.signal, snapshots) }
          catch { failed = true; continue }
          // Keep this partial index local: a journal may include streams outside
          // this poll's changed directories, or a stream written during the poll.
          for (const stream of snapshots.values()) {
            if (stopped) return
            const path = billionStreamPath(root, id, stream.streamId)
            try {
              const previous = legacyStats.get(path)
              applyCoverage(stream, coverage.get(stream.streamId) ?? billionCoverageFromCounts(stream))
              // Existing receipts and immutable call journals retain this attribution.
              // Archiving persists derived coverage before removing a legacy stream.
              if (previous) {
                files.set(path, { size: previous.size, mtime: previous.mtimeMs })
              } else {
                files.set(path, { snapshot: stream })
              }
              importHost(stream)
              retryStreams.delete(path)
            } catch { failed = true }
          }
        }
        for (const file of callFiles) {
          if (stopped) break
          try {
            let info
            try { info = await journalInfoAsync(file.path) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
            const cached = files.get(file.path)
            if (cached?.size === info.size && cached?.mtime === info.mtimeMs) continue
            let offset = cached?.offset <= info.size ? cached.offset : 0, blocked = false
            const prepared = new Map()
            for await (const item of iterateBillionCalls(file, offset, lifetime.signal)) {
              if (stopped) break
              const row = item.row
              const meter = { source: row.source + ':' + file.key, seq: row.seq }
              // The stream inventory independently recovers host fallback. For
              // receipted journal rows only the diagnostic counters need replay.
              if ((ledger.usageCursors?.[meter.source] ?? 0) < meter.seq) {
                const owned = streams.get(row.streamId)
                const stream = prepared.get(row.streamId) ?? (owned ? owned.persisted : await readBillionStreamAsync(ledger.path, row, archives, lifetime.signal))
                if (!stream || !stream.finished || waitingForStep(stream)) { blocked = true; break }
                if (!prepared.has(row.streamId)) {
                  const originalCoverage = stream.coverage
                  if (!originalCoverage && !legacyCoverage.has(stream.sessionId)) legacyCoverage.set(stream.sessionId, await billionCoverageIndex(ledger.path, stream.sessionId, lifetime.signal))
                  applyCoverage(stream, originalCoverage ?? legacyCoverage.get(stream.sessionId).get(stream.streamId) ?? billionCoverageFromCounts(stream))
                  importHost(stream)
                  prepared.set(row.streamId, stream)
                }
                const reset = ledger.historyReset?.at ?? 0
                if (!row.usage || row.startedAtMs <= reset || stream.policies?.[row.groupId] === 'fallback') ledger.advanceUsageCursor(meter)
                else ledger.account(usageBuckets(row.usage), row.model, row.sessionId, row.startedAtMs, billionProvider(row, stream), meter, undefined, undefined, billionAttempt(stream, row))
              }
              offset = item.offset
              status.requests++
              if (!row.usage) status.unreported++
              else if (!row.complete) status.partial++
              if (++work >= 5000) break
            }
            files.set(file.path, { offset, size: blocked || offset < info.size && work >= 5000 ? -1 : info.size, mtime: info.mtimeMs })
            if (work >= 5000) break
          } catch { failed = true }
        }
        if (work >= 5000 && !stopped) {
          queued.add(target)
          await new Promise(resolve => setImmediate(resolve))
        }
        status.failed = failed
      }
    })().catch(() => { status.failed = true }).finally(() => { pending = null })
    return pending
  }
  const api = {
    adapterStatus(version, reason) {
      status.detected = true; status.version = typeof version === 'string' ? version.slice(0, 100) : ''
      status.connected = false; notice(reason)
    },
    unsupported({ changed = true, missing = false } = {}) { const current = scope.getStore(); if (current) { current.lastAck = false; current.lastGroup = null; current.probeUnavailable = !changed; status.connected = false; status.uncovered++; if (changed) notice('changed'); else if (missing && status.detected && status.compatibility !== 'changed') notice('bridge_missing') } },
    begin(url) {
      const current = scope.getStore()
      if (!current || stopped || !validSessionId(current.sessionId)) return
      if (ledger.config?.billionContextEnabled === false && !current.groups.length) return
      let address
      try { address = new URL(url) } catch { return }
      const local = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(address.hostname)
      if (!local || !address.pathname.startsWith('/bili/')) {
        if (/\/(chat\/completions|responses(?:\/compact)?|messages)$|:(?:generateContent|streamGenerateContent)$/.test(address.pathname)) { current.lastAck = false; current.lastGroup = null }
        return
      }
      if (current.groups.length >= 64) { current.lastAck = false; current.lastGroup = null; return }
      if (!current.groups.length) {
        Object.assign(current, stepIdentity(ctx, current.sessionId))
        const retry = retries.get(current.sessionId)
        if (retry && !current.auxiliary && (current.turn == null || current.turn === retry.turn)
            && (current.step == null || current.step === retry.step)) {
          Object.assign(current, retry, { retry: true })
        }
        // Retain completed contexts briefly so the host's final message can link its exact sequence.
        for (const [id, item] of streams) if (streams.size >= 2048 || item.finishedAt && Date.now() - item.finishedAt > 300000) {
          streams.delete(id); for (const group of item.groups) groups.delete(group)
        }
        streams.set(current.streamId, current)
      }
      const groupId = randomUUID()
      current.groups.push(groupId); current.lastGroup = groupId; groups.set(groupId, current)
      save(current)
      writeBillionJson(join(root, 'groups', groupId + '.json'), { protocol: 1, groupId, streamId: current.streamId, sessionId: current.sessionId })
      return groupId
    },
    ack(groupId, acknowledged, { transient = false } = {}) {
      const current = groups.get(groupId)
      if (!current) return
      current.lastAck = acknowledged === true
      if (acknowledged) ready()
      else if (!transient) notice('bridge_missing')
      else current.probeUnavailable = true
      try { save(current) } catch { status.failed = true }
    },
    createScope(options, startedAtMs) {
      if (!enableBridge()) return
      const current = { streamId: randomUUID(), sessionId: options?.sessionId, model: plainId(options?.model), provider: plainId(options?.provider),
        startedAtMs, auxiliary: !!options?.purpose, groups: [], policies: {}, sourceSeqs: [], lastAck: false }
      let deadlineTimer
      const settle = outcome => {
        if (!pendingSettlements.delete(settle)) return true
        clearTimeout(deadlineTimer)
        delete current.settleAfter
        try {
          if (outcome?.failed) current.failed = true
          if (outcome?.retry) current.retry = true
          save(current)
          void ingest(current.sessionId)
        } catch {
          // The first saved snapshot remains importable at the deadline.
          status.failed = true
        }
        return true
      }
      return {
        get settle() { return pendingSettlements.has(settle) ? settle : undefined },
        run: operation => scope.run(current, operation),
        observe: usage => { if (validUsage(usageOnly(usage))) current.reported = usageOnly(usage) },
        async finish(usage, attempt) {
          if (attempt?.failed) current.failed = true
          await refreshPeer()
          if (usage) current.reported = usageOnly(usage)
          if (status.detected && !status.connected && !current.probeUnavailable && current.groups.length === 0 && current.reported) notice('bridge_missing')
          // The original proxy can finish persistence after ending the HTTP body.
          // Leave time for that completion receipt before choosing host fallback.
          const deadline = Date.now() + 1500
          for (const groupId of current.groups) {
            let receipt
            do {
              try { receipt = readBillionJson(join(root, 'groups', groupId + '.status.json')) } catch {}
              if (receipt?.complete || Date.now() >= deadline) break
              await new Promise(resolve => setTimeout(resolve, 25))
            } while (!stopped)
            current.policies[groupId] = receipt?.complete && !receipt.failed ? 'full' : usage ? 'fallback' : 'partial'
            if (current.policies[groupId] !== 'full') status.uncovered++
          }
          current.covered = current.lastAck === true && current.policies[current.lastGroup] !== 'fallback'
          current.hostEligible = current.covered
          current.finishedAt = Date.now()
          let saved = true
          try {
            if (current.covered) applyCoverage(current, await billionCoverage(ledger.path, current, files))
            if (attempt?.waitForStep && !stopped && !current.auxiliary && !current.failed && !current.settled
                && current.groups.length && usage && (current.covered || current.hostSuppressed)) {
              current.settleAfter = Date.now() + STEP_SETTLEMENT_MS
            }
            save(current)
          } catch {
            delete current.settleAfter
            saved = false; current.covered = false; current.lastAck = false
            delete current.coverage; current.hostSuppressed = false; current.hostEligible = false
            // A later host event must not resurrect full proxy import after host fallback billing.
            for (const groupId of current.groups) current.policies[groupId] = 'fallback'
            status.uncovered++
          }
          if (current.settleAfter) {
            pendingSettlements.add(settle)
            deadlineTimer = setTimeout(settle, STEP_SETTLEMENT_MS)
            deadlineTimer.unref?.()
            return true
          }
          if (current.groups.length) {
            const recovering = !!pending
            const applied = ingest(current.sessionId)
            // The finished live record is already durable. Its response must not
            // wait for an unrelated historical recovery already in progress.
            if (!recovering) await applied
          }
          if (!saved) status.failed = true
          return current.covered || saved && current.hostSuppressed === true
        },
      }
    },
    // A removed plugin can still have pending receipts from an earlier launch.
    ingest: () => !stopped && ledger.config?.billionContextEnabled !== false ? ingest() : Promise.resolve(),
    syncHooks: enableBridge,
    refreshPeer,
    status: () => ledger.config?.billionContextEnabled === false ? undefined : { ...status, ...(status.unresolved ? { noticeId: 'usage_missing:' + status.unresolved } : {}) },
    dispose() {
      if (stopped) return
      for (const settle of pendingSettlements) settle()
      stopped = true; lifetime.abort(); queued.clear(); peerLookup.dispose(); releaseAuto?.()
      if (globalThis[bridgeKey] === api) delete globalThis[bridgeKey]
      scope.disable()
      return pending
    },
  }
  // New requests use native accounting as soon as the setting is switched off.
  // Let requests that already have a reservation finish on their original bridge.
  function enableBridge() {
    if (stopped) return false
    if (!peerPresent || ledger.config?.billionContextEnabled === false) {
      if (releaseAuto && ![...streams.values()].some(stream => stream.groups.length && !stream.finishedAt)) {
        releaseAuto()
        releaseAuto = undefined
        if (globalThis[bridgeKey] === api) delete globalThis[bridgeKey]
      }
      return false
    }
    if (!releaseAuto) {
      try { writeBillionJson(join(dirname(ledger.path), 'billion-context-bridge.json'), { protocol: 1, root }) }
      catch { return false }
      globalThis[bridgeKey] = api
      releaseAuto = installBillionAuto()
    }
    return true
  }
  bridges.set(ledger, api)
  ctx.on('plugin-manager/changed', () => {
    peerLookup.invalidate()
    peerPresent = hasBillionPeer(ctx)
    enableBridge()
    void refreshPeer()
  })
  let nextRecovery = Date.now() + 30_000, nextMaintenance = Date.now() + 120_000
  const timer = setInterval(() => {
    const now = Date.now()
    const previous = peerPresent
    peerPresent = hasBillionPeer(ctx)
    if (enableBridge() || previous !== peerPresent) void refreshPeer()
    if (ledger.config?.billionContextEnabled !== false) {
      if (!pending && now >= nextRecovery) {
        nextRecovery = now + (status.detected ? 3000 : 60_000)
        void ingest()
      }
    }
    if (now >= nextMaintenance) {
      nextMaintenance = now + 3600_000
      void archiveUsageJournals(ledger.path)
      void maintainBillionStorage(ledger.path, ledger.config?.billingStorageRetentionDays ?? 7)
    }
  }, 3000); timer.unref?.()
  ctx.effect(() => () => { clearInterval(timer); bridges.delete(ledger); return api.dispose() }, 'cost-meter: billion-context billing')
  ctx.on('session/event', (session, event) => {
    if (!Number.isSafeInteger(event.seq) || event.seq < 0) return
    const { turn, step } = event.data ?? {}
    if (event.type === 'assistant/attempt' || event.type === 'llm/retry-started') {
      if (Number.isSafeInteger(turn) && Number.isSafeInteger(step)) retries.set(session.id, { turn, step })
    } else if (event.type === 'step/start') {
      const pending = retries.get(session.id)
      if (pending && (pending.turn !== turn || pending.step !== step)) retries.delete(session.id)
    } else if (event.type === 'step/end' || event.type === 'turn/end' || event.type === 'assistant/message') {
      retries.delete(session.id)
    }
    const usage = billionReportedUsage(event)
    if (!usage) return
    const candidates = [...streams.values()].filter(stream => stream.sessionId === session.id && stream.lastAck && !stream.settled
      && !(event.time < stream.startedAtMs)
      && (!stream.auxiliary || event.type === 'compaction/summary')
      && (stream.reported ? usageSignature(stream.reported) === usageSignature(usage)
        : stream.finishedAt && stream.turn != null && stream.step != null && stream.turn === event.data?.turn && stream.step === event.data?.step && event.data?.message?.source?.model === stream.model)
      && (stream.turn == null || event.data?.turn == null || stream.turn === event.data.turn)
      && (stream.step == null || event.data?.step == null || stream.step === event.data.step)
      && (!event.data?.message?.source?.model || event.data.message.source.model === stream.model))
    if (candidates.length !== 1) return
    const stream = candidates[0]
    if (event.type !== 'assistant/chunk') stream.settled = true
    if (event.type === 'assistant/attempt' || event.type === 'assistant/message' && event.data.interrupted === true) stream.failed = true
    const late = !stream.reported && validUsage(usageOnly(usage))
    if (late) { stream.reported = usageOnly(usage); delete stream.coverage; stream.hostSuppressed = false }
    if (!stream.sourceSeqs.includes(event.seq) && (stream.settled || stream.sourceSeqs.length < 31)) {
      stream.sourceSeqs.push(event.seq)
      // The step callback persists both the source seq and outcome together.
      if (!stream.settleAfter) try { save(stream) } catch { status.failed = true }
    }
    if (late) { for (const file of listBillionFiles(ledger.path, session.id)) files.delete(file.path); void ingest(session.id) }
  }, { global: true })
  if (enableBridge()) void refreshPeer()
  return api
}
export const syncBillionHooks = ledger => bridges.get(ledger)?.syncHooks()
export const syncBillionContextBilling = ledger => bridges.get(ledger)?.ingest() ?? Promise.resolve()
export const billionContextBillingStatus = ledger => bridges.get(ledger)?.status()
