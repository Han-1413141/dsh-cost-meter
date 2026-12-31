// #800: a crash can bypass writeDurableJson's finally block.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Ledger } from '../lib/store.js'

const root = mkdtempSync(join(tmpdir(), 'cm-ledger-temps-'))
const previousHome = process.env.DSH_HOME
const kill = process.kill
try {
  process.env.DSH_HOME = root
  const dir = join(root, 'storages', 'cost-meter')
  const path = join(dir, 'ledger.json')
  const seed = Ledger.open()
  seed.scheduleWrite()
  seed.close()
  Ledger.open().close() // Allow the usual config normalization before comparing bytes.
  const originals = [path, path + '.config-bak'].map(file => [file, readFileSync(file)])
  const temp = (pid, prefix = path) => `${prefix}.${pid}-${randomUUID()}.tmp`
  const dead = 2147483647, denied = 2147483646, live = 2147483645
  const abandoned = [temp(dead), temp(dead, path + '.config-bak')]
  writeFileSync(abandoned[0], '{"partial":')
  writeFileSync(abandoned[1], '')
  const keep = [
    temp(live), temp(process.pid), temp(denied), temp(0), temp('0012'), temp(dead + 1),
    temp(dead, path + '.other'), temp(dead, join(dir, 'ledgerXjson')),
    temp(dead) + '.saved', `${path}.${dead}-not-a-uuid.tmp`,
    `${path}.${dead}-71c1bdba-c7ad-18b8-bf1d-2a825f20f3b7.tmp`,
  ]
  for (const file of keep) writeFileSync(file, 'preserve')
  utimesSync(keep[0], 1, 1)
  const folder = temp(dead), link = temp(dead), hardLink = temp(dead)
  linkSync(keep[3], hardLink)
  mkdirSync(folder)
  symlinkSync(folder, link, process.platform === 'win32' ? 'junction' : 'dir')

  // Scope the simulated OS responses to this synchronous startup only.
  const probes = []
  process.kill = (pid, signal) => {
    probes.push([pid, signal])
    if (pid === process.pid || pid === live) return true
    throw Object.assign(new Error('fixture'), { code: pid === denied ? 'EPERM' : 'ESRCH' })
  }
  const lock = path + '.lock'
  mkdirSync(lock)
  writeFileSync(join(lock, `${dead}-${randomUUID()}`), JSON.stringify({ host: hostname() + '-remote' }))
  assert.throws(() => Ledger.open(0), { code: 'EBUSY' })
  assert.deepEqual(probes, [], 'never probe local PIDs while a remote host owns the lock')
  for (const file of abandoned) assert.ok(existsSync(file))
  rmSync(lock, { recursive: true })

  Ledger.open().close()
  for (const [file, original] of originals) assert.deepEqual(readFileSync(file), original)
  for (const file of abandoned) assert.ok(!existsSync(file), file)
  for (const file of keep) assert.equal(readFileSync(file, 'utf8'), 'preserve')
  assert.equal(readFileSync(hardLink, 'utf8'), 'preserve')
  assert.ok(lstatSync(folder).isDirectory())
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.ok(probes.every(([pid, signal]) => [dead, denied, live, process.pid].includes(pid) && signal === 0))
  console.log('[ok] #800: startup cleans only abandoned ledger and config temps under the ledger lock')
} finally {
  process.kill = kill
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
