/** Process identity for local ledger locks; PID liveness alone cannot detect reuse. */
import { readFileSync, readlinkSync, statSync } from 'node:fs'
import { execFile, execFileSync } from 'node:child_process'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const host = hostname()
// Use a stable Node startup time even if the wall clock changed before import.
const usesStartTime = process.platform === 'win32' || process.platform === 'darwin'
const ownStartMs = usesStartTime ? performance.timeOrigin : Date.now() - process.uptime() * 1000
const commandOptions = { encoding: 'utf8', timeout: 2000, maxBuffer: 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
let ownIdentity, ownNativeIdentity, clockTicks

function parseWindowsIdentity(output) {
  if (typeof output !== 'string') return null
  const match = /^(cim:)?(\d{18,19})$/.exec(output.trim())
  if (!match) return null
  const startedAtMs = Number(BigInt(match[2]) / 10000n - 62135596800000n)
  if (startedAtMs <= 0) return null
  // CIM truncates sub-microsecond ticks. Use the conservative v2 comparison
  // even for a v1 owner, never exact inequality against a rounded time.
  return match[1]
    ? { platform: 'win32', start: String(startedAtMs), unit: 'ms', startedAtMs }
    : { platform: 'win32', start: match[2], startedAtMs }
}

function probeIdentity(file, args, options, parse, guiProbe, path) {
  if (!guiProbe) return parse(execFileSync(file, args, options))
  if (guiProbe?.owner && guiProbe.owner.path === path) return guiProbe.owner.identity
  if (guiProbe?.owner?.pending) return null
  // The GUI re-reads the same PID-UUID before acting on the result.
  const owner = { path, pending: true, identity: null }
  guiProbe.owner = owner
  try {
    execFile(file, args, options, (error, output) => {
      owner.pending = false
      if (!error) owner.identity = parse(output)
    })
  } catch { owner.pending = false }
  return null
}

function windowsIdentity(pid, guiProbe, path) {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // A protected process can have a null StartTime even when Win32_Process
  // exposes CreationDate. Both queries share one PowerShell timeout.
  const args = ['-NoProfile', '-NonInteractive', '-Command', `
    try { $start = (Get-Process -Id ${pid} -ErrorAction Stop).StartTime } catch { $start = $null }
    if ($start -is [datetime]) {
      $start.ToUniversalTime().Ticks
    } else {
      $created = (Get-CimInstance -ClassName Win32_Process -Filter 'ProcessId = ${pid}' -Property CreationDate -ErrorAction Stop).CreationDate
      if ($created -is [datetime]) { 'cim:' + $created.ToUniversalTime().Ticks }
    }`]
  return probeIdentity(powershell, args, commandOptions, parseWindowsIdentity, guiProbe, path)
}

function parseDarwinIdentity(output) {
  // Darwin ps prints strftime("%c"). Require the complete C-locale date and
  // round-trip it to reject impossible dates and Date.parse's partial matches.
  if (typeof output !== 'string') return null
  const match = /^([A-Za-z]{3}) +([A-Za-z]{3}) +(\d{1,2}) +(\d\d:\d\d:\d\d) +(\d{4})$/.exec(output.trim())
  if (!match) return null
  const [, weekday, month, day, time, year] = match
  const utc = `${weekday}, ${day.padStart(2, '0')} ${month} ${year} ${time} GMT`
  const date = new Date(utc)
  const startedAtMs = date.getTime()
  if (date.toUTCString() !== utc || startedAtMs <= 0 || startedAtMs > Date.now() + 2000) return null
  return { platform: 'darwin', start: String(startedAtMs), unit: 'ms', startedAtMs }
}

function darwinIdentity(pid, guiProbe, path) {
  return probeIdentity('/bin/ps', ['-o', 'lstart=', '-p', String(pid)],
    { ...commandOptions, env: { LC_ALL: 'C', TZ: 'UTC' } }, parseDarwinIdentity, guiProbe, path)
}

function localDarwinOwner(previous) {
  const name = previous?.host
  if (typeof name !== 'string' || !name.trim()) return false
  const normalize = value => value.replace(/\.local$/i, '').toLowerCase()
  if (normalize(name) !== normalize(host)) return false
  if (previous.version === 1) return previous.identity === null
  const id = previous.identity
  return previous.version === 2 && id?.platform === 'darwin' && id.unit === 'ms'
    && typeof id.start === 'string' && /^\d+$/.test(id.start)
    && Number.isSafeInteger(Number(id.start)) && Number(id.start) > 0
}

function processIdentity(pid, legacy = false, native = false) {
  try {
    if (process.platform === 'linux') {
      // comm can itself contain spaces and ')'; field 22 follows its last ')'.
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
      const start = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/)[19]
      if (!/^\d+$/.test(start ?? '')) return null
      const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
      const namespace = readlinkSync(`/proc/${pid}/ns/pid`)
      if (!/^[a-f0-9-]{36}$/.test(boot) || !namespace) return null
      let startedAtMs = pid === process.pid ? ownStartMs : null
      if (legacy && pid !== process.pid) {
        clockTicks ??= Number(execFileSync('getconf', ['CLK_TCK'], commandOptions).trim())
        const bootTime = readFileSync('/proc/stat', 'utf8').match(/^btime (\d+)$/m)?.[1]
        if (Number.isFinite(clockTicks) && clockTicks > 0 && bootTime) startedAtMs = (Number(bootTime) + Number(start) / clockTicks) * 1000
      }
      return { platform: 'linux', boot, namespace, start, startedAtMs }
    }
    if (usesStartTime) {
      // Uncontended writes don't launch PowerShell or ps.
      if (pid === process.pid && !native) {
        return { platform: process.platform, start: String(Math.round(ownStartMs)), unit: 'ms', startedAtMs: ownStartMs }
      }
      return process.platform === 'darwin' ? darwinIdentity(pid) : windowsIdentity(pid)
    }
  } catch { /* Missing process, permissions or OS tools: ownership remains unknown. */ }
  return null
}

function localIdentity() {
  if (ownIdentity === undefined) ownIdentity = processIdentity(process.pid)
  return ownIdentity
}

export function ledgerLockOwner() {
  const identity = localIdentity()
  // v1 readers compare Windows start strings as exact native ticks. An unknown
  // version makes them preserve a live ms owner rather than delete its lock.
  return JSON.stringify({ version: identity?.unit === 'ms' ? 2 : 1, host, identity })
}

/** Only dead processes, changed native identities or pre-birth legacy files qualify. */
export function staleLedgerLockOwner(path, pid, identities = new Map(), recordedOwner, tryOnly = false, guiProbe) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 2147483647) return false
  const text = recordedOwner === undefined ? readFileSync(path, 'utf8') : JSON.stringify(recordedOwner)
  let previous
  if (text !== '') {
    try { previous = JSON.parse(text) } catch { /* Incomplete owner write is not stale. */ }
    if (process.platform === 'darwin') {
      if (!localDarwinOwner(previous)) return false
    } else if (previous?.host && previous.host !== host) return false
    const local = localIdentity()
    // Same-boot locks in another PID namespace cannot be probed from this one.
    if (previous?.identity?.platform === 'linux' && local?.platform === 'linux'
      && previous.identity.boot === local.boot && previous.identity.namespace !== local.namespace) return false
  }
  try { process.kill(pid, 0) } catch (error) {
    if (error.code === 'ESRCH') return true
    // Windows and macOS can deny a zero-signal check for another user's or
    // protected process. Only a verified creation time can establish PID reuse.
    if (!usesStartTime || !['EPERM', 'EACCES'].includes(error.code)) return false
  }
  // Ordinary zero-wait writes and the first GUI request never start a process.
  if (tryOnly && usesStartTime && !guiProbe) return false
  const legacyDarwinNull = process.platform === 'darwin' && previous?.version === 1 && previous.identity === null
  const identity = (previous?.version === 1 || previous?.version === 2) && previous.identity
  if (text !== '' && !legacyDarwinNull && (!identity || typeof identity.start !== 'string' || !/^\d+$/.test(identity.start))) return false
  if (process.platform === 'win32' && text !== '' && !(
    (previous.version === 1 && identity.platform === 'win32' && identity.unit === undefined)
    || (previous.version === 2 && identity.platform === 'win32' && identity.unit === 'ms')
  )) return false
  if (process.platform === 'linux' && text !== '' && previous.version !== 1) return false
  let current
  const nativeSelf = pid === process.pid && process.platform === 'win32' && previous?.version === 1
  if (pid === process.pid && !nativeSelf) {
    current = localIdentity()
  } else if (tryOnly && usesStartTime) {
    current = process.platform === 'darwin' ? darwinIdentity(pid, guiProbe, path) : windowsIdentity(pid, guiProbe, path)
  } else {
    // Retry a failed probe only on a new acquisition. Our own known native
    // start time can be reused across acquisitions.
    if (!identities.has(pid)) {
      if (nativeSelf) ownNativeIdentity ??= processIdentity(pid, false, true)
      identities.set(pid, nativeSelf ? ownNativeIdentity : processIdentity(pid, text === ''))
    }
    current = identities.get(pid)
  }
  if (text === '' || legacyDarwinNull) {
    // v1.8.13 and earlier wrote empty owner files. Allow for timestamp precision
    // and startup-time estimation; ordinary old locks are never expired by age.
    const start = pid === process.pid ? (current?.startedAtMs ?? ownStartMs) : current?.startedAtMs
    return Number.isFinite(start) && statSync(path).mtimeMs < start - 2000
  }
  if (!identity || !current || identity.platform !== current.platform || typeof identity.start !== 'string' || !/^\d+$/.test(identity.start)) return false
  if (current.platform === 'linux') {
    if (typeof identity.boot !== 'string' || typeof identity.namespace !== 'string') return false
    return identity.boot !== current.boot || identity.start !== current.start
  }
  // Normalize native ticks before comparing with v2 milliseconds. Only an
  // earlier birth qualifies: a later/uncertain estimate cannot prove PID reuse.
  if (identity.unit === 'ms' || current.unit === 'ms') {
    const toMs = value => value.unit === 'ms' ? Number(value.start) : Number(BigInt(value.start) / 10000n - 62135596800000n)
    const previousStart = toMs(identity), currentStart = toMs(current)
    if (!Number.isSafeInteger(previousStart) || previousStart <= 0 || !Number.isSafeInteger(currentStart) || currentStart <= 0) return false
    return previousStart < currentStart - 2000
  }
  return identity.start !== current.start
}
