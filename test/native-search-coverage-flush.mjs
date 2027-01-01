import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createSearchCoverage, installNativeSearchBilling } from '../lib/native-search-billing.js'

const root = fs.mkdtempSync(join(tmpdir(), 'cm-coverage-flush-'))
const path = join(root, 'ledger.native-search-coverage.json')
const now = new Date().setHours(12, 0, 0, 0)
const miss = { startedAtMs: now, reason: 'response-incomplete' }
const read = () => JSON.parse(fs.readFileSync(path, 'utf8'))
const syncWrite = fs.writeFileSync, write = fs.promises.writeFile, rename = fs.promises.rename
const warn = console.warn, warnings = []
let syncWrites = 0, active = 0, peak = 0, started = 0, fail = false
let resume, blocked, begin
const pause = () => {
  blocked = new Promise(resolve => { resume = resolve })
  return new Promise(resolve => { begin = resolve })
}
const gate = pause()
try {
  fs.writeFileSync = (file, ...args) => {
    if (String(file).startsWith(path)) syncWrites++
    return syncWrite(file, ...args)
  }
  fs.promises.writeFile = async (file, ...args) => {
    if (!String(file).startsWith(path)) return write(file, ...args)
    started++
    peak = Math.max(peak, ++active)
    try {
      begin()
      await blocked
      return await write(file, ...args)
    } finally { active-- }
  }
  fs.promises.rename = async (from, to) => {
    if (to === path && fail) { fail = false; throw Error('synthetic rename failure') }
    return rename(from, to)
  }
  syncBuiltinESMExports()
  console.warn = (...args) => {
    if (String(args[0]).includes('原生搜索覆盖提示未能持久化')) warnings.push(args.join(' '))
    else warn(...args)
  }

  const first = createSearchCoverage(path, () => now)
  for (let i = 0; i < 50; i++) { first.add(miss); first.observe('searchEvent') }
  await delay(100)
  assert.equal(started, 0, 'calls are batched rather than dispatched immediately')
  const timeout = new AbortController()
  try {
    await Promise.race([gate, delay(2500, null, { signal: timeout.signal })])
  } finally { timeout.abort() }
  assert.equal(syncWrites, 0, 'the one-second timer must not block on synchronous writes')
  assert.equal(started, 1)
  for (let i = 0; i < 10; i++) { first.add(miss); first.observe('accounted') }
  let closed = false
  const done = first.close()
  assert.equal(first.close(), done)
  done.then(() => { closed = true })
  await delay(15)
  assert.equal(closed, false, 'close waits without blocking timers')
  assert.equal(started, 1, 'a slow write cannot be overtaken')
  resume()
  await done
  assert.equal(started, 2)
  assert.equal(Object.values(read().days)[0], 60)
  assert.deepEqual(read().runtime.counters, { searchEvent: 50, accounted: 10 })
  assert.equal(read().runtime.reasons['response-incomplete'], 60)
  first.add(miss)
  assert.equal(first.today(), 60, 'late observations after unload are ignored')

  // A second mount may start before the preceding host has finished unloading.
  const entered = pause()
  const effects = []
  const ledger = { path: join(root, 'ledger') }
  const ctx = { effect(fn) { effects.push(fn()) } }
  const prior = installNativeSearchBilling(ctx, ledger, true)
  prior.coverage.add(miss)
  const disposing = effects[0]()
  await entered
  assert.ok(disposing instanceof Promise)
  const next = createSearchCoverage(path, () => now + 1)
  assert.equal(next.today(), 61)
  next.add(miss)
  next.observe('searchScope')
  const closing = next.close()
  await delay(15)
  assert.equal(peak, 1)
  assert.equal(Object.values(read().days)[0], 60, 'previous JSON remains intact until rename')
  resume()
  await Promise.all([disposing, closing])
  assert.equal(Object.values(read().days)[0], 62)
  assert.equal(read().runtime.startedAtMs, now + 1)
  assert.deepEqual(read().runtime.counters, { searchScope: 1 })

  const retry = createSearchCoverage(path, () => now)
  retry.add(miss)
  fail = true
  for (let i = 0; i < 100 && !warnings.length; i++) await delay(30)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /原生搜索覆盖提示未能持久化/)
  assert.equal(Object.values(read().days)[0], 62)
  retry.add(miss)
  await retry.close()
  assert.equal(Object.values(read().days)[0], 64, 'the failed batch is included on the next save')
  const a = createSearchCoverage(path, () => now)
  const b = createSearchCoverage(path, () => now)
  b.add(miss)
  a.observe('searchScope')
  await b.close()
  a.add(miss)
  a.observe('searchScope')
  await a.close()
  assert.equal(Object.values(read().days)[0], 66)
  assert.deepEqual(read().runtime.counters, { searchScope: 2 })
  assert.equal(read().runtime.reasons['response-incomplete'], 2)
  assert.equal(peak, 1)
  assert.deepEqual(fs.readdirSync(root), ['ledger.native-search-coverage.json'])
  console.log('[ok] #810 asynchronous atomic coverage writes, batching, close, overlapping mounts and failure recovery')
} finally {
  resume()
  fs.writeFileSync = syncWrite
  fs.promises.writeFile = write
  fs.promises.rename = rename
  syncBuiltinESMExports()
  console.warn = warn
  fs.rmSync(root, { recursive: true, force: true })
}
