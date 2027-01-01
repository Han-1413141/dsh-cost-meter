// #327: frozen old readers, real Windows processes, and deterministic unit cases.
import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { ledgerLockOwner, staleLedgerLockOwner } from '../lib/ledger-lock-owner.js'
import { withLedgerLock } from '../lib/ledger-persistence.js'
import { ledgerLockOwner as oldOwner, staleLedgerLockOwner as oldStale } from './fixtures/ledger-lock-v1/owner.mjs'
import { withLedgerLock as oldLock } from './fixtures/ledger-lock-v1/persistence.mjs'

const filename = fileURLToPath(import.meta.url)
if (process.argv[2] === '--holder') {
  const old = process.argv[3] === 'old'
  ;(old ? oldLock : withLedgerLock)(process.argv[4], () => {
    process.send({ record: JSON.parse((old ? oldOwner : ledgerLockOwner)()) })
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000)
  })
  process.exit(0)
} else {
  const source = readFileSync(new URL('../lib/ledger-lock-owner.js', import.meta.url), 'utf8')
  const frozen = readFileSync(new URL('./fixtures/ledger-lock-v1/owner.mjs', import.meta.url), 'utf8')
  // Execute the actual source with OS boundaries replaced. This runs Windows
  // cases on Linux CI too, and makes PowerShell failures/clock offsets repeatable.
  const load = (code, options = {}) => {
    const pid = 321, foreign = 654, start = 1700000000000
    const ticks = String((BigInt(start) + 62135596800000n) * 10000n)
    let text = '', probes = 0
    const context = {
      process: { platform: 'win32', pid, env: {}, uptime: () => 50,
        kill: () => {
          if (options.dead || options.killError) throw Object.assign(new Error(), { code: options.killError ?? 'ESRCH' })
        } },
      Date: { now: () => start + 50000 + (options.clockOffset ?? 0) },
      performance: { timeOrigin: start },
      hostname: () => 'test-host', join,
      readFileSync: () => text, statSync: () => ({ mtimeMs: start - 60000 }),
      execFileSync: () => { probes++; if (options.unavailable) throw new Error('unavailable'); return options.output ?? ticks },
      execFile: options.execFile,
    }
    const exports = new vm.Script(code.replace(/^import .*\n/gm, '').replace(/export function /g, 'function ')
      + '\n;({ledgerLockOwner, staleLedgerLockOwner})').runInNewContext(context)
    return { ...exports, pid, foreign, start, ticks, probes: () => probes,
      probe: (record, ownerPid = pid, identities, tryOnly = false, guiProbe, path = 'owner') => {
        text = typeof record === 'string' ? record : JSON.stringify(record)
        return exports.staleLedgerLockOwner(path, ownerPid, identities, undefined, tryOnly, guiProbe)
      } }
  }
  const now = load(source, { clockOffset: -60000 })
  const record = JSON.parse(now.ledgerLockOwner())
  assert.equal(record.version, 2)
  assert.equal(Number(record.identity.start), now.start, 'late module import/wall-clock shift does not change the startup origin')
  for (let i = 0; i < 10; i++) assert.equal(now.ledgerLockOwner(), JSON.stringify(record))
  assert.equal(now.probes(), 0, 'normal Windows owner writes never spawn PowerShell')
  assert.equal(now.probe(record), false)
  const native = { version: 1, host: 'test-host', identity: { platform: 'win32', start: now.ticks } }
  assert.equal(now.probe(native), false, 'new reader preserves old native lock naming its own PID')
  assert.equal(now.probe(native), false)
  assert.equal(now.probes(), 1, 'native self probe is lazy and cached')
  const reusedNative = structuredClone(native)
  reusedNative.identity.start = String(BigInt(now.ticks) - 1n)
  assert.equal(now.probe(reusedNative), true, 'native one-tick identity differences remain exact')
  const foreignCache = new Map([[now.foreign, native.identity]])
  assert.equal(now.probe(record, now.foreign, foreignCache), false, 'ms/native units identify a live foreign owner')
  for (const [offset, stale] of [[-60000, true], [-2001, true], [-2000, false], [-1, false], [0, false], [60000, false]]) {
    const previous = structuredClone(record)
    previous.identity.start = String(now.start + offset)
    assert.equal(now.probe(previous, now.foreign, foreignCache), stale, `foreign ms/native offset ${offset}`)
    assert.equal(now.probe(previous), stale, `self ms/ms offset ${offset}`)
  }
  for (const invalid of [null, { ...record, version: 3 }, { ...record, identity: { ...record.identity, unit: 'seconds' } },
    { ...record, identity: { ...record.identity, start: '9007199254740992' } }, '{incomplete']) {
    assert.equal(now.probe(invalid, now.foreign, foreignCache), false, 'unknown live ownership never expires')
  }
  assert.equal(now.probe({ ...record, host: 'other-host' }, now.foreign, foreignCache), false)
  assert.equal(load(source, { unavailable: true }).probe(record, now.foreign), false, 'failed OS probe preserves the lock')
  assert.equal(load(source, { unavailable: true }).probe(native), false)
  assert.equal(load(source, { dead: true }).probe(record), true, 'dead PID recovers either metadata version')
  const old = load(frozen)
  assert.equal(old.probe(record), false, 'actual v1.9.9 reader must not mistake ms for ticks')
  const originalPrRecord = { ...record, version: 1 }
  assert.equal(old.probe(originalPrRecord), true, 'control reproduces the original PR double-entry bug')
  console.log('[ok] #327: Windows v1/v2 units, PID reuse, native precision, clock shift, unknown owners and zero startup probes')

  // #749: on Windows, fontdrvhost can deny the zero-signal test and expose
  // only CIM CreationDate. Its lower precision cannot evict a matching v1.
  const earlier = { ...record, identity: { ...record.identity, start: String(now.start - 60000) } }
  const cim = 'cim:' + now.ticks
  for (const killError of [undefined, 'EPERM', 'EACCES']) {
    const reader = load(source, { killError, output: cim })
    const cache = new Map()
    assert.equal(reader.probe(earlier, reader.foreign, cache, true), false)
    assert.equal(reader.probes(), 0, 'a zero-timeout caller never spawns PowerShell')
    assert.equal(reader.probe(earlier, reader.foreign, cache), true)
    assert.equal(reader.probe(record, reader.foreign, cache), false)
    assert.equal(reader.probe(reusedNative, reader.foreign, cache), false, 'one tick is not evidence of reuse with CIM')
    assert.equal(reader.probe({ ...native, identity: { ...native.identity, start: String(BigInt(now.ticks) - 600000000n) } }, reader.foreign, cache), true)
    assert.equal(reader.probe('', reader.foreign, cache), true, 'legacy pre-birth file')
    assert.equal(reader.probes(), 1, 'one probe per acquisition')
  }
  for (const fixture of [{ unavailable: true }, { output: '' }, { output: 'cim:0' }, { output: cim + '\n' + now.ticks }]) {
    const reader = load(source, { ...fixture, killError: 'EPERM' })
    const cache = new Map()
    for (let i = 0; i < 3; i++) assert.equal(reader.probe(earlier, reader.foreign, cache), false)
    assert.equal(reader.probes(), 1, 'failed queries are cached within this acquisition')
    assert.equal(reader.probe(earlier, reader.foreign), false)
    assert.equal(reader.probes(), 2, 'a new attempt can recover from a transient failure')
  }
  const pending = [], guiProbe = {}
  const gui = load(source, { killError: 'EPERM', execFile: (file, args, options, done) => pending.push({ args, options, done }) })
  const retry = (owner, path) => gui.probe(owner, gui.foreign, undefined, true, guiProbe, path)
  assert.equal(retry(earlier, '654-aaa'), false)
  assert.equal(retry(earlier, '654-aaa'), false)
  assert.equal(retry(earlier, '654-bbb'), false)
  assert.equal(pending.length, 1, 'GUI polling never fans out PowerShell processes')
  assert.match(pending[0].args.at(-1), /Get-CimInstance .*Win32_Process .*ProcessId = 654.*CreationDate/)
  assert.equal(pending[0].options.timeout, 2000)
  pending[0].done(null, cim)
  assert.equal(retry(earlier, '654-bbb'), false, 'an old probe cannot evict a replacement with the same PID')
  pending[1].done(null, cim)
  assert.equal(retry(record, '654-bbb'), false, 'the current owner record is always rechecked')
  assert.equal(retry(earlier, '654-bbb'), true)
  assert.equal(retry(earlier, '654-ccc'), false)
  pending[2].done(new Error('timeout'))
  assert.equal(retry(earlier, '654-ccc'), false)
  assert.equal(pending.length, 3)
  assert.equal(gui.probes(), 0, 'GUI retries never synchronously wait on PowerShell')
  console.log('[ok] #749: Windows protected PID reuse, CIM precision, failed probes and nonblocking GUI owner replacement')

  // macOS (darwin): ps -o lstart= identity, EPERM protected PID reuse,
  // legacy v1 identity:null recovery, and .local mDNS hostname normalization.
  const loadDarwin = (code, options = {}) => {
    const pid = 321, foreign = 654, start = 1700000000000
    const lstart = new Date(start).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, '$1 $3 $2 $5 $4')
    let text = '', probes = 0
    const context = {
      process: { platform: 'darwin', pid, env: {}, uptime: () => 50,
        kill: () => {
          if (options.dead || options.killError) throw Object.assign(new Error(), { code: options.killError ?? 'ESRCH' })
        } },
      Date: class extends Date { static now() { return start + 50000 + (options.clockOffset ?? 0) } },
      performance: { timeOrigin: start },
      hostname: () => options.host ?? 'test-host.local', join,
      readFileSync: () => text, statSync: () => ({ mtimeMs: options.mtimeMs ?? start - 60000 }),
      execFileSync: () => { probes++; if (options.unavailable) throw new Error('unavailable'); return options.output ?? lstart },
      execFile: options.execFile,
    }
    const exports = new vm.Script(code.replace(/^import .*\n/gm, '').replace(/export function /g, 'function ')
      + '\n;({ledgerLockOwner, staleLedgerLockOwner})').runInNewContext(context)
    return { ...exports, pid, foreign, start, lstart, probes: () => probes,
      probe: (record, ownerPid = pid, identities, tryOnly = false, guiProbe, path = 'owner') => {
        text = typeof record === 'string' ? record : JSON.stringify(record)
        return exports.staleLedgerLockOwner(path, ownerPid, identities, undefined, tryOnly, guiProbe)
      } }
  }
  const mac = loadDarwin(source)
  const macRecord = JSON.parse(mac.ledgerLockOwner())
  assert.equal(macRecord.version, 2)
  assert.equal(macRecord.identity.platform, 'darwin')
  assert.equal(macRecord.identity.unit, 'ms')
  assert.equal(mac.probes(), 0, 'normal macOS owner writes never spawn ps')
  assert.equal(mac.probe(macRecord), false)
  const macEarlier = { ...macRecord, identity: { ...macRecord.identity, start: String(mac.start - 60000) } }
  assert.equal(mac.probe(macEarlier), true, 'macOS self PID reuse detected via ms start time')
  assert.equal(mac.probe(macEarlier, mac.foreign), true, 'macOS foreign PID reuse detected via ps -o lstart=')
  assert.equal(mac.probe(macRecord, mac.foreign), false, 'macOS live foreign owner preserved')
  assert.equal(mac.probe({ ...macEarlier, host: 'test-host' }, mac.foreign), true, 'macOS .local suffix toggle still matches same host')
  assert.equal(mac.probe({ ...macEarlier, host: 'other-host.local' }, mac.foreign), false, 'different host is preserved')
  assert.equal(mac.probe({ version: 1, host: 'test-host.local', identity: null }, mac.foreign), true, 'legacy darwin v1 identity:null older than PID start recovers')
  assert.equal(loadDarwin(source, { mtimeMs: mac.start + 1000 }).probe({ version: 1, host: 'test-host.local', identity: null }, mac.foreign), false, 'recent legacy darwin v1 identity:null is preserved')
  assert.equal(mac.probe('{incomplete', mac.foreign), false, 'malformed JSON never expires on macOS')
  assert.equal(loadDarwin(source, { killError: 'EPERM' }).probe(macEarlier, mac.foreign), true, 'macOS EPERM protected PID reuse detected via ps')
  assert.equal(loadDarwin(source, { killError: 'EPERM', unavailable: true }).probe(macEarlier, mac.foreign), false, 'macOS failed ps probe preserves lock')
  assert.equal(loadDarwin(source, { dead: true }).probe(macRecord), true, 'macOS dead PID recovers')
  assert.equal(loadDarwin(source, { clockOffset: -60000 }).probe(macRecord), false)
  assert.equal(JSON.parse(loadDarwin(source, { clockOffset: 60000 }).ledgerLockOwner()).identity.start, String(mac.start))
  const legacyMac = { version: 1, host: 'TEST-HOST', identity: null }
  for (const [offset, stale] of [[-2001, true], [-2000, false], [-1000, false]]) {
    const host = loadDarwin(source, { mtimeMs: mac.start + offset, killError: 'EACCES' })
    assert.equal(host.probe(legacyMac, mac.foreign), stale)
    assert.equal(host.probe({ ...macRecord, identity: { ...macRecord.identity, start: String(mac.start + offset) } }, mac.foreign), stale)
  }
  for (const invalid of ['{incomplete', { version: 1, identity: null }, { ...legacyMac, host: 1 }, { ...legacyMac, host: '' },
    { ...macEarlier, version: 3 }, { ...macEarlier, identity: { ...macEarlier.identity, unit: 'seconds' } }]) {
    assert.equal(mac.probe(invalid, mac.foreign), false)
    assert.equal(loadDarwin(source, { dead: true }).probe(invalid, mac.foreign), false)
  }
  for (const output of ['2026', 'Wed Feb 30 11:30:00 2023', 'Tue Nov 14 22:13:20 2045', mac.lstart + '\n' + mac.lstart]) {
    assert.equal(loadDarwin(source, { output }).probe(macEarlier, mac.foreign), false)
  }
  const macPending = [], macGuiProbe = {}
  const macGui = loadDarwin(source, { execFile: (file, args, options, done) => macPending.push({ file, args, options, done }) })
  const retryMac = path => macGui.probe(macEarlier, mac.foreign, undefined, true, macGuiProbe, path)
  assert.equal(macGui.probe(macEarlier, mac.foreign, undefined, true), false)
  assert.equal(retryMac('654-aaa'), false)
  assert.equal(retryMac('654-aaa'), false)
  assert.equal(retryMac('654-bbb'), false)
  assert.equal(macPending.length, 1)
  assert.equal(macPending[0].file, '/bin/ps')
  assert.deepEqual([...macPending[0].args], ['-o', 'lstart=', '-p', '654'])
  assert.deepEqual({ ...macPending[0].options.env }, { LC_ALL: 'C', TZ: 'UTC' })
  macPending[0].done(null, mac.lstart)
  assert.equal(retryMac('654-bbb'), false, 'replaced owner requires a fresh probe')
  macPending[1].done(null, mac.lstart)
  assert.equal(retryMac('654-bbb'), true)
  assert.equal(retryMac('654-ccc'), false)
  macPending[2].done(new Error('timeout'))
  assert.equal(retryMac('654-ccc'), false)
  assert.equal(macGui.probes(), 0, 'zero-wait writes and GUI retries never synchronously wait on ps')
  console.log('[ok] darwin: macOS ps lstart identity, EPERM protected PID reuse, legacy v1 null recovery and .local hostname matching')

  if (process.platform === 'win32') {
    const root = mkdtempSync(join(tmpdir(), 'cm-lock-compat-'))
    let child, stopped
    const plant = (path, pid, text) => {
      mkdirSync(`${path}.lock`)
      const owner = join(`${path}.lock`, `${pid}-${randomUUID()}`)
      writeFileSync(owner, JSON.stringify(text))
      return owner
    }
    const stop = async () => { child.kill('SIGKILL'); await stopped; child = null }
    try {
      // The frozen v1 reader caches null if Windows PowerShell takes more than
      // two seconds to cold-start. Establish an independent reference first.
      const shell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      const startTicks = execFileSync(shell, [
        '-NoProfile', '-NonInteractive', '-Command',
        `[System.Diagnostics.Process]::GetProcessById(${process.pid}).StartTime.ToUniversalTime().Ticks`,
      ], { windowsHide: true, encoding: 'utf8', timeout: 15000 }).trim()
      assert.match(startTicks, /^\d+$/)
      const ownNative = JSON.parse(oldOwner())
      assert.ok(ownNative.identity, 'real Windows native identity must be available')
      assert.equal(ownNative.identity.start, startTicks)
      const nativePath = join(root, 'native-self.json')
      const selfOwner = plant(nativePath, process.pid, ownNative)
      assert.equal(staleLedgerLockOwner(selfOwner, process.pid), false)
      assert.throws(() => withLedgerLock(nativePath, () => assert.fail('live old owner'), 25), /Ledger is busy/)
      ownNative.identity.start = String(BigInt(ownNative.identity.start) - 1n)
      writeFileSync(selfOwner, JSON.stringify(ownNative))
      assert.equal(withLedgerLock(nativePath, () => 'native-recovered', 100), 'native-recovered')

      for (const mode of ['new', 'old']) {
        const path = join(root, `${mode}.json`)
        child = fork(filename, ['--holder', mode, path], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
        stopped = new Promise(resolve => child.once('exit', resolve))
        const held = await new Promise((resolve, reject) => {
          child.once('message', resolve); child.once('error', reject)
          child.once('exit', () => reject(new Error('holder exited before acquiring lock')))
        })
        const owner = join(`${path}.lock`, readdirSync(`${path}.lock`)[0])
        const original = readFileSync(owner, 'utf8')
        const oldTime = new Date(Date.now() - 120000)
        utimesSync(owner, oldTime, oldTime)
        assert.equal(oldStale(owner, child.pid), false, `old reader preserves live ${mode} owner`)
        assert.throws(() => oldLock(path, () => assert.fail('old reader entered held lock'), 25), /Ledger is busy/)
        assert.throws(() => withLedgerLock(path, () => assert.fail('new reader entered held lock'), 25), /Ledger is busy/)
        assert.equal(readFileSync(owner, 'utf8'), original)
        process.kill(child.pid, 0)
        assert.equal(child.exitCode, null, 'holder remains genuinely alive throughout exclusion checks')
        const previous = structuredClone(held.record)
        assert.ok(previous.identity)
        previous.identity.start = String(BigInt(previous.identity.start) - (mode === 'new' ? 60000n : 1n))
        const reused = join(root, `${mode}-reused.json`)
        plant(reused, child.pid, previous) // Recent mtime: identity, not file age, proves reuse.
        assert.equal(withLedgerLock(reused, () => 'recovered', 100), 'recovered', `${mode} foreign PID reuse`)
        await stop()
        assert.equal(withLedgerLock(path, () => 'after-death', 100), 'after-death')
        assert.equal(existsSync(`${path}.lock`), false)
      }
      console.log('[ok] #327: actual Windows old/new holder-reader exclusion, native self lock, recent-mtime PID reuse and dead-holder recovery')
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) await stop()
      assert.equal(dirname(resolve(root)), resolve(tmpdir()))
      rmSync(root, { recursive: true, force: true })
    }
  }
}
