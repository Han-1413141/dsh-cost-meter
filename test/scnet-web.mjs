import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createConsoleSession } from '../lib/console-session.js'
import { readConsoleBrowser } from '../lib/console-browser.js'
import { createScnetWeb } from '../lib/scnet-web.js'
import { createScnetQuota } from '../lib/scnet-quota.js'
import { readScnetBrowser, SCNET_LIST, SCNET_PAGE } from '../lib/scnet-browser.js'

const dir = mkdtempSync(join(tmpdir(), 'cm-scnet-web-'))
const plan = { enabled: true, planCredits: 60000, refreshMinutes: 15 }
const ledger = { path: join(dir, 'ledger.json'), config: { codingPlans: { scnet: plan } }, days: {}, refresh() {} }
const force = { force: true }
const reading = (used = 24338.72) => ({ used, total: 60000, fetchedAt: Date.now() })
const settle = async web => {
  for (let i = 0; i < 200 && web.isBusy(); i++) await wait(5)
  assert.equal(web.isBusy(), false)
}
const response = (status, data, headers = {}) => ({
  status: () => status, headers: () => headers,
  body: async () => Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  dispose: async () => {},
})
try {
  const calls = []
  let answer = reading()
  const browser = async (path, interactive, signal) => {
    assert.ok(existsSync(path))
    calls.push(interactive)
    return typeof answer === 'function' ? answer(signal) : answer
  }
  const web = createScnetWeb(dir, 'web', browser)
  const quota = createScnetQuota({ get() {} }, web)
  const primary = async options => (await quota.read(ledger, plan, 'zh', options)).value
  assert.equal((await primary(force)).scnetWeb, 'idle')
  await web.action('status')
  assert.deepEqual(calls, [], 'No browser until explicit consent')
  await web.action('login')
  await settle(web)
  assert.deepEqual(calls, [true])
  assert.equal(web.state(), 'connected')
  assert.equal((await primary({})).windows.credits.text, '24,338.72 / 60,000 Credits (SCNet 控制台)')
  assert.deepEqual(calls, [true])
  const marker = join(dir, 'scnet-web-profile')
  const path = join(dir, readFileSync(marker, 'utf8'))
  assert.ok(existsSync(join(path, '.cost-meter-scnet')))
  assert.throws(() => createConsoleSession(dir, 'web', '../scnet', browser))
  const projects = []
  const bill = () => ({ fetchedAt: Date.now(), validUntil: Date.now() + 60_000 })
  let projectRead = bill
  const deepseek = createConsoleSession(dir, 'web', 'deepseek', async (path, interactive, signal) => {
    projects.push({ path, interactive })
    return projectRead(signal)
  })
  const projectLink = join(dir, 'deepseek-web-profile')
  await deepseek.action('refresh')
  await deepseek.read(plan, force)
  assert.deepEqual(projects, [], 'Another site cannot opt in to DeepSeek')
  await deepseek.action('login')
  await settle(deepseek)
  const projectPath = join(dir, readFileSync(projectLink, 'utf8'))
  assert.notEqual(projectPath, path)
  assert.ok(existsSync(join(projectPath, '.cost-meter-deepseek')))
  let finishRefresh
  projectRead = () => new Promise(resolve => { finishRefresh = resolve })
  await deepseek.action('refresh')
  await deepseek.action('refresh')
  assert.equal(deepseek.state(), 'refreshing')
  assert.deepEqual(projects, [{ path: projectPath, interactive: true }, { path: projectPath, interactive: false }])
  finishRefresh({ ...bill(), validUntil: Date.now() })
  await settle(deepseek)
  assert.equal(deepseek.peek(), null, 'Never display the previous billing day')
  projectRead = () => ({ error: 'login' })
  await deepseek.read(plan, {})
  await settle(deepseek)
  assert.equal(deepseek.state(), 'expired')
  projectRead = signal => new Promise(resolve => signal.addEventListener('abort', () => resolve(bill())))
  await deepseek.action('login')
  await deepseek.action('cancel')
  assert.equal(deepseek.state(), 'expired')
  await deepseek.action('refresh')
  assert.equal(projects.length, 4, 'Expired sessions need explicit sign-in')
  await deepseek.action('disconnect')
  assert.ok(!existsSync(projectPath) && !existsSync(projectLink))
  assert.equal(web.peek().used, 24338.72)

  // A site waiting for an event may never complete its own read after abort.
  let browserClosed = false
  const pending = createConsoleSession(dir, 'web', 'deepseek', (path, interactive, signal) =>
    readConsoleBrowser(path, interactive, signal, () => new Promise(() => {}), async () => ({
      close: async () => { await wait(5); browserClosed = existsSync(path) },
    })))
  await pending.action('login')
  await pending.action('cancel')
  assert.ok(browserClosed, 'Wait until browser shutdown before removing a temporary profile')
  assert.equal(pending.state(), 'idle')
  assert.ok(!readdirSync(dir).some(name => name.startsWith('deepseek-')))
  for (const name of ['desktop', 'custom-web']) {
    const other = createScnetWeb(dir, name, browser)
    await other.read(plan, force)
    assert.equal(other.state(), 'idle')
  }
  const second = createScnetWeb(dir, 'web', browser)
  await second.read(plan, { localOnly: true })
  assert.equal(second.peek(), null)
  assert.deepEqual(calls, [true])
  await second.read(plan, {})
  await settle(second)
  assert.equal(second.peek().used, 24338.72)
  assert.deepEqual(calls, [true, false])
  answer = reading(0)
  assert.equal((await primary(force)).windows.credits.text, '0 / 60,000 Credits (SCNet 控制台)')
  answer = { ...reading(1), validUntil: Date.now() - 1 }
  await web.read(plan, force)
  assert.equal(web.peek(), null)

  writeFileSync(join(dir, 'scnet_official.json'), JSON.stringify(reading(22222)))
  plan.useScnetPlan = true
  answer = { error: 'login' }
  const expired = await primary(force)
  assert.equal(expired.scnetWeb, 'expired')
  assert.match(expired.message, /重新登录/)
  assert.doesNotMatch(expired.windows.credits?.text ?? '', /22,222|SCNet 控制台/)
  const count = calls.length
  await primary(force)
  assert.equal(count, calls.length, 'Do not retry an expired session until sign-in')
  answer = reading(7000)
  await web.action('login')
  await settle(web)
  assert.equal(web.peek().used, 7000)
  let release
  answer = () => new Promise(resolve => { release = resolve })
  const first = web.read(plan, force)
  const off = web.action('disconnect')
  const late = web.read(plan, force)
  assert.equal(calls.length, count + 2, 'No new reads while disconnect is closing the browser')
  release(reading(2))
  await Promise.all([first, off, late])
  assert.equal(web.state(), 'idle')
  assert.equal(web.peek(), null)
  assert.ok(!existsSync(path) && !existsSync(marker))
  await second.read(plan, force)
  assert.equal(second.state(), 'idle')
  assert.equal(second.peek(), null)

  answer = signal => new Promise(resolve => signal.addEventListener('abort', () => resolve(reading())))
  await web.action('login')
  assert.equal(web.state(), 'pending')
  await web.action('cancel')
  assert.equal(web.state(), 'idle')
  assert.deepEqual(readdirSync(dir), ['scnet_official.json'])
  answer = { error: 'browser' }
  await web.action('login')
  await settle(web)
  assert.equal(web.state(), 'failed')
  assert.match((await primary({})).message, /Edge/)
  assert.deepEqual(readdirSync(dir), ['scnet_official.json'])
  await web.action('disconnect')
  writeFileSync(marker, 'scnet-web-FAKE00')
  answer = reading()
  await web.action('login')
  await settle(web)
  assert.equal(web.state(), 'connected', 'A missing dedicated directory can be re-created')
  await web.action('disconnect')
  writeFileSync(marker, '../foreign')
  await web.action('disconnect')
  assert.equal(readFileSync(marker, 'utf8'), '../foreign', 'Never follow or delete an unowned pointer')

  const data = { code: '0', data: [{ totalDays: 8, usedAmount: 123, totalAmount: 60000, user: 'private' }] }
  const requests = []
  let closed = 0
  for (const [res, expected] of [
    [response(200, data), 123],
    [response(200, { code: '0', data: [] }), 'inactive'],
    [response(401), 'login'], [response(302), 'login'],
    [response(200, 'html', { 'content-type': 'text/html' }), 'login'],
    [response(200, data, { 'content-length': 600000 }), 'unavailable'],
    [response(200, '{'), 'unavailable'], [response(500), 'unavailable'],
  ]) {
    const ctx = {
      request: { get: async (url, opts) => { requests.push([url, opts.maxRedirects]); return res } },
      pages: () => [], close: async () => { closed++ },
    }
    const result = await readScnetBrowser(dir, false, AbortSignal.timeout(2500), async () => ctx)
    assert.equal(result.error ?? result.used, expected)
    assert.ok(!JSON.stringify(result).includes('private'))
  }
  assert.ok(requests.every(([url, redirects]) => url === SCNET_LIST && redirects === 0))
  assert.equal(closed, requests.length)
  const login = async cancel => {
    const ctx = new EventEmitter()
    const page = new EventEmitter()
    const controller = new AbortController()
    let closes = 0, finished = false
    ctx.pages = () => [page]
    ctx.close = async () => { closes++; await wait(5); finished = true; ctx.emit('close') }
    page.goto = async url => {
      assert.equal(url, SCNET_PAGE)
      if (cancel) return controller.abort()
      const send = (url, parentFrame, at, method = 'GET') => ctx.emit('response', {
        ...response(200, at === SCNET_PAGE ? data : { code: '0', data: [] }),
        url: () => url, request: () => ({ method: () => method }), frame: () => ({ parentFrame: () => parentFrame, url: () => at }),
      })
      send(SCNET_LIST, null, 'https://other.invalid/')
      send(SCNET_LIST + '/other', null, SCNET_PAGE)
      send(SCNET_LIST, {}, SCNET_PAGE)
      send(SCNET_LIST, null, SCNET_PAGE, 'POST')
      send(SCNET_LIST + '?time=1', null, SCNET_PAGE)
    }
    const timer = setTimeout(() => controller.abort(), 3000)
    const result = await readScnetBrowser(dir, true, controller.signal, async () => ctx)
    clearTimeout(timer)
    assert.equal(closes, 1)
    assert.equal(finished, true, 'Wait for the single browser close before deleting the profile')
    assert.equal(result.error ?? result.used, cancel ? 'closed' : 123)
  }
  await login(false)
  await login(true)
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 })
}
console.log('[ok] SCNet console opt-in, scoped sessions, refresh, expiry, cancellation, trusted responses and disconnect')
