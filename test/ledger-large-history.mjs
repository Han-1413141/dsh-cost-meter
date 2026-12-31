// #800: a format-2 ledger dominated by 976 historical price catalogs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Ledger } from '../lib/store.js'
import { startLedgerWrite } from '../lib/ledger-writer.js'
import { advancePricingHistory, createPricingHistory, pricingConfigAt, pricingSnapshot } from '../lib/billing-history.js'
import { rememberPriceVersion } from '../lib/pricing-history-codec.js'

const count = 976
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function largeHistory(config) {
  const history = createPricingHistory(config)
  const { versions, changes } = history
  let previous = changes.initial.version
  const initial = versions[previous]
  // Share the immutable provider tables. Only a single price changes between
  // versions, so the production codec emits both checkpoints and tiny deltas.
  for (let i = 1; i < count; i++) {
    const prices = { ...initial.prices, default: { ...initial.prices.default, cacheMiss: initial.prices.default.cacheMiss + i } }
    const snapshot = { ...initial, prices }
    const version = fingerprint(snapshot)
    rememberPriceVersion(versions, version, snapshot, previous)
    changes[i] = { at: i, version }
    previous = version
  }
  advancePricingHistory(history, config, count)
  return history
}

const dir = mkdtempSync(join(tmpdir(), 'cm-large-history-')), path = join(dir, 'ledger.json')
const at = Date.now()
const account = (ledger, i) => ledger.account({ input: 100 + i, output: i }, 'deepseek-v4-flash', 'call-' + i, at, 'deepseek')
function diskHistory() {
  const { pricingHistory } = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(pricingHistory.format, 2)
  assert.ok(Buffer.byteLength(JSON.stringify(pricingHistory.versions)) >= 4_960_000)
  return pricingHistory
}

async function save(ledger) {
  const writing = ledger.flushAsync()
  assert.ok(ledger.backgroundWrite, 'ordinary saves use the background writer')
  await writing
  assert.equal(ledger.backgroundWriteDisabled, false, 'large histories do not trigger synchronous fallback')
}

let first, peer, restored
try {
  const empty = Ledger.load(path)
  await empty.close()
  const history = largeHistory(empty.config)
  const expectedChanges = structuredClone(history.changes)
  first = new Ledger(empty.config, {}, path, empty.migrations, { pricingHistory: history })
  account(first, 1)
  await save(first)
  assert.equal(first.pendingWrite, false)
  assert.equal(Object.keys(diskHistory().versions).length, count)

  // Observe the actual IPC payload at the child, without exposing any values.
  const probe = join(dir, 'probe.mjs')
  writeFileSync(probe, `import { writeFileSync } from 'node:fs'
    process.once('message', ({ local, reuse }) => {
      const skipped = local.pricingHistory.versions === null && reuse.length >= 4960000
      writeFileSync(${JSON.stringify(path + '.probe')}, String(skipped))
    })
    await import(${JSON.stringify(new URL('../lib/ledger-writer-worker.js', import.meta.url).href)})`)
  first.startWrite = (payload, receive) => startLedgerWrite(payload, receive, { workerUrl: pathToFileURL(probe) })
  account(first, 2)
  const writing = save(first)
  account(first, 3)
  await writing
  assert.equal(readFileSync(path + '.probe', 'utf8'), 'true', 'unchanged price history is not sent over IPC')
  first.startWrite = startLedgerWrite
  await save(first)
  assert.equal(first.pendingWrite, false)

  peer = Ledger.load(path)
  assert.equal(peer.sumDays().calls, 3)
  const peakEnabled = !peer.config.peakEnabled
  peer.config = { ...peer.config, peakEnabled }
  const newVersion = fingerprint(pricingSnapshot(peer.config))
  account(first, 4)
  account(peer, 5)
  await Promise.all([save(first), save(peer)])
  assert.equal(first.pendingWrite, false)
  assert.equal(peer.pendingWrite, false)
  await first.close()
  await peer.close()

  // Loading can itself add a missing current version. Check the commit first.
  const disk = diskHistory()
  assert.ok(disk.versions[newVersion])
  assert.ok(Object.values(disk.changes).some(change => change.version === newVersion))
  restored = Ledger.load(path)
  assert.equal(restored.config.peakEnabled, peakEnabled)
  assert.equal(pricingConfigAt(restored.config, Date.now()).peakEnabled, peakEnabled)
  assert.equal(restored.sumDays().calls, 5)
  const sessions = Object.values(restored.days).flatMap(day => day.sessions)
  assert.deepEqual(sessions.map(s => [s.id, s.calls, s.input, s.output]).sort(),
    [1, 2, 3, 4, 5].map(i => ['call-' + i, 1, 100 + i, i]))
  for (const [id, change] of Object.entries(expectedChanges)) {
    assert.deepEqual(restored.pricingHistory.changes[id], change)
    assert.equal(fingerprint(restored.pricingHistory.versions[change.version]), change.version)
    const expected = history.versions[change.version].prices.default.cacheMiss
    assert.equal(pricingConfigAt(restored.config, change.at).prices.default.cacheMiss, expected)
  }
  console.log('[ok] #800: 976 price catalogs survive repeated background writes, concurrent edits and restart')
} finally {
  await first?.close()
  await peer?.close()
  await restored?.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
