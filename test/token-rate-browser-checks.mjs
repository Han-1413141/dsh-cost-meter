import assert from 'node:assert/strict'
import { join } from 'node:path'

// Chromium inserts a newline between a flex label and its right-aligned value.
const visibleTexts = async locator => (await locator.allInnerTexts()).map(s => s.replace(/\s+/g, ' ').trim())

// Run against the shipped client registrations. The fixture never reads a real
// ledger, and subscriptions have intentionally different values.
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
  const close = async (target = open) => {
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await target.evaluate(node => node === document.activeElement))
  }
  const configure = patch => page.evaluate(data => fixture.configure(data), patch)
  const ledger = row => page.evaluate(day => fixture.ledger(day), row)
  await $('.cm-bill-step').first().waitFor()
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥21.36', '1.28 亿', '¥0.1669'])
  await daily.screenshot({ path: join(output, 'today.png') })
  const noCredits = async reason => {
    assert.equal(await open.count(), 0, reason)
    assert.doesNotMatch(await daily.innerText(), /积分|Credits/)
  }
  await noCredits('API alone, despite prior monthly Plan usage')
  assert.equal(await daily.locator('button').count(), 0, 'no extra actions on a pure API day')
  await $('#sidebar').click()
  const quote = side.locator('[data-cm-unit-price]')
  const cost = side.locator('[data-cm-today=cost]')
  await cost.waitFor()
  assert.equal(await cost.innerText(), '¥21.36')
  assert.doesNotMatch(await $('#side-root').innerText(), /\/1M|Plan/)
  await side.screenshot({ path: join(output, 'sidebar.png') })
  for (const style of ['summary', 'simple', 'standard']) {
    await $('#side-style').selectOption(style)
    await $('#side-metric').selectOption('tokens')
    assert.doesNotMatch(await $('#side-root').innerText(), /¥|\/1M/)
    await $('#side-metric').selectOption('cost')
    assert.equal(await cost.innerText(), '¥21.36')
    if (style === 'simple') assert.match(await cost.getAttribute('title'), /综合单价 ¥0.1669\/1M/)
    await $('#side-metric').selectOption('both')
    for (const width of [220, 280]) {
      await $('#side-root').evaluate((el, width) => { el.style.width = width + 'px' }, width)
      await shape($('#side-root'))
      await shape(cost)
    }
  }
  await page.keyboard.press('Escape')
  await $('#plan-day').selectOption('qwen')
  await open.press('Enter')
  await source.selectOption({ label: '本月 · qwen' })
  assert.equal(await inputs.first().inputValue(), '¥64.0000')
  await inputs.nth(1).fill('1600')
  assert.equal(await result.innerText(), '¥40.0000')
  assert.equal(await $('.cm-credit-rate bdi').innerText(), '¥0.0400')
  assert.equal(await converted.innerText(), '≈ 5000 万 Token')
  assert.match(await $('.cm-credit-estimate').innerText(), /Plan 等值/)
  await dialog.screenshot({ path: join(output, 'credits.png') })
  await dialog.getByRole('button', { name: '金额 → 积分' }).press('Enter')
  await inputs.last().fill('10')
  assert.equal(await result.innerText(), '250.00 积分')
  assert.equal(await converted.innerText(), '≈ 1250 万 Token')
  await source.selectOption({ label: '手动输入' })
  assert.equal(await inputs.nth(1).inputValue(), '')
  await inputs.first().fill('1.25')
  await inputs.nth(1).fill('2.5')
  assert.equal(await result.innerText(), '20.00 积分')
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
  assert.match(await open.innerText(), /5h.*¥0\.04\/积分/s)
  assert.match(await open.getAttribute('title'), /5h.*已用 320\.00 积分/, 'preserve the provider reading without rounding')
  assert.doesNotMatch(await open.innerText(), /320/, 'a five-hour reading is not a daily count')
  const scopes = $('.cm-bill-scope button')
  // Simulate an independently refreshed report. Its top line must agree
  // with the charts even if the store still has a different daily snapshot.
  await page.evaluate(() => {
    const read = fixture.remote.getBillingStatistics
    window.planReport = true
    fixture.remote.getBillingStatistics = async query => {
      const reply = await read(query)
      if (window.planReport && query.includePreviousWeek) {
        const data = reply.value, row = { ...data.models[0], key: 'zai:glm-5.2', provider: 'zai', model: 'glm-5.2', apiCost: 0 }
        data.models = [row]
        data.totals = row
        data.days = [{ ...row, date: data.to }]
        data.sessions = [{ ...row, id: 'demo-0', title: 'Plan' }]
        data.sessionCount = 1
      }
      return reply
    }
  })
  await scopes.nth(1).click()
  await $('.cm-bill-ranking tbody tr').first().waitFor()
  assert.match(await daily.innerText(), /5h.*¥0\.04/s)
  await page.evaluate(() => { window.planReport = false })
  await $('.cm-bill-refresh:enabled').click()
  const autoBasis = async name => {
    await sessionBasis.locator('option:checked').filter({ hasText: new RegExp('自动.*' + name) }).waitFor({ state: 'attached' })
    await $('.cm-bill-ranking tbody tr').first().waitFor()
  }
  await autoBasis('API')
  assert.equal((await values())[0], '¥83.61', 'use the same API amount as the report')
  await noCredits('a previously loaded account must not trigger a conversion for a different report')
  await $('.cm-bill-model[title="openai:GPT-5.4"]').click()
  await autoBasis('Plan')
  assert.equal(await daily.count(), 0, 'do not put an all-day quote over a filtered model')
  assert.equal(await page.evaluate(() => fixture.requests.at(-1).basis), 'plan')
  await $('.cm-bill-clear').click()
  await autoBasis('API')
  await scopes.nth(2).click()
  assert.equal(await daily.count(), 0)
  await autoBasis('API')
  await $('.cm-bill-model[title="openai:GPT-5.4"]').click()
  await autoBasis('Plan')
  await $('.cm-bill-period button').filter({ hasText: '近 7 天' }).click()
  await autoBasis('Plan')
  await $('.cm-bill-clear').first().click()
  await autoBasis('API')
  await scopes.first().click()
  await $('.cm-bill-step').first().waitFor()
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
  assert.equal(await result.innerText(), '250.00 积分')
  assert.equal(await converted.innerText(), '≈ 312.5 万 Token')
  await $('#plan-day').evaluate(el => { el.value = 'api'; el.dispatchEvent(new Event('change')) })
  assert.equal(await result.innerText(), '250.00 积分', 'the quota is frozen while the dialog is open')
  await close(daily)
  await noCredits('switching back to API removes the calculator')
  await $('#plan-day').selectOption('qwen')
  assert.match(await open.innerText(), /估.*¥0\.0533\/积分/s)
  assert.match(await open.getAttribute('title'), /240\.00 Credits（估算）/)
  await $('#plan-day').focus()
  await daily.screenshot({ path: join(output, 'today-credits.png') })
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
  await $('#plan-day').selectOption('plain-plan')
  await noCredits('ordinary subscriptions have no credit action')
  assert.deepEqual(await values(), ['¥12.80', '400 万', '¥3.2'])
  assert.match(await daily.innerText(), /Plan 等值/)
  assert.equal(await dayBasis.count(), 0)
  await daily.screenshot({ path: join(output, 'today-plan.png') })
  await $('#sidebar').click()
  assert.equal((await cost.innerText()).replace(/\s+/g, ' '), 'Plan 等值 ¥12.80')
  assert.doesNotMatch(await $('#side-root').innerText(), /\/1M/)
  await side.screenshot({ path: join(output, 'sidebar-plan.png') })
  await checkSidebarPlan(page, output)
  await page.keyboard.press('Escape')
  await $('#plan-day').selectOption('plan')
  await open.click()
  await source.selectOption({ label: '今日 · zai' })
  await inputs.nth(1).fill('320')
  assert.equal(await result.innerText(), '¥40.0000')
  assert.equal(await converted.innerText(), '≈ 1250 万 Token')
  await dialog.screenshot({ path: join(output, 'credits-plan.png') })
  await close()
  await $('#plan-day').selectOption('more-api')
  await noCredits('the dominant API category does not expose minority Plan credits')
  assert.equal(await dayBasis.inputValue(), '')
  assert.deepEqual(await values(), ['¥21.36', '1.28 亿', '¥0.1669'])
  // The sidebar has independent display choices. The billing page still
  // permits drilling into one category, even when the sidebar shows both.
  await $('#sidebar').click()
  await $('#side-style').selectOption('summary')
  const root = $('#side-root')
  const amounts = root.locator('[data-cm-amount]')
  await root.evaluate(node => { node.style.width = '220px' })
  // The fixture mounts the real sidebar on the details element's async toggle.
  // allInnerTexts() alone can read the empty root before React commits.
  await root.locator('.cm-today-plan').waitFor()
  assert.deepEqual(await visibleTexts(amounts), ['¥21.36', 'Plan 等值 ¥12.80'])
  assert.equal(await quote.count(), 0, 'unit price is optional')
  const keys = ['api', 'plan', 'tokens', 'rate']
  for (let mask = 1; mask < 16; mask++) {
    const fields = keys.filter((_, i) => mask & (1 << i))
    await configure({ sidebarTodayFields: fields })
    const api = fields.includes('api'), plan = fields.includes('plan')
    const tokens = root.locator('[data-cm-today=tokens]')
    assert.deepEqual(await visibleTexts(amounts), [api && '¥21.36', plan && 'Plan 等值 ¥12.80'].filter(Boolean), fields.join(','))
    assert.equal(await tokens.count(), Number(fields.includes('tokens')))
    assert.equal(await quote.count(), Number(fields.includes('rate')))
    if (fields.includes('tokens')) assert.match(await tokens.innerText(), /132M/)
    if (fields.includes('rate')) assert.ok((await quote.innerText()).endsWith('¥0.2588/1M'))
    await shape(root)
  }
  // The production bundle includes the full locale registry. The raw client
  // fragments in sidebar-regressions only know the two built-in languages.
  await configure({ locale: 'zh-TW', sidebarTokenUnit: 'chinese' })
  assert.match(await root.locator('[data-cm-today=tokens]').innerText(), /1\.3 億/)
  await configure({ locale: 'zh', sidebarTokenUnit: 'compact', sidebarTodayFields: [] })
  await page.keyboard.press('Escape')
  await $('#plan-day').selectOption('api')
  await $('#sidebar').click()
  await amounts.first().waitFor()
  assert.deepEqual(await amounts.allInnerTexts(), ['¥21.36'])
  await configure({ sidebarTodayFields: ['plan'] })
  await amounts.first().waitFor({ state: 'detached' })
  assert.equal(await root.locator('[data-cm-display=today]').count(), 0, 'no empty Plan row on an API-only day')
  await configure({ sidebarTodayFields: [] })
  await amounts.first().waitFor()
  assert.deepEqual(await amounts.allInnerTexts(), ['¥21.36'])
  await page.keyboard.press('Escape')
  await $('#plan-day').selectOption('more-plan')
  assert.deepEqual(await values(), ['¥12.80', '400 万', '¥3.2'], 'more tokens wins even when API money is larger')
  await daily.screenshot({ path: join(output, 'mixed-plan.png') })
  assert.match(await open.getAttribute('title'), /240\.00 Credits/)
  await dayBasis.selectOption('api')
  await noCredits('manual API selection')
  assert.deepEqual(await values(), ['¥21.36', '200 万', '¥10.68'])
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥34.16', '600 万', '¥5.6933'])
  await $('#scenario').selectOption('planOnly')
  await sessionBasis.locator('option:checked').filter({ hasText: /自动.*Plan/ }).waitFor({ state: 'attached' })
  await $('.cm-bill-sum').filter({ hasText: '¥5.22' }).first().waitFor()
  assert.equal(await dayBasis.inputValue(), '', 'opening a different conversation starts in automatic mode')
  await dayBasis.selectOption('total')
  await sessionBasis.selectOption('api')
  await $('.cm-bill-empty').first().waitFor()
  assert.equal(await sessionBasis.inputValue(), 'api', 'respect a manual API selection on a Plan conversation')
  assert.equal(await dayBasis.inputValue(), 'total', 'changing the session basis must not override the local day choice')
  await sessionBasis.selectOption('auto')
  await $('.cm-bill-sum').filter({ hasText: '¥5.22' }).first().waitFor()
  await $('#scenario').selectOption('agents')
  await sessionBasis.locator('option:checked').filter({ hasText: /自动.*API/ }).waitFor({ state: 'attached' })
  await dayBasis.selectOption('')
  await $('#plan-day').selectOption('api')
  const qday = { date: '2026-12-30', cost: 1, apiCost: 0, calls: 1, input: 1e6 }
  const quotaSample = async (id, window, account = {}, extra = {}, provider = id) => page.evaluate(({ id, window, account, extra, qday, provider }) => {
    const now = Date.now()
    const win = { percent: 25, resetsAt: new Date(now + 3600000).toISOString(), ...window }
    fixture.ledger({ ...qday, byProviderModel: { [provider + ':m']: qday } }, { codingPlans: { [id]: { enabled: true, display: 'both', refreshMinutes: 15, status: 'ok',
      fetchedAt: now, windows: { weekly: win }, ...account } },
      planStats: { generatedAt: now, providers: { [id]: { windows: { weekly: {
        ...win, matchedCredits: win.creditUsed, localCost: 2, localTokens: 2000000, method: 'live', ...extra,
      } } } } } })
  }, { id, window, account, extra, qday, provider })
  await quotaSample('opendesign', { creditUsed: 500 })
  await open.click()
  assert.equal(await result.innerText(), '¥28.0000')
  assert.equal(await converted.innerText(), '≈ 400 万 Token')
  await close()
  for (const [win, acct] of [[{}, {}], [{ creditUsed: 0 }, {}], [{ creditUsed: 500 }, { status: 'error' }],
    [{ creditUsed: 500 }, { fetchedAt: 1 }], [{ creditUsed: 500, resetsAt: '2001-01-01' }, {}]]) {
    await quotaSample('zai', win, acct)
    await noCredits('zero, percentage-only, stale and failed readings')
  }
  for (const provider of ['deepseek-official', 'tokenplus', 'claude', 'mimo']) {
    await quotaSample('zai', { creditUsed: 100 }, {}, {}, provider)
    await noCredits('unrelated quota cannot make ' + provider + ' credit based')
  }
  for (const provider of ['qwen-token-plan', 'qwen-token-plan-cn-cm-quick', 'llm-qwen-token-plan-cm-aa11223344556677-cm-quick']) {
    await quotaSample('qwen', { creditUsed: 500 }, {}, {}, provider)
    await noCredits('team channels cannot use a personal reading, including aliases')
  }
  await quotaSample('zai', { creditUsed: 100 }, { accountQuotas: [{ status: 'off' }] })
  await noCredits('cannot attribute the quota to one account')
  for (const [id, account, extra] of [['opendesign', {}, { resetsAt: '' }], ['zai', {}, { matchedCredits: null }], ['qwen', {}, {}]]) {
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
  await noCredits('a hidden secondary account prevents automatic pairing')
  await configure({ queryAccounts: {} })
  const gateway = { id: 'pool', enabled: true, type: 'magpie', label: 'Test pool', display: 'both', refreshMinutes: 15 }
  await configure({ gatewayQuotas: { sources: [gateway] } })
  const gatewayData = await page.evaluate(({ gateway }) => ({ gatewayQuotas: [{
    ...gateway, status: 'ok', fetchedAt: Date.now(), accounts: [
      { id: 'a', provider: 'workbuddy', status: 'ok', credits: { unit: 'credits', used: 300, remaining: 240 } },
      { id: 'b', provider: 'other', status: 'ok', credits: { unit: 'USD', used: 300 } },
      { id: 'c', provider: 'codex', status: 'ok', credits: { unit: 'credits', remaining: 300 } },
      { id: 'merged:foo', provider: 'merged-foo', status: 'ok', credits: { unit: 'credits', used: 300 } },
      { id: 'd', provider: 'expired-pool', status: 'ok', credits: { unit: 'credits', used: 250, fetchedAt: '2001-06-03' } },
      { id: 'e', provider: 'expired-window', status: 'ok', credits: { unit: 'credits', used: 100 },
        windows: [{ id: 'expired', scope: 'credits', creditUsed: 100, resetsAt: '2001-06-03' }] },
    ],
  }] }), { gateway })
  await page.evaluate(({ qday, gatewayData }) => fixture.ledger(qday, gatewayData), { qday, gatewayData })
  await noCredits('gateway balance is not evidence of local credit usage')
  const qwenDay = { ...qday, byProviderModel: { 'qwen-token-plan-individual-cn:qwen3.7-plus': qday } }
  await page.evaluate(({ qwenDay, gatewayData }) => fixture.ledger(qwenDay, gatewayData), { qwenDay, gatewayData })
  await open.click()
  await source.selectOption(await source.locator('option').filter({ hasText: 'workbuddy' }).getAttribute('value'))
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
  await noCredits('an unknown rate disables the whole group')
  for (const provider of ['qwen', 'qwen-token-plan-cn', 'qwen-token-plan', 'api']) {
    await ledger({ ...qday, byProviderModel: { [provider + ':qwen3.7-plus']: qday } })
    await noCredits('a model alone cannot prove a personal credit plan')
  }
  await configure({ codingPlans: { qwen: { enabled: true, localAccounts: [{ provider: 'relay', enabled: true, planCredits: 8000 }] } },
    planBilling: { providers: { relay: 'api' } } })
  await ledger({ ...qday, byProviderModel: { 'relay:qwen3.7-plus': qday } })
  await noCredits('a local account may not bypass an API override')
  await configure({ codingPlans: {}, planBilling: {} })
  await ledger({ ...qday, byProviderModel: { 'scnet-token-plan:DeepSeek-V4-Flash': qday } })
  await open.click()
  assert.match(await automatic.innerText(), /估算/)
  assert.equal(await result.innerText(), '¥5.8333')
  await close()
  const unpricedPlan = { date: '2026-12-30', input: 4000000, cost: 0, apiCost: 0, calls: 2,
    byProviderModel: { 'relay:free': { input: 4000000, cost: 0, apiCost: 0 } } }
  await configure({ planBilling: { models: { 'relay:free': 'plan' } } })
  const failedPlan = { calls: 0, cost: 0, apiCost: 0, input: 0, attempts: { unknown: 1 } }
  await ledger({ ...failedPlan, date: unpricedPlan.date, byProviderModel: { 'relay:free': failedPlan } })
  assert.doesNotMatch(await daily.innerText(), /Plan/, 'a failed attempt without usage is not Plan usage')
  assert.equal((await values())[0], '—', 'a failure without a receipt is not a zero-cost API call')
  await $('#sidebar').click()
  await amounts.first().waitFor()
  assert.doesNotMatch(await root.innerText(), /Plan|[?？]/)
  await page.keyboard.press('Escape')
  await ledger(unpricedPlan)
  assert.match(await daily.innerText(), /Plan 等值/)
  assert.deepEqual(await values(), ['—', '400 万', '—'])
  await ledger({ ...unpricedPlan, input: 5000000, cost: 1, apiCost: 1, calls: 3, byProviderModel: {
    ...unpricedPlan.byProviderModel, 'other:m': { input: 1000000, cost: 1, apiCost: 1 },
  } })
  assert.deepEqual(await values(), ['—', '400 万', '—'], 'a missing plan price does not move its tokens to API')
  await dayBasis.selectOption('api')
  assert.deepEqual(await values(), ['¥7.00', '100 万', '¥7'], 'a complete API price survives missing Plan prices')
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥7.00', '500 万', '≈¥1.4'], 'combined rate includes recorded tokens without a price')
  await dayBasis.selectOption('')
  const day = { date: '2026-12-30', input: 1500000, cacheRead: 2000000, cacheWrite: 250000, output: 250000, reasoning: 250000,
    cost: 2, apiCost: 1, costCny: 11, apiCostCny: 5, calls: 3, byProviderModel: {
      'alpha:m1': { cost: 1.5, apiCost: 1, costCny: 8, apiCostCny: 5 },
      'alpha:m2': { cost: .5, apiCost: 0, costCny: 3, apiCostCny: 0 },
      'hidden:m': { cost: 1, apiCost: 0 }, 'api:m': { cost: 2, apiCost: 2 },
    } }
  await configure({ modelStatistics: { 'hidden:m': { today: false } } })
  await ledger(day)
  assert.deepEqual(await values(), ['¥6.00', '—', '—'], 'never prorate mixed model tokens by cost')
  assert.match(await daily.innerText(), /无法拆分/)
  await dayBasis.selectOption('api')
  assert.deepEqual(await values(), ['¥5.00', '—', '—'])
  await noCredits('mixed model buckets cannot supply Plan-only credits')
  await configure({ showTotalWithPlan: true })
  await dayBasis.selectOption('total')
  assert.deepEqual(await values(), ['¥11.00', '400 万', '¥2.75'])
  await noCredits('today contains only non-credit or mixed-model references')
  await ledger({ ...day, attempts: { unknown: 1 } })
  assert.deepEqual(await values(), ['¥11.00', '400 万', '≈¥2.75'])
  await $('#sidebar').click()
  for (const style of ['summary', 'simple', 'standard']) {
    await $('#side-style').selectOption(style)
    for (const metric of ['cost', 'both', 'tokens']) {
      await $('#side-metric').selectOption(metric)
      const today = side.locator('.cm-today-values').first()
      await today.waitFor()
      assert.doesNotMatch(await today.innerText(), /[?？+]/)
      assert.equal(await today.locator('[data-cm-unit-price]').count(), 0)
    }
  }
  await $('#side-metric').selectOption('both')
  await page.keyboard.press('Escape')
  await noCredits('an unattributed gap cannot supply a conversion')
  // Different models on one gateway can be assigned to different plans.
  await configure({ showTotalWithPlan: false, planBilling: { modelPlans: {
    'relay:a': 'qwen', 'relay:b': 'mimo', 'relay:c': 'qwen',
  }, models: { 'relay:c': 'plan' } } })
  const plans = { ...day, apiCost: 0, costCny: 96, apiCostCny: 0, byProviderModel: {
    'relay:a': { cost: 1, apiCost: 0, costCny: 64, input: 1000000 },
    'relay:b': { cost: 1, apiCost: 0, costCny: 32 },
  } }
  await configure({ codingPlans: { qwen: { rates: { a: { input: 1600, cachedInput: 400, output: 4000 } } } } })
  await ledger(plans)
  assert.equal(await dayBasis.count(), 0)
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥96.00', '400 万', '¥24'])
  await open.click()
  assert.deepEqual((await source.locator('option').allInnerTexts()).slice(0, 2), ['今日 · relay / qwen', '今日 · relay / mimo'])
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
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥96.00', '400 万', '≈¥24'])
  await noCredits('another Plan cannot substitute for unpriced local credit usage')
  await ledger(plans)
  await configure({ modelStatistics: { 'relay:a': { today: false } } })
  await noCredits('hidden models cannot trigger a credit reference')
  await configure({ modelStatistics: { 'hidden:m': { today: false } } })
  await page.evaluate(() => {
    window.getState = fixture.remote.getState
    fixture.remote.getState = async () => { throw Error('') }
  })
  await $('.cm-bill-refresh').click()
  await daily.getByRole('alert').waitFor()
  assert.equal(await daily.locator('time').innerText(), plans.date)
  await noCredits('stale daily data')
  await page.evaluate(() => { fixture.remote.getState = window.getState })
  await $('.cm-bill-refresh').click()
  await open.waitFor()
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
  await $('.cm-bill-sum').filter({ hasText: '¥1.04' }).first().waitFor()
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
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['¥11.00', '0', '—'])
  await configure({ hideTodayCost: true })
  assert.equal(await daily.count(), 0)
  assert.equal(await open.count(), 0, 'the hidden day has no fallback button')
  await configure({ hideTodayCost: false, currency: 'USD', symbol: '$', exchangeRate: 1 })
  await ledger(day)
  assert.deepEqual(await daily.locator('bdi').allInnerTexts(), ['$2.00', '400 万', '$0.5'])
  // #831: keep the configured sidebar row when priced API usage includes unknown attempts.
  await configure({ sidebarTodayFields: ['api', 'tokens', 'rate'] })
  await ledger({ date: day.date, input: 1e6, cost: .33, apiCost: .33, attempts: { unknown: 2 }, byProviderModel: {
    'newapi:qwen': { input: 600000, cost: .2, apiCost: .2, attempts: { unknown: 2 } },
    'newapi:deepseek': { input: 400000, cost: .13, apiCost: .13 },
  } })
  assert.deepEqual(await values(), ['$0.33', '100 万', '≈$0.33'])
  await $('#sidebar').click()
  await quote.waitFor()
  assert.equal(await quote.innerText(), '≈$0.33/1M')
  assert.match(await quote.getAttribute('title'), /已知费用/)
  for (const width of [220, 280, 320]) {
    await root.evaluate((el, width) => { el.style.width = width + 'px' }, width)
    await shape(root)
    await shape(quote)
  }
  await root.screenshot({ path: join(output, 'sidebar-partial-rate.png') })
  await configure({ sidebarTodayFields: [] })
  await quote.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await ledger(qwenDay)
  await page.setViewportSize({ width: 360, height: 780 })
  await $('#theme').click()
  await shape(daily)
  await daily.screenshot({ path: join(output, 'today-credits-dark.png') })
  await open.press('Enter')
  await source.selectOption({ label: '手动输入' })
  await inputs.first().fill('20')
  await inputs.nth(1).fill('20')
  await inputs.nth(2).fill('1000000')
  await shape(dialog)
  await shape($('.cm-bill-credits'))
  await page.screenshot({ path: join(output, 'credits-mobile.png') })
  await close()
  await $('#locale').click()
  await open.press('Enter')
  await source.selectOption({ label: 'Enter manually' })
  await dialog.getByText('Credits used', { exact: true }).waitFor()
  await shape(dialog)
  await close()
  await shape(daily)
  console.log('[ok] automatic API/Plan, mixed billing, tokens per credit, manual override, frozen FX, sidebar, validation, conditional daily rates, privacy, keyboard and mobile')
}

async function checkSidebarPlan(page, output) {
  const host = page.locator('#side-root')
  const snapshot = await page.evaluate(async () => (await fixture.remote.getState()).value)
  const balance = { status: 'ok', currency: 'CNY', totalBalance: 23.65, grantedBalance: 0, toppedUpBalance: 23.65 }
  const plan = { cost: 12.9746 / 7, apiCost: 0, input: 36_900_000, calls: 10 }
  const fee = n => ({ cost: n / 7, apiCost: n / 7, input: 0 })
  const usage = { ...plan, date: snapshot.today.date, byProviderModel: { 'go:glm': plan } }
  await page.evaluate(({ usage, balance }) => {
    fixture.configure({ sidebarTodayBalanceInline: true, sidebarTodayMetric: 'cost', hideOfficialBalance: false,
      balance: { display: 'sidebar', showProgressBar: false }, sidebarOrder: ['today', 'balance'] })
    fixture.ledger(usage, { balance })
  }, { usage, balance })
  await host.locator('.cm-inline-today').waitFor()
  const cost = host.locator('[data-cm-today=cost]')
  await host.evaluate(el => { el.style.width = '220px' })
  assert.equal(await cost.innerText(), 'Plan 等值 ¥12.97')
  assert.ok(await cost.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Plan is not ellipsized alongside the balance')
  // Keep both the balance label and the least significant digit visible, even
  // when the inline Plan label takes more space than the ordinary API amount.
  for (const showProgressBar of [false, true]) {
    await page.evaluate(({ usage, balance, showProgressBar }) => {
      fixture.configure({ balance: { display: 'sidebar', decimals: 10, showProgressBar, budgetCap: 100 } })
      fixture.ledger(usage, { balance: { ...balance, totalBalance: 66.1234567891, toppedUpBalance: 66.1234567891 } })
    }, { usage, balance, showProgressBar })
    const precise = host.locator('.cm-inline-balance')
    await precise.locator('.cm-bal-amt').filter({ hasText: '¥66.1234567891' }).waitFor()
    assert.ok(await precise.evaluate(node => {
      const box = node.getBoundingClientRect()
      return ['.cm-balance-name', '.cm-bal-amt'].every(selector => {
        const item = node.querySelector(selector), rect = item.getBoundingClientRect()
        return rect.width > 0 && rect.left >= box.left - 1 && rect.right <= box.right + 1
          && rect.bottom <= box.bottom + 1 && item.scrollWidth <= item.clientWidth + 1
      })
    }), 'the inline balance and label fit with ten decimals, progress bar ' + showProgressBar)
  }
  await page.evaluate(({ usage, balance }) => {
    fixture.configure({ balance: { display: 'sidebar', showProgressBar: false, decimals: 2 } })
    fixture.ledger(usage, { balance })
  }, { usage, balance })
  const mixed = { ...usage, apiCost: .28 / 7, cost: plan.cost + .28 / 7, byProviderModel: {
    ...usage.byProviderModel, 'deepseek-official:deepseek-search-api': fee(.22), 'deepseek-official:deepseek-fetch-api': fee(.06),
  } }
  await page.evaluate(day => fixture.ledger(day), mixed)
  const extra = host.locator('.cm-today-plan')
  await extra.waitFor()
  assert.deepEqual(await visibleTexts(host.locator('.cm-today-values > span')), ['¥0.28', 'Plan 等值 ¥12.97'])
  for (const width of [220, 280]) {
    await host.evaluate((el, size) => { el.style.width = size + 'px' }, width)
    assert.ok(await host.evaluate(el => {
      const row = el.querySelector('.cm-inline-today'), balance = el.querySelector('.cm-inline-balance')
      const a = row.getBoundingClientRect(), b = balance.getBoundingClientRect(), bounds = el.getBoundingClientRect()
      return a.right <= b.left && Math.abs(a.top - b.top) <= 1 && balance.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        && [...row.querySelectorAll('[data-cm-today],.cm-today-plan')].every(item => {
          const rect = item.getBoundingClientRect()
          return rect.width > 0 && rect.right <= bounds.right + 1 && rect.bottom <= a.bottom + 1 && item.scrollWidth <= item.clientWidth + 1
        })
    }), 'the amount and Plan fit and leave the balance clickable at ' + width)
  }
  await host.screenshot({ path: join(output, 'sidebar-plan-inline.png') })
  await page.evaluate(() => fixture.configure({ sidebarTodayMetric: 'both', sidebarTodayBalanceInline: false }))
  await host.locator('.cm-inline-ready,.cm-inline-today,.cm-inline-balance').first().waitFor({ state: 'detached' })
  await host.evaluate(node => { node.style.width = '320px' })
  await page.evaluate(() => fixture.configure({ sidebarStyle: 'standard', sidebarSimple: false }))
  const values = host.locator('.cm-today-values')
  assert.deepEqual(await visibleTexts(values.locator(':scope > span')), ['¥0.28', '36.9M tokens', 'Plan 等值 ¥12.97'])
  for (const style of ['standard', 'compact', 'simple', 'summary']) {
    await page.evaluate(style => fixture.configure({ sidebarStyle: style === 'simple' ? 'standard' : style, sidebarSimple: style === 'simple' }), style)
    for (const width of [220, 268, 320]) {
      await host.evaluate((node, w) => { node.style.width = w + 'px' }, width)
      const boxes = await host.locator('[data-cm-display=today]').evaluate(row => {
        const rect = selector => row.querySelector(selector).getBoundingClientRect().toJSON()
        return { title: rect(':scope > span:first-child'), cost: rect('[data-cm-amount=api]'), tokens: rect('[data-cm-today=tokens]'),
          plan: rect('.cm-today-plan'), amount: rect('.cm-today-plan > span'), row: row.getBoundingClientRect().toJSON() }
      })
      const { title, cost, tokens, plan, amount, row } = boxes
      const context = style + ' ' + width + ' ' + JSON.stringify(boxes)
      assert.ok(title.right < tokens.left && tokens.right < cost.left && Math.abs(title.top - cost.top) <= 1
        && Math.abs(tokens.top - cost.top) <= 2, 'the first line keeps Today, total tokens and API spending ' + context)
      assert.ok(Math.abs(title.left - plan.left) <= 1 && Math.abs(cost.right - amount.right) <= 1
        && plan.top >= cost.bottom && Math.abs(plan.top - amount.top) <= 1 && amount.bottom <= row.bottom + 1,
        'Plan occupies a separate line and both edges align ' + context)
      await page.evaluate(() => fixture.configure({ sidebarTodayFields: ['api', 'tokens'] }))
      await extra.waitFor({ state: 'detached' })
      const collapsed = await host.locator('[data-cm-display=today]').evaluate(node => ({
        tokens: node.querySelector('[data-cm-today=tokens]').getBoundingClientRect().left,
        cost: node.querySelector('[data-cm-amount=api]').getBoundingClientRect().right,
        height: node.getBoundingClientRect().height,
      }))
      assert.ok(Math.abs(tokens.left - collapsed.tokens) <= 1 && Math.abs(cost.right - collapsed.cost) <= 1
        && collapsed.height < row.height, 'hiding Plan only removes the second row ' + context)
      assert.deepEqual(await visibleTexts(values.locator(':scope > span')), ['¥0.28', '36.9M tokens'])
      await page.evaluate(() => fixture.configure({ sidebarTodayFields: [] }))
      await extra.waitFor()
    }
  }
  await host.screenshot({ path: join(output, 'sidebar-plan-mixed.png') })
  // Optional rate and long API amounts also keep their own layout when the
  // estimate disappears. A single line is vertically centered in its minimum
  // height, so compare text positions to the Today label's baseline.
  const layout = () => host.locator('[data-cm-display=today]').evaluate(row => {
    const origin = row.getBoundingClientRect()
    const top = row.firstElementChild.getBoundingClientRect().top
    const position = selector => {
      const box = row.querySelector(selector)?.getBoundingClientRect()
      return box && [box.left - origin.left, box.top - top, box.right - origin.left]
    }
    return { api: position('[data-cm-amount=api]'), tokens: position('[data-cm-today=tokens]'),
      rate: position('[data-cm-unit-price]'), height: origin.height }
  })
  await host.evaluate(node => { node.style.width = '220px' })
  for (const charge of [.28, 1234567.89]) {
    await page.evaluate(({ day, balance }) => fixture.ledger(day, { balance }),
      { day: { ...mixed, cost: plan.cost + charge / 7, apiCost: charge / 7 }, balance })
    for (const rate of [false, true]) {
      const fields = ['api', 'tokens', ...(rate ? ['rate'] : [])]
      await page.evaluate(fields => fixture.configure({ sidebarTodayFields: [...fields, 'plan'] }), fields)
      await extra.waitFor()
      const before = await layout()
      await page.evaluate(fields => fixture.configure({ sidebarTodayFields: fields }), fields)
      await extra.waitFor({ state: 'detached' })
      const after = await layout()
      assert.deepEqual(after.api, before.api)
      assert.deepEqual(after.tokens, before.tokens)
      assert.ok(after.height < before.height)
      if (rate) assert.ok(after.rate[1] < before.rate[1], 'the unit rate fills the space instead of leaving a blank line')
    }
  }
  await page.evaluate(({ mixed, balance }) => {
    fixture.ledger(mixed, { balance })
    fixture.configure({ sidebarTodayFields: [] })
  }, { mixed, balance })
  await page.evaluate(() => fixture.configure({ sidebarTodayMetric: 'tokens' }))
  assert.equal(await extra.count(), 0)
  assert.equal(await values.innerText(), '36.9M tokens')
  await page.evaluate(() => fixture.configure({ sidebarStyle: 'icons', sidebarTodayMetric: 'both' }))
  const icon = host.locator('.cm-icons-today')
  await icon.waitFor()
  for (const width of [220, 280, 320]) {
    await host.evaluate((node, w) => { node.style.width = w + 'px' }, width)
    assert.deepEqual(await icon.locator('[data-cm-amount]:visible').allInnerTexts(), ['¥0.28', 'Plan 等值 ¥12.97'])
    assert.ok(await icon.evaluate(node => {
      const bar = node.closest('.cm-icons-list').getBoundingClientRect()
      return [...node.querySelectorAll('[data-cm-amount]')].every(amount => {
        const rect = amount.getBoundingClientRect()
        return rect.right <= bar.right + 1 && rect.left >= bar.left - 1 && amount.scrollWidth <= amount.clientWidth + 1
      })
    }), 'both amounts fit with one balance icon at ' + width)
  }
  await host.evaluate(node => { node.style.width = '220px' })
  await page.evaluate(day => {
    fixture.configure({ sidebarStyle: 'summary' })
    fixture.ledger(day)
  }, { ...usage, cost: 123456789.9665 / 7 })
  await host.getByText('Plan 等值 ¥123456789.97', { exact: true }).waitFor()
  assert.ok(await host.locator('[data-cm-display=today]').evaluate(node => {
    const title = node.firstElementChild.getBoundingClientRect()
    const cost = node.querySelector('[data-cm-amount=plan] > span').getBoundingClientRect()
    const usage = node.querySelector('[data-cm-today=tokens]').getBoundingClientRect()
    return Math.abs(title.top - usage.top) <= 2 && cost.top >= usage.bottom && Math.abs(cost.right - usage.right) <= 1
      && cost.right <= node.getBoundingClientRect().right + 1
  }), 'a long Plan amount stays aligned below the total on a Plan-only day')
  await page.evaluate(saved => {
    fixture.configure({ ...saved.config, sidebarOrder: saved.config.sidebarOrder, sidebarTodayBalanceInline: saved.config.sidebarTodayBalanceInline,
      balance: saved.config.balance })
    fixture.ledger(saved.today, { balance: saved.balance })
  }, snapshot)
}
