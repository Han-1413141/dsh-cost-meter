// Shipped client + real DSH Connection RPC; quota/account data are synthetic.
import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig, zeroDay } from '../lib/store.js'

const modules = resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules')
const req = createRequire(join(modules, '__quota.cjs'))
const host = createRequire(join(resolve(process.env.DSH_TEST_NODE_MODULES ?? modules), '__quota.cjs'))
const { chromium } = req('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const connectionManifest = process.env.DSH_TEST_CONNECTION_MANIFEST ?? host.resolve('@deepseek-ai/dsh-client-connection/package.json')
const connectionExport = JSON.parse(readFileSync(connectionManifest, 'utf8')).exports['./client']
const connectionEntry = typeof connectionExport === 'string' ? connectionExport : connectionExport.browser ?? connectionExport.default
const connectionSource = readFileSync(resolve(dirname(connectionManifest), connectionEntry), 'utf8')
const state = { config: sanitizeConfig({ locale: 'zh', codexQuotaEnabled: true, codexQuotaSource: 'subscription', peakEnabled: false,
  hideOfficialBalance: true, sidebar: false, hideTodayCost: true, goQuota: { enabled: false }, budget: { enabled: false }, quotaStrip: { enabled: true, budget: false, go: false, plans: false } }),
  codingPlans: { workbuddy: { status: 'ok', message: '', fetchedAt: 0, windows: { balance: { text: '1,117', resetsAt: '' } } } },
  today: zeroDay(), month: zeroDay(), total: zeroDay(), history: [] }
const code = `
import React from ${JSON.stringify(req.resolve('react'))};
import * as ReactDOM from ${JSON.stringify(req.resolve('react-dom'))};
import {createRoot} from ${JSON.stringify(req.resolve('react-dom/client'))};
window.__ModuleLoader__={load:mod=>window.connectionUI=mod.factory(()=>({}))};
${connectionSource}
// This fixture pins the read-only tooltip rather than positioning it like DSH.
// Long credit notices can overlap the trigger and must let pointer events through.
function TestTooltip({children,label}){const[open,setOpen]=React.useState(false);return React.createElement('span',{style:{display:'contents'},onMouseEnter:()=>setOpen(true),onMouseLeave:()=>setOpen(false),onFocus:()=>setOpen(true),onBlur:()=>setOpen(false)},children,open?React.createElement('span',{role:'tooltip',className:'quota-test-tooltip'},label):null)}
const costRequire=name=>name==='react'?React:name==='react-dom'?ReactDOM:{Tooltip:TestTooltip};
costRequire.async=async path=>{
  if(path==='./client.codex.js')return window.codexUI;
  if(path==='./client.sidebar-icons.js')return window.iconUI;
  if(path==='./client.footer-chip.js')return window.footerUI;
  throw Error('Unexpected chunk')
};
window.__ModuleLoader__={load:mod=>window.footerUI=mod.factory(costRequire)};
${readFileSync('lib/client.footer-chip.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.iconUI=mod.factory(costRequire)};
${readFileSync('lib/client.sidebar-icons.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.codexUI=mod.factory(costRequire)};
${readFileSync('lib/client.codex.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.costUI=mod.factory(costRequire)};
${readFileSync('lib/client.ui.js', 'utf8')}
let state=${JSON.stringify(state)};const entries=new Map(),disposers=[];const services={};
let nativeQuota={status:'off',windows:{},message:''};window.nativeReads=0;window.forecastReads=0;
window.setNativeQuota=value=>nativeQuota=value;
let chatgptSubQuota={status:'ok',message:'',windows:{five:{percent:36,resetsAt:'2026-10-25T10:10:00.000Z'},weekly:{percent:14,resetsAt:'2026-10-29T00:10:00.000Z'}}};window.chatgptSubReads=0;
window.setChatgptSubQuota=value=>chatgptSubQuota=value;
const context={fiber:{uid:1},remote:{$mount:async()=>()=>{}},on:()=>()=>{},inject:(names,fn)=>{if(names.every(name=>services[name]))fn(context)},provide:(name,value)=>services[name]=value,
 effect:fn=>{const cleanup=fn();if(typeof cleanup==='function')disposers.push(cleanup);return cleanup},get:name=>services[name]};
connectionUI.installConnection(context);
services['remote.costMeter']={getLocalState:async()=>({ok:true,value:state}),getState:async()=>({ok:true,value:state}),
 getCodexResetForecast:async()=>{
   window.forecastReads++
   const deadline=window.testDeadline,expiresAt=Date.now()+(window.testTTL ?? 1800000),updatedAt=expiresAt-1800000
   const announcement=deadline?{kind:window.kind??'global',deadline,at:window.testSignalAt ?? updatedAt-60000,score:window.strong?93:62,strong:!!window.strong}:null
   return {ok:true,value:window.unavailable?null:{updatedAt,expiresAt,deadline,announcement,events:window.events??[],
     global:{p24:10,p48:19},probability:{p24:18,p48:33,combined:true}}}
 },
 getPiAiCodexQuota:async()=>{window.nativeReads++;return{ok:true,value:nativeQuota}},
 getChatgptSubQuota:async()=>{window.chatgptSubReads++;return{ok:true,value:chatgptSubQuota}},
 updateConfig:async patch=>{if(window.rejectSave)return{ok:false,error:{message:'Save failed'}};state={...state,config:{...state.config,...patch}};return{ok:true,value:state}}};
services.slots={entries:()=>[],inject:(name,fn)=>fn(),register:(options,component)=>{entries.set(options.name+':'+options.id,{options,component});return()=>{}}};
await costUI.apply(context);
await new Promise(resolve=>setTimeout(resolve,0));
const slot=entries.get('sidebar.footer.action:cost-meter'),stripSlot=entries.get('conversation.input.dock:cost-meter-qstrip'),injected=slot.options.inject(),store=injected.hooks.cost;
function useCost(pick){return pick(React.useSyncExternalStore(store.subscribe,store.getSnapshot))}
window.configure=patch=>injected.api.updateConfig(patch);window.current=()=>state.config;
window.setWorkBuddyBalance=text=>{state={...state,codingPlans:{...state.codingPlans,workbuddy:{...state.codingPlans.workbuddy,windows:{balance:{text,resetsAt:''}}}}}};
window.dispose=()=>{root.unmount();for(const fn of disposers.reverse())fn()};
function App(){const[wide,setWide]=React.useState(true);window.setWide=setWide;return React.createElement(React.Fragment,null,React.createElement(slot.component,{...injected,useCost,wide}),React.createElement('div',{id:'composer'},React.createElement(stripSlot.component,{...injected,useCost})))}
const root=createRoot(document.getElementById('root'));root.render(React.createElement(App));
`
const compiled = await build({ stdin: { contents: code, resolveDir: process.cwd(), loader: 'js' }, bundle: true, write: false, format: 'esm', platform: 'browser' })
let fiveReset = Date.parse('2026-10-19T10:10:00Z') / 1000, weeklyRemaining = 83
let resetCredits, signedIn = false, hasFive = true, reset = Date.parse('2026-10-25T00:10:00Z') / 1000
const calls = [], chatgptCalls = []
let chatgptSignedIn = false, chatgptHasFive = true
let chatgptSubSignedIn = false
const server = createServer(async (request, response) => {
  if (request.url === '/app.js') { response.setHeader('content-type', 'text/javascript'); return response.end(compiled.outputFiles[0].contents) }
  if (request.url === '/api/codex-subscription/usage') {
    const chunks = []; for await (const chunk of request) chunks.push(chunk)
    const message = JSON.parse(Buffer.concat(chunks)); calls.push(message)
    assert.equal(message.type, 'client-request'); assert.equal(message.method, 'codex-subscription/usage')
    response.setHeader('content-type', 'application/json')
    return response.end(JSON.stringify({ type: 'server-response', rpcId: message.rpcId, result: signedIn
      ? { ok: true, value: { resetCredits, rateLimits: [{ id: 'codex', windows: [...hasFive ? [{ windowSeconds: 18000, remainingPercent: 60, resetsAt: fiveReset }] : [], { windowSeconds: 604800, remainingPercent: weeklyRemaining, resetsAt: reset }] }] } }
      : { ok: false, error: { code: 'internal', message: 'ChatGPT subscription is not signed in', details: { issues: [] } } } }))
  }
  if (request.url === '/_dsh/dsh-chatgpt-sub/getCodexBridgeStatus') {
    assert.equal(request.method, 'GET')
    response.setHeader('content-type', 'application/json')
    return response.end(JSON.stringify({ ok: chatgptSubSignedIn, bound: chatgptSubSignedIn, routeConfigured: chatgptSubSignedIn }))
  }
  if (request.url === '/api/dsh-chatgpt-subscription/status' || request.url === '/api/dsh-chatgpt-subscription/quota/refresh') {
    const force = request.url.endsWith('/quota/refresh')
    assert.equal(request.method, force ? 'POST' : 'GET')
    chatgptCalls.push({ force })
    const quota = { state: chatgptSignedIn ? 'ready' : 'signed-out', buckets: [{ id: 'codex', windows: [
      ...chatgptHasFive ? [{ usedPercent: 66, windowDurationMins: 300, resetsAt: 1792404600 }] : [],
      { usedPercent: 21, windowDurationMins: 10080, resetsAt: 1792887000 },
    ] }] }
    response.setHeader('content-type', 'application/json')
    return response.end(JSON.stringify(force ? chatgptSignedIn ? { ok: true, value: quota } : { ok: false } : { ok: true, value: { authenticated: chatgptSignedIn, quota } }))
  }
  if (request.url !== '/') { response.statusCode = 404; return response.end() }
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end(`<!doctype html><html><head><meta charset="utf-8"><style>${readFileSync('test/fixtures/peak-theme.css', 'utf8')}body{margin:0;padding:24px}#root{width:280px}.quota-test-tooltip{pointer-events:none;position:fixed;bottom:18px;left:24px;max-width:calc(100vw - 48px);padding:10px 14px;border-radius:10px;background:#45474b;color:#fff;font:14px/1.65 system-ui;z-index:999}</style></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ executablePath, headless: true })
const page = await browser.newPage({ viewport: { width: 600, height: 400 }, timezoneId: 'Asia/Shanghai', locale: 'zh-CN' })
const errors = [], external = []
page.on('pageerror', error => errors.push(String(error)))
await page.context().route('**/*', route => {
  if (new URL(route.request().url()).origin !== origin) { external.push(route.request().url()); return route.abort() }
  return route.continue()
})
const output = resolve('.tmp-codex-quota-browser'); mkdirSync(output, { recursive: true })
try {
  await page.clock.install({ time: new Date('2026-10-19T07:39:00Z') })
  await page.goto(origin)
  const card = page.locator('[data-cm-display="codex"]')
  await card.getByText(/未取得额度/).waitFor()
  assert.equal(calls.length, 1, 'card and sidebar share the real Connection request')
  await page.screenshot({ path: join(output, 'unavailable.png') })
  signedIn = true
  await page.clock.fastForward(61_000)
  await card.getByText('剩余 60.00%', { exact: true }).waitFor()
  await card.getByText('剩余 83.00%', { exact: true }).waitFor()
  await page.locator('#composer').getByText(/周 剩余 83\.00%/).waitFor()
  await card.locator('.cm-codex-resets').getByText('5h · 10/19 18:10 重置', { exact: true }).waitFor()
  await card.locator('.cm-codex-resets').getByText('7d · 10/25 08:10 重置', { exact: true }).waitFor()
  assert.equal(await card.locator('.cm-mm-row .cm-bbox-fill').evaluateAll(nodes => nodes.map(n => n.style.width).join(',')), '60%,83%')
  assert.equal(calls.length, 2, 'sign-in recovers through the real RPC without remounting')
  await page.waitForFunction(() => window.forecastReads === 1)
  assert.equal(await page.locator('.cm-codex-alert,.cm-forecast-marker').count(), 0, 'ordinary odds do not trigger default alerts')
  await page.evaluate(() => window.configure({ codexResetAlerts: false }))
  const quietReads = await page.evaluate(() => window.forecastReads)
  await page.locator('#composer .cm-qchip').hover()
  const tooltip = page.getByRole('tooltip')
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /5h: 剩余 60\.00% · 重置:2026\/10\/19 18:10:00/)
  assert.match(await tooltip.innerText(), /7d: 剩余 83\.00% · 重置:2026\/10\/25 08:10:00/)
  assert.match(await tooltip.innerText(), /更新于 .*\n点击立即刷新/)
  assert.equal(await tooltip.locator('span').first().evaluate(node => getComputedStyle(node).whiteSpace), 'pre-line')
  await page.screenshot({ path: join(output, 'composer-codex-dual-reset.png') })
  await page.mouse.move(590, 5)
  await page.screenshot({ path: join(output, 'quota-dual.png') })
  const layouts = []
  const checkLayout = async (locale, mode, theme, width, rows) => {
    await page.evaluate(({ locale, mode, theme, width }) => {
      document.documentElement.dataset.theme = theme
      document.getElementById('root').style.width = width + 'px'
      return window.configure({ locale, sidebarSimple: mode === 'simple', sidebarStyle: mode === 'compact' ? 'compact' : 'standard' })
    }, { locale, mode, theme, width })
    if (mode === 'compact') {
      const timeline = card.locator('.cm-codex-timeline')
      await timeline.first().waitFor()
      assert.equal(await timeline.count(), rows)
      assert.equal(await card.evaluate(n => n.scrollWidth <= n.clientWidth), true)
      const positions = await timeline.evaluateAll(nodes => nodes.map(n => {
        const bar = n.querySelector('.cm-bbox-bar').getBoundingClientRect()
        const fill = n.querySelector('.cm-bbox-fill').getBoundingClientRect()
        if (bar.width < 25 || Math.abs(fill.right - bar.right) > 1) throw Error(JSON.stringify({bar,fill}))
        return Math.round(100 * (fill.left - bar.left) / bar.width)
      }))
      assert.deepEqual(positions, rows === 2 ? [40, 17] : [17])
      assert.equal(await card.locator('.cm-codex-tick').count(), rows)
      if (rows === 2) assert.ok(Math.abs(await timeline.first().locator('.cm-codex-tick').evaluate(n => parseFloat(n.style.left)) - 50) < 2)
      if (width === 324 && locale === 'zh') await card.screenshot({ path: join(output, `timeline-${theme}-${rows}.png`) })
      return
    }
    const values = await card.evaluate(node => {
      const box = node.getBoundingClientRect(), head = node.querySelector('.cm-codex-head').getBoundingClientRect(), reset = node.querySelector('.cm-codex-resets').getBoundingClientRect()
      return { overflow: node.scrollWidth > node.clientWidth, right: box.right - parseFloat(getComputedStyle(node).paddingRight) - reset.right,
        top: Math.abs(head.top - reset.top), bars: [...node.querySelectorAll('.cm-mm-row .cm-bbox-bar')].map(n => n.getBoundingClientRect().width),
        firstRowTop: node.querySelector('.cm-mm-row').getBoundingClientRect().top, headBottom: head.bottom }
    })
    assert.equal(values.overflow, false, [locale, mode, theme, width].join('/'))
    assert.ok(Math.abs(values.right) <= 2 && values.top <= 2, 'reset times stay at the top right: ' + JSON.stringify(values))
    assert.ok(values.bars.length === rows && values.bars.every(width => width >= 25), 'all actual windows retain visible progress bars: ' + JSON.stringify(values))
    assert.ok(values.firstRowTop >= values.headBottom, 'reset times do not overlap the progress rows')
    layouts.push({ locale, mode, theme, width, rows })
    if (width === 324 && locale === 'zh') await page.screenshot({ path: join(output, `progress-${theme}-${mode}-${rows}.png`) })
  }
  for (const locale of ['zh', 'en']) for (const mode of ['standard', 'compact', 'simple']) for (const theme of ['light', 'dark']) for (const width of [324, 280, 200]) await checkLayout(locale, mode, theme, width, 2)
  await page.evaluate(() => window.configure({ locale: 'zh', sidebarSimple: false, sidebarStyle: 'standard' }))
  hasFive = false
  await card.click(); await page.waitForFunction(() => document.querySelector('[data-cm-display="codex"]').getAttribute('aria-busy') === 'false')
  assert.doesNotMatch(await card.innerText(), /5h/, 'weekly-only accounts never render a 5h row')
  assert.equal(await page.locator('#composer .cm-qseg').count(), 1, 'weekly-only accounts render exactly one composer segment')
  assert.equal(calls.at(-1).payload.force, true)
  await page.locator('#composer .cm-qchip').hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /7d: 剩余 83\.00% · 重置:2026\/10\/25 08:10:00/)
  assert.doesNotMatch(await tooltip.innerText(), /5h:/)
  await page.screenshot({ path: join(output, 'composer-codex-weekly-reset.png') })
  await page.mouse.move(590, 5)

  await card.locator('.cm-codex-resets').getByText('10/25 08:10 重置', { exact: true }).waitFor()
  for (const mode of ['standard', 'compact', 'simple']) for (const theme of ['light', 'dark']) await checkLayout('zh', mode, theme, 324, 1)
  await page.screenshot({ path: join(output, 'quota.png') })
  // Keep the account weekly-only and exercise the shipped credit layout at narrow widths.
  const expiry = Date.parse('2026-10-20T06:14:43Z')
  resetCredits = { availableCount: 4, credits: [expiry, expiry + 25, expiry + 80, reset * 1000].map(expiresAt => ({ expiresAt, name: 'private' })) }
  await card.click()
  await card.getByText('重置券 ×4', { exact: true }).waitFor()
  await card.hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /券到期 2026-10-20 14:14:43 HKT ×3/)
  assert.match(await tooltip.innerText(), /到期不早于本轮恢复/)
  assert.doesNotMatch(await tooltip.innerText(), /private|5h/)
  await page.mouse.move(590, 5)
  await page.locator('#composer .cm-qchip').hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /重置券 ×4 · 最早到期 2026-10-20 14:14:43 HKT/)
  assert.equal(await page.locator('#composer .cm-qseg').count(), 1)
  await page.mouse.move(590, 5)
  for (const locale of ['en', 'zh']) for (const width of [200, 280, 324]) {
    for (const mode of ['standard', 'simple', 'compact']) await checkLayout(locale, mode, 'light', width, 1)
    const elapsed = await card.locator('.cm-codex-elapsed').innerText()
    assert.match(elapsed, locale === 'zh' ? /已过 \d+% · 重置券 ×4/ : /\d+% elapsed · Reset credits ×4/)
    const markers = card.locator('[data-cm-credit-count]')
    assert.deepEqual(await markers.evaluateAll(nodes => nodes.map(n => Number(n.dataset.cmCreditCount))), [1, 2, 1])
    assert.equal(await markers.last().evaluate(n => n.style.left), '100%')
    await card.screenshot({ path: join(output, 'credits-' + locale + '-' + width + '.png') })
  }
  for (const theme of ['light', 'dark']) {
    await checkLayout('zh', 'compact', theme, 324, 1)
    await page.mouse.move(590, 5)
    await tooltip.waitFor({ state: 'hidden' })
    const { x, y, width, height } = await card.boundingBox()
    await page.screenshot({
      path: join(output, `credits-${theme}.png`),
      clip: { x: x - 4, y: y - 4, width: width + 8, height: height + 8 },
    })
  }
  const beforeIcons = calls.length
  await page.evaluate(() => window.configure({ sidebarStyle: 'icons' }))
  const icon = page.locator('button[data-cm-display="codex"]')
  await icon.waitFor()
  assert.match(await icon.getAttribute('title'), /重置券 ×4 · 最早到期 2026-10-20 14:14:43 HKT/)
  assert.equal(calls.length, beforeIcons, 'icon summary reuses the same snapshot')
  await page.evaluate(() => window.configure({ sidebarStyle: 'compact' }))
  await card.locator('.cm-codex-credits').waitFor()
  resetCredits = undefined
  await card.click()
  await card.locator('.cm-codex-credits').waitFor({ state: 'detached' })
  await page.evaluate(() => window.configure({ sidebarStyle: 'standard' }))
  await page.evaluate(() => window.configure({ barDirections: { plan: 'used' } }))
  await card.getByText('剩余 83.00%', { exact: true }).waitFor()
  await page.evaluate(() => { document.getElementById('root').style.width = '200px' })
  assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth), true)
  await page.screenshot({ path: join(output, 'quota-narrow.png') })
  await page.evaluate(() => window.configure({ locale: 'en' }))
  await card.getByText('83.00% remaining', { exact: true }).waitFor()
  assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth), true)
  await page.screenshot({ path: join(output, 'quota-en.png') })
  await page.evaluate(() => window.setWide(false))
  await card.getByText('83.00% remaining', { exact: true }).waitFor()
  assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth), true)
  await page.evaluate(() => window.setWide(true))
  for (const missing of [null, 'invalid']) {
    reset = missing
    await card.click(); await page.waitForFunction(() => document.querySelector('[data-cm-display="codex"]').getAttribute('aria-busy') === 'false')
    assert.equal(await card.locator('.cm-codex-resets > span').count(), 0, 'missing or invalid reset times do not invent a date')
    assert.equal(await card.locator('.cm-mm-row .cm-bbox-fill').evaluate(node => node.style.width), '83%')
    await page.locator('#composer .cm-qchip').hover()
    await tooltip.waitFor()
    assert.match(await tooltip.innerText(), /7d: 83\.00% remaining/)
    assert.doesNotMatch(await tooltip.innerText(), /Resets:|Invalid Date/)
    await page.mouse.move(590, 5)

  }
  await page.evaluate(() => window.configure({ codexQuotaStrip: false }))
  await page.locator('#composer .cm-qchip').waitFor({ state: 'detached' })
  assert.equal(await card.count(), 1, 'composer switch keeps the sidebar')
  await page.evaluate(() => window.configure({ codexQuotaStrip: true, codexQuotaSidebar: false }))
  await card.waitFor({ state: 'detached' })
  await page.locator('#composer').getByText('83.00% remaining', { exact: true }).waitFor()
  await page.evaluate(() => window.configure({ codexQuotaStrip: false }))
  await page.locator('#composer .cm-qchip').waitFor({ state: 'detached' })
  const count = calls.length
  await page.clock.fastForward(360_000)
  assert.equal(calls.length, count, 'hiding both surfaces stops quota reads without changing the enabled account')
  await page.evaluate(() => window.configure({ sidebarSimple: false, sidebarStyle: 'standard', codingPlans: { workbuddy: { enabled: true, display: 'sidebar' } } }))
  const workbuddy = page.locator('[data-cm-plan="workbuddy"]')
  await workbuddy.waitFor()
  assert.equal((await workbuddy.innerText()).split('1,117').length - 1, 1, 'WorkBuddy balance appears once')
  assert.match(await workbuddy.locator('.cm-mm-title').innerText(), /WorkBuddy[\s\S]*1,117/)
  await page.evaluate(() => window.configure({ locale: 'zh' }))
  assert.match(await workbuddy.innerText(), /WorkBuddy 积分/)
  await workbuddy.screenshot({ path: join(output, 'workbuddy-balance.png') })
  const workbuddyLayouts = []
  for (const balance of ['1,117', '363', '0', '123,456,789.1234']) for (const locale of ['zh', 'en']) for (const mode of ['standard', 'compact', 'summary', 'simple']) for (const theme of ['light', 'dark']) for (const width of [324, 280, 200]) {
    await page.evaluate(({ balance, locale, mode, theme, width }) => {
      window.setWorkBuddyBalance(balance)
      document.documentElement.dataset.theme = theme
      document.getElementById('root').style.width = width + 'px'
      return window.configure({ locale, sidebarSimple: mode === 'simple', sidebarStyle: mode === 'simple' ? 'standard' : mode })
    }, { balance, locale, mode, theme, width })
    const expectedBalance = Number(balance.replaceAll(',', '')).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    assert.equal((await workbuddy.innerText()).split(expectedBalance).length - 1, 1, 'WorkBuddy balance remains present exactly once')
    const geometry = await workbuddy.evaluate(node => {
      const box = node.getBoundingClientRect(), style = getComputedStyle(node)
      const title = node.querySelector('.cm-mm-title'), value = title.querySelector('.cm-mm-text')
      const range = document.createRange(); range.selectNodeContents(value)
      const edge = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth)
      const valueBox = value.getBoundingClientRect()
      return { rightGap: edge - valueBox.right, textAlign: getComputedStyle(value).textAlign,
        overflow: node.scrollWidth > node.clientWidth, textRightGap: edge - range.getBoundingClientRect().right,
        valueFits: value.scrollWidth <= value.clientWidth, titleWidth: title.getBoundingClientRect().width }
    })
    const context = [balance, locale, mode, theme, width].join('/')
    if (Math.abs(geometry.rightGap) > 1 || geometry.overflow) await workbuddy.screenshot({ path: join(output, 'workbuddy-alignment-failure.png') })
    assert.ok(Math.abs(geometry.rightGap) <= 1, context + ' WorkBuddy balance reaches the card content edge: ' + JSON.stringify(geometry))
    assert.equal(geometry.textAlign, 'right', context + ' WorkBuddy text is right aligned')
    assert.equal(geometry.overflow, false, context + ' WorkBuddy card fits without horizontal overflow')
    if (geometry.valueFits) assert.ok(Math.abs(geometry.textRightGap) <= 1, context + ' visible balance text reaches the right edge')
    workbuddyLayouts.push({ balance, locale, mode, theme, width })
    if (balance === '363' && locale === 'zh' && width === 280) await workbuddy.screenshot({ path: join(output, 'workbuddy-' + mode + '-' + theme + '.png') })
  }
  await page.evaluate(() => {
    document.getElementById('root').style.width = '280px'
    window.setWorkBuddyBalance('1,117')
    return window.configure({ locale: 'zh', sidebarSimple: false, sidebarStyle: 'standard' })
  })
  await page.evaluate(() => window.configure({ codingPlans: { workbuddy: { enabled: false, display: 'sidebar' } } }))
  await workbuddy.waitFor({ state: 'detached' })
  const oldCalls = calls.length
  await page.evaluate(() => window.configure({ codexQuotaSource: 'chatgpt', codexQuotaSidebar: true, codexQuotaStrip: true }))
  await card.getByText(/未取得额度/).waitFor()
  assert.equal(chatgptCalls.length, 1, 'both display positions share one ChatGPT status read')
  chatgptSignedIn = true
  await page.clock.fastForward(61_000)
  await card.getByText('剩余 34.00%', { exact: true }).waitFor()
  await card.getByText('剩余 79.00%', { exact: true }).waitFor()
  await page.locator('#composer').getByText(/周 剩余 79\.00%/).waitFor()
  assert.equal(calls.length, oldCalls, 'explicit ChatGPT quota never reads the other subscription account')
  assert.equal(await card.locator('.cm-mm-row .cm-bbox-fill').evaluateAll(nodes => nodes.map(n => n.style.width).join(',')), '34%,79%')
  await card.screenshot({ path: join(output, 'chatgpt-quota-dual.png') })
  chatgptHasFive = false
  await card.click(); await page.waitForFunction(() => document.querySelector('[data-cm-display="codex"]').getAttribute('aria-busy') === 'false')
  assert.equal(chatgptCalls.at(-1).force, true, 'click uses the ChatGPT refresh endpoint')
  assert.doesNotMatch(await card.innerText(), /5h/)
  assert.equal(await page.locator('#composer .cm-qseg').count(), 1)
  chatgptSignedIn = false
  await card.click(); await card.getByText(/未取得额度/).waitFor()
  assert.equal(calls.length, oldCalls, 'a signed-out explicit source keeps its retry entry')
  chatgptSignedIn = true
  await card.click(); await card.getByText('剩余 79.00%', { exact: true }).waitFor()
  signedIn = false
  const chatgptCount = chatgptCalls.length
  await page.evaluate(() => window.configure({ codexQuotaSource: 'auto' }))
  await page.waitForFunction(() => document.querySelector('[data-cm-display="codex"]').getAttribute('aria-busy') === 'false')
  await card.getByText('剩余 79.00%', { exact: true }).waitFor()
  assert.equal(calls.length, oldCalls + 1, 'auto first checks the original subscription RPC')
  assert.equal(chatgptCalls.length, chatgptCount + 1, 'auto recovers through ChatGPT when the first source is signed out')
  await card.screenshot({ path: join(output, 'chatgpt-quota-weekly.png') })
  const beforeNative={subscription:calls.length,chatgpt:chatgptCalls.length}
  await page.evaluate(async () => {
    window.setNativeQuota({status:'ok',message:'',windows:{weekly:{percent:31,resetsAt:'2026-10-25T00:10:00.000Z'}}})
    await window.configure({codexQuotaSource:'pi-ai'})
  })
  await card.getByText('剩余 69.00%', {exact:true}).waitFor()
  assert.equal(await card.locator('.cm-mm-row').count(),1,'native pi-ai Pro does not invent a 5h quota')
  assert.equal(calls.length,beforeNative.subscription);assert.equal(chatgptCalls.length,beforeNative.chatgpt,'explicit pi-ai source reads no other accounts')
  await page.evaluate(() => window.configure({codexQuotaSource:'auto'}))
  await card.getByText('剩余 69.00%', {exact:true}).waitFor()
  assert.equal(chatgptCalls.length,beforeNative.chatgpt,'auto uses native login before HTTP fallback')
  await page.evaluate(() => window.setNativeQuota({status:'error',message:'pi-ai 登录需要刷新',windows:{}}))
  await card.click();await card.getByText('剩余 79.00%',{exact:true}).waitFor()
  await page.evaluate(() => window.configure({codexQuotaSource:'pi-ai'}))
  await card.getByText('pi-ai 登录需要刷新',{exact:true}).waitFor()
  await page.evaluate(() => window.setNativeQuota({status:'ok',message:'',windows:{weekly:{percent:35,resetsAt:''},five:{percent:12,resetsAt:''}}}))
  await card.click();await card.getByText('剩余 65.00%',{exact:true}).waitFor()
  await card.getByText('剩余 88.00%',{exact:true}).waitFor()
  await card.screenshot({path:join(output,'pi-ai-quota-recovered.png')})
  const otherReads = { subscription: calls.length, multi: chatgptCalls.length, native: await page.evaluate(() => window.nativeReads) }
  await page.evaluate(() => window.configure({ codexQuotaSource: 'chatgpt-sub' }))
  await card.getByText(/未取得额度/).waitFor()
  assert.equal(await page.evaluate(() => window.chatgptSubReads), 0, 'signed-out plugin does not access its credential')
  chatgptSubSignedIn = true
  await card.click(); await card.getByText('剩余 64.00%', { exact: true }).waitFor(); await card.getByText('剩余 86.00%', { exact: true }).waitFor()
  assert.equal(await card.locator('.cm-mm-row .cm-bbox-fill').evaluateAll(nodes => nodes.map(node => node.style.width).join(',')), '64%,86%')
  await page.locator('#composer').getByText(/5h 剩余 64\.00%/).waitFor()
  await card.screenshot({ path: join(output, 'chatgpt-sub-quota-dual.png') })
  assert.equal(calls.length, otherReads.subscription); assert.equal(chatgptCalls.length, otherReads.multi)
  assert.equal(await page.evaluate(() => window.nativeReads), otherReads.native, 'explicit source never reads another account')
  await page.evaluate(() => window.setChatgptSubQuota({ status: 'ok', message: '', windows: { weekly: { percent: 28, resetsAt: '' } } }))
  await card.click(); await card.getByText('剩余 72.00%', { exact: true }).waitFor()
  assert.equal(await card.locator('.cm-mm-row').count(), 1, 'weekly-only ChatGPT sub quota has no invented 5h row')
  const subReads = await page.evaluate(() => window.chatgptSubReads)
  chatgptSubSignedIn = false
  await card.click(); await card.getByText(/未取得额度/).waitFor()
  assert.equal(await page.evaluate(() => window.chatgptSubReads), subReads, 'unbinding clears the graph and cannot query a leftover credential')
  chatgptSubSignedIn = true
  await page.evaluate(() => { window.setNativeQuota({ status: 'off', message: '', windows: {} }); return window.configure({ codexQuotaSource: 'auto' }) })
  await card.getByText('剩余 72.00%', { exact: true }).waitFor()
  assert.equal(chatgptCalls.length, otherReads.multi, 'auto discovers ChatGPT sub before multi-provider fallback')
  await card.screenshot({ path: join(output, 'chatgpt-sub-quota-weekly.png') })
  assert.equal(await page.evaluate(() => window.forecastReads), quietReads)
  assert.equal(await page.locator('.cm-reset-forecast,.cm-forecast-marker').count(), 0)
  // Same synthetic week and credit in all modes. Place the credit directly above the deadline.
  const hour = 3600000, now = Date.parse('2026-12-26T04:00:00Z'), deadline = now + 20 * hour
  await page.clock.setSystemTime(now)
  signedIn = true
  hasFive = false
  weeklyRemaining = 97
  reset = (now + 166 * hour + 20 * 60000) / 1000
  resetCredits = { availableCount: 1, credits: [{ expiresAt: deadline }] }
  await page.setViewportSize({ width: 640, height: 820 })
  await page.mouse.move(590, 5)
  await page.evaluate(deadline => {
    window.testDeadline = deadline
    return window.configure({ locale: 'zh', codexQuotaSource: 'subscription', sidebarSimple: false, sidebarStyle: 'compact' })
  }, deadline)
  await card.getByText('剩余 97.00%', { exact: true }).waitFor()
  const diamond = card.locator('a.cm-forecast-marker')
  const credit = card.locator('[data-cm-credit-count]')
  const chip = page.locator('#composer .cm-qchip').filter({ hasText: 'Codex' })
  const enabled = value => page.evaluate(codexResetForecast => window.configure({ codexResetForecast }), value)
  const quiet = async () => {
    await page.mouse.move(590, 5)
    await page.evaluate(() => document.activeElement.blur())
    await tooltip.waitFor({ state: 'hidden' })
  }
  const geometry = () => card.evaluate(n => {
    const footer = n.closest('.cm-footer-stack'), chip = document.querySelector('#composer .cm-qchip')
    const box = el => {
      const { width, height } = el.getBoundingClientRect()
      return { width, height }
    }
    return {
      card: box(n), footer: box(footer), rows: footer.querySelectorAll('.cm-mm-row').length,
      lines: footer.innerText.split('\n'), chip: box(chip), chipMarkup: chip.innerHTML,
      credits: [...n.querySelectorAll('[data-cm-credit-count]')].map(c => [c.outerHTML, c.getBoundingClientRect().toJSON()]),
    }
  })
  const checkPosition = async (marker, target, end, duration) => {
    const actual = await marker.evaluate(n => {
      const bar = n.closest('.cm-bbox-bar').getBoundingClientRect(), d = n.querySelector('svg').getBoundingClientRect()
      return { x: d.x + d.width / 2 - bar.x, y: d.y + d.height / 2 - bar.y - bar.height / 2, width: bar.width }
    })
    const expected = (target - (end - duration)) / duration * actual.width
    assert.ok(actual.width > 0 && Math.abs(actual.x - expected) < 0.1 && Math.abs(actual.y) < 0.1, JSON.stringify({ actual, expected }))
  }
  const forecastLayouts = []
  for (const [mode, width, theme] of [
    ['compact', 324, 'light'], ['compact', 200, 'light'], ['compact', 324, 'dark'],
    ['standard', 280, 'light'], ['text', 280, 'light'], ['rail', 64, 'light'],
  ]) {
    const graph = !['rail', 'text'].includes(mode)
    await page.evaluate(({ mode, width, theme }) => {
      document.documentElement.dataset.theme = theme
      document.getElementById('root').style.width = width + 'px'
      window.setWide(mode !== 'rail')
      return window.configure({ sidebarTextOnly: mode === 'text', sidebarStyle: ['rail', 'text'].includes(mode) ? 'compact' : mode })
    }, { mode, width, theme })
    if (mode === 'rail') await page.locator('.cm-footer-stack.rail').waitFor()
    else if (mode === 'standard') await card.locator('.cm-codex-head').waitFor()
    else await card.locator('.cm-codex-timeline').waitFor()
    assert.equal(await page.locator('.cm-forecast-marker,.cm-forecast-notice,.cm-reset-forecast').count(), 0)
    const off = await geometry()
    if (mode === 'compact' && width === 324 && theme === 'light') await card.screenshot({ path: join(output, 'forecast-off.png') })
    await enabled(true)
    if (graph) await diamond.waitFor({ timeout: 3000 })
    await card.hover()
    await tooltip.getByText(/24h 18% · 48h 33%/).first().waitFor({ timeout: 3000 })
    await quiet()
    assert.equal(await diamond.count(), graph ? 1 : 0)
    assert.equal(await page.locator('.cm-forecast-notice,.cm-reset-forecast,#composer .cm-forecast-marker').count(), 0)
    const on = await geometry()
    assert.deepEqual(on, off, mode + ' must preserve footer, card, text, strip and credit geometry')
    forecastLayouts.push({ mode, width, theme, off: off.card.height, on: on.card.height, footer: on.footer.height, rows: on.rows, lines: on.lines.length })
    if (graph) {
      await checkPosition(diamond, deadline, reset * 1000, 168 * hour)
      assert.equal(await diamond.getAttribute('href'), 'https://codex-reset.com/')
      assert.equal(await diamond.getAttribute('target'), '_blank')
      assert.equal(await diamond.getAttribute('rel'), 'noopener noreferrer')
      for (const attr of ['aria-label', 'title']) assert.match(await diamond.getAttribute(attr), /预计 12\/27 08:00 前全局重置 UTC\+8 · 第三方 · codex-reset.com/)
      assert.equal(await diamond.locator('xpath=ancestor::*[@aria-hidden="true"]').count(), 0)
      assert.ok(await card.evaluate(n => n.scrollWidth <= n.clientWidth))
      if (mode !== 'standard') {
        assert.equal(await credit.count(), 1)
        const c = await credit.boundingBox(), d = await diamond.boundingBox()
        assert.ok(c.y + c.height <= d.y && Math.abs(c.x + c.width / 2 - d.x - d.width / 2) < 0.1)
        assert.notEqual(await credit.locator('path').getAttribute('d'), await diamond.locator('path').getAttribute('d'))
      }
      await card.screenshot({ path: join(output, 'forecast-' + mode + '-' + width + '-' + theme + '.png') })
    } else assert.equal(await card.locator('a').count(), 0)
    if (mode === 'compact' && width === 324 && theme === 'light') {
      assert.equal(await page.evaluate(() => window.forecastReads), quietReads + 1)
      for (const target of [diamond, credit, chip]) {
        await target.hover()
        await tooltip.waitFor()
        const label = await tooltip.innerText()
        assert.match(label, /◆ 预计 12\/27 08:00 前全局重置 UTC\+8/)
        assert.match(label, /24h 18% · 48h 33%/)
        assert.match(label, /仅全局重置预测 · 24h 10% · 48h 19%/)
        assert.match(label, /更新于 12\/26 12:00 \(UTC\+8\)/)
        assert.match(label, /非官方/)
        assert.match(label, /券到期|最早到期/)
        assert.equal(await tooltip.locator('a').getAttribute('href'), 'https://codex-reset.com/')
        if (target === diamond) await tooltip.screenshot({ path: join(output, 'forecast-tip.png') })
        await quiet()
      }
      const beforeClick = calls.length
      await diamond.evaluate(link => link.addEventListener('click', e => e.preventDefault()))
      await diamond.click()
      await quiet()
      await card.focus()
      await page.keyboard.press('Tab')
      await tooltip.waitFor()
      assert.match(await tooltip.innerText(), /◆ 预计 .*UTC\+8/)
      assert.equal(await diamond.evaluate(n => n === document.activeElement), true)
      await diamond.press('Enter')
      await quiet()
      assert.equal(calls.length, beforeClick, 'source clicks and keyboard activation do not refresh quota')
    }
    await enabled(false)
    await diamond.waitFor({ state: 'detached' })
    await card.hover()
    await tooltip.waitFor()
    assert.doesNotMatch(await tooltip.innerText(), /codex-reset|24h 18%|预计/)
    await quiet()
  }
  console.log('[ok] zero extra height or rows', JSON.stringify(forecastLayouts))
  // A 20h deadline is beyond the five-hour graph. Do not pin it to the right edge.
  hasFive = true
  fiveReset = (now + 3 * hour) / 1000
  await page.evaluate(() => {
    document.getElementById('root').style.width = '324px'
    window.setWide(true)
    return window.configure({ sidebarTextOnly: false, sidebarStyle: 'compact', locale: 'en' })
  })
  await card.locator('.cm-codex-timeline').waitFor()
  await card.click()
  await card.getByText(/5h/).first().waitFor()
  await enabled(true)
  await diamond.waitFor()
  assert.equal(await card.locator('.cm-codex-timeline').first().locator('.cm-forecast-marker').count(), 0)
  assert.match(await diamond.getAttribute('aria-label'), /Global reset expected by .*UTC\+8/)
  await enabled(false)
  await diamond.waitFor({ state: 'detached' })
  // Equality is in range. One millisecond later, the 5h marker must disappear.
  for (const delta of [0, 1]) {
    await page.evaluate(d => { window.testDeadline = d }, fiveReset * 1000 + delta)
    await enabled(true)
    await card.locator('.cm-codex-timeline').last().locator('.cm-forecast-marker').waitFor()
    assert.equal(await diamond.count(), delta ? 1 : 2)
    if (!delta) await checkPosition(diamond.first(), fiveReset * 1000, fiveReset * 1000, 5 * hour)
    await enabled(false)
    await diamond.first().waitFor({ state: 'detached' })
  }
  await page.evaluate(() => { window.testDeadline = Date.now() + 120000 })
  const soon = await page.evaluate(() => window.testDeadline)
  await enabled(true)
  await diamond.nth(1).waitFor()
  await checkPosition(diamond.first(), soon, fiveReset * 1000, 5 * hour)
  await checkPosition(diamond.last(), soon, reset * 1000, 168 * hour)
  await page.clock.fastForward(121000)
  await diamond.first().waitFor({ state: 'detached' })
  await card.hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), /24h 18% · 48h 33%/)
  assert.doesNotMatch(await tooltip.innerText(), /expected by/)
  await enabled(false)
  await page.locator('.cm-reset-forecast').first().waitFor({ state: 'detached' })
  assert.doesNotMatch(await tooltip.innerText(), /codex-reset|24h 18%/)
  // A probability pair without a notice belongs only in the tooltip.
  await page.evaluate(() => { window.testDeadline = null; window.testTTL = 30000 })
  await enabled(true)
  await tooltip.getByText(/Global reset or new reset credit forecast/).waitFor()
  assert.equal(await diamond.count(), 0)
  await page.clock.fastForward(31000)
  await tooltip.locator('a').waitFor({ state: 'detached' })
  assert.doesNotMatch(await tooltip.innerText(), /codex-reset|24h 18%/)
  assert.match(await tooltip.innerText(), /Weekly quota/)
  await enabled(false)
  const reads = await page.evaluate(() => window.forecastReads)
  await page.clock.fastForward(660000)
  assert.equal(await page.evaluate(() => window.forecastReads), reads)
  console.log('[ok] forecast placement, links, bilingual tooltip, strip, rail, deadline, disabled cleanup')
  await page.evaluate(() => window.configure({ codexQuotaSidebar: false, codexQuotaStrip: false }))
  await card.waitFor({ state: 'detached' })
  await chip.waitFor({ state: 'detached' })
  await enabled(true)
  const stoppedQuota = calls.length, stopped = chatgptCalls.length, stoppedNative=await page.evaluate(()=>window.nativeReads), stoppedSub=await page.evaluate(()=>window.chatgptSubReads)
  await page.clock.fastForward(360_000)
  assert.equal(await page.evaluate(() => window.forecastReads), reads, 'no forecast queries with both positions hidden')
  assert.equal(calls.length, stoppedQuota, 'hiding both subscription positions stops reads')
  assert.equal(chatgptCalls.length, stopped, 'hiding both ChatGPT quota positions stops reads')
  assert.equal(await page.evaluate(()=>window.nativeReads),stoppedNative,'hiding both native quota positions stops reads')
  assert.equal(await page.evaluate(()=>window.chatgptSubReads),stoppedSub,'hiding both ChatGPT sub positions stops reads')
  await checkResetNotices(reads)
  assert.deepEqual(errors, []); assert.deepEqual(external, [])
  writeFileSync(join(output, 'result.json'), JSON.stringify({ passed: true, calls: calls.length, chatgptCalls, layouts, workbuddyLayouts, forecastLayouts, remainingBars: true, resetTopRight: true, composerResetTooltip: true, weeklyOnly: true, missingReset: true, externalRequests: 0, browserErrors: errors }, null, 2))
  await page.evaluate(() => window.dispose())
  console.log('[ok] Codex quota: shipped assets, DSH Connection RPC, native pi-ai and ChatGPT HTTP, login recovery, weekly-only/dual windows, source fallback and disable cleanup')
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }

async function checkResetNotices(baseline) {
  const notice = page.locator('.cm-codex-alert')
  const hits = () => page.evaluate(() => window.forecastReads)
  const toggle = patch => page.evaluate(p => window.configure(p), patch)
  const advance = async () => { await page.clock.fastForward(61_000); await page.evaluate(() => new Promise(r => requestAnimationFrame(r))) }
  const absent = () => notice.waitFor({ state: 'detached', timeout: 3000 })
  const button = name => notice.getByRole('button', { name, exact: true })
  const expectNotice = async title => {
    await notice.getByText(title, { exact: true }).waitFor({ timeout: 5000 })
    assert.equal(await notice.count(), 1)
    assert.ok(await notice.evaluate(node => node.scrollWidth <= node.clientWidth))
  }
  await page.mouse.move(590, 5)
  await page.evaluate(() => {
    window.testTTL = undefined
    window.testSignalAt = Date.now() - 60000
    window.testDeadline = Date.now() + 6 * 3600000
    window.strong = true
    const typed = document.createElement('textarea')
    document.body.append(typed)
    typed.id = 'typing'
    typed.focus()
  })
  await toggle({ locale: 'zh', codexResetAlerts: true, codexResetForecast: false, codexQuotaSidebar: true, codexQuotaStrip: true })
  await expectNotice('Codex 全局重置预告')
  assert.equal(await hits(), baseline + 1, 'one shared RPC for sidebar and composer')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'typing', 'notice must not steal keyboard focus')
  assert.equal(await page.locator('.cm-forecast-marker').count(), 0, 'default popup does not enable forecast details')
  assert.match(await notice.innerText(), /剩余 97\.00%/)
  assert.match(await notice.innerText(), /不会累加|不叠加/)
  assert.equal(await notice.locator('a').getAttribute('href'), 'https://codex-reset.com/')
  await notice.screenshot({ path: join(output, 'reset-notice.png') })
  await button('详细设置').click()
  await expectNotice('Codex 提醒设置')
  const choices = notice.getByRole('checkbox')
  assert.deepEqual(await choices.evaluateAll(list => list.map(c => c.checked)), [true, false, false])
  await choices.nth(1).check()
  await notice.screenshot({ path: join(output, 'reset-settings.png') })
  await page.evaluate(() => { window.rejectSave = true })
  await button('保存设置').click()
  await notice.getByRole('alert').waitFor({ timeout: 3000 })
  await page.evaluate(() => { window.rejectSave = false })
  await button('保存设置').click()
  await absent()
  await page.locator('.cm-forecast-marker').first().waitFor({ timeout: 3000 })
  assert.equal(await page.evaluate(() => window.current().codexResetForecast), true)
  await advance()
  await absent()
  assert.equal(await hits(), baseline + 2, 'one shared refresh per minute')
  await toggle({ codexQuotaSidebar: false, codexResetForecast: false })
  await advance()
  await absent()
  await page.evaluate(() => { window.kind = 'banked' })
  await advance()
  await expectNotice('Codex 发券消息')
  assert.match(await notice.innerText(), /发券不会自动恢复额度/)
  await button('关闭重置提醒').click()
  await absent()
  assert.equal(await page.evaluate(() => window.current().codexResetAlerts), false)
  const off = await hits()
  await advance()
  assert.equal(await hits(), off)
  await toggle({ codexResetExpiryAlerts: true })
  await expectNotice('Codex 重置券即将到期')
  assert.equal(await notice.locator('a').count(), 0)
  await button('保留提醒').click()
  await advance()
  await absent()
  assert.equal(await hits(), off, 'known expiry works locally with both online features disabled')
  await page.evaluate(() => {
    window.testDeadline = null
    window.events = [{kind:'global',at:Date.now()}]
    Object.defineProperty(document,'hidden',{configurable:true,value:true})
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await toggle({ codexResetAlerts: true, codexResetExpiryAlerts: false, locale: 'en' })
  await advance()
  assert.equal(await hits(), off, 'background tab does not poll')
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')) })
  await expectNotice('Codex global reset reported')
  assert.match(await notice.innerText(), /Refresh your quota/)
  await page.evaluate(() => { window.events = [{kind:'banked',at:Date.now()}] })
  await advance()
  await expectNotice('Codex reset credit update')
  await button('Keep alerts').click()
  await absent()
  await page.evaluate(() => {
    window.events = []
    window.kind = 'global'
    window.testDeadline = Date.now() + 3600000
    window.testSignalAt = Date.now()
    window.strong = false
  })
  await advance()
  await absent()
  await page.evaluate(() => { window.strong = true })
  await advance()
  await expectNotice('Codex global reset expected')
  await page.evaluate(() => { window.unavailable = true })
  await advance()
  await absent()
  await toggle({ codexQuotaStrip: false, codexQuotaSidebar: false, sidebarStyle: 'entry' })
  const collapsed = await hits()
  await toggle({ codexQuotaSidebar: true })
  const wallet = page.locator('.cm-chip')
  await wallet.waitFor({ timeout: 3000 })
  const before = await hits()
  await advance()
  assert.equal(await hits(), before, 'collapsed footer cannot keep a monitor alive')
  await wallet.click()
  await page.waitForFunction(n => window.forecastReads > n, before, { timeout: 3000 })
  await wallet.click()
  await advance()
  assert.equal(await hits(), before + 1, 'closing the wallet stops polling')
  await toggle({ sidebarStyle: 'icons' })
  await page.locator('button[data-cm-display="codex"]').waitFor({ timeout: 3000 })
  const icons = await hits()
  await advance()
  assert.ok(await hits() > icons && before >= collapsed, 'visible Codex icon monitors the public feed')
  await toggle({ codexQuotaEnabled: false })
  const stopped = await hits()
  await advance()
  assert.equal(await hits(), stopped)
  console.log('[ok] default reset popup, preference changes, focus, errors, deduplication, local expiry, visibility, wallet, icon and composer-only lifecycle')
}
