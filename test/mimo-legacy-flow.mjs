/**
 * MiMo 旧版 Cookie 的完整流程回归(issue #724 迁移到新控制台后保留旧字段兼容)。
 *
 * 新控制台的 Cookie 字段是 mimo-mi-st_serviceToken,但迁移前保存的旧 Cookie
 * (api-platform_serviceToken / serviceToken)必须继续可用:用户升级插件后不应被迫
 * 重新登录。本用例从 setCredential 写入旧 Cookie 开始,经过 updateConfig 启用、
 * refreshCodingPlan 查询、重启后重开账本,验证整条链路口径一致。
 *
 * 另验证「无效 Cookie」提示确实由宿主返回给用户,且中英文都指明新字段并说明旧字段
 * 仍兼容——只测 t() 返回的 code 不足以发现文案与实现脱节。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { apply, __testServerMessages } from '../lib/index.js'
import { Ledger } from '../lib/store.js'

const root = mkdtempSync(join(tmpdir(), 'cm-mimo-legacy-'))
const envNames = ['DSH_HOME', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'MIMO_COOKIE', 'XIAOMI_MIMO_COOKIE', 'TOKENPLUS_COOKIE']
const savedEnv = Object.fromEntries(envNames.map(n => [n, process.env[n]]))
const originalFetch = globalThis.fetch
const cleanups = []
try {
  // getState() 的首次加载会顺带触发配额查询;在装好 HTTP 桩之前必须彻底断网,
  // 否则真实请求会混进下面的次数统计。
  globalThis.fetch = async () => { throw Error('No external fetch allowed') }
  for (const n of envNames) delete process.env[n]
  process.env.DSH_HOME = root
  process.env.USERPROFILE = root
  process.env.HOME = root
  process.env.XDG_CONFIG_HOME = join(root, 'config')
  const storage = join(root, 'storages', 'cost-meter')
  mkdirSync(storage, { recursive: true })
  writeFileSync(join(storage, 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))

  const values = new Map()
  const credentials = {
    resolve: async ref => {
      const value = values.get(String(ref))
      return value === undefined ? undefined : { value, source: 'file' }
    },
    describe: async ref => ({ configured: typeof values.get(String(ref)) === 'string', source: 'file' }),
    set: async (ref, value) => { values.set(String(ref), value) },
    unset: async ref => { values.delete(String(ref)) },
  }
  const services = {}
  apply({
    get: n => n === 'credentials' ? credentials : n === 'settings' ? { get: () => ({}) } : undefined,
    provide: (n, service) => { services[n] = service },
    on: () => () => {},
    inject() {},
    effect: fn => { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose) },
    logger: { info() {}, warn() {}, error() {} },
  })
  const meter = services.costMeter

  // 旧控制台留下的 Cookie:两个旧字段名同时存在,normalize 后整段原样发出。
  const legacyCookie = 'serviceToken="abc"; api-platform_serviceToken="st"; userId=123'
  assert.equal((await meter.setCredential('codingPlans.mimo', legacyCookie)).ok, true, '旧 Cookie 应被凭据库受理')
  let state = await meter.getState()
  assert.equal(state.codingPlans.mimo.keyConfigured, true, '旧 Cookie 保存后应显示已配置')
  const plans = JSON.parse(JSON.stringify(state.config.codingPlans))
  plans.mimo = { ...(plans.mimo ?? {}), enabled: true }
  state = await meter.updateConfig({ codingPlans: plans })
  assert.equal(state.codingPlans.mimo.enabled, true, '启用状态应写入配置')

  const fixture = {
    'tokenPlan/usage': { code: 0, message: '', data: { monthUsage: { percent: 0.125, items: [{ name: 'month_total_token', used: 25000000, limit: 200000000, percent: 0.125 }] } } },
    'tokenPlan/detail': { code: 0, message: '', data: { planCode: 'standard', currentPeriodEnd: '2026-11-01 23:59:59', expired: false } },
    balance: { code: 0, message: '', data: { balance: '12.34', currency: 'USD', cashBalance: '10', giftBalance: '2.34' } },
  }
  const fetches = []
  globalThis.fetch = async (url, init) => {
    if (new URL(String(url)).hostname !== 'mimo.mi.com') throw Error('No external fetch allowed')
    assert.equal(init.redirect, 'manual', 'never forward a console cookie via redirects')
    fetches.push({ url: String(url), cookie: init?.headers?.cookie })
    const hit = String(url).includes('tokenPlan/usage') ? fixture['tokenPlan/usage']
      : String(url).includes('tokenPlan/detail') ? fixture['tokenPlan/detail'] : fixture.balance
    return { ok: true, status: 200, json: async () => hit }
  }
  // updateConfig 启用时已经触发过一轮后台查询;这里只统计手动强刷这一轮。
  fetches.length = 0
  const refreshed = await meter.refreshCodingPlan('mimo')
  assert.equal(refreshed.ok, true, '旧 Cookie 刷新应成功:' + refreshed.message)
  // 强刷期间可能还有启用触发的在途请求收尾,故按端点集合断言,不锁并发次数。
  assert.deepEqual(
    [...new Set(fetches.map(call => call.url))].sort(),
    ['balance', 'tokenPlan/detail', 'tokenPlan/usage'].map(path => `https://mimo.mi.com/platform/api/v1/${path}`),
    '旧 Cookie 也应查询新控制台的三个端点',
  )
  for (const call of fetches) assert.equal(call.cookie, legacyCookie, '旧 Cookie 须原样经请求头发送:' + call.url)
  const live = await meter.getState()
  assert.equal(live.codingPlans.mimo.windows.plan.percent, 12.5, '旧 Cookie 也应解析出新控制台用量')
  assert.equal(live.codingPlans.mimo.windows.balance.text, '$12.34', '旧 Cookie 也应解析出余额')
  assert.equal(live.config.codingPlans.mimo.enabled, true, '刷新后仍保持启用')

  // 用户误把 tp-* 专用 Key 粘进 Cookie 框:提示由宿主返回,而不是只返回内部 code。
  fetches.length = 0
  globalThis.fetch = async () => { throw Error('invalid cookie must not reach the network') }
  assert.equal((await meter.setCredential('codingPlans.mimo', 'tp-abcdef')).ok, true, '写入动作本身不校验格式')
  const expectedZh = __testServerMessages.zh.mimoCookieInvalid.replace('{provider}', '小米 MiMo Token Plan')
  const expectedEn = __testServerMessages.en.mimoCookieInvalid.replace('{provider}', '小米 MiMo Token Plan')
  const invalidZh = await meter.refreshCodingPlan('mimo')
  assert.equal(invalidZh.ok, false, '无效 Cookie 应报失败')
  assert.equal(invalidZh.message, expectedZh, '中文提示:' + invalidZh.message)
  assert.match(invalidZh.message, /mimo-mi-st_serviceToken/, '中文提示须点名新字段')
  assert.match(invalidZh.message, /旧版 serviceToken/, '中文提示须说明旧字段仍兼容')
  assert.equal(fetches.length, 0, '无效 Cookie 不应发起请求')
  assert.equal((await meter.getState()).codingPlans.mimo.message, expectedZh, '界面拿到的消息与刷新结果一致')

  await meter.updateConfig({ locale: 'en' })
  const invalidEn = await meter.refreshCodingPlan('mimo')
  assert.equal(invalidEn.message, expectedEn, 'English diagnostic:' + invalidEn.message)
  assert.match(invalidEn.message, /mimo-mi-st_serviceToken/, 'English diagnostic names the new field')
  assert.match(invalidEn.message, /legacy serviceToken/, 'English diagnostic keeps the legacy fields')
  assert.equal(fetches.length, 0, '无效 Cookie 不应发起请求')
  assert.ok(!JSON.stringify(await meter.getState()).includes('tp-abcdef'), 'credentials are not sent to the browser')

  // 重启:配置与「已配置」状态都应保留,旧 Cookie 不需要重新粘贴。
  for (const dispose of cleanups.splice(0).reverse()) await dispose()
  const diskText = readFileSync(join(storage, 'ledger.json'), 'utf8')
  assert.ok(!diskText.includes(legacyCookie), 'Cookie 不写入账本')
  const reopened = Ledger.open()
  assert.equal(reopened.config.codingPlans.mimo.enabled, true, '重启后仍保持启用')
  reopened.close()

  console.log('[ok] mimo-legacy-flow')
} finally {
  for (const dispose of cleanups.reverse()) await dispose()
  globalThis.fetch = originalFetch
  for (const [n, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[n]
    else process.env[n] = v
  }
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
