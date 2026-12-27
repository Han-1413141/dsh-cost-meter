// Load the shipped settings chunk in React, with synthetic credentials and no network access.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig } from '../lib/store.js'
import { QUOTA_MODEL_CATALOG } from '../lib/quota-model-catalog.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'

const req = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', '__models.cjs'))
const { chromium } = req('playwright-core')
const client = readdirSync('src/client').filter(name => name.endsWith('.js')).sort()
  .map(name => readFileSync('src/client/' + name, 'utf8')).join('')
  .replace('exports.apply = apply', 'exports.modelTestCss = css; exports.audit = { CostSection, billingClassOfLocal }; exports.apply = apply')
const code = `
import React from ${literal(req.resolve('react'))}
import { createRoot } from ${literal(req.resolve('react-dom/client'))}
import { validModelRequest } from './lib/quota-model-wire.js'
const mainRequire = () => React
mainRequire.async = async name => name === './client.plan-accounts.js' ? window.accounts : null
window.__ModuleLoader__ = { load: m => { window.main = m.factory(mainRequire) } }
${client}
const style = document.createElement('style')
style.textContent = window.main.modelTestCss
document.head.append(style)
window.__ModuleLoader__ = { load: m => { window.models = m.factory(() => React) } }
${readFileSync('lib/client.quota-models.js', 'utf8')}
window.__ModuleLoader__ = { load: m => { window.accounts = m.factory(() => React) } }
${readFileSync('lib/client.plan-accounts.js', 'utf8')}
window.__ModuleLoader__ = { load: m => { window.standalone = m.factory(() => React) } }
${readFileSync('plugins/dsh-model-connect/lib/client.js', 'utf8')}

const calls = window.calls = []
window.reloads = 0
const request = async body => {
  if (!validModelRequest(body)) throw Error('Invalid request')
  const { action, preset, accountId, models, apiKey } = body
  calls.push({ action, preset, accountId, models, hasKey: !!apiKey })
  if (action === 'status') {
    if (window.fail) throw Error('private-host-exception')
    if (window.conflict) return { status: 'conflict', configured: true, credential: 'model' }
    if (window.sharedConfigured && preset === 'siliconflow') return { status: 'ready', configured: true, credential: 'quota', installed: [] }
    if (window.missing && preset === 'deepseek') return { status: 'ready', configured: false, credential: 'none', installed: ${literal(QUOTA_MODEL_CATALOG[0].models)} }
    return preset === 'deepseek'
      ? { status: 'ready', configured: true, credential: 'quota', installed: ['existing-model'] }
      : { status: 'ready', configured: false, credential: 'none', installed: [] }
  }
  if (action === 'discover') {
    if (window.offline) return { status: 'network' }
    if (window.delay) return new Promise(resolve => {
      window.complete = () => resolve({ status: 'found', models: ['obsolete-model'] })
    })
    return { status: 'found', models: Array.from({ length: 302 }, (_, i) => 'example/model-' + i) }
  }
  if (action === 'connect' && apiKey) return { status: 'settings-error', configured: true, credential: 'model', stored: true }
  if (action === 'connect') return { status: 'connected', configured: true, credential: 'model', added: models.length, installed: models }
  if (action === 'save') return { status: 'saved', configured: true, credential: 'model', stored: true }
  if (action === 'clear') return { status: 'cleared', configured: false, credential: 'none' }
  throw Error('Unexpected action')
}
const root = createRoot(document.getElementById('root'))
const config = selected => ({
  codingPlans: { modelgo: { enabled: true } },
  queryAccounts: { 'codingPlans.volcengine': { selected, accounts: [{ id: 'another-account', label: 'Work' }] } },
})
window.start = async () => {
  const Panel = await window.models.mount({
    get: name => name === 'remote' ? { $mount: async () => () => {} }
      : { quotaModelAccess: async body => ({ ok: true, value: await request(body) }) },
    effect() {},
  })
  window.show = (id, draft = id, en = false, initialId, standalone = false) => root.render(React.createElement(Panel, {
    state: { config: config(id) }, draft: config(draft), initialId, en, onClose: standalone ? undefined : () => {}, api: { reload: () => { window.reloads++ } },
  }))
  window.show('default')
}
window.testPlugins = async () => {
  style.remove()
  const slots = { inject: (_, run) => run(), register: (meta, Component) => { slots[meta.name] = Component } }
  const ctx = {
    get: name => name === 'remote' ? { $mount: async () => () => {} } : name === 'locale' ? { getSnapshot: () => ({ active: 'zh' }) }
      : name === 'slots' ? slots : { quotaModelAccess: async body => ({ ok: true, value: await request(body) }) },
    effect() {},
  }
  await window.standalone.apply(ctx)
  if (!slots['settings.section'] || !slots['plugins.bundle.config']) throw Error('Missing plugin slot')
  window.missing = true
  root.render(React.createElement(slots['settings.section']))
  window.openQuotas = () => {
    window.missing = false
    document.head.append(style)
    const day = { input:0, output:0, calls:0, cost:0, apiCost:0, byProviderModel:{} }
    const config = ${literal(sanitizeConfig({ locale: 'zh', codingPlans: { siliconflow: { enabled: true } } }))}
    const state = { config, today: day, month: day, total: day, history: [], codingPlans: {}, goQuota: { status: 'off' },
      budgetUsed: 0, balance: { status: 'ok', totalBalance: 10, grantedBalance: 0, toppedUpBalance: 10, currency: 'USD', keyConfigured: true } }
    const api = { loadPricing: async () => () => null, loadCommunity: async () => () => null,
      setCredential: async target => {
        window.sharedConfigured = target === 'codingPlans.siliconflow@default'
        return { ok: true, state }
      },
      loadQuotaModels: async () => window.models.mount(ctx), updateConfig: async () => state }
    root.render(React.createElement(window.main.audit.CostSection, { useCost: () => ({ state, status: 'ready' }), api }))
  }
}
`
const bundle = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false })
const browser = await chromium.launch({ headless: true, executablePath: process.env.CM_TEST_BROWSER ?? [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
].find(existsSync) })
try {
  const page = await browser.newPage({ viewport: { width: 296, height: 800 } })
  page.setDefaultTimeout(5000)
  const errors = [], external = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => { external.push(route.request().method()); return route.abort() })
  await page.setContent('<!doctype html><meta charset="utf-8"><div id="root"></div>')
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  await page.evaluate(() => window.start())
  const password = page.locator('input[type=password]')
  const action = id => page.locator('[data-model-action="' + id + '"]')
  const provider = page.locator('select').filter({ has: page.locator('option[value=modelgo]') })
  const body = page.locator('body')
  const exact = name => page.getByText(name, { exact: true })
  const check = id => page.locator('[data-model-id="' + id + '"] input')
  const first = QUOTA_MODEL_CATALOG.find(row => row.id === 'modelgo').models[0]
  await password.waitFor()
  assert.equal(await provider.inputValue(), 'modelgo')
  assert.equal(await check(first).isChecked(), true)
  assert.ok((await body.innerText()).includes('mgpat_'))
  await password.fill('mgpat_fixture')
  await action('connect').click()
  await page.waitForTimeout(950)
  assert.equal(await page.evaluate(() => window.calls.length), 1)
  await password.fill('first-draft')
  await password.fill('Bearer fixture-key')
  await check('example/model-301').waitFor()
  assert.equal(await page.evaluate(() => window.calls.filter(row => row.action === 'discover').length), 1)
  assert.equal(await check('example/model-0').isChecked(), true)
  assert.equal(await check(first).count(), 0)
  assert.equal(await password.inputValue(), 'Bearer fixture-key')
  assert.equal(await page.evaluate(() => window.reloads), 0)
  await exact('选择前 99 项').click()
  assert.equal(await action('connect').innerText(), '保存并接入 (100)')
  await exact('取消勾选').click()
  await exact('改用内置模型').click()
  await check(first).check()
  await exact('显示获取的列表').click()
  const search = page.getByLabel('搜索模型', { exact: true })
  await search.fill('model-30')
  await exact('全选匹配项').click()
  await search.fill('')
  const manual = page.getByLabel(/追加模型 ID/)
  await manual.fill('mgpat_fixture')
  assert.equal(await action('connect').isDisabled(), true)
  await manual.fill('example/model-30, other，manual  other')
  await password.press('Enter')
  await exact('删除模型密钥').waitFor()
  assert.ok((await body.innerText()).includes('密钥已保存，无需重填'))
  assert.equal(await password.count(), 0)
  await action('connect').click()
  await check('manual').waitFor({ state: 'attached' })
  assert.equal(await action('connect').isDisabled(), true)
  const connects = await page.evaluate(() => window.calls.filter(row => row.action === 'connect'))
  assert.deepEqual(connects.map(row => row.hasKey), [true, false])
  assert.deepEqual(connects[1].models, [first, 'example/model-30', 'example/model-300', 'example/model-301', 'other', 'manual'])
  assert.deepEqual(connects[0].models, connects[1].models)
  assert.ok(!(await body.innerText()).includes('fixture-key'))
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)

  await exact('删除模型密钥').click()
  assert.equal(await page.evaluate(() => window.calls.filter(row => row.action === 'clear').length), 0)
  await exact('取消').click()
  await exact('删除模型密钥').click()
  await action('clear').click()
  await password.waitFor()
  assert.equal(await page.evaluate(() => window.reloads), 3)
  await password.fill('fixture-key')
  await page.evaluate(() => { window.delay = true })
  await action('discover').evaluate(btn => { btn.click(); btn.click() })
  await page.waitForFunction(() => !!window.complete)
  await page.evaluate(() => { window.delay = false })
  await provider.selectOption('deepseek')
  assert.equal(await check('existing-model').isDisabled(), true)
  assert.equal(await password.count(), 0)
  assert.equal(await exact('删除模型密钥').count(), 0)
  await page.evaluate(() => window.complete())
  assert.equal(await check('obsolete-model').count(), 0)
  assert.equal(await page.evaluate(() => window.calls.filter(row => row.action === 'discover').length), 3)
  assert.equal(await page.evaluate(() => window.calls.at(-1).hasKey), false)

  await page.evaluate(() => window.show('default', 'default', false, 'volcengine-agent'))
  await password.fill('fixture-key')
  await page.evaluate(() => window.show('default', 'another-account'))
  await exact('正在保存额度账号，请稍候。').waitFor()
  assert.equal(await password.count(), 0)
  await page.evaluate(() => window.show('another-account', 'another-account', true))
  await password.waitFor()
  assert.equal(await password.inputValue(), '')
  assert.equal(await page.evaluate(() => window.calls.at(-1).accountId), 'another-account')
  await password.fill('fixture-key')
  await action('save').click()
  await exact('Remove model key').waitFor()
  await check('example/model-301').waitFor()
  assert.equal(await page.evaluate(() => window.calls.at(-1).action), 'discover')
  assert.equal(await page.evaluate(() => window.calls.at(-1).hasKey), false)
  await page.evaluate(() => { window.fail = true })
  await provider.selectOption('deepseek')
  await action('status').waitFor()
  assert.ok(!(await body.innerText()).includes('private-host-exception'))
  await page.evaluate(() => { window.fail = false })
  await action('status').click()
  await check('existing-model').waitFor()
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)
  await provider.selectOption('clinepass')
  const extra = page.getByLabel(/Additional model IDs/)
  await extra.fill('model-without-prefix')
  assert.equal(await action('connect').isDisabled(), true)
  await extra.fill('cline-pass/model-with-prefix')
  assert.equal(await action('connect').isEnabled(), true)

  await page.evaluate(() => { window.conflict = true })
  await provider.selectOption('modelgo')
  await exact('Remove model key').click()
  await action('clear').click()
  await action('status').waitFor()
  assert.equal(await page.evaluate(() => window.calls.at(-1).action), 'clear')
  await page.evaluate(() => {
    window.conflict = false
    window.show('default', 'default', false, 'clinepass', true)
  })
  await password.waitFor()
  assert.equal(await exact('关闭').count(), 0)
  assert.equal(await action('save').count(), 0)
  await provider.selectOption('deepseek')
  await check('existing-model').waitFor()
  assert.ok((await body.innerText()).includes('请在 DSH 模型设置或费用插件对应额度卡修改'))
  await page.setViewportSize({ width: 860, height: 1040 })
  await page.addStyleTag({ content: 'body{font:14px system-ui;color:#202737;--dsw-alias-label-primary:#202737;--dsw-alias-label-secondary:#5c6576;--dsw-alias-border-l1:#dce0e8;--dsw-alias-border-l3:#dce0e8;--dsw-alias-state-business-primary:#375fe1;--dsw-alias-interactive-bg-hover:#f1f5ff;--dsw-alias-state-success-primary:#178968}' })
  await page.evaluate(() => window.testPlugins())
  await page.locator('.dsh-model-connect input[type=password]').waitFor()
  await action('save').waitFor()
  assert.equal(await action('connect').isDisabled(), true)
  await page.locator('[data-provider-id=modelgo]').click()
  await check(first).waitFor()
  const panel = page.locator('[data-quota-model-panel]')
  if (process.env.CM_TEST_SCREENSHOTS) await panel.screenshot({ path: resolve(process.env.CM_TEST_SCREENSHOTS, 'model-connect.png') })
  await password.fill('standalone-draft')
  await check('example/model-0').waitFor()
  const countBefore = await page.evaluate(() => window.calls.filter(row => row.action === 'discover').length)
  await password.fill('discard-this-on-switch')
  await page.getByLabel('搜索服务商', { exact: true }).fill('硅基')
  await page.locator('[data-provider-id=siliconflow]').click()
  assert.equal(await provider.inputValue(), 'siliconflow')
  await page.waitForTimeout(950)
  assert.equal(await page.evaluate(() => window.calls.filter(row => row.action === 'discover').length), countBefore)
  assert.equal(await password.inputValue(), '')
  await page.evaluate(() => { window.offline = true })
  await password.fill('offline-fixture')
  await page.getByText(/无法获取列表/).waitFor()
  assert.equal(await action('connect').isEnabled(), true)
  await page.evaluate(() => { window.offline = false })
  await page.setViewportSize({ width: 320, height: 740 })
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 860, height: 1040 })
  await page.evaluate(() => window.openQuotas())
  await page.locator('.cm-tab').filter({ hasText: /^额度$/ }).first().click()
  await page.locator('[data-connect-model=modelgo]').click()
  await panel.locator('input[type=password]').waitFor()
  assert.equal(await provider.inputValue(), 'modelgo')
  assert.equal(await page.locator('[data-quota-plan=modelgo] input[type=checkbox]').first().isChecked(), false)
  if (process.env.CM_TEST_SCREENSHOTS) await panel.screenshot({ path: resolve(process.env.CM_TEST_SCREENSHOTS, 'quota-models.png') })
  await panel.locator('input[type=password]').fill('sponsor-draft')
  await check('example/model-0').waitFor()
  assert.equal(await page.evaluate(() => window.calls.at(-1).preset), 'modelgo')
  await panel.getByText('关闭', { exact: true }).click()
  await page.locator('[data-connect-model=siliconflow]').click()
  await panel.locator('input[type=password]').waitFor()
  assert.equal(await provider.inputValue(), 'siliconflow')
  assert.equal(await page.evaluate(() => window.main.audit.billingClassOfLocal('kimi-coding-cm-0123456789abcdef', 'k3', {})), 'plan')
  await page.locator('[data-connect-model=all]').click()
  await panel.waitFor({ state: 'detached' })
  const card = page.locator('[data-quota-plan=siliconflow]')
  await card.locator('.cm-collapse-h').first().click()
  await card.getByRole('button', { name: '编辑凭据', exact: true }).click()
  await card.locator('input[type=password]').fill('shared-draft')
  await card.getByRole('button', { name: '保存', exact: true }).click()
  await check('example/model-0').waitFor()
  assert.equal(await provider.inputValue(), 'siliconflow')
  assert.equal(await panel.locator('input[type=password]').count(), 0)
  assert.equal(await page.evaluate(() => window.calls.at(-1).hasKey), false)
  await panel.getByText('关闭', { exact: true }).click()
  await page.locator('[data-connect-model=all]').click()
  await panel.waitFor()
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log('[ok] quota model panel: credentials, ModelGo, discovery, retry, account changes and narrow layouts')
} finally { await browser.close() }
