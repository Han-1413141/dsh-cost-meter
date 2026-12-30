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
  const converted = dialog.locator('.cm-credit-tokens')
  const dayBasis = daily.locator('.cm-bill-day-basis')
  const sessionBasis = $('.cm-bill-basis')
  const values = () => daily.locator('bdi').allInnerTexts()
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
  assert.equal(await converted.innerText(), '≈ 5000 万 Token')
  assert.match(await $('.cm-credit-estimate').innerText(), /Plan 等值/)
  await dialog.screenshot({ path: join(output, 'credits.png') })
  await dialog.getByRole('button', { name: '金额 → 积分' }).press('Enter')
  await inputs.last().fill('10')
  assert.equal(await result.innerText(), '250 积分')
  assert.equal(await converted.innerText(), '≈ 1250 万 Token')
  await source.selectOption('2')
  assert.equal(await inputs.nth(1).inputValue(), '')
  await inputs.first().fill('1.25')
  await inputs.nth(1).fill('2.5')
  assert.equal(await result.innerText(), '20 积分')
  assert.equal(await converted.innerText(), '— Token')
  await inputs.nth(2).fill('2.5')
  assert.equal(await inputs.nth(2).getAttribute('aria-invalid'), 'true')
  await inputs.nth(2).fill('500000')
  assert.equal(await converted.innerText(), '≈ 400 万 Token')
  for (const bad of ['0', '-2', '1e9', 'abc', '1.2.3']) {
    await inputs.nth(1).fill(bad)
    assert.equal(await result.innerText(), '—')
    assert.equal(await inputs.nth(1).getAttribute('aria-invalid'), 'true')
  }
  await close()
  await $('#plan-day').selectOption('plan')
  await open.click()
  const automatic = dialog.locator('.cm-credit-auto')
  assert.equal(await automatic.innerText(), '自动')
  assert.match(await source.locator('option:checked').innerText(), /5h/)
  assert.equal(await inputs.count(), 1, 'a matched credit reading leaves only the conversion target')
  assert.doesNotMatch(await dialog.innerText(), /已用积分/)
  assert.equal(await result.innerText(), '¥40.0000')
  assert.equal(await converted.innerText(), '≈ 1250 万 Token')
  await dialog.screenshot({ path: join(output, 'credits-auto.png') })
  await page.setViewportSize({ width: 360, height: 760 })
  await shape(dialog)
  await shape($('.cm-bill-credits'))
  await dialog.screenshot({ path: join(output, 'credits-auto-mobile.png') })
  await page.setViewportSize({ width: 1440, height: 1060 })
  await dialog.getByRole('button', { name: '金额 → 积分' }).press('Enter')
  await inputs.first().fill('10')
  assert.equal(await result.innerText(), '250 积分')
  assert.equal(await converted.innerText(), '≈ 312.5 万 Token')
  await $('#plan-day').evaluate(el => { el.value = 'api'; el.dispatchEvent(new Event('change')) })
  assert.equal(await result.innerText(), '250 积分', 'the quota is frozen while the dialog is open')
  await close()
  await $('#plan-day').selectOption('qwen')
  await open.click()
  assert.match(await automatic.innerText(), /估算/)
  assert.equal(await inputs.count(), 1)
  assert.equal(await result.innerText(), '¥53.3333', 'four million output tokens at 60 credits per million')
  assert.equal(await converted.innerText(), '≈ 1666.67 万 Token')
  await dialog.screenshot({ path: join(output, 'credits-estimate.png') })
  await source.selectOption({ label: '手动输入' })
  assert.equal(await automatic.count(), 0)
  assert.equal(await inputs.nth(1).inputValue(), '')
  await close()
  await $('#plan-day').selectOption('manual-plan')
  assert.deepEqual(await values(), ['¥12.8', '400 万', '¥3.2'])
  assert.match(await daily.innerText(), /Plan 等值/)
  assert.equal(await dayBasis.count(), 0)
  await daily.screenshot({ path: join(output, 'today-plan.png') })
  await $('#sidebar').click()
  assert.match(await side.locator('[data-cm-today=cost]').innerText(), /Plan ¥12.8/)
  assert.equal(await quote.innerText(), '¥3.2/1M')
  await side.screenshot({ path: join(output, 'sidebar-plan.png') })
  await page.keyboard.press('Escape')
  await open.click()
  assert.equal(await source.locator('option:checked').innerText(), '今日 · tokenplus')
  await inputs.nth(1).fill('320')
  assert.equal(await result.innerText(), '¥40.0000')
  assert.equal(await converted.innerText(), '≈ 1250 万 Token')
  await dialog.screenshot({ path: join(output, 'credits-plan.png') })
  await close()
  await $('#plan-day').selectOption('more-api')
  assert.equal(await dayBasis.inputValue(), '')
  assert.deepEqual(await values(), ['¥21.36', '1.28 亿', '¥0.1669'])
  await $('#plan-day').selectOption('more-plan')
  assert.deepEqual(await values(), ['¥12.8', '400 万', '¥3.2'], 'more tokens wins even when API money is larger')
  await daily.screenshot({ path: join(output, 'mixed-plan.png') })
  await page.evaluate(() => { window.deny = false })
  await $('.cm-bill-copy').click()
  assert.match(await page.evaluate(() => window.summary), /Plan 等值 ¥12.8.*400 万 Token.*¥3.2/)
  await dayBasis.selectOption('api')
  assert.deepEqual(await values(), ['¥21.36', '200 万', '¥10.68'])
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥34.16', '600 万', '¥5.6933'])
  await $('#scenario').selectOption('planOnly')
  await sessionBasis.locator('option:checked').filter({ hasText: /自动.*Plan/ }).waitFor({ state: 'attached' })
  await $('.cm-bill-sum').filter({ hasText: '¥5.2200' }).first().waitFor()
  assert.equal(await dayBasis.inputValue(), '', 'opening a different conversation starts in automatic mode')
  await dayBasis.selectOption('total')
  await sessionBasis.selectOption('api')
  await $('.cm-bill-empty').first().waitFor()
  assert.equal(await sessionBasis.inputValue(), 'api', 'respect a manual API selection on a Plan conversation')
  assert.equal(await dayBasis.inputValue(), 'total', 'changing the session basis must not override the local day choice')
  await sessionBasis.selectOption('auto')
  await $('.cm-bill-sum').filter({ hasText: '¥5.2200' }).first().waitFor()
  await $('#scenario').selectOption('agents')
  await sessionBasis.locator('option:checked').filter({ hasText: /自动.*API/ }).waitFor({ state: 'attached' })
  await dayBasis.selectOption('')
  await $('#plan-day').selectOption('api')
  const qday = { date: '2026-12-30', cost: 1, apiCost: 0, calls: 1, input: 1e6 }
  const quotaSample = async (id, window, account = {}, extra = {}) => page.evaluate(({ id, window, account, extra, qday }) => {
    const now = Date.now()
    const win = { percent: 25, resetsAt: new Date(now + 3600000).toISOString(), ...window }
    fixture.ledger(qday, { codingPlans: { [id]: { enabled: true, display: 'both', refreshMinutes: 15, status: 'ok',
      fetchedAt: now, windows: { weekly: win }, ...account } },
      planStats: { generatedAt: now, providers: { [id]: { windows: { weekly: {
        ...win, matchedCredits: win.creditUsed, localCost: 2, localTokens: 2000000, method: 'live', ...extra,
      } } } } } })
  }, { id, window, account, extra, qday })
  await quotaSample('opendesign', { creditUsed: 500 })
  await open.click()
  assert.equal(await result.innerText(), '¥28.0000')
  assert.equal(await converted.innerText(), '≈ 400 万 Token')
  await close()
  for (const [win, acct] of [[{}, {}], [{ creditUsed: 0 }, {}], [{ creditUsed: 500 }, { status: 'error' }],
    [{ creditUsed: 500 }, { fetchedAt: 1 }], [{ creditUsed: 500, resetsAt: '2001-01-01' }, {}]]) {
    await quotaSample('zai', win, acct)
    await open.click()
    assert.equal(await automatic.count(), 0, 'ignore zero, percentage-only, stale and failed readings')
    await close()
  }
  for (const [id, account, extra] of [['zai', { accountQuotas: [{ status: 'off' }] }, {}],
    ['opendesign', {}, { resetsAt: '' }], ['zai', {}, { matchedCredits: null }], ['qwen', {}, {}]]) {
    await quotaSample(id, { creditUsed: 100 }, account, extra)
    await open.click()
    assert.equal(await automatic.innerText(), '自动')
    assert.equal(await result.innerText(), '—', 'no account balance is paired with unrelated usage')
    assert.equal(await inputs.count(), 3)
    await inputs.first().fill('1.2')
    assert.equal(await result.innerText(), '¥12.0000')
    await close()
  }
  await configure({ queryAccounts: { 'codingPlans.zai': { selected: 'default', accounts: [{ id: 'hidden-02', label: 'Secondary' }] } } })
  await quotaSample('zai', { creditUsed: 100 })
  await open.click()
  assert.equal(await result.innerText(), '—', 'a hidden secondary account prevents automatic pairing')
  await close()
  await configure({ queryAccounts: {} })
  const gateway = { id: 'pool', enabled: true, type: 'magpie', label: 'Test pool', display: 'both', refreshMinutes: 15 }
  await configure({ gatewayQuotas: { sources: [gateway] } })
  await page.evaluate(({ gateway, qday }) => fixture.ledger(qday, { gatewayQuotas: [{
    ...gateway, status: 'ok', fetchedAt: Date.now(), accounts: [
      { id: 'a', provider: 'workbuddy', status: 'ok', credits: { unit: 'credits', used: 300, remaining: 240 } },
      { id: 'b', provider: 'other', status: 'ok', credits: { unit: 'USD', used: 300 } },
      { id: 'c', provider: 'codex', status: 'ok', credits: { unit: 'credits', remaining: 300 } },
      { id: 'merged:foo', provider: 'merged-foo', status: 'ok', credits: { unit: 'credits', used: 300 } },
      { id: 'd', provider: 'expired-pool', status: 'ok', credits: { unit: 'credits', used: 250, fetchedAt: '2001-06-03' } },
      { id: 'e', provider: 'expired-window', status: 'ok', credits: { unit: 'credits', used: 100 },
        windows: [{ id: 'expired', scope: 'credits', creditUsed: 100, resetsAt: '2001-06-03' }] },
    ],
  }] }), { gateway, qday })
  await open.click()
  assert.match(await source.locator('option:checked').innerText(), /workbuddy/)
  assert.doesNotMatch(await source.innerText(), /other|codex|expired|merged-foo/)
  await inputs.first().fill('12')
  assert.equal(await result.innerText(), '¥40.0000')
  await close()
  for (const mode of [{ hiddenWindows: ['extra-credits'] }, { countDisplay: 'totalRemaining' }]) {
    await configure({ gatewayQuotas: { sources: [{ ...gateway, ...mode }] } })
    await open.click()
    assert.doesNotMatch(await source.innerText(), /workbuddy/, 'do not infer consumption from a projected total')
    await close()
  }
  await configure({ codingPlans: { qwen: { rates: { 'local-model': { input: 120, cachedInput: 2, output: 7 } } } } })
  const cachedQwen = { ...qday, input: 0, cacheRead: 1000000 }
  await ledger({ ...cachedQwen, byProviderModel: { 'qwen:local-model': cachedQwen } })
  await open.click()
  assert.equal(await result.innerText(), '¥3500.0000', 'custom per-model cache rates are respected')
  await close()
  await ledger({ ...qday, byProviderModel: { 'qwen:local-model': qday, 'qwen:no-price': qday } })
  await open.click()
  assert.equal(await automatic.count(), 0, 'an unknown rate disables the whole group')
  await close()
  await ledger({ ...qday, byProviderModel: { 'scnet:DeepSeek-V4-Flash': qday } })
  await open.click()
  assert.match(await automatic.innerText(), /估算/)
  assert.equal(await result.innerText(), '¥5.8333')
  await close()
  const unpricedPlan = { date: '2026-12-30', input: 4000000, cost: 0, apiCost: 0, calls: 2,
    byProviderModel: { 'relay:free': { input: 4000000, cost: 0, apiCost: 0 } } }
  await configure({ planBilling: { models: { 'relay:free': 'plan' } } })
  const failedPlan = { calls: 0, cost: 0, apiCost: 0, input: 0, attempts: { unknown: 1 } }
  await ledger({ ...failedPlan, date: unpricedPlan.date, byProviderModel: { 'relay:free': failedPlan } })
  assert.match(await daily.innerText(), /Plan 等值/)
  assert.equal((await values())[0], '—', 'a Plan failure without a receipt is not a zero-cost API call')
  await ledger(unpricedPlan)
  assert.match(await daily.innerText(), /Plan 等值/)
  assert.deepEqual(await values(), ['—', '400 万', '—'])
  await ledger({ ...unpricedPlan, input: 5000000, cost: 1, apiCost: 1, calls: 3, byProviderModel: {
    ...unpricedPlan.byProviderModel, 'other:m': { input: 1000000, cost: 1, apiCost: 1 },
  } })
  assert.deepEqual(await values(), ['—', '400 万', '—'], 'a missing plan price does not move its tokens to API')
  await dayBasis.selectOption('api')
  assert.deepEqual(await values(), ['¥7', '100 万', '¥7'], 'a complete API price survives missing Plan prices')
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥7 + ?', '500 万', '—'])
  await dayBasis.selectOption('')
  const day = { date: '2026-12-30', input: 1500000, cacheRead: 2000000, cacheWrite: 250000, output: 250000, reasoning: 250000,
    cost: 2, apiCost: 1, costCny: 11, apiCostCny: 5, calls: 3, byProviderModel: {
      'alpha:m1': { cost: 1.5, apiCost: 1, costCny: 8, apiCostCny: 5 },
      'alpha:m2': { cost: .5, apiCost: 0, costCny: 3, apiCostCny: 0 },
      'hidden:m': { cost: 1, apiCost: 0 }, 'api:m': { cost: 2, apiCost: 2 },
    } }
  await configure({ modelStatistics: { 'hidden:m': { today: false } } })
  await ledger(day)
  assert.deepEqual(await values(), ['¥6', '—', '—'], 'never prorate mixed model tokens by cost')
  assert.match(await daily.innerText(), /无法拆分/)
  await dayBasis.selectOption('api')
  assert.deepEqual(await values(), ['¥5', '—', '—'])
  assert.equal(await $('.cm-bill-manual-copy').count(), 0)
  await configure({ showTotalWithPlan: true })
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥11', '400 万', '¥2.75'])
  await open.press('Enter')
  assert.deepEqual(await source.locator('option').allInnerTexts(), ['今日 · alpha', '本月 · qwen', '本月 · tokenplus', '手动输入'])
  assert.equal(await inputs.first().inputValue(), '¥6.0000')
  await inputs.nth(1).fill('12')
  await ledger({ ...day, attempts: { unknown: 1 } })
  assert.equal(await result.innerText(), '¥500.0000', 'new activity must not change the reference mid-calculation')
  assert.equal(await converted.innerText(), '— Token', 'mixed buckets have no exact Plan token denominator')
  await close()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥11 + ?', '400 万', '—'])
  // Different models on one gateway can be assigned to different plans.
  await configure({ showTotalWithPlan: false, planBilling: { modelPlans: {
    'relay:a': 'qwen', 'relay:b': 'mimo', 'relay:c': 'qwen',
  }, models: { 'relay:c': 'plan' } } })
  const plans = { ...day, apiCost: 0, costCny: 96, apiCostCny: 0, byProviderModel: {
    'relay:a': { cost: 1, apiCost: 0, costCny: 64 },
    'relay:b': { cost: 1, apiCost: 0, costCny: 32 },
  } }
  await ledger(plans)
  assert.equal(await dayBasis.count(), 0)
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥96', '400 万', '¥24'])
  await open.click()
  assert.deepEqual((await source.locator('option').allInnerTexts()).slice(0, 2), ['今日 · relay / qwen', '今日 · relay / mimo'])
  await inputs.nth(1).fill('1600')
  assert.equal(await result.innerText(), '¥40.0000')
  await source.selectOption('1')
  assert.equal(await inputs.first().inputValue(), '¥32.0000')
  assert.equal(await inputs.nth(2).inputValue(), '', 'do not reuse another plan’s token input')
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
  await dayBasis.selectOption('total')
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
  await inputs.nth(2).fill('1000000')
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
  console.log('[ok] automatic API/Plan, mixed billing, tokens per credit, manual override, frozen FX, sidebar, validation, local copy, privacy, keyboard and mobile')
}
