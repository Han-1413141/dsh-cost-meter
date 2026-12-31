// Load the shipped settings chunk in React, with synthetic credentials and no network access.
import assert from 'node:assert/strict'
import { disclosureState } from './disclosure-checks.mjs'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { sanitizeConfig, applyConfigPatch } from '../lib/store.js'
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
  window.openQuotas = (commandCode = false) => {
    window.missing = false
    window.quotaUpdates = []
    document.head.append(style)
    const day = { input:0, output:0, calls:0, cost:0, apiCost:0, byProviderModel:{} }
    const config = ${literal(sanitizeConfig({ locale: 'zh', hideCustomBalance: true, codingPlans: { siliconflow: { enabled: true } } }))}
    if (commandCode) config.codingPlans.commandcode = { ...config.codingPlans.commandcode, enabled: true }
    let state = { config, today: day, month: day, total: day, history: [], codingPlans: {}, goQuota: { status: 'off' },
      budgetUsed: 0, balance: { status: 'ok', totalBalance: 10, grantedBalance: 0, toppedUpBalance: 10, currency: 'USD', keyConfigured: true } }
    const api = { loadPricing: async () => () => null, loadCommunity: async () => () => null,
      loadCommandCode: async () => () => React.createElement('div', { 'data-command-setup': true }, 'CommandCode'),
      setCredential: async (target, value) => {
        if (target.startsWith('customVar:')) {
          if (window.failWrite) { window.failWrite = false; return { ok: false } }
          const saved = state.config.customBalances.at(-1)
          window.boundQuotaKey = !saved.enabled && saved.request.headers.Authorization === 'Bearer {{' + target.slice(10) + '}}'
            && value === 'quota-fixture-only'
          return { ok: window.boundQuotaKey }
        }
        if (target === 'codingPlans.modelgo-cn') {
          window.savedChina = value === 'mgpat_test_china'
          return { ok: window.savedChina, state }
        }
        if (window.pauseSave) await new Promise(resolve => { window.finishSave = resolve })
        window.sharedConfigured = target === 'codingPlans.siliconflow@default'
        return { ok: true, state }
      },
      loadQuotaModels: async () => window.models.mount(ctx),
      updateConfig: async patch => {
        if (patch.customBalances) {
          state = { ...state, config: await window.saveQuotas(state.config, patch) }
          window.keepHidden = state.config.hideCustomBalance
          window.quotaCards = state.config.customBalances
          render()
        } else {
          const codingPlans = { ...state.config.codingPlans, ...patch.codingPlans }
          state = { ...state, config: { ...state.config, ...patch, codingPlans } }
          window.quotaUpdates.push([codingPlans.siliconflow.enabled, codingPlans.modelgo.enabled])
          render()
        }
        return state
      } }
    const render = () => root.render(React.createElement(window.main.audit.CostSection, { useCost: () => ({ state, status: 'ready' }), api }))
    render()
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
  await page.exposeFunction('saveQuotas', (config, patch) => {
    assert.ok(!JSON.stringify(patch).includes('quota-fixture-only'))
    const result = applyConfigPatch(config, patch)
    assert.deepEqual(result.errors, [])
    return result.config
  })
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
  await page.addStyleTag({ content: 'body{font:14px system-ui;color:#202737;--dsw-alias-label-primary:#202737;--dsw-alias-label-secondary:#5c6576;--dsw-alias-border-l1:#dce0e8;--dsw-alias-border-l3:#dce0e8;--dsw-alias-button-elevated-fill:#fff;--dsw-alias-state-business-primary:#375fe1;--dsw-alias-interactive-bg-hover:#f1f5ff;--dsw-alias-state-success-primary:#178968}' })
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
  await page.evaluate(() => window.openQuotas(true))
  await page.locator('.cm-cards').first().waitFor()
  assert.doesNotMatch(await body.innerText(), /金额取最近快照|cardsFootnote/)
  await page.locator('.cm-tab').filter({ hasText: /^额度$/ }).first().click()
  const sponsorCard = page.locator('[data-quota-plan=modelgo]')
  const card = page.locator('[data-quota-plan=siliconflow]')
  const launchSponsor = sponsorCard.locator('> .cm-budget-head .cm-quota-actions [data-connect-model=modelgo]')
  const launchCard = card.locator('> .cm-budget-head .cm-quota-actions [data-connect-model=siliconflow]')
  const all = page.locator('[data-connect-model=all]')
  await launchSponsor.waitFor()
  const quotaSwitch = card.getByRole('switch', { name: /额度查询 · SiliconFlow/ })
  const sponsorSwitch = sponsorCard.getByRole('switch', { name: /额度查询 · ModelGo/ })
  const checkQuotaHeaders = async () => {
    const headers = page.locator('.cm-quota-card > .cm-budget-head')
    assert.ok(await headers.count() > 2)
    assert.deepEqual(await headers.evaluateAll(rows => rows.filter(row => {
      const toggle = row.querySelector(':scope > .cm-quota-toggle:first-child [role=switch]')
      const title = row.querySelector(':scope > .cm-quota-name > button[aria-expanded]')
      const arrow = title?.querySelector('.cm-quota-arrow:first-child')
      if (!toggle || !arrow || !title.querySelector('.cm-quota-label')) return true
      const icon = arrow.getBoundingClientRect(), box = toggle.getBoundingClientRect()
      const style = getComputedStyle(arrow)
      return row.scrollWidth > row.clientWidth + 1 || title.scrollWidth > title.clientWidth + 1
        || style.borderWidth !== '0px' || style.backgroundColor !== 'rgba(0, 0, 0, 0)'
        || icon.height !== box.height || (row.clientWidth > 540 && icon.width !== box.width)
        || icon.left < box.right || Math.abs(icon.top - box.top) > 1
    }).map(row => row.textContent)), [], 'all quota headers have a frameless arrow with a hit area as tall as the switch')
  }
  await checkQuotaHeaders()
  assert.doesNotMatch(await body.innerText(), /开启后读取 OpenCode Go|goQuotaDisabledNote/)
  assert.equal(await quotaSwitch.isChecked(), true)
  assert.equal(await sponsorSwitch.isChecked(), false)
  const disclosure = sponsorCard.locator('.cm-quota-name button')
  const arrow = disclosure.locator('.cm-quota-arrow')
  const verifySponsor = async (enabled, open) => {
    assert.equal(await sponsorSwitch.isChecked(), enabled)
    assert.equal(await disclosure.getAttribute('aria-expanded'), String(open))
    assert.equal(await disclosure.getAttribute('title'), open ? '收起' : '展开')
    assert.equal(await arrow.evaluate(el => getComputedStyle(el, '::before').borderRightColor), 'rgb(55, 95, 225)')
    assert.equal(await sponsorCard.locator('.cm-mg-credentials').count(), open ? 1 : 0)
    assert.equal(await launchSponsor.getAttribute('aria-expanded'), 'false')
  }
  await verifySponsor(false, false)
  await arrow.hover()
  await checkQuotaHeaders()
  const direction = () => arrow.evaluate(el => Math.sign(new DOMMatrix(getComputedStyle(el, '::before').transform).b))
  assert.equal(await direction(), -1, 'collapsed chevron points right')
  await sponsorSwitch.click()
  await verifySponsor(true, true)
  await page.waitForFunction(() => window.quotaUpdates.at(-1)?.[1] === true)
  await checkQuotaHeaders()
  assert.equal(await direction(), 1, 'expanded chevron points down')
  await sponsorSwitch.press('Space')
  await verifySponsor(false, false)
  await page.waitForFunction(() => window.quotaUpdates.at(-1)?.[1] === false)
  await arrow.click()
  await verifySponsor(false, true)
  await disclosure.locator('.cm-mg-brand').click()
  await verifySponsor(false, false)
  await disclosure.press('Space')
  await verifySponsor(false, true)
  await disclosure.press('Enter')
  await verifySponsor(false, false)
  const callsBefore = await page.evaluate(() => window.calls.length)
  // 关闭浏览器的滚动锚定，确保列表重排后仍能看到刚操作的卡头。
  await page.setViewportSize({ width: 860, height: 480 })
  const noAnchor = await page.addStyleTag({ content: 'html{overflow-anchor:none}' })
  const headerVisible = () => card.locator('> .cm-budget-head').evaluate(el => {
    const rect = el.getBoundingClientRect()
    return rect.top >= -1 && rect.bottom <= innerHeight + 1
  })
  await card.getByText('额度查询', { exact: true }).click()
  await page.waitForFunction(() => window.quotaUpdates.at(-1)?.[0] === false)
  assert.equal(await quotaSwitch.isChecked(), false)
  assert.ok(await headerVisible(), '关闭查询后，重排的卡片标题仍可见')
  assert.equal(await panel.count(), 0)
  await quotaSwitch.press('Space')
  await page.waitForFunction(() => window.quotaUpdates.at(-1)?.[0] === true)
  assert.equal(await quotaSwitch.isChecked(), true)
  assert.ok(await headerVisible(), '开启查询后，重排的卡片标题仍可见')
  await noAnchor.evaluate(el => el.remove())
  await page.setViewportSize({ width: 860, height: 1040 })
  const cardButton = card.locator('.cm-quota-name button')
  assert.equal(await cardButton.getAttribute('aria-expanded'), 'true', '普通渠道启用并保存后保持展开')
  await cardButton.click()
  assert.equal(await cardButton.getAttribute('aria-expanded'), 'false')
  assert.equal(await quotaSwitch.isChecked(), true, '手动收起不关闭查询')
  assert.equal(await page.evaluate(() => window.calls.length), callsBefore)
  const actionColors = button => button.evaluate(el => {
    const { backgroundColor, borderColor, color } = getComputedStyle(el)
    return { backgroundColor, borderColor, color }
  })
  const neutral = await actionColors(sponsorCard.locator('.cm-quota-actions > button').nth(1))
  assert.equal(neutral.backgroundColor, 'rgb(255, 255, 255)')
  assert.deepEqual(await actionColors(launchSponsor), neutral)
  assert.deepEqual(await actionColors(launchCard), neutral)
  for (const entry of [card, sponsorCard]) {
    const header = entry.locator('> .cm-budget-head')
    const name = await header.locator('.cm-quota-name').boundingBox()
    const setup = await header.locator('.cm-model-toggle').boundingBox()
    const hide = await header.locator('.cm-quota-actions > button').nth(1).boundingBox()
    assert.ok(setup.x >= name.x + name.width && hide.x >= setup.x + setup.width)
    assert.ok(Math.abs(name.y + name.height / 2 - setup.y - setup.height / 2) < 2)
  }
  assert.doesNotMatch(await body.innerText(), /勾选后置顶|最多可添加 8 条|未查询额度|未启用。开启后将按|使用此渠道调用模型后可调整倍率|保存此额度的 API Key 后|只需模型 API Key，可单独接入/)
  assert.equal(await card.locator('.cm-rate-open').isDisabled(), true)
  assert.equal(await card.locator('.cm-rate-open').isVisible(), false)
  assert.deepEqual(await disclosureState(launchSponsor), { angle: -45, duration: '0.16s' })
  await launchSponsor.click()
  await panel.locator('input[type=password]').waitFor()
  assert.equal(await sponsorCard.locator('[data-quota-model-panel=modelgo]').count(), 1)
  assert.equal(await panel.locator('.cm-provider-picker').count(), 0)
  assert.equal(await launchSponsor.getAttribute('aria-expanded'), 'true')
  assert.equal((await disclosureState(launchSponsor)).angle, 45)
  await page.mouse.move(0, 0)
  assert.deepEqual(await actionColors(launchSponsor), neutral, '收起接入与其他操作按钮使用同一配色')
  assert.equal(await all.getAttribute('aria-expanded'), 'false')
  assert.equal(await sponsorSwitch.isChecked(), false)
  if (process.env.CM_TEST_SCREENSHOTS) await panel.screenshot({ path: resolve(process.env.CM_TEST_SCREENSHOTS, 'quota-models.png') })
  await panel.locator('input[type=password]').fill('sponsor-draft')
  await check('example/model-0').waitFor()
  assert.equal(await page.evaluate(() => window.calls.at(-1).preset), 'modelgo')
  await launchCard.click()
  await panel.locator('input[type=password]').waitFor()
  assert.equal(await sponsorCard.locator('[data-quota-model-panel]').count(), 0)
  assert.equal(await launchSponsor.getAttribute('aria-expanded'), 'false')
  assert.equal(await card.locator('[data-quota-model-panel=siliconflow]').count(), 1)
  assert.equal(await password.inputValue(), '')
  assert.equal(await page.evaluate(() => window.main.audit.billingClassOfLocal('kimi-coding-cm-0123456789abcdef', 'k3', {})), 'plan')
  assert.deepEqual(await page.evaluate(() => ['openai-codex', 'openai'].map(provider =>
    window.main.audit.billingClassOfLocal(provider, 'gpt-5.4', { planBilling: { autoProviders: [] } }))), ['plan', 'api'])
  // Keep the next button at its current screen position when an earlier
  // card collapses. Exercise a scrolled viewport, not just the top of the page.
  await page.setViewportSize({ width: 860, height: 480 })
  await launchSponsor.evaluate(el => el.scrollIntoView({ block: 'center' }))
  const oldY = (await launchSponsor.boundingBox()).y
  await launchSponsor.click()
  await sponsorCard.locator('[data-quota-model-panel=modelgo]').waitFor()
  assert.equal(await panel.count(), 1)
  assert.ok(Math.abs((await launchSponsor.boundingBox()).y - oldY) < 5)
  await launchSponsor.click()
  await panel.waitFor({ state: 'detached' })
  const kimi = page.locator('[data-quota-plan=kimi]')
  await kimi.locator('[data-connect-model]').click()
  const routes = kimi.locator('.cm-provider-current select')
  await routes.waitFor()
  assert.deepEqual(await routes.locator('option').evaluateAll(rows => rows.map(row => row.value)),
    QUOTA_MODEL_CATALOG.filter(row => row.source === 'codingPlans.kimi').map(row => row.id))
  await password.fill('route-draft')
  await routes.selectOption('moonshotai')
  await kimi.locator('[data-quota-model-panel=moonshotai] input[type=password]').waitFor()
  assert.equal(await password.inputValue(), '')
  assert.equal(await kimi.locator('input[type=checkbox]').first().isChecked(), false)
  const command = page.locator('[data-quota-plan=commandcode]')
  await command.locator('[data-connect-model]').click()
  await command.locator('[data-command-setup]').waitFor()
  assert.equal(await panel.count(), 0)
  await command.locator('[data-connect-model]').click()
  await page.setViewportSize({ width: 860, height: 1040 })
  await card.locator('.cm-collapse-h').first().click()
  assert.equal(await card.locator('.cm-rate-open').isVisible(), true)
  await card.getByRole('button', { name: '编辑凭据', exact: true }).click()
  await card.locator('input[type=password]').fill('shared-draft')
  await card.getByRole('button', { name: '保存', exact: true }).click()
  await check('example/model-0').waitFor()
  assert.equal(await card.locator('[data-quota-model-panel=siliconflow]').count(), 1)
  assert.equal(await panel.locator('input[type=password]').count(), 0)
  assert.equal(await page.evaluate(() => window.calls.at(-1).hasKey), false)
  await all.click()
  await panel.locator('.cm-provider-picker').waitFor()
  assert.equal(await all.getAttribute('aria-expanded'), 'true')
  assert.equal(await page.locator('[data-model-card]').count(), 0)
  assert.equal(await provider.locator('option').count(), QUOTA_MODEL_CATALOG.length)
  await launchSponsor.click()
  await sponsorCard.locator('[data-quota-model-panel=modelgo]').waitFor()
  assert.equal(await all.getAttribute('aria-expanded'), 'false')
  assert.equal(await panel.count(), 1)
  await page.setViewportSize({ width: 340, height: 700 })
  assert.equal(await panel.evaluate(el => el.scrollWidth > el.clientWidth), false)
  await checkQuotaHeaders()
  for (const entry of [card, sponsorCard]) {
    assert.ok(await entry.locator('> .cm-budget-head').evaluate(header => {
      const buttons = [...header.querySelectorAll('.cm-quota-actions > button')]
      return header.scrollWidth <= header.clientWidth && buttons.length === 3
        && buttons.every(button => button.offsetTop === buttons[0].offsetTop && button.scrollWidth <= button.clientWidth)
    }))
  }
  await launchSponsor.click()
  await all.click()
  await panel.getByText('关闭', { exact: true }).click()
  await panel.waitFor({ state: 'detached' })
  // A delayed quota save must not reopen the old card over the new one.
  await page.evaluate(() => { window.pauseSave = true })
  await card.getByRole('button', { name: '编辑凭据', exact: true }).click()
  await card.locator('input[type=password]').fill('slow-save')
  await card.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForFunction(() => !!window.finishSave)
  await launchSponsor.click()
  await sponsorCard.locator('[data-quota-model-panel=modelgo]').waitFor()
  await page.evaluate(() => window.finishSave())
  await card.getByRole('button', { name: '编辑凭据', exact: true }).waitFor()
  assert.equal(await sponsorCard.locator('[data-quota-model-panel=modelgo]').count(), 1)
  assert.equal(await sponsorSwitch.isChecked(), false)
  assert.deepEqual(await page.evaluate(() => window.quotaUpdates),
    [[true, true], [true, false], [false, false], [true, false]], 'only the four quota switch changes save settings')
  const addQuota = page.getByRole('button', { name: '添加额度服务商', exact: true })
  const form = page.locator('[data-quota-provider]')
  const endpoint = form.locator('input[name=endpoint]')
  const quotaKey = form.locator('input[type=password]')
  const submit = form.getByRole('button', { name: '添加并启用查询' })
  await addQuota.click()
  await form.waitFor()
  assert.equal(await panel.count(), 0)
  assert.equal(await form.evaluate(node => node.scrollWidth > node.clientWidth), false)
  for (const url of ['http://quota.example/test','https://user:pass@quota.example/test','https://quota.example/test?key=private']) {
    await endpoint.fill(url)
    await submit.click()
    await form.getByRole('alert').waitFor()
    assert.equal(await quotaKey.isDisabled(), true)
  }
  await endpoint.fill('https://wrong.example/api/balance')
  await quotaKey.fill('quota-fixture-only')
  await endpoint.fill('https://quota.example/api/balance')
  assert.equal(await quotaKey.inputValue(), '')
  await quotaKey.fill('Bearer quota-fixture-only')
  const modelCount = await page.evaluate(() => window.calls.length)
  await page.evaluate(() => { window.failWrite = true })
  await submit.click()
  const retryKey = form.getByRole('button', { name: '重试保存密钥' })
  await retryKey.waitFor()
  assert.equal(await page.evaluate(() => window.quotaCards[0].enabled), false)
  assert.equal(await quotaKey.inputValue(), '')
  await quotaKey.fill('Bearer quota-fixture-only')
  await retryKey.click()
  await page.waitForFunction(() => window.quotaCards?.[0]?.enabled === true)
  assert.equal(await page.evaluate(() => window.keepHidden), true)
  assert.equal(await page.evaluate(() => window.quotaCards.length), 1)
  assert.equal(await page.evaluate(() => window.boundQuotaKey), true)
  await form.waitFor({ state: 'detached' })
  const custom = await page.evaluate(() => window.quotaCards[0])
  assert.equal(custom.label, 'quota.example')
  assert.deepEqual(custom.allowedHosts, ['quota.example'])
  assert.deepEqual(custom.extract.remaining, { op: 'auto-balance' })
  assert.equal(await page.getByRole('switch', { name: /额度查询 · #1 · quota.example/ }).isChecked(), true)
  await addQuota.click()
  await endpoint.fill('https://second.example/credits')
  await form.getByLabel('认证方式').selectOption('none')
  await form.locator('details > summary').click()
  await form.locator('[name=balancePath]').fill('data.left')
  await submit.click()
  await page.waitForFunction(() => window.quotaCards?.[1]?.enabled === true)
  const second = await page.evaluate(() => window.quotaCards[1])
  assert.deepEqual(second.request.headers, {})
  assert.equal(second.extract.remaining, 'data.left')
  assert.equal(await page.evaluate(() => window.calls.length), modelCount)
  const chinaCard = page.locator('[data-quota-plan=modelgo-cn]')
  const chinaSwitch = chinaCard.getByRole('switch', { name: '额度查询 · ModelGo 中国站' })
  assert.equal(await chinaSwitch.isChecked(), false)
  assert.equal(await chinaCard.locator('.cm-mg-offer, .cm-mg-sponsor, [data-connect-model]').count(), 0)
  await chinaSwitch.press('Space')
  await chinaCard.locator('.cm-mg-credentials').waitFor()
  assert.equal(await chinaSwitch.isChecked(), true)
  assert.equal(await sponsorSwitch.isChecked(), false)
  assert.equal(await chinaCard.locator('a').getAttribute('href'), 'https://console.modelgo.com/')
  await page.setViewportSize({ width: 360, height: 740 })
  await chinaCard.getByRole('button', { name: '编辑凭据' }).click()
  const accessToken = chinaCard.locator('input[type=password]')
  assert.equal(await accessToken.getAttribute('name'), 'cm-credential-codingPlans.modelgo-cn')
  assert.equal(await chinaCard.evaluate(card => card.scrollWidth > card.clientWidth + 1), false)
  await accessToken.fill('mgpat_test_china')
  await accessToken.press('Enter')
  await page.waitForFunction(() => window.savedChina)
  await chinaSwitch.press('Space')
  assert.equal(await chinaSwitch.isChecked(), false)
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  console.log('[ok] quota model panel: credentials, ModelGo, discovery, retry, account changes and narrow layouts')
} finally { await browser.close() }
