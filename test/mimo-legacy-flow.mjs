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

const root = mkdtempSync(join(tmpdir(), 'cm-mimo-legacy-'))
const envNames = ['DSH_HOME', 'USERPROFILE', 'HOME', 'XDG_CONFIG_HOME', 'MIMO_COOKIE', 'XIAOMI_MIMO_COOKIE', 'TOKENPLUS_COOKIE',
  'DEEPSEEK_BALANCE_API_KEY', 'DEEPSEEK_API_KEY']
const savedEnv = Object.fromEntries(envNames.map(n => [n, process.env[n]]))
const originalFetch = globalThis.fetch
const cleanups = []
async function stop() {
  for (const dispose of cleanups.splice(0).reverse()) await dispose()
}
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
  writeFileSync(join(storage, 'ledger.json'), JSON.stringify({ version: 1, config: { locale: 'zh', balance: { display: 'off' } }, days: {} }))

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
  function start() {
    const services = {}
    apply({
      get: n => n === 'credentials' ? credentials : n === 'settings' ? { get: () => ({}) } : undefined,
      provide: (n, service) => { services[n] = service },
      on: () => () => {},
      inject() {},
      effect: fn => { const dispose = fn(); if (typeof dispose === 'function') cleanups.push(dispose) },
      logger: { info() {}, warn() {}, error() {} },
    })
    return services.costMeter
  }
  const fixture = {
    'tokenPlan/usage': { code: 0, message: '', data: { monthUsage: { percent: 0.125, items: [{ name: 'month_total_token', used: 25000000, limit: 200000000, percent: 0.125 }] } } },
    'tokenPlan/detail': { code: 0, message: '', data: { planCode: 'standard', currentPeriodEnd: '2026-11-01 23:59:59', expired: false } },
    balance: { code: 0, message: '', data: { balance: '12.34', currency: 'USD', cashBalance: '10', giftBalance: '2.34' } },
  }
  const base = 'https://mimo.mi.com/platform/api/v1/'
  const endpoints = Object.keys(fixture).map(path => base + path).sort()
  const fetches = []
  globalThis.fetch = async (url, init) => {
    const address = String(url)
    const cookie = new Headers(init?.headers).get('cookie')
    // 先记录尝试，再拒绝意外请求。宿主会捕获网络错误，断言应在桩外执行。
    if (cookie || new URL(address).hostname === 'mimo.mi.com') fetches.push({ url: address, cookie, redirect: init?.redirect })
    if (!endpoints.includes(address)) throw Error('No external fetch allowed')
    return Response.json(fixture[address.slice(base.length)])
  }
  const platform = 'api-platform_serviceToken="legacy-platform-value"; userId=123'
  const plain = 'serviceToken="legacy-plain-value"; userId=123'
  const noSecrets = text => assert.doesNotMatch(text, /legacy-(platform|plain)-value|tp-abcdef/)
  let meter = start()
  async function refresh(cookie) {
    fetches.length = 0
    const result = await meter.refreshCodingPlan('mimo')
    assert.equal(result.ok, true, result.message)
    assert.deepEqual(fetches.map(call => call.url).sort(), endpoints, '手动刷新应各请求一次用量、详情和余额')
    for (const call of fetches) {
      assert.equal(call.cookie, cookie)
      assert.equal(call.redirect, 'manual')
    }
    const live = await meter.getState()
    assert.equal(live.config.codingPlans.mimo.enabled, true)
    assert.equal(live.codingPlans.mimo.keyConfigured, true)
    assert.equal(live.codingPlans.mimo.windows.plan.percent, 12.5)
    assert.equal(live.codingPlans.mimo.windows.plan.resetsAt, '2026-11-01T15:59:59.000Z')
    assert.equal(live.codingPlans.mimo.windows.balance.text, '$12.34')
    noSecrets(JSON.stringify(live))
  }

  assert.equal((await meter.setCredential('codingPlans.mimo', platform)).ok, true)
  const state = await meter.getState()
  assert.equal(state.codingPlans.mimo.keyConfigured, true)
  const plans = state.config.codingPlans
  await meter.updateConfig({ codingPlans: { ...plans, mimo: { ...plans.mimo, enabled: true } } })
  // 等启用触发的首次查询完成，避免其请求被误算为手动刷新。
  assert.equal((await meter.getState()).codingPlans.mimo.windows.plan?.percent, 12.5, '启用时应识别单独的 api-platform_serviceToken')
  await refresh(platform)

  // 重建整个服务，仅保留磁盘账本和独立凭据库，不能重新写入 Cookie。
  await stop()
  noSecrets(readFileSync(join(storage, 'ledger.json'), 'utf8'))
  meter = start()
  const reopened = await meter.getState()
  assert.equal(reopened.config.codingPlans.mimo.enabled, true)
  assert.equal(reopened.codingPlans.mimo.keyConfigured, true)
  await refresh(platform)

  // 单独出现时，两种旧字段都能工作。并存时仍按原样发送。
  for (const cookie of [plain, plain + '; ' + platform.split(';')[0]]) {
    assert.equal((await meter.setCredential('codingPlans.mimo', cookie)).ok, true)
    await refresh(cookie)
  }

  // 用户误把 tp-* 专用 Key 粘进 Cookie 框:提示由宿主返回,而不是只返回内部 code。
  fetches.length = 0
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
  assert.equal(invalidEn.ok, false)
  assert.equal(invalidEn.message, expectedEn, 'English diagnostic:' + invalidEn.message)
  assert.match(invalidEn.message, /mimo-mi-st_serviceToken/, 'English diagnostic names the new field')
  assert.match(invalidEn.message, /legacy serviceToken/, 'English diagnostic keeps the legacy fields')
  assert.equal(fetches.length, 0, '无效 Cookie 不应发起请求')
  const final = await meter.getState()
  assert.equal(final.codingPlans.mimo.message, expectedEn)
  noSecrets(JSON.stringify(final))
  await stop()
  assert.equal(fetches.length, 0, '无效 Cookie 不应触发后台查询')
  noSecrets(readFileSync(join(storage, 'ledger.json'), 'utf8'))

  console.log('[ok] mimo-legacy-flow')
} finally {
  await stop()
  globalThis.fetch = originalFetch
  for (const [n, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[n]
    else process.env[n] = v
  }
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
