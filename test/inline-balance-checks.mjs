import assert from 'node:assert/strict'
import { join } from 'node:path'

// #804: the label can drift between lines even when the whole card still fits.
async function checkUnpairedToday(page, host, output, day) {
  const examples = page.getByRole('checkbox', { name: '使用示例数据', exact: true })
  const original = await examples.isChecked()
  await examples.uncheck()
  await page.evaluate(async day => {
    await window.configure({ hideOfficialBalance: true, sidebarTodayMetric: 'both', sidebarTodayBalanceInline: true,
      sidebarTodayFields: ['api', 'plan', 'tokens', 'rate'],
      sidebarStyle: 'summary', sidebarSimple: false, decimals: 4, exchangeRate: 1 })
    const usage = { ...day, calls: 80, input: 54377500, cost: 8.9665, apiCost: 0, costCny: 8.9665, apiCostCny: 0 }
    window.setFixtureState({ today: { ...usage, byProviderModel: { 'qwen:pro': usage } } })
  }, day)
  const selector = '.cm-footer-stack:not(.cm-inline-ready) > [data-cm-display=today]'
  const live = host.locator(selector)
  const preview = page.locator('.cm-sidebar-live').locator(selector)
  const measure = async (row, where) => {
    const geometry = await row.evaluate(node => {
      const card = node.getBoundingClientRect()
      const rect = selector => {
        const r = node.querySelector(selector).getBoundingClientRect()
        return { left: r.left - card.left, right: r.right - card.left, y: (r.top + r.bottom) / 2 - card.top, bottom: r.bottom - card.top }
      }
      return { width: card.width, height: card.height, label: rect(':scope > span:first-child'), tokens: rect('[data-cm-today=tokens]'),
        cost: rect('[data-cm-today=cost]'), unit: rect('[data-cm-unit-price]') }
    })
    const { label, tokens, cost, unit, height, width } = geometry
    const context = where + ' ' + JSON.stringify(geometry)
    assert.ok(Math.abs(label.y - cost.y) <= 1 && label.right < cost.left, 'today and total share the first line ' + context)
    assert.ok(tokens.y > label.bottom && Math.abs(tokens.y - unit.y) <= 1 && tokens.right < unit.left, 'usage and unit rate share the second line ' + context)
    assert.ok(Math.abs(label.left - tokens.left) <= 1 && Math.abs(cost.right - unit.right) <= 1, 'both edges align ' + context)
    for (const box of [label, tokens, cost, unit]) {
      assert.ok(box.left >= -1 && box.right <= width + 1 && box.bottom <= height + 1 && box.right > box.left, where + ' values fit')
    }
    return geometry
  }
  await live.getByText('Plan 等值 ¥8.97', { exact: true }).waitFor()
  await preview.getByText('Plan 等值 ¥8.97', { exact: true }).waitFor()
  const sample = await measure(preview, 'current-data preview')
  const width = await preview.evaluate(row => row.parentElement.getBoundingClientRect().width)
  await host.evaluate((node, width) => { node.style.width = width + 'px' }, width)
  const liveSample = await measure(live, 'current sidebar')
  assert.ok(Math.abs(liveSample.width - sample.width) <= 1, 'preview and sidebar use the same available width')
  for (const key of ['label', 'tokens', 'cost', 'unit']) assert.ok(Math.abs(liveSample[key].y - sample[key].y) <= 1, key + ' matches the preview')
  for (const mode of ['summary', 'standard', 'compact', 'simple']) {
    await page.evaluate(mode => window.configure({ sidebarStyle: mode === 'simple' ? 'standard' : mode, sidebarSimple: mode === 'simple' }), mode)
    for (const width of [220, 280, 320]) {
      await host.evaluate((node, width) => { node.style.width = width + 'px' }, width)
      await measure(live, mode + ' at ' + width)
      if (mode === 'summary' && width === 220) await live.screenshot({ path: join(output, 'today-wrapped-804.png') })
    }
  }
  await examples.setChecked(original)
  await page.evaluate(day => window.setFixtureState({ today: day }), day)
}

export async function checkInlineBalance(page, output, day) {
  const initial = await page.evaluate(() => window.current())
  const host = page.locator('#actual-sidebar')
  const row = key => host.locator('[data-cm-display="' + key + '"]').first()
  const inline = page.getByRole('switch', { name: '今日消费与余额同行', exact: true })
  await page.evaluate(() => {
    window.setFixtureState({ balance: { status: 'ok', totalBalance: 120, grantedBalance: 20, toppedUpBalance: 100, currency: 'CNY', fetchedAt: Date.now() } })
    document.getElementById('actual-sidebar').style.cssText = 'position:relative;width:311px;font-size:14px;line-height:1.6'
  })
  const oldHeight = await host.evaluate(n => n.getBoundingClientRect().height)
  await inline.check()
  await page.waitForFunction(() => window.current().sidebarTodayBalanceInline === true && document.querySelector('#actual-sidebar .cm-inline-ready'))
  assert.equal(await page.evaluate(() => window.current().sidebarTodayMetric), 'cost')
  assert.equal(await page.evaluate(() => window.current().sidebarStyle), initial.sidebarStyle, 'switch does not select a new layout')
  const sameRow = async () => {
    // React replaces cards on layout changes. The sidebar observer reapplies the
    // inline classes on the next animation frame. Measure both cards in one frame.
    await page.waitForFunction(() => {
      const root = document.querySelector('#actual-sidebar .cm-inline-ready')
      return root?.querySelector(':scope > [data-cm-display="today"].cm-inline-today')
        && root.querySelector(':scope > .cm-inline-balance')
    })
    const [a, b] = await host.evaluate(node => {
      const root = node.querySelector('.cm-inline-ready')
      return ['.cm-inline-today', '.cm-inline-balance'].map(selector => {
        const { x, y, width } = root.querySelector(':scope > ' + selector).getBoundingClientRect()
        return { x, y, width }
      })
    })
    assert.ok(Math.abs(a.y - b.y) <= 1 && a.x + a.width <= b.x,
      'today and balance occupy one row without overlap: ' + JSON.stringify({ a, b }))
  }
  await sameRow()
  await row('balance').click()
  await page.waitForFunction(() => window.balanceRefreshes === 1 && !document.querySelector('#actual-sidebar .busy') && document.querySelector('#actual-sidebar .cm-inline-balance'))
  await sameRow()
  assert.ok(await host.evaluate(n => n.getBoundingClientRect().height) < oldHeight, 'inline setting reduces sidebar height')
  assert.match(await row('today').getAttribute('data-test-tooltip'), /调用|请求/)
  assert.match(await row('balance').getAttribute('data-test-tooltip'), /赠送.*充值/)
  assert.match(await row('balance').getAttribute('data-test-tooltip'), /DeepSeek/, 'the official balance identifies its source in inline layouts too')
  for (const mode of ['standard', 'compact', 'summary', 'simple']) for (const metric of ['cost', 'tokens', 'both']) {
    await page.evaluate(({ mode, metric }) => window.configure({ sidebarStyle: mode === 'simple' ? 'standard' : mode, sidebarSimple: mode === 'simple', sidebarTodayMetric: metric, balance: { ...window.current().balance, showProgressBar: true, budgetCap: 200 } }), { mode, metric })
    await sameRow()
    assert.ok(await row('balance').locator('.cm-balance-bar').count() || await row('balance').locator('.cm-bbox-bar').count(), 'balance progress remains')
    for (const width of [311, 280, 220]) {
      await host.evaluate((n, width) => { n.style.width = width + 'px' }, width)
      await sameRow()
      assert.ok(await host.evaluate(n => n.scrollWidth <= n.clientWidth + 1), mode + ' stays within narrow sidebar')
      const geometry = await host.evaluate(node => {
        const today = node.querySelector('.cm-inline-today')
        const value = today.querySelector('[data-cm-today=cost]') ?? today.querySelector('[data-cm-today=tokens]')
        const balance = node.querySelector('.cm-inline-balance .cm-bbox-head .cm-bbox-pct')
        const cost = value.getBoundingClientRect(), other = balance.getBoundingClientRect()
        const tokens = today.querySelector('[data-cm-today=tokens]')?.getBoundingClientRect()
        return { top: cost.top, balanceTop: other.top, bottom: cost.bottom, tokenTop: tokens?.top, tokenBottom: tokens?.bottom, rowBottom: today.getBoundingClientRect().bottom }
      })
      assert.ok(Math.abs(geometry.top - geometry.balanceTop) <= 1, `${mode}/${metric}/${width} today amount aligns with balance: ` + JSON.stringify(geometry))
      if (metric === 'both') assert.ok(geometry.tokenTop >= geometry.bottom, 'tokens follow the amount without shifting its first line')
      if (metric === 'both') assert.ok(geometry.tokenBottom <= geometry.rowBottom, 'the two-line amount is not clipped by the former fixed row height')
    }
  }
  await host.evaluate(n => { n.style.width = '311px' })
  await page.evaluate(() => window.configure({ sidebarStyle: 'summary', sidebarSimple: false }))
  await host.screenshot({ path: join(output, 'today-balance-inline.png') })
  await checkUnpairedToday(page, host, output, day)
  await page.evaluate(() => window.configure({ sidebarStyle: 'summary', sidebarSimple: false, hideOfficialBalance: false }))
  await sameRow()
  await page.evaluate(() => window.configure({ hideTodayCost: true }))
  await page.waitForFunction(() => !document.querySelector('#actual-sidebar .cm-inline-ready'))
  await page.evaluate(() => window.configure({ hideTodayCost: false, hideOfficialBalance: true, customBalances: [{ enabled: true, label: '自定义服务余额', unit: 'CNY', display: 'sidebar', refreshMinutes: 15, request: { url: 'https://example.com/balance', method: 'GET' }, extract: { remaining: 'balance' } }] }))
  await page.evaluate(() => window.setFixtureState({ customBalances: [{ status: 'ok', remaining: 88, fetchedAt: Date.now() }] }))
  await page.waitForFunction(() => document.querySelector('#actual-sidebar [data-cm-display=customBalance].cm-inline-balance'))
  await sameRow()
  await page.evaluate(() => window.remount())
  await page.getByRole('tab', { name: '显示', exact: true }).click()
  assert.equal(await inline.isChecked(), true, 'saved flag survives remount and schema round trip')
  await inline.uncheck()
  await page.waitForFunction(() => !document.querySelector('#actual-sidebar :is(.cm-inline-ready,.cm-inline-today,.cm-inline-balance)'))
  assert.equal(await host.locator('.cm-footer-stack').first().evaluate(node => node.style.getPropertyValue('--cm-inline-row')), '')
  await page.evaluate(async initial => {
    await window.configure(initial)
    window.setFixtureState({ balance: { status: 'error', message: 'Synthetic balance error' }, customBalances: [] })
    document.getElementById('actual-sidebar').style.cssText = 'position:fixed;left:-2000px;width:352px;font-size:14px;line-height:1.6'
  }, initial)
  console.log('[ok] inline switch: existing layouts, compact height, tooltip data, progress, custom balance, visibility, narrow widths and saved config')
}
