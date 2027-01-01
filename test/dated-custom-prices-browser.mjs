import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { applyConfigPatch, sanitizeConfig } from '../lib/store.js'
import { providerPriceEntryFor, costOf } from '../lib/pricing.js'
import { javascriptLiteral as literal } from '../scripts/javascript-literal.mjs'

const modules = process.env.DSH_TEST_UI_MODULES ?? process.env.DSH_TEST_NODE_MODULES ?? '.tmp-context-host/node_modules'
const ui = createRequire(resolve(modules, 'dated-prices.cjs'))
const { chromium } = createRequire(resolve(process.env.DSH_TEST_BROWSER_MODULES ?? modules, 'dated-prices.cjs'))('playwright-core')
const executablePath = process.env.CM_TEST_BROWSER ?? ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync)
const now = Date.parse('2026-12-31T09:00:00Z'), boundary = Date.parse('2027-01-01T00:00:00Z')
const past = { before: '2026-10-01T00:00:00Z', cacheMiss: .2, cacheHit: .02, output: 1 }
const history = [past, { before: new Date(boundary).toISOString(), cacheMiss: .75, cacheHit: .075, output: 3.75 }]
const official = { input: 1.5, cachedInput: .15, output: 7.5, rateHistory: history, billingMode: 'flat' }
const template = { cacheMiss: 4, cacheHit: .4, output: 8, currency: 'USD', billingMode: 'flat', rateHistory: history }
const key = 'fixture:scheduled'
const initial = { prices: { providers: { fixture: { models: { scheduled: official } } }, custom: { 'fixture:template': template } } }
const helpers = readFileSync('src/client/02-validators-helpers-sidebar.js', 'utf8')
const code = `
import React from ${literal(ui.resolve('react'))}
import {createRoot} from ${literal(ui.resolve('react-dom/client'))}
const load = name => name === 'react' ? React : {}
window.__ModuleLoader__ = {load: mod => window.moduleUI = mod.factory(load)}
${readFileSync('src/pricing/index.js', 'utf8')}
${helpers.slice(helpers.indexOf('function priceEntryFor(modelId, table)'), helpers.indexOf('function makeStore(initial,'))}
const config = ${literal(initial)}
window.moduleUI.mount({effect: fn => fn(), get: () => ({$mount: async () => () => {}})}).then(Pricing => {
  function Editor() {
    const [draft, setDraft] = React.useState(config)
    window.draft = draft
    window.setQuote = quote => setDraft(current => ({ ...current, prices: { ...current.prices,
      custom: { ...current.prices.custom, [${literal(key)}]: quote } } }))
    return React.createElement(Pricing, {mode: 'matching', locale: 'en', priceTarget: ${literal(key)},
      state: { config }, draft, setDraft, t: s => s, prettyProviderKey: s => s, resolveClientPrice,
      priceEditor: { priceFactor, priceMultiplierSettings, priceAt }})
  }
  createRoot(document.body.appendChild(document.createElement('main'))).render(React.createElement(Editor))
})`
const compiled = await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false, platform: 'browser' })
const browser = await chromium.launch({ executablePath, headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 980, height: 880 }, offline: true })
  page.setDefaultTimeout(5000)
  await page.clock.setFixedTime(new Date(now))
  await page.addScriptTag({ content: compiled.outputFiles[0].text })
  const edit = async (locator, text) => {
    await locator.fill(text)
    await locator.press('Tab')
  }
  const check = async (current, future, expectedHistory) => {
    const patch = await page.evaluate(() => window.draft)
    assert.deepEqual(patch.prices.providers.fixture.models.scheduled, official)
    assert.deepEqual(patch.prices.custom['fixture:template'], template)
    const result = applyConfigPatch(sanitizeConfig(initial), patch)
    assert.deepEqual(result.errors, [])
    const saved = sanitizeConfig(JSON.parse(JSON.stringify(result.config)))
    const { entry } = providerPriceEntryFor('fixture', 'scheduled', saved.prices, { overrides: saved.priceOverrides })
    assert.deepEqual(entry.rateHistory, expectedHistory)
    for (const [time, amount] of [[now, current], [boundary - 1, current], [boundary, future]]) {
      assert.equal(costOf({ input: 1e6 }, entry, time), amount)
    }
    return entry
  }
  await page.locator('.cm-model-edit').click()
  await page.getByRole('button', { name: 'Custom', exact: true }).click()
  const field = page.locator('.cm-custom-price .cm-rate-field').first()
  const price = field.getByRole('textbox')
  assert.equal(await price.inputValue(), '0.75')
  await check(.75, 1.5, history)
  await edit(field.getByRole('spinbutton'), '0.5')
  await check(.375, .75, history)
  await edit(price, '9')
  const saved = await check(4.5, 4.5, [past])
  assert.equal(saved.output, 3.75)
  assert.equal(saved.cacheHit, .075)
  await page.setViewportSize({ width: 460, height: 880 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const chooseTemplate = async () => {
    await page.locator('.cm-combo-input').click()
    await page.getByRole('option', { name: 'fixture:template' }).click()
    await page.getByRole('button', { name: 'Save copied price' }).waitFor()
    assert.equal(await price.inputValue(), '0.75')
    assert.equal(await field.getByRole('spinbutton').inputValue(), '1')
  }
  await chooseTemplate()
  await price.fill('invalid')
  const copy = page.getByRole('button', { name: 'Save copied price' })
  await copy.click()
  await check(4.5, 4.5, [past])
  assert.ok(await copy.isVisible())
  assert.ok(await price.evaluate(input => input === document.activeElement))
  assert.equal(await price.getAttribute('aria-invalid'), 'true')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  assert.equal(await price.inputValue(), '9')
  assert.equal(await price.getAttribute('aria-invalid'), 'false')
  assert.equal(await field.getByRole('spinbutton').inputValue(), '0.5')
  await check(4.5, 4.5, [past])
  await chooseTemplate()
  const peak = page.getByText('Peak / off-peak pricing', { exact: true })
  const enabled = page.getByRole('checkbox', { name: 'Enable peak / off-peak prices' })
  await peak.click()
  await enabled.check()
  await page.getByRole('checkbox', { name: 'Override peak hours' }).check()
  const hours = page.getByRole('textbox', { name: 'Peak hours (UTC)' })
  await hours.fill('25-26')
  await page.getByRole('combobox', { name: 'Holidays' }).selectOption('custom')
  const dates = page.getByRole('textbox', { name: 'Off-peak Beijing dates' })
  await dates.fill('2027-02-30')
  await peak.click()
  await copy.click()
  await check(4.5, 4.5, [past])
  assert.ok(await hours.evaluate(input => input === document.activeElement))
  await hours.fill('1-4')
  await copy.click()
  assert.ok(await dates.evaluate(input => input === document.activeElement))
  await check(4.5, 4.5, [past])
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await chooseTemplate()
  const more = page.getByText('More billing fields', { exact: true })
  const cacheWrite = page.locator('.cm-custom-more .cm-rate-field').first().getByRole('textbox')
  await more.click()
  await cacheWrite.fill('invalid')
  await more.click()
  await copy.click()
  assert.ok(await cacheWrite.evaluate(input => input === document.activeElement))
  await check(4.5, 4.5, [past])
  await cacheWrite.press('Escape')
  await more.click()
  await edit(price, '8')
  await check(4.5, 4.5, [past])
  await copy.click()
  await check(8, 8, [past])
  const tier = { cacheMiss: 5, cacheHit: .3, output: 9 }
  const dormant = { ...template, longContext: { ...tier, aboveInputTokens: 123456 },
    peak: tier, offPeak: { ...tier, cacheMiss: 2 } }
  await page.evaluate(quote => window.setQuote(quote), dormant)
  const savedQuote = () => page.evaluate(key => window.draft.prices.custom[key], key)
  await more.click()
  const threshold = page.getByRole('spinbutton', { name: 'Input Token threshold' })
  await threshold.focus()
  await threshold.press('Tab')
  assert.deepEqual(await savedQuote(), dormant, 'tabbing through an unchanged threshold preserves all scheduled prices')
  await peak.click()
  await enabled.check()
  const activated = await savedQuote()
  assert.equal(activated.billingMode, 'deepseek-peak')
  assert.deepEqual(activated.rateHistory, history)
  assert.deepEqual(activated.peak, tier)
  const applied = applyConfigPatch(sanitizeConfig(initial), await page.evaluate(() => window.draft))
  assert.deepEqual(applied.errors, [])
  assert.equal(applied.config.prices.custom[key].billingMode, 'deepseek-peak')
  console.log('[ok] Dated custom quotes show current rates, retain scheduled multipliers and preserve past tiers on manual edits')
} finally {
  await browser.close()
}
