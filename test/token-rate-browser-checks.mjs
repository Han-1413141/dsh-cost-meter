import assert from 'node:assert/strict'
import { join } from 'node:path'

// Run against the shipped client registrations. The fixture never reads a real
// ledger or clipboard, and subscriptions have intentionally different values.
export async function checkTokenRate(page, output) {
  const $ = selector => page.locator(selector)
  const daily = $('.cm-bill-today')
  const open = $('.cm-bill-calc')
  const dialog = $('dialog[open]')
  const inputs = dialog.locator('input')
  const source = dialog.locator('select')
  const result = dialog.locator('output')
  const side = $('#side-preview')
  const shape = async node => assert.ok(await node.evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1), 'content fits the panel')
  const close = async () => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await open.evaluate(node => node === document.activeElement))
  }
  const configure = patch => page.evaluate(data => fixture.configure(data), patch)
  const ledger = row => page.evaluate(day => fixture.ledger(day), row)
  await $('.cm-bill-step').first().waitFor()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥21.36', '1.28 亿', '¥0.1669'])
  await daily.screenshot({ path: join(output, 'today.png') })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async value => { if (window.deny) throw Error('Denied'); window.summary = value },
  } }).clipboard !== undefined)
  await $('.cm-bill-copy').press('Enter')
  const copied = await page.evaluate(() => window.summary)
  assert.match(copied, /2026-12-29.*¥21\.36.*1\.28 亿 Token.*¥0\.1669/)
  assert.doesNotMatch(copied, /agents|分析项目|审查|qwen|tokenplus|余额/)
  await page.evaluate(() => { window.deny = true })
  await $('.cm-bill-copy').click()
  assert.equal(await $('.cm-bill-manual-copy input').inputValue(), copied)
  await $('#sidebar').click()
  const quote = side.locator('[data-cm-unit-price]')
  await quote.waitFor()
  assert.equal(await quote.innerText(), '¥0.1669/1M')
  await side.screenshot({ path: join(output, 'sidebar.png') })
  for (const style of ['summary', 'simple', 'standard']) {
    await $('#side-style').selectOption(style)
    await $('#side-metric').selectOption('tokens')
    assert.doesNotMatch(await $('#side-root').innerText(), /¥|\/1M/)
    await $('#side-metric').selectOption('cost')
    assert.match(await quote.innerText(), /综合单价 ¥0.1669\/1M/)
    await $('#side-metric').selectOption('both')
    for (const width of [220, 280]) {
      await $('#side-root').evaluate((el, width) => { el.style.width = width + 'px' }, width)
      await shape($('#side-root'))
      await shape(quote)
    }
  }
  await page.keyboard.press('Escape')
  await open.press('Enter')
  assert.deepEqual(await source.locator('option').allInnerTexts(), ['本月 · qwen', '本月 · tokenplus', '手动输入'])
  assert.equal(await inputs.first().inputValue(), '¥64.0000')
  await inputs.nth(1).fill('1600')
  assert.equal(await result.innerText(), '¥40.0000')
  assert.equal(await $('.cm-credit-rate bdi').innerText(), '¥0.0400')
  await dialog.screenshot({ path: join(output, 'credits.png') })
  await dialog.getByRole('button', { name: '金额 → 积分' }).press('Enter')
  await inputs.last().fill('10')
  assert.equal(await result.innerText(), '250 积分')
  await source.selectOption('2')
  assert.equal(await inputs.nth(1).inputValue(), '')
  await inputs.first().fill('1.25')
  await inputs.nth(1).fill('2.5')
  assert.equal(await result.innerText(), '20 积分')
  for (const bad of ['0', '-2', '1e9', 'abc', '1.2.3']) {
    await inputs.nth(1).fill(bad)
    assert.equal(await result.innerText(), '—')
    assert.equal(await inputs.nth(1).getAttribute('aria-invalid'), 'true')
  }
  await close()
  await $('#plan-day').click()
  await daily.getByRole('checkbox').check()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥34.16', '1.32 亿', '¥0.2588'])
  await daily.screenshot({ path: join(output, 'today-plan.png') })
  await open.click()
  assert.equal(await source.locator('option:checked').innerText(), '今日 · tokenplus')
  await inputs.nth(1).fill('320')
  assert.equal(await result.innerText(), '¥40.0000')
  await close()
  await $('#plan-day').click()
  const day = { date: '2026-12-30', input: 1500000, cacheRead: 2000000, cacheWrite: 250000, output: 250000, reasoning: 250000,
    cost: 2, apiCost: 1, costCny: 11, apiCostCny: 5, calls: 3, byProviderModel: {
      'alpha:m1': { cost: 1.5, apiCost: 1, costCny: 8, apiCostCny: 5 },
      'alpha:m2': { cost: .5, apiCost: 0, costCny: 3, apiCostCny: 0 },
      'hidden:m': { cost: 1, apiCost: 0 }, 'api:m': { cost: 2, apiCost: 2 },
    } }
  await configure({ modelStatistics: { 'hidden:m': { today: false } } })
  await ledger(day)
  await daily.getByText('API 分摊', { exact: false }).first().waitFor()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥5', '400 万', '¥1.25'])
  assert.equal(await $('.cm-bill-manual-copy').count(), 0)
  await configure({ showTotalWithPlan: true })
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥11', '400 万', '¥2.75'])
  await open.press('Enter')
  assert.deepEqual(await source.locator('option').allInnerTexts(), ['今日 · alpha', '本月 · qwen', '本月 · tokenplus', '手动输入'])
  assert.equal(await inputs.first().inputValue(), '¥6.0000')
  await inputs.nth(1).fill('12')
  await ledger({ ...day, attempts: { unknown: 1 } })
  assert.equal(await result.innerText(), '¥500.0000', 'new activity must not change the reference mid-calculation')
  await close()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥11 + ?', '400 万', '—'])
  // Different models on one gateway can be assigned to different plans.
  await configure({ showTotalWithPlan: false, planBilling: { modelPlans: {
    'relay:a': 'qwen', 'relay:b': 'mimo', 'relay:c': 'qwen',
  } } })
  const plans = { ...day, apiCost: 0, costCny: 96, apiCostCny: 0, byProviderModel: {
    'relay:a': { cost: 1, apiCost: 0, costCny: 64 },
    'relay:b': { cost: 1, apiCost: 0, costCny: 32 },
  } }
  await ledger(plans)
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥0', '400 万', '—'])
  await daily.getByRole('checkbox').press('Space')
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥96', '400 万', '¥24'])
  await open.click()
  assert.deepEqual((await source.locator('option').allInnerTexts()).slice(0, 2), ['今日 · relay / qwen', '今日 · relay / mimo'])
  await inputs.nth(1).fill('1600')
  assert.equal(await result.innerText(), '¥40.0000')
  await source.selectOption('1')
  assert.equal(await inputs.first().inputValue(), '¥32.0000')
  await close()
  const partial = { ...plans, attempts: { unknown: 1 }, byProviderModel: { ...plans.byProviderModel,
    'api:m': { cost: 0, apiCost: 0, attempts: { unknown: 1 } },
  } }
  await ledger(partial)
  await open.click()
  assert.match(await source.innerText(), /relay \/ qwen/)
  await close()
  await ledger({ ...plans, byProviderModel: { ...plans.byProviderModel, 'relay:c': { input: 50, cost: 0, apiCost: 0 } } })
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥96 + ?', '400 万', '—'])
  await open.click()
  assert.doesNotMatch(await source.innerText(), /relay \/ qwen/)
  assert.match(await source.innerText(), /relay \/ mimo/)
  await close()
  await ledger(plans)
  await page.evaluate(() => {
    window.getState = fixture.remote.getState
    fixture.remote.getState = async () => { throw Error('') }
  })
  await $('.cm-bill-refresh').click()
  await daily.getByRole('alert').waitFor()
  assert.equal(await daily.locator('time').innerText(), plans.date)
  assert.equal(await daily.locator('.cm-bill-copy').count(), 0)
  await open.click()
  assert.deepEqual(await source.locator('option').allInnerTexts(), ['手动输入'])
  await close()
  await page.evaluate(() => { fixture.remote.getState = window.getState })
  await $('.cm-bill-refresh').click()
  await daily.locator('.cm-bill-copy').waitFor()
  // During a background replay the API can return a valid but stale
  // snapshot with refreshing=true. Wait for its replacement before using it.
  await page.evaluate(() => {
    const original = fixture.remote.getSessionBilling
    window.replaying = true
    fixture.remote.getSessionBilling = async query => {
      const reply = await original(query)
      if (window.replaying) reply.value.refreshing = true
      return reply
    }
    fixture.show('mix')
  })
  await $('.cm-bill-basis').selectOption('plan')
  await $('.cm-bill-sum').filter({ hasText: '¥1.0440' }).first().waitFor()
  await open.click()
  assert.doesNotMatch(await source.innerText(), /本会话/)
  assert.match(await source.innerText(), /本月/)
  await close()
  await page.evaluate(() => { window.replaying = false })
  await $('.cm-bill-refresh:enabled').waitFor()
  await open.click()
  assert.match(await source.innerText(), /本会话/)
  await close()
  await configure({ showTotalWithPlan: true })
  await ledger({ ...day, input: 99999999, cacheRead: 0, cacheWrite: 0, output: 0 })
  assert.equal(await daily.locator('bdi').nth(1).innerText(), '1 亿')
  await ledger({ ...day, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 })
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥11', '0', '—'])
  await configure({ hideTodayCost: true })
  assert.equal(await daily.count(), 0)
  await open.press('Enter')
  assert.doesNotMatch(await source.innerText(), /今日|alpha/)
  await close()
  await configure({ hideTodayCost: false, currency: 'USD', symbol: '$', exchangeRate: 1 })
  await ledger(day)
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['$2', '400 万', '$0.5'])
  await page.setViewportSize({ width: 360, height: 780 })
  await $('#theme').click()
  await open.press('Enter')
  await inputs.nth(1).fill('20')
  await shape(dialog)
  await shape($('.cm-bill-credits'))
  await page.screenshot({ path: join(output, 'credits-mobile.png') })
  await close()
  await $('#locale').click()
  await open.press('Enter')
  await dialog.getByText('Credits used', { exact: true }).waitFor()
  await shape(dialog)
  await close()
  await shape(daily)
  console.log('[ok] day, sidebar, frozen FX, aggregate scopes, credits, input validation, local copy, privacy, keyboard and mobile')
}
