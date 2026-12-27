import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { runCliCommand } from './cli-bridge.js'

/** Keep the original CLI profile, including its own lock and atomic writes. */
export function bailianLocation({ env = process.env, platform = process.platform }) {
  if (platform !== 'win32') return { env }
  // Environment names on Windows are case-insensitive even for plain objects.
  const keys = Object.keys(env)
  const configKey = keys.find(k => k.toUpperCase() === 'BAILIAN_CONFIG_DIR')
  if (configKey && env[configKey]) return { env }
  const homeKey = keys.find(k => k.toUpperCase() === 'USERPROFILE')
  const home = (homeKey && env[homeKey]) || homedir()
  if (!isAbsolute(home) || !/[^\x00-\x7f]/.test(home)) return { env }
  // bl 2.28.0 passes this path straight to mkdtemp. A relative ASCII prefix
  // avoids the native Windows failure without copying any credential files.
  return { cwd: home, env: { ...env, [configKey || 'BAILIAN_CONFIG_DIR']: '.bailian' } }
}

function openWindowsBrowser(url, signal) {
  const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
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
