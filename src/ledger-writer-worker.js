import { workerData } from 'node:worker_threads'
import { statSync } from 'node:fs'
import { compactSnapshot, expandSnapshot } from '../lib/ledger-writer.js'
import { Ledger } from '../lib/store.js'
import { withLedgerLock, writeEncodedLedger, mergeLedger, cleanWriteReceipts } from '../lib/ledger-persistence.js'
import { repairDailySessionTotals } from '../lib/ledger-totals.js'

const revisionOf = path => {
  try { const info = statSync(path, { bigint: true }); return `${info.ino}:${info.mtimeNs}:${info.size}` }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}
const { path, local, pending, repairs, revision, backupHistory, transactionId, now, port, signal, lockId } = workerData

function respond(message) {
  port.postMessage(message)
  Atomics.store(signal, 0, 1)
  Atomics.notify(signal, 0)
}

function commit(base, repaired) {
  return withLedgerLock(path, () => {
    const ownDisk = revisionOf(path) === revision && !repairs.length && !repaired.length
    // Release the lock before requesting the baseline. Recheck the revision
    // under the lock once the host has supplied it.
    if (!ownDisk && !base) return { needBase: true }
    let merged = local
    if (!ownDisk) {
      expandSnapshot(local)
      const reader = new Ledger(local.config, {}, path, [], { pricingHistory: local.pricingHistory })
      reader.writeBase = expandSnapshot(base)
      merged = compactSnapshot(mergeLedger(base, local, reader.readDiskSnapshot(), pending, now, repairs, { ownLocal: true }))
    }
    merged.writeReceipts = cleanWriteReceipts([...(merged.writeReceipts ?? []), transactionId])
    writeEncodedLedger(path, merged, backupHistory)
    return { ownDisk, ...(ownDisk ? {} : { merged }), writeReceipts: merged.writeReceipts, revision: revisionOf(path) }
  }, 5000, lockId)
}

try {
  const repaired = repairDailySessionTotals(local.days)
  if (repaired.includes(local.balanceRef?.date)) local.balanceRef = null
  let result = commit(null, repaired)
  if (result.needBase) {
    const baseline = new Promise(resolve => port.once('message', resolve))
    respond(result)
    result = commit(await baseline, repaired)
  }
  respond(result)
} catch (error) {
  respond({ error: { message: String(error?.message ?? error), code: error?.code } })
} finally { port.close() }
