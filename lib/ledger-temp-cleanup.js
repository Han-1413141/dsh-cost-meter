import { lstatSync, opendirSync, unlinkSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

// writeDurableJson uses a decimal PID and crypto.randomUUID() (lowercase v4).
const tempName = /^ledger\.json(?:\.config-bak)?\.([1-9]\d{0,9})-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.tmp$/

function deadPid(pid) {
  if (pid > 2147483647 || pid === process.pid) return false
  try { process.kill(pid, 0) } catch (error) { return error?.code === 'ESRCH' }
  return false
}

/** Run only under the exclusive ledger lock. A local PID check alone cannot
 * exclude a writer on another host or in a different PID namespace. */
export function cleanupLedgerTemps(path) {
  if (basename(path) !== 'ledger.json' || /^[\\/]{2}/.test(path)) return
  const root = dirname(path)
  let dir
  try {
    dir = opendirSync(root)
    // Bound synchronous startup work even in an unexpectedly crowded directory.
    let candidates = 0
    for (let i = 0; i < 512 && candidates < 32; i++) {
      const entry = dir.readSync()
      if (!entry) break
      if (!entry.isFile()) continue
      const match = tempName.exec(entry.name)
      if (!match) continue
      candidates++
      if (!deadPid(Number(match[1]))) continue
      const file = join(root, entry.name)
      try {
        const info = lstatSync(file)
        if (info.isFile() && info.nlink === 1) unlinkSync(file)
      } catch { /* Leave inaccessible or replaced files alone. */ }
    }
  } catch { /* Cleanup must never prevent opening the ledger. */ }
  finally { try { dir?.closeSync() } catch {} }
}
