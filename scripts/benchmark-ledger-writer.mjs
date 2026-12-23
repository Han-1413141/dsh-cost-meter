// Synthetic transactions only. Compare worker construction with a constant
// message, the former two-snapshot payload and the shipped write path.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { Ledger, sanitizeConfig } from '../lib/store.js'
import { startLedgerWrite } from '../lib/ledger-writer.js'

const root = mkdtempSync(join(tmpdir(), 'dsh-writer-benchmark-'))
const now = () => performance.now()
const round = value => Math.round(value * 10) / 10
async function measureConstruction(payload) {
  const start = now()
  const worker = new Worker('0', { eval: true, workerData: payload, execArgv: [] })
  const elapsed = now() - start
  await once(worker, 'exit')
  return elapsed
}

try {
  for (const [sessions, versions] of [[100, 1], [1000, 40], [10000, 254]]) {
    const path = join(root, sessions + '.json')
    const ledger = new Ledger(sanitizeConfig({ historyDays: 365 }), {}, path)
    for (let i = 1; i < versions; i++) {
      ledger.config = { ...ledger.config, prices: { ...ledger.config.prices, default: { ...ledger.config.prices.default, output: i + 1 } } }
    }
    for (let i = 0; i < sessions; i++) ledger.account({ input: 20, output: 30 }, 'deepseek-v4-flash', 's-' + i, Date.now(), 'deepseek')
    ledger.flush()
    const fixed = await measureConstruction({ id: 1 })
    const full = await measureConstruction({ base: ledger.writeBase, local: ledger.snapshot() })
    let prepare, submit, start, last, lag = 0
    ledger.startWrite = (payload, receive) => {
      const before = now()
      prepare = before - start
      const write = startLedgerWrite(payload, receive)
      submit = now() - before
      return write
    }
    ledger.account({ input: 1, output: 3 }, 'deepseek-v4-flash', 's-0', Date.now(), 'deepseek')
    start = last = now()
    const timer = setInterval(() => {
      const tick = now()
      lag = Math.max(lag, tick - last - 5)
      last = tick
    }, 5)
    try { await ledger.flushAsync() } finally { clearInterval(timer) }
    const wall = now() - start
    const disk = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(Object.values(disk.days).reduce((n, day) => n + day.calls, 0), sessions + 1)
    assert.equal(ledger.backgroundWriteDisabled, false)
    assert.equal(Object.keys(disk.pricingHistory.versions).length, versions)
    console.log({ sessions, versions, fixedMs: round(fixed), twoSnapshotsMs: round(full), prepareMs: round(prepare),
      submitMs: round(submit), backgroundMs: round(wall - prepare - submit), maxDelayMs: round(lag), wallMs: round(wall) })
    await ledger.close()
  }
} finally { rmSync(root, { recursive: true, force: true, maxRetries: 5 }) }
