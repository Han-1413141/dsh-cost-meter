// Terminate the real standalone writer while it owns the lock. No fatal
// allocation or signals in the test runner or the user's Desktop process.
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { Ledger, sanitizeConfig } from '../lib/store.js'
import { startLedgerWrite } from '../lib/ledger-writer.js'

const root = mkdtempSync(join(tmpdir(), 'cm-interrupted-'))
const ledgers = []
const account = (ledger, id) => ledger.account({ input: 40, output: 10 }, 'deepseek-v4-flash', id, Date.now(), 'deepseek')
const calls = ledger => Object.values(JSON.parse(readFileSync(ledger.path)).days).reduce((sum, day) => sum + day.calls, 0)
const warn = console.warn
try {
  const warnings = []
  console.warn = (...message) => warnings.push(message)
  for (const afterRename of [false, true]) {
    const path = join(root, afterRename ? 'committed.json' : 'partial.json')
    const fixture = path + '.mjs', unrelated = path + '.' + process.pid + '-' + randomUUID() + '.tmp'
    writeFileSync(unrelated, 'keep')
    writeFileSync(fixture, `import fs from 'node:fs'
      import { syncBuiltinESMExports } from 'node:module'
      import { isMainThread } from 'node:worker_threads'
      if (!isMainThread || process.pid === ${process.pid} || !process.send) throw Error('not an isolated child')
      const path = ${JSON.stringify(path)}
      const rename = fs.renameSync
      fs.renameSync = (from, to) => {
        if (to !== path) return rename(from, to)
        if (${afterRename}) rename(from, to)
        fs.writeFileSync(path + '.interrupted', String(process.pid))
        process.exit(134)
      }
      syncBuiltinESMExports()
      await import(${JSON.stringify(new URL('../lib/ledger-writer-worker.js', import.meta.url).href)})`)
    let attempts = 0
    const ledger = new Ledger(sanitizeConfig({}), {}, path, [], {
      backgroundWriter: (payload, receive) => startLedgerWrite(payload, receive,
        attempts++ === 0 ? { workerUrl: pathToFileURL(fixture) } : {}),
    })
    ledgers.push(ledger)
    account(ledger, 'seed')
    ledger.flush()
    const original = readFileSync(path)
    account(ledger, 'started')
    const job = ledger.flushAsync()
    account(ledger, 'meanwhile')
    await job
    assert.notEqual(+readFileSync(path + '.interrupted'), process.pid)
    assert.ok(!existsSync(path + '.lock'))
    assert.equal(ledger.backgroundWriteDisabled, false)
    assert.equal(ledger.pendingWrite, true)
    if (afterRename) {
      assert.equal(calls(ledger), 2, 'recover the receipt even without an IPC response')
      assert.equal(ledger.pendingAccounts.length, 1)
    } else {
      assert.deepEqual(readFileSync(path), original, 'the previous ledger remains byte-exact')
      assert.equal(ledger.pendingAccounts.length, 2)
      assert.deepEqual(readdirSync(root).filter(name => name.startsWith('partial.json.') && name.endsWith('.tmp')),
        [unrelated.slice(root.length + 1)], 'clean only the failed child transaction, without waiting for restart')
      ledger.flush()
      assert.deepEqual(readFileSync(path), original, 'no synchronous replay in the host after interruption')
    }
    const retry = ledger.flushAsync()
    if (!afterRename) ledger.flush()
    await retry
    assert.equal(attempts, 2)
    assert.equal(calls(ledger), 3)
    assert.equal(ledger.pendingWrite, false)
    assert.equal(ledger.writerFailures, 0)
    await ledger.close()
  }
  assert.equal(warnings.length, 1, 'only the uncommitted attempt needs a retry warning')
  const caught = join(root, 'caught.mjs')
  writeFileSync(caught, `import { once } from 'node:events'
    process.send({ ready: true })
    await once(process, 'message')
    process.send({ error: { code: 'ENOMEM', message: 'simulated allocation failure' } })`)
  let jobs = 0
  const failed = new Ledger(sanitizeConfig({}), {}, join(root, 'caught.json'), [], {
    backgroundWriter: (payload, receive) => startLedgerWrite(payload, receive,
      jobs++ === 0 ? { workerUrl: pathToFileURL(caught) } : {}),
  })
  ledgers.push(failed)
  account(failed, 'recover')
  await failed.flushAsync()
  failed.flush()
  assert.ok(failed.pendingWrite && !existsSync(failed.path), 'a caught allocation error must not trigger a host write')
  await failed.close()
  assert.equal(jobs, 2, 'shutdown retries a caught failure in a separate process')
  assert.equal(calls(failed), 1)
  console.log('[ok] #800: abrupt exit before and after rename, interrupted retry, caught allocation failure and shutdown')
} finally {
  console.warn = warn
  for (const ledger of ledgers) await ledger.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
