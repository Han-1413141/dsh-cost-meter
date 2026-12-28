// Use a dedicated browser profile. Leave sign-in and verification to the site.
// Never attach to another browser, read cookies or export browser state.
import { existsSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const cleanSession = path => join(path, '.cost-meter-blank')

// No application tokens, package credentials, user scripts or debug flags in the child.
function browserEnv() {
  const allowed = /^(?:SystemRoot|windir|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|COMSPEC|TEMP|TMP|TMPDIR|HOME|USER|LOGNAME|LANG|LC_[A-Z_]+|PATH|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)))
}

export async function openConsoleBrowser(path, interactive, signal) {
  if (interactive && process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return null
  const { chromium } = await import('playwright-core')
  // Session-only logins survive a clean browser restart. Never restore tabs
  // after an interruption, or before the previous window has been cleared.
  const marker = cleanSession(path)
  const restore = lstatSync(marker, { throwIfNoEntry: false })?.isFile()
  if (restore) unlinkSync(marker)
  const installed = process.platform === 'win32' ? ['msedge', 'chrome'] : ['chrome', 'msedge']
  const candidates = installed.map(channel => ({ channel }))
  if (process.platform === 'linux') {
    for (const executablePath of ['/usr/bin/chromium', '/usr/bin/chromium-browser']) {
      if (existsSync(executablePath)) candidates.push({ executablePath })
    }
  }
  for (const candidate of candidates) {
    if (signal.aborted) return null
    try {
      return await chromium.launchPersistentContext(path, {
        ...candidate, env: browserEnv(), headless: !interactive, chromiumSandbox: true,
        args: restore ? ['--restore-last-session'] : [],
        viewport: null, acceptDownloads: false, permissions: [], timeout: 10_000,
        handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
      })
    } catch (error) {
      // Try another installed browser only if the requested channel is missing.
      if (!/not found|doesn.t exist|not installed|not available/i.test(String(error?.message))) return null
    }
  }
  return null
}

const error = code => ({ error: code })

export async function readConsoleBrowser(path, interactive, signal, read, launch = openConsoleBrowser) {
  let context, closing, onAbort
  const close = () => closing ??= Promise.resolve().then(() => context.close()).then(() => true, () => false)
  try {
    if (signal.aborted) return error('closed')
    context = await launch(path, interactive, signal)
    if (signal.aborted) return error('closed')
    if (!context) return error('browser')
    // A site may still be waiting for a response when the window is cancelled.
    const cancelled = new Promise(resolve => {
      onAbort = () => {
        void close()
        resolve(error('closed'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })
    const result = await Promise.race([read(context, interactive, signal), cancelled])
    if (signal.aborted) return error('closed')
    if (!result.error || !interactive && result.error !== 'login') {
      try {
        // Chrome adds a new tab on every restore. Keep exactly one empty
        // page and discard all login tabs, including their navigation histories.
        const blank = context.pages().find(p => p.url() === 'about:blank') ?? await context.newPage()
        await Promise.all(context.pages().filter(p => p !== blank).map(p => p.close()))
        if (context.pages().length === 1 && blank.url() === 'about:blank' && await close()) {
          if (!signal.aborted) writeFileSync(cleanSession(path), '1', { flag: 'wx', mode: 0o600 })
        }
      } catch { /* Keep the reading even when a session cannot be restored. */ }
    }
    return signal.aborted ? error('closed') : result
  } catch { return error(signal.aborted ? 'closed' : context ? 'unavailable' : 'browser') }
  finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
    if (context) await close()
  }
}
