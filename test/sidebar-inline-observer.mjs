// Standalone Chrome regression for the shipped chunk, with no other frame producers.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.evaluate(() => { window.__ModuleLoader__ = { load: mod => { window.sidebar = mod.factory(() => {}) } } })
  await page.addScriptTag({ path: 'lib/client.sidebar-order.js' })
  const result = await page.evaluate(async () => {
    const stack = '<div class="cm-footer-stack same-line"><div data-cm-display="today"><span>0</span></div><div data-cm-display="balance">1</div></div>'
    document.body.innerHTML = '<main>chat</main>' + stack + stack
    const root = document.querySelector('.cm-footer-stack'), today = root.firstElementChild, balance = root.lastElementChild
    const amount = today.firstElementChild, chat = document.querySelector('main')
    const nativeFrame = window.requestAnimationFrame.bind(window)
    const query = document.querySelectorAll.bind(document)
    let frames = 0, scans = 0, refresh, dispose
    window.requestAnimationFrame = callback => { frames++; return nativeFrame(callback) }
    document.querySelectorAll = selector => { scans++; return query(selector) }
    const step = async () => {
      await Promise.resolve() // Deliver mutation records before waiting for the observer's frame.
      await new Promise(done => nativeFrame(done))
    }
    const config = { sidebarTodayBalanceInline: true }
    window.sidebar.mount({ effect: fn => { dispose = fn() } }, {
      getSnapshot: () => ({ state: { config } }), subscribe: fn => { refresh = fn },
    })
    await step()
    const initial = [frames, scans, root.matches('.cm-inline-ready')]
    frames = scans = 0
    for (let i = 0; i < 8; i++) {
      amount.textContent = String(i)
      amount.classList.toggle('busy')
      chat.textContent = String(i)
      await step()
    }
    const stream = [frames, scans]
    frames = scans = 0
    today.className = 'cm-foot'
    const panel = document.createElement('section')
    panel.innerHTML = stack
    balance.append(panel)
    await step()
    const changed = [frames, scans, today.matches('.cm-inline-today'), panel.firstElementChild.matches('.cm-inline-ready')]
    delete balance.dataset.cmDisplay
    await step()
    const unpaired = !root.matches('.cm-inline-ready') && !balance.matches('.cm-inline-balance')
    balance.dataset.cmDisplay = 'customBalance:1'
    await step()
    const custom = balance.matches('.cm-inline-balance')
    root.className = 'cm-footer-stack'
    config.sidebarTodayBalanceInline = false
    refresh()
    await step()
    const cleared = !document.querySelector('.cm-inline-ready,.cm-inline-today,.cm-inline-balance')
    dispose()
    return { initial, stream, changed, unpaired, custom, cleared }
  })
  assert.deepEqual(errors, [])
  assert.deepEqual(result, { initial: [1, 1, true], stream: [0, 0], changed: [1, 0, true, true],
    unpaired: true, custom: true, cleared: true })
  console.log('[ok] Inline observer ignores streaming values, batches changed stacks and clears reused cards')
} finally { await browser.close() }
