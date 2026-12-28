import { openConsoleBrowser, readConsoleBrowser } from './console-browser.js'
import { parseScnetSubscription } from './scnet-subscription.js'

export const SCNET_PAGE = 'https://www.scnet.cn/ui/console/index.html#/llm/token-plan'
export const SCNET_LIST = 'https://www.scnet.cn/acx/charge/account/currentuser/tokenplan/list'
const MAX_BODY = 512 * 1024
export { openConsoleBrowser as openScnetBrowser }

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

function readPlan(context, interactive, signal) {
  return interactive ? signIn(context, signal) : currentPlan(context).catch(() => error('unavailable'))
}

export function readScnetBrowser(path, interactive, signal, launch = openConsoleBrowser) {
  return readConsoleBrowser(path, interactive, signal, readPlan, launch)
}
