/** Routine writes run outside the host's V8 process, including on Desktop. */
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { unlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { encodePricingHistory, normalizePricingHistory } from './billing-history.js'

// The records are immutable. Only a confirmed write of this exact baseline
// can provide a byte range for a later usage-only save.
const writtenVersions = new WeakMap()
function reusableVersions({ base, local, revision }) {
  const saved = writtenVersions.get(base)
  if (!saved || !revision || saved.revision !== revision) return
  const before = base.pricingHistory.versions, after = local.pricingHistory.versions
  const ids = Object.keys(before)
  if (ids.length === Object.keys(after).length && ids.every(id => before[id] === after[id])) return saved.range
}

// The codec's WeakMap entries do not survive IPC. Transfer compact deltas,
// never hundreds of expanded price tables.
export function compactSnapshot(snapshot, reuse = false) {
  const history = snapshot.pricingHistory
  return { ...snapshot, pricingHistory: reuse ? { ...history, format: 2, versions: null } : encodePricingHistory(history) }
}

export function expandSnapshot(snapshot, previous) {
  snapshot.pricingHistory = normalizePricingHistory(snapshot.pricingHistory, snapshot.config, previous, true)
  return snapshot
}

function writerEnv() {
  // The helper needs neither account credentials nor the host's preload hooks.
  const env = {}
  for (const key of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'TZ', 'LANG']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  if (process.versions.electron || process.env.ELECTRON_RUN_AS_NODE === '1') env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

export function startLedgerWrite(payload, receive, { timeoutMs = 15000, workerUrl = new URL('./ledger-writer-worker.js', import.meta.url) } = {}) {
  const { path, base, local, ...transaction } = payload
  const lockId = randomUUID()
  const reuse = reusableVersions(payload)
  const child = fork(workerUrl, [], {
    execArgv: ['--max-old-space-size=256', '--max-semi-space-size=16'],
    env: writerEnv(), windowsHide: true, serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  let resolve, finished = false, started = false, failure
  const promise = new Promise(done => { resolve = done })
  function finish(message) {
    if (finished) return
    finished = true
    clearTimeout(timer)
    if (message.ownDisk && message.range) writtenVersions.set(local, { revision: message.revision, range: message.range })
    if (message.merged) {
      try { expandSnapshot(message.merged, local.pricingHistory) }
      catch { message = { error: { message: 'Invalid ledger acknowledgement', code: 'EWRITEREXIT' } } }
    }
    try { receive(message) } finally { resolve() }
  }
  // Never retry a possibly committed transaction until the child has exited.
  function stop(error) {
    if (finished || failure) return
    failure = error
    if (child.pid && !child.killed) child.kill('SIGKILL')
  }
  const timer = setTimeout(() => stop(new Error('Ledger writer timed out')), timeoutMs)
  timer.unref?.()
  child.on('error', stop)
  child.on('message', message => {
    if (finished || failure) return
    try {
      if (message.ready && !started) {
        started = true
        child.send({ ...transaction, path, lockId, reuse, local: compactSnapshot(local, !!reuse) })
      } else if (message.needBase) {
        child.send({ base: compactSnapshot(base) })
      } else finish(message)
    } catch (error) { stop(error) }
  })
  child.once('close', code => {
    // A crash bypasses finally. Only this job could have used this PID-UUID.
    if (!finished && started && child.pid) {
      const owner = `${child.pid}-${lockId}`
      for (const target of [path, path + '.config-bak']) {
        try { unlinkSync(`${target}.${owner}.tmp`) } catch {}
      }
      try { unlinkSync(join(`${path}.lock`, owner)); rmdirSync(`${path}.lock`) } catch {}
    }
    if (!finished) finish({ error: { message: failure?.message ?? 'Ledger writer exited (' + code + ')',
      code: started ? 'EWRITEREXIT' : 'EWRITERSTART' } })
  })
  return { promise, wait() {
    if (finished) return true
    // A synchronous caller can take over before dispatch. Once sent, leave
    // the job pending: blocking stops IPC and killing it loses its exit status.
    if (started || failure) return false
    if (child.pid) child.kill('SIGKILL')
    finish({ error: { code: 'ECANCELED', message: 'Synchronous ledger flush' } })
    return true
  } }
}
