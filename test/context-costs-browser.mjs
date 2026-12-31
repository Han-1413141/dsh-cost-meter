// The standalone cost breakdown stays available without a peer or external traffic.
import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { resolve, join } from 'node:path'
import { build } from 'esbuild'

const modules = resolve(process.env.DSH_TEST_UI_MODULES ?? process.env.DSH_TEST_NODE_MODULES ?? '.tmp-pr240-host/node_modules')
const req = createRequire(join(modules, '__planning_browser.cjs'))
const browserReq = createRequire(join(resolve(process.env.DSH_TEST_BROWSER_MODULES ?? modules), '__planning_browser.cjs'))
const { chromium } = browserReq('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync)
assert.ok(executablePath, 'a local Chrome or Edge is required')
const output = resolve(process.env.CM_TEST_SCREENSHOTS ?? '.tmp-cost-planning-visual'); mkdirSync(output, { recursive: true })
const source = `
import React from ${JSON.stringify(req.resolve('react'))};
import {createRoot} from ${JSON.stringify(req.resolve('react-dom/client'))};
window.__ModuleLoader__={load:mod=>window.UI=mod.factory(()=>React)};
${readFileSync(process.env.CM_TEST_STATISTICS_BUNDLE ?? 'lib/client.statistics.js', 'utf8')}
const h=React.createElement, UI=window.UI;
const parts={system:1200,tools:1800,user:1200,inject:0,skill:0,assistant:1800,tool:6000,other:0};
const data={status:'ready',sessionId:'preview-session',generatedAt:1800000000000,revision:2,provider:'demo',model:'example',basis:'api',priced:true,source:'usage',linked:false,contextTokens:12000,components:Object.entries(parts).map(([key,tokens])=>({key,tokens})),rates:{input:1,cacheRead:.1,cacheWrite:1.25,output:4,reasoning:0},longContext:null,lastCall:null};
data.lastCall={sessionId:data.sessionId,kind:'model',turn:3,step:2,provider:'demo',model:'example',atMs:1791508800000,cost:.00805,apiCost:.00805,plan:false,priced:true,longContext:false,rows:[['input',2400,1],['cacheRead',9000,.1],['cacheWrite',600,1.25],['output',1000,4]].map(([bucket,tokens,rate])=>({provider:'demo',model:'example',bucket,tokens,rate,cost:tokens*rate/1e6,priced:true,plan:false}))};
const api={getContextCosts:async()=>data};
createRoot(document.getElementById('planner')).render(h(UI.ContextCosts,{api,sessionId:'preview-session',text:(zh,en)=>zh}));
`
const compiled = await build({ stdin: { contents: source, resolveDir: process.cwd(), loader: 'js' }, bundle: true, write: false, format: 'iife', platform: 'browser' })
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
 :root{--dsh-frame-chrome-top:40px;--dsw-alias-label-primary:#25262b;--dsw-alias-label-secondary:#737780;--dsw-alias-border-l3:#e5e7eb;--dsw-alias-bg-base:#fff;--dsw-alias-bg-layer-1:#f7f8fa;--dsw-alias-bg-layer-2:#f1f2f5;--dsw-alias-state-business-primary:#4d6bfe;--dsw-alias-brand-primary:#4d6bfe;--ds-font-family-sans:system-ui}
 html[data-theme=dark]{color-scheme:dark;--dsw-alias-label-primary:#ececee;--dsw-alias-label-secondary:#a6a6ad;--dsw-alias-border-l3:#38383c;--dsw-alias-bg-base:#202022;--dsw-alias-bg-layer-1:#29292c;--dsw-alias-bg-layer-2:#303034;--dsw-alias-state-business-primary:#6a83ff;--dsw-alias-brand-primary:#6a83ff}
 body{margin:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:13px/1.6 system-ui}
 #planner{max-width:850px;margin:auto;padding:16px}
 </style></head><body><main id="planner"></main><script src="/app.js"></script></body></html>`
const server = createServer((request, response) => {
  if (request.url === '/app.js') { response.setHeader('content-type', 'application/javascript'); response.end(compiled.outputFiles[0].contents) }
  else if (request.url === '/') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(html) }
  else { response.statusCode = 404; response.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/`
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
const errors = [], external = []
page.on('pageerror', error => errors.push(String(error)))
await page.route('**/*', route => {
  if (new URL(route.request().url()).origin !== new URL(url).origin) { external.push(route.request().url()); return route.abort() }
  return route.continue()
})
try {
  await page.goto(url)
  await page.locator('.cm-plan-summary').waitFor()
  assert.equal(await page.locator('.cm-context-setting, .cm-context-intro, [data-cm-context-costs]').count(), 0)
  assert.match(await page.locator('#planner').innerText(), /不代表压缩后的逐段实际用量/)
  assert.equal(await page.locator('#planner input').count(), 0)
  await page.locator('#planner .cm-cost-key').getByText('工具结果', { exact: true }).hover()
  assert.match(await page.locator('#planner').innerText(), /0\.006/)
  assert.match(await page.locator('#planner').innerText(), /50\.0%/)
  assert.match(await page.locator('#planner').innerText(), /0\.00805/)
  await page.screenshot({ path: join(output, 'context-costs-light.png') })
  await page.setViewportSize({ width: 360, height: 770 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await page.locator('#planner .cm-cost-key').filter({ hasText: '工具结果' }).first().focus()
  assert.match(await page.locator('#planner').innerText(), /0\.006/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: join(output, 'context-costs-dark-narrow.png'), fullPage: true })
  assert.deepEqual(external, []); assert.deepEqual(errors, [])
  console.log('[ok] read-only context costs, light/dark/narrow, pointer and keyboard, no external traffic')
  console.log('Screenshots: ' + output)
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
