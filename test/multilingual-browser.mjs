// Run after the client build: node test/multilingual-browser.mjs [screenshot-directory]
// DSH_TEST_UI_MODULES points to React and react-dom. CHROMIUM_PATH can override the browser.
// Playwright intercepts every request. All host data and writes are in memory.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { billingStatistics } from '../lib/billing-statistics.js'
import { applyConfigPatch, localDayKey, sanitizeConfig, zeroDay } from '../lib/store.js'
import { UI_LOCALES } from '../lib/ui-locales.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'

const root = resolve(import.meta.dirname, '..')
const ui = createRequire(resolve(process.env.DSH_TEST_UI_MODULES ?? '.tmp-context-host/node_modules', 'fixture.cjs'))
const output = resolve(process.argv[2] ?? '.tmp-multilingual-browser')
mkdirSync(output, { recursive: true })
const theme = readFileSync(join(root, 'test/fixtures/peak-theme.css'), 'utf8')
const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><style>${theme}body{padding:0}main{max-width:960px;margin:auto}</style>
<main id="root"></main><script type="module" src="/app.js"></script></html>`
const fixture = `
import React from ${literal(ui.resolve('react'))}
import * as ReactDOM from ${literal(ui.resolve('react-dom'))}
import {createRoot} from ${literal(ui.resolve('react-dom/client'))}
const modules = new Map()
const external = name => name === 'react' ? React : name === 'react-dom' ? ReactDOM : { Tooltip: ({ children }) => children }
external.async = async path => {
  if (!/^\\.\\/client\\.[a-z0-9-]+\\.js$/.test(path)) throw Error('Unexpected chunk path ' + path)
  await import(path)
  if (!modules.has(path)) throw Error('Missing registration for ' + path)
  return modules.get(path)
}
window.__ModuleLoader__ = { load: ({ chunk, factory }) => modules.set('./' + chunk, factory(external)) }
const plugin = await external.async('./client.ui.js')
const entries = new Map(), listeners = new Set()
let active = 'zh-CN'
window.changeHost = value => { active = value; for (const notify of listeners) notify() }
const services = {
  remote: { $mount: async () => () => {} },
  locale: { getSnapshot: () => ({ active }), subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) } },
  'remote.costMeter': {
    getLocalState: window.getState, getState: window.getState, getStateSince: window.getState, updateConfig: window.updateConfig,
    resolveBalancePricing: window.resolveBalancePricing,
    getBillingStatistics: window.getBillingStatistics, deepseekProjects: async () => ({ ok: true, value: { projects: [] } }),
  },
  slots: {
    entries: () => [], inject: (_, fn) => fn(),
    register(options, component) {
      const name = options.name + '/' + (options.id ?? options.key)
      entries.set(name, { options, component })
      return () => entries.delete(name)
    },
  },
}
const ctx = {
  remote: services.remote, get: key => services[key], effect: fn => fn(),
  inject: (keys, fn) => { if (keys.every(key => services[key])) fn(ctx) }, on: () => () => {},
}
await plugin.apply(ctx)
const root = createRoot(document.querySelector('main'))
window.sectionName = () => entries.get('settings.section/cost-meter')?.options.label
window.savedLocale = () => entries.get('plugins.bundle.config/dsh-cost-meter').options.inject().hooks.cost.getSnapshot().state?.config.locale
window.openSettings = name => {
  const { options, component } = entries.get(name)
  const injected = options.inject(), store = injected.hooks.cost
  function useCost(pick) { return pick(React.useSyncExternalStore(store.subscribe, store.getSnapshot)) }
  root.render(React.createElement(component, { ...injected, useCost, key: name }))
}
window.openSettings('plugins.bundle.config/dsh-cost-meter')`
const script = (await build({ stdin: { contents: fixture, resolveDir: root }, bundle: true, format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text
const executablePath = process.env.CHROMIUM_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync)
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 960, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = [], chunks = [], writes = []
  page.on('pageerror', error => errors.push(error.stack))
  const today = localDayKey(Date.now())
  const usage = { calls: 32, input: 200000, output: 30000, cost: 13, apiCost: 3 }
  const day = { ...zeroDay(today), ...usage, byProviderModel: { 'fixture:model': usage } }
  let config = sanitizeConfig({ locale: 'auto', currency: 'CNY', exchangeRate: 7 })
  let balancePricing = 'CNY'
  const choices = []
  const getState = () => ({ ok: true, value: { config, pricesRev: 'fixture:1', balancePricing, today: day, month: day, total: day, history: [],
    meta: { dayKey: today, now: Date.now() }, balance: { status: 'idle' } } })
  await page.exposeFunction('getState', getState)
  await page.exposeFunction('resolveBalancePricing', choice => {
    choices.push(choice)
    if (choice.sync) return { ok: true, value: { ok: false, message: 'Incomplete test page' } }
    balancePricing = undefined
    return { ok: true, value: { ok: true, message: '' } }
  })
  await page.exposeFunction('updateConfig', patch => {
    writes.push(patch)
    const result = applyConfigPatch(config, patch)
    assert.deepEqual(result.errors, [])
    config = result.config
    return getState()
  })
  await page.exposeFunction('getBillingStatistics', query => ({
    ok: true, value: billingStatistics({ config, days: { [today]: day } }, query),
  }))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const name = url.pathname.slice(1)
    if (url.origin === 'https://fixture.invalid') {
      if (!name) return route.fulfill({ contentType: 'text/html', body: html })
      if (name === 'app.js') return route.fulfill({ contentType: 'text/javascript', body: script })
      if (/^client\.[a-z0-9-]+\.js$/.test(name) && existsSync(join(root, 'lib', name))) {
        chunks.push(name)
        return route.fulfill({ contentType: 'text/javascript', path: join(root, 'lib', name) })
      }
    }
    errors.push('Unexpected request ' + url.origin + url.pathname)
    return route.abort()
  })
  const tab = name => page.locator('.cm-tabs').getByRole('tab', { name, exact: true })
  const general = page.locator('.cm-display-general')
  const language = general.locator('select:has(option[value="ru"])')
  const dictionaries = (code, file = 'messages') => JSON.parse(readFileSync(join(root, 'src/i18n', code, file + '.json'), 'utf8'))
  const ru = dictionaries('ru'), ar = dictionaries('ar'), de = dictionaries('de')
  const openDisplay = async name => {
    await tab(name).press('Enter')
    await general.locator('summary').press('Space')
    await language.waitFor()
  }
  const checkLocale = async (code, label) => {
    await page.locator('.cm-section[lang="' + code + '"]').waitFor()
    await tab(label.tabOverview).waitFor()
    assert.equal(await page.evaluate(() => window.sectionName()), label.sectionLabel)
    assert.equal(await language.getAttribute('aria-label'), label.languageLabel)
    const rtl = ['ar', 'fa', 'he', 'ur'].includes(code)
    assert.equal(await page.locator('.cm-section').evaluate(el => getComputedStyle(el).direction), rtl ? 'rtl' : 'ltr')
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh')
  }
  const expected = []
  const choose = async (value, label, key) => {
    if (key) await language.press(key)
    else await language.selectOption(value)
    expected.push({ locale: value })
    await page.waitForFunction(value => window.savedLocale() === value, value)
    await page.locator('.cm-tabs-row .cm-hint').filter({ hasText: label.autoSavedAt.split('{time}')[0].trim() }).waitFor()
    assert.deepEqual(writes, expected)
    assert.equal(config.locale, value)
    assert.equal(await language.inputValue(), value)
    await checkLocale(value === 'auto' ? 'zh' : value, label)
  }
  const capture = async (name, width) => {
    await page.setViewportSize({ width, height: 900 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForFunction(() => {
      const tabs = document.querySelector('.cm-tabs')
      const selected = tabs.querySelector('[aria-selected=true]').getBoundingClientRect()
      const bounds = tabs.getBoundingClientRect()
      return selected.left >= bounds.left - 1 && selected.right <= bounds.right + 1
    })
    await page.screenshot({ path: join(output, name + '-' + width + '.png'), fullPage: true })
    const measured = await page.locator('main').evaluate(el => [el.clientWidth, el.scrollWidth, document.documentElement.scrollWidth])
    assert.ok(measured.every(size => size <= width + 1), name + ' overflow: ' + measured)
    if (name.endsWith('-display')) {
      const visible = await page.locator('.cm-style-thumbnail-content:visible').evaluateAll(nodes => nodes.map(node => {
        const frame = node.parentElement.getBoundingClientRect(), content = node.getBoundingClientRect()
        return Math.min(frame.right, content.right) - Math.max(frame.left, content.left) > frame.width / 2
      }))
      assert.ok(visible.length && visible.every(Boolean), name + ' clipped style previews at ' + width)
    }
  }
  const checkStatistics = async code => {
    const labels = dictionaries(code, 'inline')
    await tab(labels['计费统计']).click()
    const stats = page.locator('.cm-stat-overview')
    const head = stats.locator('.cm-stat-head')
    // The active tab names the page visually. Its heading must still be discoverable by screen readers.
    await head.getByRole('heading', { name: labels['计费统计'], level: 2, exact: true }).waitFor()
    assert.equal(await head.locator('.cm-stat-sub').count(), 0)
    await stats.locator('.cm-stat-metric').first().waitFor()
    await capture(code + '-statistics', 960)
    await capture(code + '-statistics', 360)
    const toggle = head.getByRole('button', { name: labels['筛选'], exact: true })
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.press('Enter')
    const fields = stats.locator('.cm-stat-filters')
    const field = key => fields.getByRole('combobox', { name: labels[key], exact: true })
    await field('计费口径').waitFor()
    await field('提供商').selectOption('fixture')
    await field('模型').selectOption('model')
    await stats.getByRole('group', { name: labels['当前筛选范围'] }).getByRole('button', {
      name: [labels['移除'], labels['模型'], 'model'].join(' '), exact: true,
    }).waitFor()
    await stats.locator('.cm-stat-metric').first().waitFor()
    await capture(code + '-filters', 360)
    assert.equal(await stats.evaluate(node => getComputedStyle(node).direction), code === 'ar' ? 'rtl' : 'ltr')
    await field('模型').press('Escape')
    await fields.waitFor({ state: 'hidden' })
    assert.equal(await toggle.evaluate(node => node === document.activeElement), true)
    // Dates run from oldest to newest even when the surrounding controls read right-to-left.
    const bars = stats.locator('.cm-stat-trend .cm-stat-bar')
    assert.ok(await bars.evaluateAll(nodes => nodes.length === 7 &&
      nodes[0].getBoundingClientRect().left < nodes.at(-1).getBoundingClientRect().left), code + ' chart order')
    assert.ok(await stats.locator('.cm-stat-axis > span:visible').evaluateAll(nodes => {
      const ticks = nodes.map(node => node.getBoundingClientRect())
      return ticks.length >= 2 && ticks.every((tick, i) => !i ||
        (tick.left >= ticks[i - 1].right && Math.abs(tick.top - ticks[0].top) < 1))
    }), code + ' dates must fit on one row')
    await bars.last().press('Enter')
    await stats.getByRole('tooltip').getByText(today, { exact: true }).waitFor()
    await stats.getByRole('button', { name: labels['查看明细'], exact: true }).waitFor()
    await stats.getByRole('button', { name: labels['上一柱'], exact: true }).waitFor()
    await capture(code + '-pinned', 360)
    await stats.getByRole('button', { name: labels['取消固定'], exact: true }).press('Space')
    await openDisplay(dictionaries(code).tabDisplay)
  }
  try {
    await page.goto('https://fixture.invalid/')
    const notice = page.locator('[data-balance-pricing="CNY"]')
    await notice.waitFor()
    await capture('zh-balance-pricing', 960)
    await capture('zh-balance-pricing', 360)
    await notice.getByRole('button', { name: '确认切换并同步 CNY' }).press('Enter')
    await notice.getByRole('alert').getByText('Incomplete test page').waitFor()
    await notice.getByRole('button', { name: '保留当前价表，不再提示' }).press('Space')
    await notice.waitFor({ state: 'detached' })
    assert.deepEqual(choices, [true, false].map(sync => ({ currency: 'CNY', preference: 'USD', pricesRev: 'fixture:1', sync })))
    assert.deepEqual(writes, [])
    await page.setViewportSize({ width: 960, height: 900 })
    await openDisplay('显示')
    assert.equal(await language.inputValue(), 'auto')
    assert.deepEqual(await language.evaluate(el => Array.from(el.options).slice(1).map(o => [o.value, o.text])), Object.entries(UI_LOCALES))
    assert.equal(Object.keys(UI_LOCALES).length, 30)
    assert.deepEqual(chunks.filter(name => name.startsWith('client.lang-')), [])
    await choose('ru', ru)
    const inline = dictionaries('ru', 'inline')
    await general.getByText(inline['通用设置 · 外观、金额与语言'], { exact: true }).waitFor()
    await capture('ru-display', 960)
    await capture('ru-display', 360)
    await page.evaluate(() => window.changeHost('en-US'))
    await checkLocale('ru', ru)
    await page.evaluate(() => window.changeHost('zh-CN'))
    await page.evaluate(() => window.openSettings('settings.section/cost-meter'))
    await tab(ru.tabOverview).waitFor()
    await page.locator('.cm-cards').getByText(ru.cardToday, { exact: true }).waitFor()
    await capture('ru-overview', 960)
    await capture('ru-overview', 360)
    await checkStatistics('ru')
    assert.equal(await language.inputValue(), 'ru')
    await choose('ar', ar)
    await capture('ar-display', 360)
    await capture('ar-display', 960)
    await checkStatistics('ar')
    await choose('de', de)
    await capture('de-display', 960)
    await capture('de-display', 360)
    await checkStatistics('de')
    const zh = { tabOverview: '概览', sectionLabel: '费用', languageLabel: '界面语言', autoSavedAt: '已自动保存 {time}' }
    const en = { tabOverview: 'Overview', sectionLabel: 'Cost', languageLabel: 'Language', autoSavedAt: 'Auto-saved {time}' }
    await choose('en', en)
    await choose('zh', zh)
    await choose('auto', zh, 'Home')
    for (const code of Object.keys(UI_LOCALES).reverse()) {
      const tag = ({ ru: 'ru-RU', en: 'en-GB', zh: 'zh-CN', 'zh-TW': 'zh-Hant' })[code] ?? code
      await page.evaluate(tag => window.changeHost(tag), tag)
      await checkLocale(code, code === 'zh' ? zh : code === 'en' ? en : dictionaries(code))
      assert.equal(await language.inputValue(), 'auto')
    }
    assert.deepEqual(writes, expected)
    const packs = Object.keys(UI_LOCALES).filter(code => code !== 'zh' && code !== 'en')
    assert.deepEqual(chunks.filter(name => name.startsWith('client.lang-')).sort(),
      ['keys', ...packs].map(code => 'client.lang-' + code.toLowerCase() + '.js').sort())
    assert.deepEqual(errors, [])
    console.log('[ok] 30 language choices, lazy loading, keyboard selection, six saves, live DSH changes, RTL, translated statistics filters and charts at 360/960px')
  } catch (error) {
    console.error({ errors, writes, chunks, text: (await page.locator('body').innerText()).slice(0, 230) })
    await page.screenshot({ path: join(output, 'failure.png'), fullPage: true })
    throw error
  }
} finally {
  await browser.close()
}
