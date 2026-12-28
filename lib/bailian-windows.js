import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, stat, symlink, unlink } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runCliCommand } from './cli-bridge.js'

const nonAscii = /[^\x00-\x7f]/
const windowsRoot = () => process.env.SystemRoot ?? 'C:\\Windows'

async function removeJunction(link) {
  // Windows may still be releasing a cancelled child. Only unlink the
  // junction, never traverse its target or retry an authorization.
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await unlink(link) }
    catch (error) {
      if (attempt === 2 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) return
      await delay(50)
    }
  }
}

// bl.exe 2.28.0 can fail in mkdtemp even with a relative .bailian under a
// Unicode cwd. Give it an absolute ASCII name for the SAME directory so
// the CLI still owns all credentials, locks and atomic replacements.
export async function withBailianLocation({ env = process.env, platform = process.platform, signal }, run, { login = false } = {}) {
  if (platform !== 'win32') return run({ env })
  // Environment names on Windows are case-insensitive even for plain objects.
  const keys = Object.keys(env)
  const key = name => keys.find(k => k.toUpperCase() === name) ?? name
  const configKey = key('BAILIAN_CONFIG_DIR')
  const home = env[key('USERPROFILE')] || homedir()
  const custom = env[configKey]
  if (!custom && !isAbsolute(home)) return run({ env })
  const dir = custom ? resolve(custom) : join(home, '.bailian')
  const location = path => ({ env: { ...env, [configKey]: path } })
  if (!nonAscii.test(dir)) return run(custom && !isAbsolute(custom) ? location(dir) : { env })

  // Leave the final component a real directory: bl's OAuth store checks
  // it with lstat. Only alias a non-ASCII leaf itself for console login.
  const leaf = basename(dir)
  const direct = nonAscii.test(leaf)
  if (direct && !login) return run({ env })
  const target = direct ? dir : dirname(dir)
  signal?.throwIfAborted()
  if (login) {
    try { await mkdir(target, { recursive: true, mode: 0o700 }) }
    catch { throw Object.assign(new Error('cli'), { code: 'loginConfig' }) }
  }
  // A Chinese user name often makes %TEMP% non-ASCII too. Never stage
  // config files in either temp directory or reuse a pre-existing link.
  const roots = [env[key('TEMP')] || tmpdir(), env[key('TMP')], join(env[key('SYSTEMROOT')] || windowsRoot(), 'Temp')]
  for (const root of new Set(roots)) {
    if (!root || !isAbsolute(root) || nonAscii.test(root)) continue
    const link = join(root, 'dsh-bl-' + randomUUID())
    try { await symlink(target, link, 'junction') }
    catch { continue }
    try {
      // A junction to a missing or remote target can be created but unusable.
      if (!(await stat(link).catch(() => null))?.isDirectory()) continue
      signal?.throwIfAborted()
      return await run(location(direct ? link : join(link, leaf)))
    } finally {
      await removeJunction(link)
    }
  }
  // No CLI has started yet. Hosts that disallow junctions may still have
  // a CLI that supports Unicode paths natively.
  signal?.throwIfAborted()
  return run(location(dir))
}

function openWindowsBrowser(url, signal) {
  const powershell = join(windowsRoot(), 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    // Never interpolate the one-time URL into a shell command or process argv.
    const child = execFile(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath ([Console]::In.ReadLine()) -ErrorAction Stop'], {
      signal, timeout: 10000, windowsHide: true, shell: false,
    }, error => error ? reject(error) : resolve())
    child.stdin.on('error', reject)
    child.stdin.end(url + '\n')
  })
}

// Match an entire line from bl auth login --console. Both sites use the
// same loopback callback and a state made of 16 random bytes in hex. Older
// CLIs may append a fixed flag on first login when there is no model API key.
const loginLine = /^https:\/\/(?:bailian\.console\.aliyun\.com|modelstudio\.console\.alibabacloud\.com)\/console-login\?notice=127\.0\.0\.1:([1-9]\d{0,4})\?state=[a-f0-9]{32}(?:&needapikey=true)?$/
const configLockError = /\b(?:EPERM|EACCES)\b.*mkdtemp.*config\.json\.lock\./i

export async function loginOnWindows(command, openBrowser = openWindowsBrowser) {
  const controller = new AbortController()
  const signal = command.signal ? AbortSignal.any([command.signal, controller.signal]) : controller.signal
  let pending = '', opened = false, unsupported = false, configError = false, browserError = false
  function onStderr(chunk) {
    if (signal.aborted) return
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()
    for (const raw of lines) {
      const line = raw.trim()
      if (line.includes('--no-browser')) unsupported = true
      if (configLockError.test(line)) configError = true
      if (opened) continue
      const match = loginLine.exec(line)
      if (!match || Number(match[1]) < 1024 || Number(match[1]) > 65535) continue
      opened = true
      Promise.resolve().then(() => {
        if (!signal.aborted) return openBrowser(line, signal)
      }).catch(() => {
        browserError = true
        controller.abort()
      })
    }
  }
  try {
    await runCliCommand({ ...command, args: [...command.args, '--no-browser'], signal, onStderr })
  } catch (error) {
    command.signal?.throwIfAborted()
    if (browserError) throw Object.assign(new Error('cli'), { code: 'loginBrowser' })
    if (configError || configLockError.test(pending)) throw Object.assign(new Error('cli'), { code: 'loginConfig' })
    // Older releases reject the flag before starting a login. Never repeat
    // an authorization that may have been shown or already completed.
    if (!opened && (unsupported || pending.includes('--no-browser')) && error.exitCode === 2) return runCliCommand(command)
    throw error
  } finally {
    controller.abort()
  }
}
