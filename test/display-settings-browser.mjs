// Shipped settings + lazy preview: real draft/autosave, synthetic data, no external requests.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig, applyConfigPatch, zeroDay } from '../lib/store.js'
import { stateSchema } from '../lib/typert.host.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'
import { checkSidebarUpdates } from './sidebar-updates-checks.mjs'
import { checkSidebarAlignment, checkBalanceLayout } from './sidebar-alignment-checks.mjs'
import { checkInlineBalance } from './inline-balance-checks.mjs'
import { checkTodayAndOrder } from './today-sidebar-order-checks.mjs'
import { checkDisplayPreview } from './display-preview-checks.mjs'
import { checkFeedbackSidebar } from './feedback-sidebar-checks.mjs'
import { checkSidebarTextOnly } from './sidebar-text-only-checks.mjs'
import { checkPlanGauges } from './plan-gauge-checks.mjs'
import { checkBalanceQuickHide } from './balance-quick-hide-checks.mjs'
import { checkLocalSavings } from './local-savings-browser-checks.mjs'
import { checkQuotaDetails } from './quota-details-checks.mjs'
import { checkSidebarIcons } from './sidebar-icons-browser-checks.mjs'

const modules = resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-pr240-host/node_modules')
const req = createRequire(join(modules, '__display.cjs'))
const { chromium } = req('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
async function checkPreviewWheel(page) {
  // Match the host's scrollable settings pane, including a compact Go example.
  await page.evaluate(() => {
    document.querySelector('#root').style.cssText = 'height:610px;width:670px;overflow:auto'
    window.setConfig({ sidebarSimple: true, goQuota: { ...window.current().goQuota, display: 'settings' } })
    window.remount()
  })
  await page.getByRole('tab', { name: '显示', exact: true }).click()
  await page.getByLabel('调整组件', { exact: true }).selectOption('go')
  const notice = page.locator('.cm-community-notice')
  await notice.waitFor()
  assert.ok(await notice.evaluate(el => {
    const bounds = el.getBoundingClientRect()
    return bounds.top - el.previousElementSibling.getBoundingClientRect().bottom >= 6 &&
      el.nextElementSibling.getBoundingClientRect().top - bounds.bottom >= 6
  }), 'community notice is separated from the tabs and display heading')
  const canvas = page.locator('.cm-sidebar-canvas')
  const go = page.locator('.cm-sidebar-target[data-display=go]:not([data-display-part])').first()
  const wheel = async (target, delta) => {
    await go.hover()
    const start = await page.locator(target).evaluate(n => n.scrollTop)
    await page.mouse.wheel(0, delta)
    await page.waitForFunction(({ target, start, delta }) =>
      (document.querySelector(target).scrollTop - start) * delta > 0, { target, start, delta })
  }
  await page.locator('.cm-preview-supplement').waitFor()
  await page.locator('.cm-sidebar-live [data-cm-display=go][data-preview-hidden=true]').first().waitFor()
  assert.ok(await canvas.evaluate(n => n.scrollHeight === n.clientHeight), 'compact preview fits the canvas')
  const before = await page.evaluate(() => window.previewCalls)
  await wheel('#root', 100)
  assert.deepEqual(await page.evaluate(() => window.previewCalls), before, 'wheel does not rerender the footer')
  await page.screenshot({ path: join(output, 'preview-wheel-settings.png') })

  await page.setViewportSize({ width: 840, height: 540 })
  await page.getByRole('button', { name: '放大预览', exact: true }).click()
  await page.locator('.cm-display-dialog[open]').waitFor()
  const dialog = page.locator('.cm-display-dialog-body')
  assert.ok(await canvas.evaluate(n => n.scrollHeight > n.clientHeight))
  assert.ok(await canvas.locator('.cm-sidebar-live .cm-footer-stack.simple').first().evaluate(n =>
    n.scrollHeight <= n.clientHeight + 1), 'compact footer does not clip preview rows')
  await wheel('.cm-sidebar-canvas', 32)
  assert.equal(await dialog.evaluate(n => n.scrollTop), 0, 'the preview scrolls first')
  await canvas.evaluate(n => { n.scrollTop = n.scrollHeight })
  await wheel('.cm-display-dialog-body', 80)
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'scroll stays in the enlarged preview')
  assert.ok(await canvas.evaluate(n => {
    const summary = n.querySelector('.cm-sidebar-live [data-cm-display=today]')
    const target = n.querySelector('.cm-sidebar-target[data-display=today]:not([data-display-part])')
    return Math.abs(summary.getBoundingClientRect().top - target.getBoundingClientRect().top) < 1
  }), 'the hit region still matches the compact summary after scrolling')
  await page.screenshot({ path: join(output, 'preview-wheel-dialog.png') })
  await canvas.evaluate(n => { n.scrollTop = 0 })
  await wheel('.cm-display-dialog-body', -60)
  await page.keyboard.press('Escape')
  console.log('[ok] Go preview wheel scrolls settings when it fits, canvas then dialog when overflowing')
}

async function checkCommunityFooter(page) {
  const footer = page.locator('footer.cm-community-entry')
  assert.equal(await footer.count(), 0)
  await page.getByRole('button', { name: '关闭交流群提示' }).click()
  const links = footer.getByRole('link')
  await links.nth(1).waitFor()
  assert.deepEqual(await links.allTextContents(), ['交流与反馈 ↗', '点个 Star ↗'])
  await page.evaluate(() => {
    document.querySelector('#root').style.width = '100%'
    window.changeLocale('en')
  })
  await footer.getByText('Star on GitHub ↗').waitFor()
  for (const [width, theme] of [[760, 'light'], [220, 'dark']]) {
    await page.setViewportSize({ width, height: 720 })
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme }, theme)
    await links.first().focus()
    await page.keyboard.press('Tab')
    const [feedback, star] = await links.evaluateAll(links => links.map(link => link.getBoundingClientRect().toJSON()))
    if (width === 760) assert.ok(feedback.top === star.top && feedback.right < star.left, 'links share a row')
    else assert.ok(feedback.left === star.left && star.top >= feedback.bottom + 4, 'wrapped links leave room for focus')
    await page.screenshot({ path: join(output, 'community-' + theme + '.png') })
    assert.ok(await links.nth(1).evaluate(link => {
      const root = document.querySelector('#root')
      const left = root.getBoundingClientRect().left
      const box = link.getBoundingClientRect()
      const style = getComputedStyle(link)
      const inset = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
      return link.matches(':focus-visible') && inset > 0 && box.left - inset >= left &&
        box.right + inset <= Math.min(innerWidth, left + root.clientWidth)
    }), 'the keyboard focus ring fits the scrollable settings pane')
  }
  console.log('[ok] Community footer: dismissal, language change, keyboard order and wrapped links')
}

async function checkCustomBalanceOrder(page) {
  const previous = await page.evaluate(() => {
    const { customBalances, sidebarOrder, balance, hideCustomBalance } = window.current()
    return { customBalances, sidebarOrder, balance, hideCustomBalance }
  })
  await page.evaluate(async () => {
    const config = window.current()
    window.setFixtureState({ customBalances: [0, 1].map(index => ({
      index, status: 'ok', remaining: 24 + index, maxBudget: 100, unit: 'USD', fetchedAt: Date.now(),
    })) })
    await window.configure({
      customBalances: ['Kimi', 'Qwen'].map(label => ({
        ...config.customBalance, label, enabled: true, display: 'both',
        request: { ...config.customBalance.request, url: 'https://example.com/balance' },
      })),
      balance: { ...config.balance, showProgressBar: false }, hideCustomBalance: false, sidebarOrder: ['customBalance', 'today'],
    })
    window.remount()
  })
  await page.getByRole('tab', { name: '显示', exact: true }).click()
  const target = key => page.locator('.cm-preview .cm-sidebar-target[data-cm-order-key="' + key + '"]')
  const examples = page.getByRole('checkbox', { name: '使用示例数据', exact: true })
  const original = await examples.isChecked()
  for (const demo of [true, false]) {
    await examples.setChecked(demo)
    await target('customBalance:1').click()
    assert.equal(await target('customBalance:1').getAttribute('aria-pressed'), 'true')
    assert.equal(await target('customBalance').getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('[data-inspector="customBalance:1"]').count(), 1)
  }
  await target('customBalance:1').dragTo(target('customBalance'), { targetPosition: { x: 10, y: 2 } })
  await page.waitForFunction(() => window.current().sidebarOrder[0] === 'customBalance:1')
  await page.waitForFunction(() => document.querySelector('#actual-sidebar [data-cm-display^=customBalance]')?.dataset.cmDisplay === 'customBalance:1')
  await page.locator('[data-display-toggle="customBalance:1"]').click()
  await page.waitForFunction(() => window.current().customBalances[1].display === 'settings')
  assert.equal(await page.evaluate(() => window.current().customBalances[0].display), 'both')
  await examples.setChecked(original)
  await page.evaluate(async previous => { await window.configure(previous); window.setFixtureState({customBalances: []}); window.remount() }, previous)
  console.log('[ok] #699: second balance click, drag, visibility and order in example and live previews')
}

const output = resolve('.tmp-display-review'); mkdirSync(output, { recursive: true })
let saved = sanitizeConfig({ locale: 'zh', exchangeRate: 1, currency: 'CNY', symbol: '¥', sidebarSimple: false, budget: { enabled: true, amount: 100 },
  sidebarModels: { enabled: true }, goQuota: { enabled: false }, quotaStrip: { enabled: true, budget: true, go: false, plans: true }, peakEnabled: true, peakNotice: true })
const client = readdirSync('src/client').filter(n => n.endsWith('.js')).sort().map(n => readFileSync('src/client/' + n, 'utf8')).join('')
  .replace('exports.apply = apply', 'exports.preview = { CostSection, parseConfig, SidebarFooter, renderSidebarFooter, QuotaStrip }; exports.apply = apply')
const day = { ...zeroDay(), cost: 1.28, apiCost: 1.28 }
const state = { config: saved, today: day, month: day, total: day, history: [], balance: { status: 'error', message: 'Synthetic balance error' }, codingPlans: {}, budgetUsed: 32 }
const multiBalances = [{ id: 'account-a1', label: '工作账号', status: 'ok', message: '', fetchedAt: Date.now(), currency: 'USD', totalBalance: 12, grantedBalance: 0, toppedUpBalance: 12 },
  { id: 'account-b2', label: '个人账号', status: 'ok', message: '', fetchedAt: Date.now(), currency: 'USD', totalBalance: 12, grantedBalance: 0, toppedUpBalance: 12 }]
if (process.argv.includes('--multi-balance-only') || process.argv.includes('--icons-only')) {
  saved = sanitizeConfig({ ...saved, queryAccounts: { balance: { selected: 'account-a1', accounts: multiBalances.map(({ id, label }) => ({ id, label })) } } })
  Object.assign(state, { config: saved, balance: multiBalances[0], balanceAccounts: multiBalances })
}
if (process.argv.includes('--icons-only')) {
  // Synthetic visibility only: include the corner-dot brand without querying a real account.
  saved = sanitizeConfig({ ...saved, codingPlans: { ...saved.codingPlans, kimi: { ...saved.codingPlans.kimi, enabled: true, display: 'sidebar' } } })
  state.config = saved
}
const code = `
import * as ReactDOMPortal from ${literal(req.resolve('react-dom'))};import React from ${literal(req.resolve('react'))};import{createRoot}from ${literal(req.resolve('react-dom/client'))};
const h=React.createElement;
const tooltipText=value=>Array.isArray(value)?value.map(tooltipText).join(' '):typeof value==='string'||typeof value==='number'?String(value):value?.props?tooltipText(value.props.children):'';
const mainRequire=name=>name==='react'?React:name==='react-dom'?ReactDOMPortal:{Tooltip:({children,label})=>React.cloneElement(children,{'data-test-tooltip':tooltipText(label)})};mainRequire.async=async path=>{const chunk={'./client.plan-accounts.js':window.planSettingsUI,'./client.local-savings.js':window.localSavingsUI,'./client.peak.js':window.peakUI,'./client.sidebar-icons.js':window.sidebarIconsUI,'./client.footer-chip.js':window.footerChipUI}[path];if(!chunk)throw Error('Unexpected test chunk: '+path);return chunk};
window.__ModuleLoader__={load:mod=>window.mainUI=mod.factory(mainRequire)};
${client}
window.__ModuleLoader__={load:mod=>window.planSettingsUI=mod.factory(()=>React)};
${readFileSync('lib/client.plan-accounts.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.peakUI=mod.factory(name=>name==='react-dom'?ReactDOMPortal:React)};
${readFileSync('lib/client.peak.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.sidebarIconsUI=mod.factory(name=>name==='react'?React:{})};
${readFileSync('lib/client.sidebar-icons.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.footerChipUI=mod.factory(name=>name==='react'?React:name==='react-dom'?ReactDOMPortal:{})};
${readFileSync('lib/client.footer-chip.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.localSavingsUI=mod.factory(()=>React)};
${readFileSync('lib/client.local-savings.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.displayUI=mod.factory(()=>React)};
${readFileSync('lib/client.display.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.orderUI=mod.factory(()=>React)};
${readFileSync('lib/client.sidebar-order.js', 'utf8')}
window.__ModuleLoader__={load:mod=>window.communityUI=mod.factory(()=>React)};
${readFileSync('lib/client.community.js', 'utf8')}
const {CostSection,parseConfig,SidebarFooter}=window.mainUI.preview;
let state=${literal(state)};state.config=parseConfig(window.__savedConfig??state.config,'config');window.patches=[];window.listeners=new Set();window.failSave=false;window.mounts=0;
const MountedDisplay=window.displayUI.mount({effect:()=>{}},{getSnapshot:()=>({state}),subscribe:fn=>{window.listeners.add(fn);return()=>window.listeners.delete(fn)}});
window.previewCalls={footer:0,style:0,corner:0};
function Display(props){
  const renderSidebar=React.useCallback((...args)=>{window.previewCalls.footer++;return props.renderSidebar(...args)},[props.renderSidebar]);
  const renderStyleSample=React.useCallback((...args)=>{window.previewCalls.style++;return props.renderStyleSample(...args)},[props.renderStyleSample]);
  const renderCorner=React.useCallback((...args)=>{window.previewCalls.corner++;return props.renderCorner(...args)},[props.renderCorner]);
  return h(MountedDisplay,{...props,renderSidebar,renderStyleSample,renderCorner})
}
const publish=()=>{for(const fn of window.listeners)fn({...state});return state};
window.current=()=>state.config;window.setConfig=patch=>{state={...state,config:parseConfig({...state.config,...patch},'config')};publish()};
window.changeLocale=locale=>window.setConfig({locale});window.setFixtureState=patch=>{state={...state,...patch};publish()};
const api={refreshCodingPlan:async id=>{window.planRefreshes=(window.planRefreshes??0)+1;await new Promise(done=>setTimeout(done,50))},refreshBalance:async()=>{window.balanceRefreshes=(window.balanceRefreshes??0)+1;await new Promise(done=>setTimeout(done,50))},loadDisplay:async()=>Display,loadCommunity:async()=>()=>null,loadPricing:async()=>()=>null,loadStatistics:async()=>()=>null,updateConfig:async patch=>{
  if(window.failSave)throw Error('synthetic save failure');const config=await window.saveConfig(patch);window.patches.push(patch);state={...state,config:parseConfig(config,'config')};return publish()}};
window.configure=patch=>api.updateConfig(patch);
if (${process.argv.includes('--preview-reuse-only')}) api.loadCommunity=async()=>window.communityUI.mount({effect:()=>{}});
api.getQuotaSourceRecovery=async()=>window.savedQuotaSources??{gatewayQuotas:{sources:[]},customBalances:[]};
api.refreshGoQuota=async()=>{window.goRefreshes=(window.goRefreshes??0)+1};
api.refreshCustomBalance=async()=>{window.customBalanceRefreshes=(window.customBalanceRefreshes??0)+1};
window.orderUI.mount({effect:()=>{}},{getSnapshot:()=>({state}),subscribe:fn=>{window.listeners.add(fn);return()=>window.listeners.delete(fn)}},config=>config?.locale??'zh',{updateConfig:patch=>api.updateConfig(patch)});
function useCost(){const[value,setValue]=React.useState(state);React.useEffect(()=>{window.listeners.add(setValue);setValue(state);return()=>window.listeners.delete(setValue)},[]);return{state:value,status:'ready'}}
function FixturePreview(){return window.mainUI.preview.renderSidebarFooter(useCost().state,true,undefined,true)}
window.attachFixtureSidebar=(container,preview=false)=>createRoot(container).render(preview?h(FixturePreview):h(SidebarFooter,{useCost,api,wide:true}));
window.attachFixtureStrip=container=>createRoot(container).render(h(window.mainUI.preview.QuotaStrip,{useCost,api}));
window.attachFixtureRail=container=>{const root=createRoot(container);root.render(h(SidebarFooter,{useCost,api,wide:false}));return()=>root.unmount()};
function App(){return h(React.Fragment,null,h(CostSection,{useCost,api}),h('div',{id:'actual-sidebar',style:{position:'fixed',left:-2000,width:352,fontSize:14,lineHeight:1.6}},h(SidebarFooter,{useCost,api,wide:true})))}
const root=createRoot(document.getElementById('root'));window.remount=()=>root.render(h(App,{key:++window.mounts}));window.remount();
window.unmountSettings=()=>root.unmount();
`
const compiled = await build({ stdin: { contents: code, resolveDir: process.cwd(), loader: 'js' }, bundle: true, write: false, format: 'iife', platform: 'browser' })
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{--dsw-font-family:"Segoe UI","Microsoft YaHei",sans-serif;--dsw-radius-md:12px;--dsw-radius-panel:26px;--dsw-alias-label-primary-inverted:#fff;--dsw-alias-border-l2:#e5e7eb;--dsw-specific-sidebar-fill:#f8f9fa;--dsw-specific-input-major:#fff;--dsw-alias-button-elevated-fill:#fff;--dsw-specific-selector:#eff0f2;--dsw-alias-label-primary:#25262b;--dsw-alias-label-secondary:#737780;--dsw-alias-label-tertiary:#858a94;--dsw-alias-border-l1:#e5e7eb;--dsw-alias-border-l3:#e5e7eb;--dsw-alias-bg-base:#fff;--dsw-alias-bg-layer-1:#f7f8fa;--dsw-alias-bg-layer-2:#fff;--dsw-alias-bg-layer-3:#edf0f4;--dsw-alias-state-business-primary:#4d6bfe;--dsw-alias-interactive-bg-hover:#f0f1f4;--ds-font-family-sans:system-ui}
html[data-theme=dark]{color-scheme:dark;--dsw-alias-label-primary-inverted:#202022;--dsw-alias-border-l2:#38383c;--dsw-specific-sidebar-fill:#252527;--dsw-specific-input-major:#303033;--dsw-alias-button-elevated-fill:#303033;--dsw-specific-selector:#353538;--dsw-alias-label-primary:#ececee;--dsw-alias-label-secondary:#a6a6ad;--dsw-alias-label-tertiary:#92929c;--dsw-alias-border-l1:#38383c;--dsw-alias-border-l3:#38383c;--dsw-alias-bg-base:#202022;--dsw-alias-bg-layer-1:#29292c;--dsw-alias-bg-layer-2:#29292c;--dsw-alias-bg-layer-3:#36363c;--dsw-alias-state-business-primary:#6a83ff;--dsw-alias-interactive-bg-hover:#38383c}
body{margin:0;padding:24px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:13px/1.6 system-ui}#root{max-width:960px;margin:auto}button{font:inherit}@media(max-width:480px){body{padding:12px}}
</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>`
if (process.argv.includes('--compile-only')) { console.log('[ok] display settings fixture bundled'); process.exit(0) }
const server = createServer((request, response) => {
  if (request.url === '/app.js') { response.setHeader('content-type', 'text/javascript'); response.end(compiled.outputFiles[0].contents) }
  else if (request.url === '/') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(html.replace('<script src="/app.js">', '<script>window.__savedConfig=' + literal(saved) + '</script><script src="/app.js">')) }
  else { response.statusCode = 404; response.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch({ executablePath, headless: true })
const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } })
// Both independently mounted sidebars must render at the same instant. Keep
// Date fixed across a minute boundary while leaving autosave/animation timers live.
await page.clock.setFixedTime(new Date('2026-10-16T04:30:00Z'))
page.setDefaultTimeout(15000)
const errors = [], external = [], previewQueries = []
page.on('pageerror', error => errors.push(error.stack ?? String(error)))
await page.route('**/*', route => {
  if (new URL(route.request().url()).origin !== new URL(url).origin) { external.push(route.request().url()); return route.abort() }
  if (new URL(route.request().url()).pathname.startsWith('/plugins/')) previewQueries.push(route.request().url())
  return route.continue()
})
await page.exposeFunction('saveConfig', patch => {
  const result = applyConfigPatch(saved, patch); assert.deepEqual(result.errors, [])
  saved = stateSchema.shape.config.parse(sanitizeConfig(result.config))
  return saved
})
try {
  await page.goto(url)
  if (process.argv.includes('--preview-reuse-only')) {
    await page.getByRole('tab', { name: '显示', exact: true }).click()
    const budget = page.locator('.cm-sidebar-target[data-display=budget]:not([data-display-part])').first()
    await budget.waitFor()
    const calls = () => page.evaluate(() => window.previewCalls)
    const initial = await calls()
    const live = page.locator('.cm-sidebar-live')
    const width = (await budget.boundingBox()).width
    await live.evaluate(node => { node.style.width = '220px' })
    await page.waitForFunction(width => {
      const target = document.querySelector('.cm-sidebar-target[data-display=budget]:not([data-display-part])')
      const source = document.querySelector('.cm-sidebar-live [data-cm-display=budget]')
      const box = target.getBoundingClientRect()
      return Math.abs(box.width - width) > 5 && Math.abs(box.width - source.getBoundingClientRect().width) < 2
    }, width)
    const resized = await calls()
    console.log('[preview renders]', { initial, resized })
    assert.deepEqual(initial, { footer: 1, style: 6, corner: 0 })
    assert.deepEqual(resized, initial, 'resizing hit regions should reuse the mounted footer')
    await page.getByLabel('调整组件', { exact: true }).selectOption('go')
    await page.locator('.cm-sidebar-target[data-display-part=go-detail]').first().waitFor()
    assert.deepEqual(await calls(), { footer: 2, style: 6, corner: 0 }, 'moving between ordinary components retains style samples')
    await page.getByRole('tab', { name: '输入区', exact: true }).click()
    await page.locator('[data-display=corner]').waitFor()
    assert.ok((await calls()).corner > 0)
    await checkPreviewWheel(page)
    await checkCommunityFooter(page)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--forecast-only')) {
    await page.getByRole('tab', { name: '显示', exact: true }).click()
    const toggle = page.locator('input[data-display-option=codex-forecast]')
    for (const [tab, key, checked] of [['侧栏', 'codex', true], ['输入区', 'strip-codex', false]]) {
      await page.getByRole('tab', { name: tab, exact: true }).click()
      await page.getByLabel('调整组件', { exact: true }).selectOption(key)
      assert.equal(await toggle.isChecked(), !checked)
      await page.getByText(/默认关闭。开启后.*codex-reset.com/).waitFor()
      const alerts = page.locator('input[data-display-option=codex-alerts]')
      const expiry = page.locator('input[data-display-option=codex-expiry-alerts]')
      assert.equal(await alerts.isChecked(), checked)
      assert.equal(await expiry.isChecked(), !checked)
      await alerts.setChecked(!checked)
      await page.waitForFunction(value => window.current().codexResetAlerts === value, !checked)
      await expiry.setChecked(checked)
      await page.waitForFunction(value => window.current().codexResetExpiryAlerts === value, checked)
      await toggle.setChecked(checked)
      await page.waitForFunction(value => window.current().codexResetForecast === value, checked)
      assert.equal(saved.codexResetAlerts, !checked)
      assert.equal(saved.codexResetExpiryAlerts, checked)
      assert.equal(saved.codexResetForecast, checked)
      await page.screenshot({ path: join(output, key + '-forecast.png') })
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] Forecast opt-in persists from both display inspectors')
  } else if (process.argv.includes('--custom-order-only')) {
    await checkCustomBalanceOrder(page)
  } else if (process.argv.includes('--quota-sidebar-only')) {
    const sidebar = page.locator('#actual-sidebar')
    await page.getByRole('tab', { name: '额度', exact: true }).click()
    const card = page.locator('[data-quota-plan="zai"]')
    await card.locator('input[type=checkbox]').first().check()
    await page.waitForFunction(() => window.current().codingPlans.zai.sidebarAfterSuccess === true)
    assert.equal(await sidebar.locator('[data-cm-plan=zai]').count(), 0)
    const success = () => page.evaluate(() => window.setFixtureState({ codingPlans: { zai: { status: 'ok', fetchedAt: Date.now(), windows: { fiveHour: { percent: 25 } } } } }))
    await success()
    await sidebar.locator('[data-cm-plan=zai]').first().waitFor({ state: 'attached' })
    await card.locator('.cm-quota-sidebar input').uncheck()
    await page.waitForFunction(() => window.current().codingPlans.zai.display === 'settings' && window.current().codingPlans.zai.enabled)
    await page.reload()
    await success()
    await page.getByRole('tab', { name: '额度', exact: true }).click()
    assert.equal(await card.locator('.cm-quota-sidebar input').isChecked(), false)
    assert.equal(await sidebar.locator('[data-cm-plan=zai]').count(), 0)
    await card.locator('.cm-quota-sidebar input').check()
    await sidebar.locator('[data-cm-plan=zai]').first().waitFor({ state: 'attached' })
    await page.getByRole('button', { name: '+ Fireworks.ai', exact: true }).click()
    await page.waitForFunction(() => window.current().customBalances.some(row => row.adapter === 'fireworks' && row.request.headers.Authorization.includes('{{FIREWORKS_API_KEY}}')))
    await page.getByRole('button', { name: '显示设置 →', exact: true }).click()
    await page.locator('.cm-display').waitFor()
    await page.evaluate(() => {
      const panel = document.createElement('div'); panel.className = 'bt-leftcol'
      panel.innerHTML = '<div class="bt-leftcol-foot"></div>'; document.body.append(panel)
    })
    await page.locator('.bt-leftcol .cm-bot-cost-mount [data-cm-plan=zai]').waitFor()
    assert.equal(await sidebar.locator('[data-cm-plan=zai]').count(), 0)
    await page.locator('.bt-leftcol').evaluate(node => node.remove())
    await sidebar.locator('[data-cm-plan=zai]').waitFor({ state: 'attached' })
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] Quota signup, successful lookup, visibility persistence, Fireworks preset, Display settings and DS Bot switching')
  } else if (process.argv.includes('--quota-details-only')) {
    console.log('[ok] quota details ' + JSON.stringify(await checkQuotaDetails(page, output)))
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--icons-only')) {
    await checkSidebarIcons(page, output)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--multi-balance-only')) {
    const rows = multiBalances
    const list = page.locator('[data-balance-accounts]'), sidebar = page.locator('#actual-sidebar')
    await list.getByText('工作账号', { exact: true }).waitFor()
    assert.equal(await list.getByText('¥12.00', { exact: true }).count(), 2)
    assert.equal(await sidebar.locator('[data-cm-display="balance"]').count(), 2, 'equal balances still have two account rows')
    await list.getByRole('button', { name: '切换', exact: true }).click()
    await page.waitForFunction(() => window.current().queryAccounts.balance.selected === 'account-b2')
    await sidebar.evaluate(n => { n.style.position = 'static'; n.style.left = 'auto' })
    await page.screenshot({ path: join(output, 'multiple-balances.png'), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: join(output, 'multiple-balances-narrow.png'), fullPage: true })
    for (const accounts of [[rows[0]], []]) {
      await page.evaluate(accounts => window.setFixtureState({ balanceAccounts: accounts }), accounts)
      assert.equal(await sidebar.locator('[data-cm-display="balance"]').count(), 1, 'one account or old snapshots keep the original row')
      assert.ok(!(await sidebar.locator('[data-cm-display="balance"]').innerText()).includes('工作账号'))
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] multiple balances: list, selection, sidebar, equal amounts, single-account and legacy layout')
  } else if (process.argv.includes('--balance-source-only')) {
    const source = page.getByLabel('余额来源', { exact: true })
    assert.equal(await source.inputValue(), 'auto')
    await source.selectOption('account')
    await page.waitForFunction(() => window.current().balance.source === 'account' && window.patches.some(p => p.balance?.source === 'account'))
    await page.reload()
    assert.equal(await source.inputValue(), 'account', 'wallet preference survives reopening')
    await page.screenshot({ path: join(output, 'balance-source.png'), fullPage: true })
    await source.selectOption('auto')
    await page.waitForFunction(() => window.current().balance.source === 'auto')
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] balance source: selection, autosave, reopening and restoring auto')
  } else if (process.argv.includes('--plan-amounts-only')) {
    const open = async () => {
      await page.getByRole('tab', { name: '显示', exact: true }).click()
      await page.getByRole('tab', { name: '输入区', exact: true }).click()
      await page.getByLabel('调整组件', { exact: true }).selectOption('strip-plans')
    }
    await open()
    const toggle = page.getByRole('switch', { name: '显示套餐余额', exact: true })
    assert.equal(await toggle.isChecked(), true)
    assert.match(await page.locator('.cm-preview-strip').innerText(), /¥1\.00(?!\d)/)
    await page.locator('.cm-display').screenshot({ path: join(output, 'plan-amounts-on.png') })
    await toggle.click()
    await page.waitForFunction(() => window.current().quotaStrip.planAmounts === false)
    assert.doesNotMatch(await page.locator('.cm-preview-strip').innerText(), /¥1\.00/)
    assert.ok(await page.locator('.cm-preview-strip .cm-qbar').count())
    await page.locator('.cm-display').screenshot({ path: join(output, 'plan-amounts-off.png') })
    await page.waitForFunction(() => window.patches.some(patch => patch.quotaStrip?.planAmounts === false))
    await page.reload(); await open()
    assert.equal(await toggle.isChecked(), false, 'amount setting persists across reopening')
    await toggle.click()
    await page.waitForFunction(() => window.current().quotaStrip.planAmounts === true)
    assert.match(await page.locator('.cm-preview-strip').innerText(), /¥1\.00(?!\d)/)
    await page.evaluate(async () => {
      await window.configure({ codingPlans: {
        modelgo: { enabled: true, display: 'both', showInComposer: true },
        'modelgo-cn': { enabled: true, display: 'both', showInComposer: true },
      },
        exchangeRate: 7.2, exchangeRateAuto: false, sidebarStyle: 'standard', hideOfficialBalance: true })
      window.setFixtureState({ codingPlans: {
        workbuddy: { status: 'ok', windows: { balance: { text: '1,011' } } },
        modelgo: { status: 'ok', windows: { balance: { text: 'USD 1.441375044575', resetsAt: '' } } },
        'modelgo-cn': { status: 'ok', windows: { balance: { text: 'CNY 18.5627', resetsAt: '' } } },
      } })
      window.remount()
      const strip = document.createElement('div'); strip.id = 'actual-strip'
      window.attachFixtureStrip(document.body.appendChild(strip))
    })
    const actual = page.locator('#actual-sidebar [data-cm-plan=modelgo]')
    const amount = actual.locator('.cm-mm-text')
    assert.equal(await amount.innerText(), '¥10.38')
    const chinaBalance = page.locator('#actual-sidebar [data-cm-plan=modelgo-cn] .cm-mm-text')
    assert.equal(await chinaBalance.innerText(), '¥18.56')
    await page.locator('#actual-strip').getByText('¥18.56', { exact: true }).waitFor()
    await page.locator('#actual-sidebar').evaluate(el => { el.style.cssText = 'position:relative;width:260px;font-size:14px;line-height:1.6' })
    await actual.screenshot({ path: join(output, 'plan-balance-auto.png') })
    await page.getByRole('tab', { name: '显示', exact: true }).click()
    await page.getByRole('tab', { name: '侧栏', exact: true }).click()
    await page.getByLabel('调整组件', { exact: true }).selectOption('plan')
    const plan = page.getByLabel('套餐', { exact: true })
    const examples = page.getByRole('checkbox', { name: '使用示例数据', exact: true })
    const cnPreview = page.locator('.cm-preview-scene [data-cm-plan=modelgo-cn]')
    const beforeSelection = await page.evaluate(() => window.patches.length)
    await examples.check()
    await plan.selectOption('modelgo-cn')
    assert.equal(await cnPreview.locator('.cm-mm-text').innerText(), '¥12.35')
    assert.equal(await page.locator('.cm-preview-scene [data-cm-plan=modelgo]').count(), 0)
    await examples.uncheck()
    assert.equal(await cnPreview.locator('.cm-mm-text').innerText(), '¥18.56')
    assert.equal(await chinaBalance.innerText(), '¥18.56')
    assert.equal(await amount.innerText(), '¥10.38')
    assert.equal(await page.evaluate(() => window.patches.length), beforeSelection)
    await plan.selectOption('modelgo')
    const currency = page.getByLabel('套餐余额币种', { exact: true })
    const precision = page.getByLabel('套餐余额小数位', { exact: true })
    assert.equal(await precision.inputValue(), '2')
    assert.equal(await currency.inputValue(), 'auto')
    await currency.selectOption('native')
    await actual.getByText('USD 1.44', { exact: true }).waitFor()
    await currency.selectOption('CNY')
    await page.waitForFunction(() => document.querySelector('#actual-sidebar [data-cm-plan=modelgo] .cm-mm-text')?.textContent === '¥10.38')
    await actual.screenshot({ path: join(output, 'plan-balance-cny.png') })
    await precision.focus()
    await precision.press('ArrowDown')
    await precision.press('ArrowDown')
    await page.waitForFunction(() => window.current().planBalanceDecimals === 4)
    await page.locator('#actual-sidebar [data-cm-plan=modelgo]').getByText('¥10.3779', { exact: true }).waitFor()
    await page.locator('.cm-preview-scene [data-cm-plan=modelgo]').getByText('¥10.3779', { exact: true }).waitFor()
    await page.locator('#actual-strip').getByText('¥10.3779', { exact: true }).waitFor()
    assert.equal(await chinaBalance.innerText(), '¥18.5627')
    assert.match(await actual.getAttribute('data-test-tooltip'), /余额 ¥10\.3779/)
    assert.equal(await amount.evaluate(el => el.scrollWidth <= el.clientWidth), true)
    assert.equal(await page.evaluate(() => window.planRefreshes ?? 0), 0)
    assert.equal(saved.balance.currency, 'auto')
    await page.locator('.cm-display').screenshot({ path: join(output, 'plan-balance-settings.png') })
    await page.getByRole('tab', { name: '输入区', exact: true }).click()
    assert.match(await page.locator('.cm-preview-strip').innerText(), /¥10\.3779/, 'money takes precedence over credits in the preview')
    await page.evaluate(() => window.configure({ currency: 'RMB-custom', symbol: 'RMB' }))
    await page.reload(); await open()
    assert.equal(await currency.inputValue(), 'CNY')
    assert.equal(await precision.inputValue(), '4')
    assert.equal(await currency.locator('option[value="RMB-custom"]').count(), 0)
    assert.equal(await page.locator('.cm-display-general select:has(option[value="RMB-custom"])').inputValue(), 'RMB-custom')
    await checkBalanceLayout(page, output)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] plan amount toggle, ModelGo currency and precision, live preview, autosave and reopening')
  } else if (process.argv.includes('--summary-only')) {
    console.log('[ok] summary sidebar ' + JSON.stringify(await checkSidebarUpdates(page, output)))
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--local-savings-only')) {
    console.log('[ok] local savings ' + JSON.stringify(await checkLocalSavings(page, output)))
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--inline-only')) {
    await page.getByRole('tab', { name: '显示', exact: true }).click()
    await checkInlineBalance(page, output, day)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--gauge-only')) {
    console.log('[ok] plan gauges ' + JSON.stringify(await checkPlanGauges(page, output)))
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
  } else if (process.argv.includes('--quick-hide-only')) {
    const result = await checkBalanceQuickHide(page, output)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] balance quick hide ' + JSON.stringify(result))
  } else if (process.argv.includes('--feedback-only')) {
    const result = await checkFeedbackSidebar(page, output)
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] feedback ' + JSON.stringify(result))
  } else if (process.argv.includes('--text-only-only')) {
    await page.getByRole('tab', { name: '显示', exact: true }).click()
    const result = await checkSidebarTextOnly(page, output, { reload: true })
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    console.log('[ok] sidebar text-only ' + JSON.stringify(result))
  } else {
  await page.evaluate(()=>{
    const host=document.createElement('div');host.id='host-fixture';host.style.cssText='position:absolute;top:5000px;height:1px;contain:strict;overflow:hidden'
    const sidebar=document.createElement('aside');sidebar.className='_2H3hWW_root';sidebar.style.cssText='background:rgb(238,243,248);border-radius:19px;width:324px'
    const composer=document.createElement('div');composer.className='RlGAzG_card';composer.style.cssText='background:rgb(244,248,252);border-radius:31px'
    const history=document.createElement('div');history.id='long-conversation'
    const fragment=document.createDocumentFragment()
    for(let i=0;i<20000;i++){const n=document.createElement('span');n.textContent='Long conversation '+i;fragment.appendChild(n)}
    history.appendChild(fragment);host.append(sidebar,composer,history);document.body.appendChild(host);window.attachFixtureSidebar(sidebar)
    window.outsideStyleReads=0;window.historyReads=0;window.historyClones=0;window.previewObservers=0;window.previewResizeObservers=0
    const read=window.getComputedStyle;window.getComputedStyle=(node,...args)=>{if(node.closest?.('#host-fixture'))window.outsideStyleReads++;if(node.closest?.('#long-conversation'))window.historyReads++;return read(node,...args)}
    const clone=Node.prototype.cloneNode;Node.prototype.cloneNode=function(...args){if(this.closest?.('#host-fixture'))window.historyClones++;return clone.apply(this,args)}
    // The settings tab strip stays mounted when the display preview closes.
    // Track it separately so a leaked observer in either component fails this test.
    window.tabResizeObservers = 0
    const Resize = window.ResizeObserver
    window.ResizeObserver = class extends Resize {
      observe(target, options) {
        super.observe(target, options)
        if (this.counter) return
        this.counter = target.matches('.cm-tabs[role=tablist]') ? 'tabResizeObservers' : 'previewResizeObservers'
        window[this.counter]++
      }
      disconnect() {
        if (this.counter) window[this.counter]--
        this.counter = null
        super.disconnect()
      }
    }
    const Observe=window.MutationObserver
    window.MutationObserver=class extends Observe{active=false;observe(...args){if(args[1]?.attributeFilter?.includes('data-theme')&&!this.active){window.previewObservers++;this.active=true}return super.observe(...args)}disconnect(){if(this.active){window.previewObservers--;this.active=false}return super.disconnect()}}
  })
  await page.getByRole('tab',{name:'显示',exact:true}).click();await page.locator('.cm-display').waitFor()
  assert.equal(await page.getByText('会话费用显示位置',{exact:true}).count(),0,'position controls appear only for session-cost components')
  assert.equal(await page.evaluate(()=>window.current().position),'dock','saved cost position remains supported')
  const previewTop = await page.locator('.cm-display').evaluate(n => n.querySelector('.cm-region-preview').getBoundingClientRect().top - n.getBoundingClientRect().top)
  assert.ok(previewTop < 115, 'preview is directly below the compact heading and toolbar: ' + previewTop)
  await page.locator('.cm-display-general summary').click()
  const skinSwitch = page.getByRole('checkbox', { name: '跟随皮肤透明度', exact: true })
  await skinSwitch.check()
  await page.waitForFunction(() => window.current().followSkinTransparency === true && getComputedStyle(document.querySelector('.cm-section')).backgroundColor === 'rgba(0, 0, 0, 0)')
  await page.screenshot({ path: join(output, 'skin-transparency-zh.png'), fullPage: true })
  await skinSwitch.uncheck()
  await page.waitForFunction(() => window.current().followSkinTransparency === false && getComputedStyle(document.querySelector('.cm-section')).backgroundColor !== 'rgba(0, 0, 0, 0)')
  await page.locator('.cm-display-general summary').click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: join(output, 'display-compact-header.png') })
  await checkPlanGauges(page, output)
  await checkInlineBalance(page, output, day)
  await checkSidebarTextOnly(page, output)
  await checkCustomBalanceOrder(page)
  await checkTodayAndOrder(page, output)
  await checkLocalSavings(page, output)
  const region=async name=>page.getByRole('tab',{name,exact:true}).click()
  const item=key=>page.locator('.cm-preview [data-display="'+key+'"]')
  const selectStyle=async label=>{if(['标准','紧凑','简洁'].includes(label)&&await page.locator('.cm-style-thumbnail').count()===0)await page.locator('.cm-inspector-layout').click();await page.getByRole('button',{name:label,exact:true}).click()}
  const customize=async key=>{await item(key).first().click({position:{x:8,y:8}});await page.locator('[data-inspector="'+key+'"]').waitFor()}
  const toggle=async key=>{await page.getByLabel('调整组件',{exact:true}).selectOption(key);await page.locator('[data-display-toggle="'+key+'"]').click()}
  const examples=page.getByRole('checkbox',{name:'使用示例数据',exact:true})
  await customize('balance')
  const sourceSwitch = page.getByRole('switch', { name: '显示余额来源（DeepSeek）', exact: true })
  assert.equal(await sourceSwitch.isChecked(), false)
  await sourceSwitch.check()
  await page.waitForFunction(() => window.current().balance.showSource === true && document.querySelector('.cm-sidebar-live .cm-balance-name')?.textContent.includes('DeepSeek'))
  await sourceSwitch.uncheck()
  await page.waitForFunction(() => window.current().balance.showSource === false && !document.querySelector('.cm-sidebar-live .cm-balance-name')?.textContent.includes('DeepSeek'))
  assert.equal(await examples.isChecked(),true,'examples are on by default')
  assert.equal(await page.locator('.cm-display-model-options,.cm-display-details').count(),0,'options live in the inspector instead of folded forms')
  assert.equal(await page.locator('iframe,.cm-native-desktop,.cm-preview-reference').count(),0,'no desktop copy or scaled reference')
  await page.waitForFunction(()=>document.querySelector('.cm-preview-sidebar').style.backgroundColor==='rgb(238, 243, 248)')
  assert.equal(await page.locator('.cm-preview-sidebar').evaluate(n=>getComputedStyle(n).borderRadius),'19px','current skin surface is reused')
  assert.equal(await page.locator('.cm-sidebar-live').evaluate(n=>Math.round(n.getBoundingClientRect().width)),324,'preview follows the actual footer width')
  assert.equal(await page.locator('.cm-display-toggles').count(),0,'visibility controls are only in the right inspector')
  assert.equal(await page.locator('.cm-inspector-layout').getAttribute('aria-expanded'), 'true', 'sidebar layouts start expanded and remain open when selecting components')
  const previews=page.locator('.cm-style-thumbnail')
  assert.equal(await previews.count(),6)
  await page.locator('.cm-style-thumbnail .cm-icons-row').waitFor()
  let entryThumbnails=0
  for(const preview of await previews.all()) {
    if(await preview.locator('.cm-icons-row').count()) {
      assert.ok(await preview.locator('.cm-icons-button').count()>0,'Icons preview uses the real icon presentation')
      assert.equal(await preview.locator('.cm-mm-row .cm-bbox-bar').count(),0,'Icons keeps native details collapsed')
    } else if(await preview.locator('.cm-style-thumbnail-content > .cm-footer-stack > .cm-btn.small svg').count()) {
      entryThumbnails++
      assert.equal(await preview.locator('.cm-mm-row .cm-bbox-bar').count(),0,'Entry keeps native details collapsed behind a single entry button')
    } else assert.equal(await preview.locator('.cm-mm-row .cm-bbox-bar').count(),2,'each existing style preview retains its real quota progress rows')
  }
  assert.equal(entryThumbnails,1,'Entry layout thumbnail renders once')
  const progressRows=await page.evaluate(()=>['standard','compact'].map(mode=>[...document.querySelectorAll('.cm-style-thumbnail .cm-footer-stack'+(mode==='compact'?'.compact':':not(.simple):not(.compact)')+' .cm-mm-row')].map(n=>n.getBoundingClientRect().y)))
  assert.ok(progressRows[0][1]>progressRows[0][0],'standard rows stack vertically')
  assert.ok(Math.abs(progressRows[1][1]-progressRows[1][0])<1,'compact rows sit side by side')
  assert.deepEqual(previewQueries,[],'preview samples never start account or Codex discovery requests')
  assert.ok((await page.locator('.cm-sidebar-live').innerText()).includes('3 模型'),'example model costs are populated')
  assert.equal(await page.locator('.cm-sidebar-live .cm-bal-err').count(),0,'examples show the balance effect instead of a live error')
  assert.equal(await page.evaluate(()=>window.current().goQuota.enabled),false,'showing an example does not enable queries')
  const configBeforeSource=await page.evaluate(()=>JSON.stringify(window.current()))
  const patchesBeforeSource=await page.evaluate(()=>window.patches.length)
  await examples.uncheck()
  assert.equal(await page.locator('.cm-sidebar-live .cm-bal-err').count(),1,'current data retains its actual error state')
  await region('输入区')
  const emptyDock = page.locator('[data-display=dock-cost] .cm-dl')
  assert.doesNotMatch(await emptyDock.innerText(), /60\.0%|128K/, 'examples off: composer cost preview does not invent token numbers')
  assert.match(await emptyDock.innerText(), /暂无会话缓存/, 'examples off: composer cost preview shows the empty placeholder')
  await region('侧栏')
  await examples.check();await examples.uncheck()
  assert.equal(await page.evaluate(()=>JSON.stringify(window.current())),configBeforeSource)
  assert.equal(await page.evaluate(()=>window.patches.length),patchesBeforeSource,'source switch never saves example configuration')
  assert.ok(await page.locator('.cm-preview').evaluate(n=>parseFloat(getComputedStyle(n).fontSize)>=14))
  // Compare actual card DOM and geometry at equal width in all three modes.
  const parity=async()=>{
    await page.evaluate(()=>{document.getElementById('actual-sidebar').style.width=document.querySelector('.cm-sidebar-live').getBoundingClientRect().width+'px'})
    const values=await page.evaluate(()=>{
      const snapshot=hostRoot=>{const root=hostRoot.querySelector(':scope > .cm-footer-stack')??hostRoot;const host=root.getBoundingClientRect();return [...root.querySelectorAll('.cm-footer-stack > *,[data-cm-display],.cm-bbox-head,.cm-bbox-line,.cm-bbox-bar')].filter(n=>!n.matches('.cm-order-handle,.cm-order-status')).map(n=>{const r=n.getBoundingClientRect();return{class:n.className,text:n.dataset.cmDisplay==='peak'?n.textContent.replace(/\d+/g,'#'):n.textContent,x:Math.round(r.x-host.x),y:Math.round(r.y-host.y),w:Math.round(r.width),h:Math.round(r.height)}})}
      return[snapshot(document.querySelector('.cm-sidebar-live')),snapshot(document.getElementById('actual-sidebar'))]
    })
    assert.deepEqual(values[0],values[1],'preview and real sidebar share exact card layout')
  }
  for(const mode of ['标准','紧凑','简洁']){await selectStyle(mode);await page.waitForTimeout(650);await parity()
    const alignment=await page.locator('.cm-sidebar-live .cm-foot:not(.cm-foot-rail),.cm-sidebar-live .cm-model-costs .cm-collapse-h').evaluateAll(nodes=>nodes.filter(n=>n.querySelector(':scope > .cm-bal-amt')).map(n=>{const r=n.getBoundingClientRect(),a=n.querySelector(':scope > .cm-bal-amt').getBoundingClientRect();return Math.abs(r.right-parseFloat(getComputedStyle(n).paddingRight)-a.right)}))
    assert.ok(alignment.length>=(mode==='简洁'?1:2)&&alignment.every(gap=>gap<=2),mode+' today and model summary amounts align at the right edge: '+alignment)
  }
  for(const name of ['侧栏','输入区','会话内容']){
    await region(name)
    const picker=page.getByLabel('调整组件',{exact:true})
    for(const key of await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value))){
      await picker.selectOption(key)
      const master=page.getByRole('switch',{name:'显示此组件',exact:true})
      assert.equal(await master.count(),1,name+'/'+key+' has exactly one master switch')
      const before=await master.isChecked()
      await master.click();await page.waitForTimeout(80);assert.equal(await master.isChecked(),!before)
      await master.click();await page.waitForTimeout(80);assert.equal(await master.isChecked(),before)
      const switches=await page.locator('.cm-inspector-unified .cm-check input').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect(),l=n.parentElement.getBoundingClientRect();return l.right-r.right}))
      assert.ok(switches.every(gap=>Math.abs(gap)<=1),'every switch is aligned to the right: '+name+'/'+key)
    }
  }
  const configureStrip=async enabled=>{
    await page.evaluate(async enabled=>{const patch={quotaStrip:{...window.current().quotaStrip,enabled,budget:true,go:!enabled,plans:true},codexQuotaStrip:true};await window.saveConfig(patch);window.setConfig(patch);window.remount()},enabled)
    await page.getByRole('tab',{name:'显示',exact:true}).click();await region('输入区')
  }
  await configureStrip(false)
  await toggle('strip-codex');await page.waitForFunction(()=>window.current().quotaStrip.enabled&&window.current().codexQuotaStrip)
  assert.deepEqual(await page.evaluate(()=>[window.current().quotaStrip.budget,window.current().quotaStrip.go,window.current().quotaStrip.plans]),[false,false,false],'enabling Codex from a disabled strip hides all siblings')
  await configureStrip(false)
  await toggle('strip-budget');await page.waitForFunction(()=>window.current().quotaStrip.enabled&&window.current().quotaStrip.budget)
  assert.deepEqual(await page.evaluate(()=>[window.current().quotaStrip.go,window.current().quotaStrip.plans,window.current().codexQuotaStrip]),[false,false,false],'enabling budget from a disabled strip keeps Codex and other siblings hidden')
  await configureStrip(true)
  await region('侧栏')
  await page.getByLabel('调整组件',{exact:true}).selectOption('sessionList')
  assert.equal(await page.locator('[data-display-toggle=sessionList]').isChecked(),false)
  await toggle('sessionList');await page.waitForFunction(()=>window.current().sessionListCosts===true)
  await page.getByLabel('统计周期',{exact:true}).selectOption('today');await page.waitForFunction(()=>window.current().sessionListCostPeriod==='today')
  assert.equal(saved.sessionListCosts,true);assert.equal(saved.sessionListCostPeriod,'today')
  await page.getByLabel('统计周期',{exact:true}).selectOption('total');await page.waitForFunction(()=>window.current().sessionListCostPeriod==='total')
  await toggle('sessionList');await page.waitForFunction(()=>window.current().sessionListCosts===false)
  await selectStyle('紧凑');await page.waitForFunction(()=>window.current().sidebarStyle==='compact'&&!window.current().sidebarSimple)
  await page.getByLabel('调整组件',{exact:true}).selectOption('balance')
  assert.equal(await item('budget').evaluate(n=>getComputedStyle(n).borderTopStyle),'dashed')
  const positions=await page.evaluate(()=>[document.querySelector('.cm-preview-sidebar').getBoundingClientRect().right,document.querySelector('.cm-display-inspector').getBoundingClientRect().left])
  assert.ok(positions[1]>positions[0],'style controls are on the right')
  await toggle('balance');await page.waitForFunction(()=>window.current().hideOfficialBalance===true)
  assert.equal(await page.locator('.cm-sidebar-live [data-cm-display=balance]').count(),0,'current-data preview honors hidden balance')
  assert.equal(await page.locator('#actual-sidebar [data-cm-display=balance]').count(),0)
  assert.equal(await page.locator('.cm-inspector-state').textContent(),'当前已关闭显示')
  await toggle('balance');await page.waitForFunction(()=>window.current().hideOfficialBalance===false)
  await toggle('budget');await page.waitForFunction(()=>window.current().hideBudget===true);assert.equal(saved.budget.enabled,true)
  await toggle('budget');await page.waitForFunction(()=>window.current().hideBudget===false)
  await page.getByLabel('调整组件',{exact:true}).selectOption('today');await page.locator('[data-display-toggle=today]').uncheck();await page.waitForFunction(()=>window.current().sidebar===false)
  await page.locator('[data-display-toggle=today]').check();await page.waitForFunction(()=>window.current().sidebar===true)
  await customize('models');await page.getByRole('switch',{name:'默认展开',exact:true}).check();await page.waitForFunction(()=>window.current().sidebarModels.defaultOpen)
  assert.equal(await page.locator('.cm-sidebar-live .cm-collapse-h').getAttribute('aria-expanded'),'true')
  await page.locator('.cm-display').screenshot({path:join(output,'models-inspector.png')})
  await page.getByRole('switch',{name:'默认展开',exact:true}).uncheck();await page.waitForFunction(()=>!window.current().sidebarModels.defaultOpen)
  await customize('peak');await selectStyle('进度条');await page.waitForFunction(()=>window.current().peakStyle==='progress')
  await page.locator('.cm-sidebar-live .cm-peak-progress').waitFor()
  await page.getByLabel('显示时间',{exact:true}).selectOption('switch');await page.waitForFunction(()=>window.current().peakTimeDisplay==='switch')
  await selectStyle('分段');await page.waitForFunction(()=>window.current().peakStyle==='classic')
  await toggle('peak');await page.waitForFunction(()=>window.current().peakNotice===false);assert.equal(saved.peakEnabled,true)
  await region('输入区');await toggle('strip-go');await page.waitForFunction(()=>window.current().quotaStrip.go===true);assert.equal(saved.goQuota.enabled,false)
  await page.waitForFunction(()=>document.querySelector('.cm-native-input-card').style.borderRadius==='31px')
  await page.getByLabel('调整组件',{exact:true}).selectOption('dock-cost')
  const subagentSwitch = page.getByRole('switch', { name: '本会话费用包含子代理', exact: true })
  assert.equal(await subagentSwitch.isChecked(), true, 'subagent costs are included by default')
  await subagentSwitch.uncheck(); await page.waitForFunction(() => window.current().includeSubagentCost === false)
  await subagentSwitch.check(); await page.waitForFunction(() => window.current().includeSubagentCost === true)
  const dockSwitch = page.locator('[data-display-toggle=dock-cost]')
  await dockSwitch.check();await page.waitForFunction(()=>window.current().position==='dock'&&!window.current().hideSessionCostDock)
  await dockSwitch.uncheck();await page.waitForFunction(()=>window.current().position==='off'&&window.current().hideSessionCostDock)
  await dockSwitch.check();await page.waitForFunction(()=>window.current().position==='dock'&&!window.current().hideSessionCostDock)
  await page.getByLabel('会话费用显示位置',{exact:true}).selectOption('header')
  await page.waitForFunction(()=>window.current().position==='header')
  await page.getByRole('tab',{name:'概览',exact:true}).click()
  await page.getByRole('tab',{name:'显示',exact:true}).click()
  await region('会话内容');await page.getByLabel('调整组件',{exact:true}).selectOption('badge')
  assert.equal(await page.locator('[data-display-toggle=badge]').isChecked(),true,'the saved header position survives leaving settings')
  await page.getByLabel('会话费用显示位置',{exact:true}).selectOption('dock')
  await page.waitForFunction(()=>window.current().position==='dock')
  await region('会话内容')
  await page.getByLabel('调整组件',{exact:true}).selectOption('turn')
  const turnPosition = page.getByLabel('本轮费用位置',{exact:true})
  assert.equal(await turnPosition.inputValue(), 'turnTail')
  const inspectorWidth = (await page.getByLabel('调整组件',{exact:true}).boundingBox()).width
  for (const field of [turnPosition, page.getByLabel('会话与每轮消耗单位',{exact:true})]) {
    assert.ok((await field.boundingBox()).width >= inspectorWidth * 0.9, 'turn controls use the full inspector width')
  }
  await turnPosition.selectOption('actions')
  await page.waitForFunction(() => window.current().turnCostPlacement === 'actions')
  assert.equal(await page.locator('.cm-native-response-actions [data-display="turn"]').count(), 1)
  assert.equal(await page.locator('.cm-native-turn').count(), 0)
  await turnPosition.selectOption('turnTail')
  await page.waitForFunction(() => window.current().turnCostPlacement === 'turnTail')
  assert.equal(await page.locator('.cm-native-response-actions [data-display="turn"]').count(), 0)
  await toggle('turn');await toggle('session-header');await page.waitForFunction(()=>window.current().hideTurnCost&&window.current().hideSessionCostHeader)
  assert.equal(await page.locator('.cm-native-turn').innerText(),'▸ 本轮费用 ≈ —','no invented session value when examples are off')
  assert.equal(await page.getByLabel('调整组件',{exact:true}).locator('option[value=""]').count(),0,'instruction is not an option after selection')
  assert.equal(await page.getByText('点击左侧虚线框',{exact:true}).count(),0)
  await region('输入区');await customize('dock-cost')
  assert.equal(await page.getByRole('switch',{name:'仅显示金额',exact:true}).count(),1)
  assert.equal(await page.getByText('悬停查看费用分项。',{exact:true}).count(),1)
  await examples.check();await region('侧栏')
  await page.getByLabel('调整组件',{exact:true}).selectOption('codex')
  await page.locator('.cm-sidebar-live [data-cm-display=codex]').waitFor()
  await page.locator('input[data-display-option=codex-enabled]').uncheck();await page.waitForFunction(()=>window.current().codexQuotaEnabled===false)
  assert.equal(await page.evaluate(()=>window.current().codexQuotaEnabled),false,'Codex example uses a supplied snapshot without enabling discovery')
  const codexSidebarBefore=await page.evaluate(()=>window.current().codexQuotaSidebar)
  await region('输入区')
  await page.getByLabel('调整组件',{exact:true}).selectOption('strip-codex')
  assert.equal(await page.getByRole('switch',{name:'显示此组件',exact:true}).count(),1,'Codex uses the same single master switch as every component')
  await page.locator('[data-display=strip-codex]').waitFor()
  await page.getByRole('switch',{name:'显示此组件',exact:true}).check()
  await page.waitForFunction(()=>window.current().codexQuotaEnabled===true&&window.current().codexQuotaStrip===true)
  await page.getByRole('switch',{name:'显示此组件',exact:true}).uncheck()
  await page.waitForFunction(()=>window.current().codexQuotaStrip===false)
  assert.equal(await page.evaluate(()=>window.current().codexQuotaSidebar),codexSidebarBefore,'composer visibility keeps the sidebar preference')
  assert.equal(await page.evaluate(()=>window.current().codexQuotaEnabled),true,'hiding composer quota keeps explicitly enabled queries')
  await page.locator('.cm-display').screenshot({path:join(output,'codex-composer-inspector.png')})
  await page.getByRole('switch',{name:'显示此组件',exact:true}).check()
  await page.waitForFunction(()=>window.current().codexQuotaStrip===true)
  await region('侧栏')
  await page.getByLabel('调整组件',{exact:true}).selectOption('customBalance')
  await page.locator('.cm-sidebar-live [data-cm-display=customBalance]').waitFor()
  assert.equal(await page.evaluate(()=>window.current().customBalance.enabled),false)
  await toggle('budget');await page.waitForFunction(()=>window.current().hideBudget)
  assert.equal(await page.locator('.cm-sidebar-live [data-cm-display=budget]').getAttribute('data-preview-hidden'),'true','hidden sample stays faded and adjustable')
  await toggle('budget');await page.waitForFunction(()=>!window.current().hideBudget)
  assert.equal(saved.goQuota.enabled,false)
  const previewChecks=await checkDisplayPreview(page,output)
  for(const theme of ['light','dark']){
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.querySelector('._2H3hWW_root').style.backgroundColor=theme==='dark'?'rgb(37,39,43)':'rgb(238,243,248)';document.querySelector('.RlGAzG_card').style.backgroundColor=theme==='dark'?'rgb(48,50,54)':'rgb(244,248,252)'},theme)
    for(const width of [1100,720,390]){
      await page.setViewportSize({width,height:1000})
      for(const name of ['侧栏','输入区','会话内容']){
        await region(name)
        assert.equal(await page.locator('.cm-preview').evaluate(n=>n.scrollWidth>n.clientWidth+2),false,'preview fits '+theme+'/'+width+'/'+name)
        await page.locator('.cm-display').screenshot({path:join(output,theme+'-'+width+'-'+name+'.png')})
      }

    }
  }
  await page.setViewportSize({width:1100,height:1000});await page.evaluate(()=>document.documentElement.dataset.theme='light')
  await page.getByRole('button',{name:'放大预览',exact:true}).click();await page.locator('.cm-display-dialog[open]').waitFor()
  await page.keyboard.press('Escape');assert.equal(await page.locator('.cm-display-dialog[open]').count(),0)
  assert.equal(await page.getByRole('button',{name:'放大预览',exact:true}).evaluate(n=>n===document.activeElement),true)
  // Reopening with a long real page must not scan its contents or accumulate observers.
  const timings=[],styleStart=await page.evaluate(()=>window.outsideStyleReads)
  const session=await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate',{rate:4})
  for(let i=0;i<25;i++){
    await page.getByRole('tab',{name:'概览',exact:true}).click()
    await page.locator('.cm-display').waitFor({state:'detached'})
    await page.waitForFunction(()=>window.previewObservers===0&&window.previewResizeObservers===0)
    assert.equal(await page.evaluate(()=>window.tabResizeObservers),1,'one settings tab strip observer remains on Overview')
    assert.equal(await page.evaluate(()=>window.previewObservers),0,'preview observer is cleaned on close')
    const duration=await page.evaluate(async()=>{const start=performance.now();[...document.querySelectorAll('[role=tab]')].find(n=>n.textContent==='显示').click();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-start})
    await page.locator('.cm-preview').waitFor();timings.push(duration)
    assert.equal(await page.evaluate(()=>window.tabResizeObservers),1,'reopening Display does not accumulate tab observers')
    assert.equal(await page.evaluate(()=>window.previewObservers),1,'only one small theme observer exists');assert.equal(await page.evaluate(()=>window.previewResizeObservers),1,'one local preview resize observer')
  }
  await session.send('Emulation.setCPUThrottlingRate',{rate:1})
  const metrics=await page.evaluate(()=>({styleReads:window.outsideStyleReads,historyReads:window.historyReads,historyClones:window.historyClones,previewNodes:document.querySelector('.cm-display').querySelectorAll('*').length}))
  assert.equal(metrics.historyReads,0);assert.equal(metrics.historyClones,0)
  assert.ok(metrics.styleReads-styleStart<=25*3,'at most three skin surfaces per mount')
  assert.ok(metrics.previewNodes<1000,'bounded preview subtree')
  const sorted=[...timings].sort((a,b)=>a-b),p95=sorted[Math.ceil(sorted.length*.95)-1]
  assert.ok(p95<1000,'opening stays responsive under 4x CPU throttle: '+p95)
  await region('会话内容');assert.equal(await item('turn').getAttribute('data-visible'),'false','saved toggles survive repeated reopening')
  await page.locator('.cm-display-general summary').click();await page.getByLabel('界面语言',{exact:true}).selectOption('en');await page.waitForFunction(()=>window.current().locale==='en')
  const enSkinSwitch = page.getByRole('checkbox', { name: 'Follow skin transparency', exact: true })
  await enSkinSwitch.check();await page.waitForFunction(() => window.current().followSkinTransparency === true)
  await page.screenshot({ path: join(output, 'skin-transparency-en.png'), fullPage: true })
  await enSkinSwitch.uncheck();await page.waitForFunction(() => window.current().followSkinTransparency === false)
  await region('Sidebar');await page.evaluate(()=>window.failSave=true);await customize('balance');const placement=page.getByLabel('Placement',{exact:true});await page.getByRole('switch',{name:'Show this component',exact:true}).click();await page.getByText(/synthetic save failure/).waitFor()
  // #258 latest feedback: native component options and the active Today tab.
  // Use the actual upstream Midnight token definition over a light host / dark OS.
  const midnight=JSON.parse(readFileSync('test/fixtures/issue258/midnight.json','utf8'))
  await page.emulateMedia({colorScheme:'dark'})
  await page.evaluate(tokens=>{
    document.documentElement.style.colorScheme='light'
    for(const [key,value] of Object.entries(tokens))document.documentElement.style.setProperty(key,value)
    window.failSave=false
    const select=document.createElement('select');select.id='unrelated-select';select.innerHTML='<option>Other plugin</option>';document.body.append(select)
  },midnight.tokens)
  await region('Sidebar')
  const picker=page.getByLabel('Customize',{exact:true})
  await picker.waitFor()
  const contrast=([a,b])=>{
    const light=color=>color.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/(color.startsWith('color(srgb')?1:255)).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
    const values=[light(a),light(b)].sort((a,b)=>a-b);return(values[1]+.05)/(values[0]+.05)
  }
  const options=await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>({text:n.textContent,color:getComputedStyle(n).color,background:getComputedStyle(n).backgroundColor})))
  assert.ok(options.length>=9)
  for(const option of options)assert.ok(contrast([option.color,option.background])>=4.5,'#258 option '+option.text)
  assert.equal(await picker.evaluate(n=>getComputedStyle(n).colorScheme),'light dark','native Windows popup is not forced to the light host scheme')
  assert.equal(await page.locator('#unrelated-select option').evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)','other plugin options remain untouched')
  await page.locator('#actual-sidebar').evaluate(n=>{n.style.position='static';n.style.left='auto'})
  const today=page.locator('#actual-sidebar .cm-model-costs .cm-mstats-tab.active').first()
  if(!await today.count())await page.locator('#actual-sidebar .cm-model-costs .cm-collapse-h').click()
  await today.waitFor()
  const active=await today.evaluate(n=>({color:getComputedStyle(n).color,background:getComputedStyle(n).backgroundColor}))
  // Convert CSS color(srgb) to rgb before checking the blended selected fill.
  if(active.background.startsWith('color(srgb'))active.background='rgb('+active.background.match(/[\d.]+/g).slice(0,3).map(v=>Math.round(Number(v)*255)).join(',')+')'
  assert.ok(contrast([active.color,active.background])>=4.5,'#258 selected Today remains readable without hover')
  await page.screenshot({path:join(output,'issue258-midnight-controls.png'),fullPage:true})
  await picker.click();await page.screenshot({path:join(output,'issue258-midnight-native-popup.png')});await picker.press('Escape')
  assert.deepEqual(errors,[]);assert.deepEqual(external,[])
  assert.ok(previewQueries.every(url=>new URL(url).pathname==='/plugins/dsh-openai-codex/auth/status'),'only the explicitly enabled Codex component starts its account query')
  const sidebarUpdates=await checkSidebarUpdates(page,output);assert.deepEqual(errors,[]);
  const sidebarAlignment=await checkSidebarAlignment(page,output);assert.deepEqual(errors,[]);
  const feedback=await checkFeedbackSidebar(page,output);assert.deepEqual(errors,[]);console.log('[ok] feedback '+JSON.stringify(feedback));
  await page.evaluate(()=>window.unmountSettings())
  await page.waitForFunction(()=>window.tabResizeObservers===0 && window.previewResizeObservers===0 && window.previewObservers===0)
  const result={sidebarUpdates,sidebarAlignment,themes:2,widths:[1100,720,390],regions:3,normalFontSize:true,skinSurfaces:true,autosave:true,keyboard:true,...previewChecks,reopenCount:25,hostConversationNodes:20000,cpuThrottle:4,openMedianMs:Math.round(sorted[Math.floor(sorted.length/2)]),openP95Ms:Math.round(p95),...metrics,externalRequests:external.length,browserErrors:errors.length}
  writeFileSync(join(output,'result.json'),JSON.stringify(result,null,2));console.log('[ok] '+JSON.stringify(result))
  }
} catch(error){await page.screenshot({path:join(output,'failure.png'),fullPage:true});console.error(errors);throw error}
finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
