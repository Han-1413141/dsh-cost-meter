import assert from 'node:assert/strict'
import { normalizeTokenPlusCookie, queryTokenPlus } from '../lib/tokenplus.js'

const original = globalThis.fetch
const cookie = 'tokflow_session=fixture=='
const id = '00000000-1111-2222-3333-444444444444'
assert.equal(normalizeTokenPlusCookie('Cookie: "other=; \n' + cookie + '"'), cookie)
for (const bad of ['', 'other=x', 'tokflow_session=""', cookie + '; bad', cookie + '\nother=1', cookie + '; ' + cookie]) {
  assert.equal(normalizeTokenPlusCookie(bad), null)
}
const read = () => queryTokenPlus('other=unused; ' + cookie, 'en')
const response = data => Response.json({ status: 'ok', data })
try {
  const fund = { account_id: id, balance_amount: '10.000000000000', cash_balance_amount: '10', currency_code: 'CNY', recharge_summary: { total_amount: '20' } }
  let pages, routes
  const run = async () => {
    routes = []
    globalThis.fetch = async (url, init) => {
      assert.equal(init.method, 'GET')
      assert.equal(init.headers.cookie, cookie)
      assert.equal(init.redirect, 'manual')
      const base = 'https://www.tokenplus.cn/portal/api/v1/'
      assert.ok(url.startsWith(base))
      const path = url.slice(base.length)
      routes.push(path)
      if (path === 'auth/session') return response({ authenticated: true, current_account: { id } })
      if (path === 'accounts/' + id + '/fund') return response(fund)
      const n = routes.length - 2
      assert.equal(path, 'accounts/' + id + '/vouchers?page=' + n + '&page_size=100')
      return pages[n - 1] ?? new Response('', { status: 500 })
    }
    return read()
  }
  pages = [response({ page: 1, items: [
    { status: 'active', redeemed_amount: '1', remaining_amount: '4' },
    { status: 'void' }, { reclaimed_at: '2026-01-01' }, { status: 'expired', redeemed_amount: '3' },
  ] }), response({ page: 2, items: [{ status: 'exhausted', redeemed_amount: '2' }], total: 5 })]
  const result = await run()
  assert.equal(routes.length, 4)
  assert.equal(result.windows.tokenPlusEstimate.text, 'CNY 14.00 / CNY 30.00 · remaining 46.7%')
  assert.equal(result.windows.usage.text, 'CNY 16.00 / CNY 30.00')
  assert.equal(result.windows.tokenPlusVouchers.text, 'CNY 4.00')
  assert.ok(!JSON.stringify(result).includes(id))
  const funded = structuredClone(fund)
  pages = [response({ items: [{ status: 'active', redeemed_amount: '0', remaining_amount: '75.68981543' }] }), response({ items: [] })]
  fund.balance_amount = '611.8500713944'
  fund.cash_balance_amount = '536.1602559644'
  fund.recharge_summary.total_amount = '639.31018457'
  const decimals = await run()
  assert.equal(decimals.windows.tokenPlusEstimate.text, 'CNY 611.85 / CNY 715.00 · remaining 85.6%')
  assert.equal(decimals.windows.tokenPlusCash.text, 'CNY 536.16')
  assert.deepEqual(decimals.windows.tokenPlusCash.amounts, [536.1602559644])
  assert.equal(decimals.windows.tokenPlusVouchers.text, 'CNY 75.69')
  assert.equal(decimals.windows.usage.text, 'CNY 103.15 / CNY 715.00')
  pages = []
  assert.equal((await run()).windows.balance.text, 'CNY 611.85')
  Object.assign(fund, funded)
  pages = [response({ items: [] })]
  fund.balance_amount = '-2'
  assert.match((await run()).windows.tokenPlusEstimate.text, /^CNY -2.00/)
  pages = []
  const basic = await run()
  assert.deepEqual(Object.keys(basic.windows), ['balance'])
  assert.match(basic.message, /fund balance only/)
  for (const status of [302, 403]) {
    pages = [new Response('', { status })]
    assert.deepEqual(Object.keys((await run()).windows), ['balance'])
  }
  pages = [new Response('', { status: 401 })]
  await assert.rejects(run, /Sign in again/)
  fund.account_id = 'wrong'
  await assert.rejects(run, /Could not/)
  fund.account_id = id
  delete fund.balance_amount
  await assert.rejects(run, /Could not/)
  for (const login of [new Response('', { status: 401 }), response({ authenticated: false }), Response.json({ status: 'error', error: { code: 'unauthorized' } })]) {
    globalThis.fetch = async () => login
    await assert.rejects(read, /Sign in again/)
  }
  globalThis.fetch = async () => { throw Error(cookie) }
  await assert.rejects(read, error => !error.message.includes(cookie))
} finally { globalThis.fetch = original }
console.log('[ok] TokenPlus authenticated account, voucher pages, negative funds, redaction and degraded results')
