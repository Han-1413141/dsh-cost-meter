import { once } from 'node:events'
import { statSync } from 'node:fs'
import { compactSnapshot, expandSnapshot } from '../lib/ledger-writer.js'
import { Ledger } from '../lib/store.js'
import { withLedgerLock, writeEncodedLedger, mergeLedger, cleanWriteReceipts } from '../lib/ledger-persistence.js'
import { repairDailySessionTotals } from '../lib/ledger-totals.js'

const revisionOf = path => {
  try { const info = statSync(path, { bigint: true }); return `${info.ino}:${info.mtimeNs}:${info.size}` }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
}
async function request(message) {
  const reply = once(process, 'message')
  process.send(message)
  return (await reply)[0]
}

const { path, local, pending, repairs, revision, backupHistory, transactionId, now, lockId, reuse } = await request({ ready: true })

function commit(baseline, repaired) {
  return withLedgerLock(path, () => {
    const ownDisk = revisionOf(path) === revision && !repairs.length && !repaired.length
    // Release the lock before requesting the baseline. Recheck the revision
    // under the lock once the host has supplied it.
    if (!ownDisk && !baseline) return { needBase: true }
    let merged = local
    if (!ownDisk) {
      if (reuse) local.pricingHistory.versions = baseline.base.pricingHistory.versions
      expandSnapshot(local)
      const reader = new Ledger(local.config, {}, path, [], { pricingHistory: local.pricingHistory })
      reader.writeBase = expandSnapshot(baseline.base, local.pricingHistory)
      merged = compactSnapshot(mergeLedger(baseline.base, local, reader.readDiskSnapshot(), pending, now, repairs, { ownLocal: true }))
    }
    merged.writeReceipts = cleanWriteReceipts([...(merged.writeReceipts ?? []), transactionId])
    const range = writeEncodedLedger(path, merged, backupHistory, { lockId, reuse: ownDisk ? reuse : undefined })
    return { ownDisk, ...(ownDisk ? { range } : { merged }), writeReceipts: merged.writeReceipts, revision: revisionOf(path) }
  }, 5000, lockId)
}

try {
  const repaired = repairDailySessionTotals(local.days)
  if (repaired.includes(local.balanceRef?.date)) local.balanceRef = null
  let result = commit(null, repaired)
  if (result.needBase) result = commit(await request(result), repaired)
  process.send(result)
} catch (error) {
  process.send({ error: { message: String(error?.message ?? error), code: error?.code } })
}
