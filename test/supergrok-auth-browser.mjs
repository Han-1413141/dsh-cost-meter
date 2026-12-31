import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__supergrok.cjs'))
const { chromium } = req('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const app = await build({
  write: false, bundle: true,
  stdin: { resolveDir: process.cwd(), contents: `
    import React from ${JSON.stringify(req.resolve('react'))}
    import { createRoot } from ${JSON.stringify(req.resolve('react-dom/client'))}
    let Panel
    window.__ModuleLoader__ = { load: mod => { Panel = mod.factory(() => React).Panel } }
    ${readFileSync(new URL('../src/supergrok-auth/index.js', import.meta.url), 'utf8')}
    window.open = () => {}
    window.setInterval = fn => (window.poll = fn, 1)
    window.clearInterval = () => { window.poll = null }
    window.refreshes = 0
    const idle = { available: true, busy: false, connected: false }
    const connected = { ...idle, connected: true }
    window.state = idle
    const api = { async superGrokAuth({ action }) {
      if (action === 'login') window.state = { ...idle, busy: true, authorizeUrl: 'about:blank' }
      if (action === 'manual') window.state = connected
      if (action === 'cancel' || action === 'logout') window.state = idle
      return window.state
    } }
    const root = createRoot(document.querySelector('main'))
    window.mount = key => root.render(React.createElement(Panel, { key, api, onQuotaRefresh: () => window.refreshes++ }))
    window.mount(1)
  ` },
})
const browser = await chromium.launch({ executablePath })
try {
  const page = await browser.newPage({ offline: true })
  await page.setContent('<main></main>')
  await page.addScriptTag({ content: app.outputFiles[0].text })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const login = async () => {
    await click('登录并打开授权页')
    await page.waitForFunction(() => !!window.poll)
  }
  const expectCount = async expected => assert.equal(await page.evaluate(() => window.refreshes), expected)
  await login()
  await page.evaluate(() => {
    window.state = { ...window.state, connected: true, phase: 'finalizing' }
    window.poll()
  })
  await expectCount(0)
  await page.evaluate(() => {
    window.state = { available: true, busy: false, connected: true }
    window.poll()
    window.poll()
  })
  await page.waitForFunction(() => !window.poll)
  await expectCount(1)
  await page.evaluate(() => { window.state = { ...window.state, account: 'existing' }; window.mount(2) })
  await page.getByText('existing').waitFor()
  await page.getByText('退出 SuperGrok').waitFor()
  await expectCount(1)
  await click('退出 SuperGrok')
  await login()
  await click('取消')
  await page.waitForFunction(() => !window.poll)
  await expectCount(2) // Logout refreshes the card. Cancellation does not.
  await login()
  await page.evaluate(() => {
    const waiting = window.state
    window.state = new Promise(resolve => { window.release = () => resolve(waiting) })
    window.poll()
  })
  await page.getByRole('textbox').fill('http://localhost/callback?code=test&state=test')
  await click('提交回调并完成登录')
  await page.waitForFunction(() => !window.poll)
  await page.evaluate(async () => {
    window.release()
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  })
  assert.equal(await page.evaluate(() => window.poll === null), true)
  await page.getByText('退出 SuperGrok').waitFor()
  await expectCount(3)
  console.log('SuperGrok OAuth panel refresh checks passed')
} finally {
  await browser.close()
}
