// Use a dedicated browser profile. SCNet owns the entire sign-in flow, including
// verification. Never attach to another browser, read cookies, or export browser state.
import { existsSync, lstatSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScnetSubscription } from './scnet-subscription.js'

export const SCNET_PAGE = 'https://www.scnet.cn/ui/console/index.html#/llm/token-plan'
export const SCNET_LIST = 'https://www.scnet.cn/acx/charge/account/currentuser/tokenplan/list'
const MAX_BODY = 512 * 1024
const cleanSession = path => join(path, '.cost-meter-blank')

// No application tokens, package credentials, user scripts or debug flags in the child.
function browserEnv() {
  const allowed = /^(?:SystemRoot|windir|USERPROFILE|LOCALAPPDATA|APPDATA|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|COMSPEC|TEMP|TMP|TMPDIR|HOME|USER|LOGNAME|LANG|LC_[A-Z_]+|PATH|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key)))
}

export async function openScnetBrowser(path, interactive, signal) {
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
const onConsole = url => url.startsWith('https://www.scnet.cn/ui/console/')

async function decode(response) {
  const status = response.status()
  if (status === 401 || status === 403 || status >= 300 && status < 400) return error('login')
  if (status !== 200) return error('unavailable')
  const headers = response.headers()
  if (Number(headers['content-length']) > MAX_BODY) return error('unavailable')
  if (/text\/html/i.test(headers['content-type'] ?? '')) return error('login')
  const body = await response.body()
  if (!body.length || body.length > MAX_BODY) return error('unavailable')
  return parseScnetSubscription(JSON.parse(body.toString('utf8')))
}

// Restrict background reads to the same fixed, read-only endpoint used by the
// Token Plan page. The browser handles its own session and we reject redirects.
async function currentPlan(context) {
  const response = await context.request.get(SCNET_LIST, {
    headers: { Accept: 'application/json', Referer: SCNET_PAGE.split('#')[0], version: '2.15.1' },
    maxRedirects: 0, timeout: 10_000, failOnStatusCode: false,
  })
  try { return await decode(response) } finally { await response.dispose() }
}

// Prefer the page's own response. If sign-in lands on the console dashboard,
// allow a single read after each top-level return to that console.
function signIn(context, signal) {
  return new Promise(resolve => {
    let done = false, timer
    const finish = value => {
      if (done) return
      done = true
      clearTimeout(timer)
      context.off('response', response)
      context.off('close', closed)
      context.off('page', watch)
      signal.removeEventListener('abort', closed)
      resolve(value)
    }
    const closed = () => finish(error('closed'))
    const response = async res => {
      try {
        if (done || res.url().split('?')[0] !== SCNET_LIST || res.request().method() !== 'GET') return
        const frame = res.frame()
        if (frame.parentFrame() || !onConsole(frame.url())) return
        const result = await decode(res)
        if (result.error !== 'login') finish(result)
      } catch { /* A page may navigate away while the response is being read. */ }
    }
    const watch = page => {
      page.on('framenavigated', frame => {
        if (done || frame !== page.mainFrame()) return
        clearTimeout(timer)
        if (!onConsole(frame.url())) return
        timer = setTimeout(async () => {
          if (done || !onConsole(page.url())) return
          try {
            const value = await currentPlan(context)
            if (!done && onConsole(page.url()) && value.error !== 'login') finish(value)
          } catch { /* The user can still open the official Token Plan page. */ }
        }, 3500)
      })
    }
    context.on('response', response)
    context.on('close', closed)
    context.on('page', watch)
    signal.addEventListener('abort', closed, { once: true })
    const pages = context.pages()
    for (const page of pages) watch(page)
    Promise.resolve(pages[0] ?? context.newPage()).then(page =>
      page.goto(SCNET_PAGE, { waitUntil: 'commit', timeout: 30_000 })
    ).catch(() => { if (!done && !context.pages().some(p => p.url().startsWith('https://'))) finish(error('unavailable')) })
  })
}

export async function readScnetBrowser(path, interactive, signal, launch = openScnetBrowser) {
  let context, closing
  const close = () => closing ??= context?.close().then(() => true, () => false)
  try {
    context = await launch(path, interactive, signal)
    if (signal.aborted) return error('closed')
    if (!context) return error('browser')
    signal.addEventListener('abort', close, { once: true })
    const result = interactive ? await signIn(context, signal) : await currentPlan(context).catch(() => error('unavailable'))
    if (!signal.aborted && (!result.error || !interactive && result.error !== 'login')) {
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
    return result
  } catch { return error(context ? 'unavailable' : 'browser') }
  finally {
    signal.removeEventListener('abort', close)
    await close()
  }
}
