import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { parseScnetSnapshot, readScnetSnapshot, SCNET_SNAPSHOT_MAX_BYTES, SCNET_SNAPSHOT_MAX_AGE_MS } from '../lib/scnet-snapshot.js'
import { scnetPlanPeriod, scnetTokenPlanWindows, SCNET_CREDIT_RATES } from '../lib/coding-plans.js'
import { apply } from '../lib/index.js'
import { stateSchema } from '../lib/typert.host.js'

const now = new Date(2026, 8, 8, 12).getTime()
// SCNet FAQ (2026-12-25), in source order: input, output, cache read per million.
// https://www.scnet.cn/help/docs/mainsite/maas/plans/faq.html
const rates = [
  ['DeepSeek-V4.1-Flash-261214', 1714, 6857, 34],
  ['DeepSeek-V4.1-Flash-1017', 1714, 6857, 34],
  ['DeepSeek-V4.1-Flash', 1714, 6857, 34],
  ['DeepSeek-V4-Flash-0731', 2571, 7714, 86],
  ['DeepSeek-V4-Pro-0813', 7714, 23143, 257],
  ['Qwen3.8-Max', 15429, 46286, 1937],
  ['Qwen3.8-Flash', 1029, 3480, 137],
  ['GLM-5.4', 11657, 40800, 2914],
  ['GLM-5.3', 8229, 28800, 2057],
  ['GLM-5.3-Flash', 686, 2400, 206],
  ['GLM-5.2', 6171, 21600, 1543],
  ['GLM-5.1', 11657, 40800, 703],
  ['GLM-5', 8743, 32057, 651],
  ['Kimi-K3.1-Pro', 20726, 108411, 2074],
  ['Kimi-K3', 22286, 111429, 2229],
  ['Kimi-K2.7-Code', 8366, 34714, 497],
  ['Kimi-K2.6', 8366, 34714, 497],
  ['Kimi-K2.5', 5143, 27000, 309],
  ['MiniMax-M3', 3600, 14400, 223],
  ['MiniMax-M2.7', 3600, 14400, 223],
  ['MiniMax-M2.5', 2520, 10080, 154],
  ['MiniMax-M4', 8571, 34286, 514],
]
const estimate = (model, tokens, locale = 'zh') => scnetTokenPlanWindows(
  { '2026-09-08': { byProviderModel: { ['scnet:' + model]: tokens } } }, { planCredits: 60000 }, now, undefined, undefined, locale)
for (const [model, input, output, cachedInput] of rates) {
  assert.deepEqual(SCNET_CREDIT_RATES[model], { input, output, cachedInput }, model)
  const mixed = estimate(model, { input: 1e6, cacheWrite: 1e6, output: 3e6, cacheRead: 2e6 })
  assert.equal(mixed.used, 2 * input + 3 * output + 2 * cachedInput, model)
}
assert.equal(estimate('scnet-token-plan/GLM-5.4', { input: 1e6 }).used, 11657)
assert.equal(estimate('scnet／GLM-5.4', { input: 1e6 }).used, 11657)
assert.match(estimate('DeepSeek-V4.1-Flash', { cacheRead: 1 }).windows.credits.text, /^<0\.01 /)
assert.match(estimate('DeepSeek-V4.1-Flash', { input: 100 }).windows.credits.text, /^0\.17 /)
const unknown = estimate('GLM-next', { input: 1e6 }, 'en')
assert.equal(unknown.windows.monthly, undefined)
assert.match(unknown.windows.credits.text, /^— .*Missing rates/)
assert.match(unknown.message, /Missing SCNet rates/)
assert.equal(estimate('constructor', { input: 1e6 }).used, 0)
assert.equal(estimate('other/GLM-5.4', { input: 1e6 }).used, 0)
assert.equal(estimate('GLM-next', { calls: 1, input: 0 }).percent, null)

const sample = { used: 24338.72, total: 60000, fetchedAt: new Date(now - 3600000).toISOString() }
const entry = { planCredits: 240000, planStart: '' }
const parsed = parseScnetSnapshot(sample, entry, now, 'zh')
assert.equal(parsed.windows.monthly.percent, 40.564533)
assert.equal(parsed.windows.monthly.resetsAt, '', '采集时间不能冒充重置时间')
assert.equal(parsed.fetchedAt, now - 3600000)
assert.equal(parsed.windows.credits.text, '24,338.72 / 60,000 Credits (外部控制台快照)')
assert.match(parseScnetSnapshot(sample, entry, now, 'en').windows.credits.text, /external console snapshot/)
assert.equal(parseScnetSnapshot({ ...sample, used: 0 }, entry, now).windows.monthly.percent, 0)
assert.equal(parseScnetSnapshot({ ...sample, used: 72000 }, entry, now).windows.monthly.percent, 100)
assert.equal(parseScnetSnapshot({ used: 1, total: 10, at: now - 1000 }, entry, now).fetchedAt, now - 1000, '兼容 at 采集时间别名')
const reset = new Date(now + 86400000).toISOString()
assert.equal(parseScnetSnapshot({ ...sample, resetsAt: reset }, entry, now).windows.monthly.resetsAt, reset)
for (const field of ['used', 'total']) {
  for (const bad of [null, true, false, '', '10', NaN, Infinity, -1, undefined, [], {}]) {
    assert.equal(parseScnetSnapshot({ ...sample, [field]: bad }, entry, now), null, `${field} 拒绝 ${String(bad)}`)
  }
}
for (const bad of [null, [], 'text', {}, { ...sample, total: 0 },
  { ...sample, fetchedAt: 'bad-date' }, { ...sample, fetchedAt: '2026-09-08T10:00:00' },
  { ...sample, fetchedAt: now + 1 }, { ...sample, fetchedAt: now - SCNET_SNAPSHOT_MAX_AGE_MS - 1 },
  { ...sample, fetchedAt: 8.65e15 }, { ...sample, resetsAt: 'bad-date' }, { ...sample, resetsAt: now },
]) assert.equal(parseScnetSnapshot(bad, entry, now), null)
const boundary = new Date(2026, 9, 1, 0, 5).getTime()
assert.equal(parseScnetSnapshot({ ...sample, fetchedAt: boundary - 600000 }, entry, boundary), null, '刚跨月也不能沿用上一周期快照')
const explicitBoundary = new Date(2026, 9, 7, 0, 5).getTime()
assert.equal(parseScnetSnapshot({ ...sample, fetchedAt: explicitBoundary - 600000 }, { planStart: '2026-09-06' }, explicitBoundary), null, '遵守配置的订阅周期边界')
assert.ok(parseScnetSnapshot({ ...sample, fetchedAt: boundary - 600000, resetsAt: boundary + 86400000 }, entry, boundary), '显式官方重置时间优先于推算的本地周期')
// 月末开通:短月钳制只影响当月,之后仍回到原订阅日。
for (const [start, at, from, to] of [
  ['2026-01-31', new Date(2026, 2, 10, 12), '2026-02-28', '2026-03-31'],
  ['2026-01-31', new Date(2026, 3, 15, 12), '2026-03-31', '2026-04-30'],
  ['2026-08-31', new Date(2026, 10, 20, 12), '2026-10-31', '2026-11-30'],
  ['2024-02-29', new Date(2025, 3, 10, 12), '2025-03-29', '2025-04-29'],
]) {
  const period = scnetPlanPeriod(at.getTime(), start)
  assert.deepEqual([period.fromKey, period.toKeyInclusive], [from, to], `${start} 开通的周期不因短月漂移`)
}
const monthEndUsage = { byProviderModel: { 'scnet:GLM-5.2': { input: 1_000_000 } } }
assert.equal(scnetTokenPlanWindows({ '2026-10-30': monthEndUsage, '2026-11-15': monthEndUsage },
  { planCredits: 60000, planStart: '2026-08-31' }, new Date(2026, 10, 20, 12).getTime()).used, 6171, '上一周期的用量不得计入本期')

// 周期末日全天归上期。进入次日时，本地估算和没有重置时间的快照必须一起换期。
for (const [planStart, lastDay, nextDay] of [
  ['2026-08-05', '2026-09-05', '2026-09-06'],
  ['2026-01-30', '2026-02-28', '2026-03-01'],
  ['2026-01-31', '2026-03-31', '2026-04-01'],
  ['2024-01-29', '2024-02-29', '2024-03-01'],
  ['', '2026-12-31', '2027-01-01'],
]) {
  const plan = { planCredits: 60000, planStart }
  const midnight = Date.parse(nextDay + 'T00:00:00')
  const ledger = { [lastDay]: monthEndUsage }
  const before = scnetTokenPlanWindows(ledger, plan, midnight - 1)
  assert.equal(before.used, 6171, lastDay + ' 末日用量应计入上期')
  assert.equal(Date.parse(before.resetsAt), midnight - 1)
  assert.equal(scnetTokenPlanWindows(ledger, plan, midnight).used, 0, nextDay + ' 不得重复计入上期末日')
  assert.equal(scnetTokenPlanWindows({ [nextDay]: monthEndUsage }, plan, midnight).used, 6171, nextDay + ' 新周期首日不能漏计')
  assert.equal(parseScnetSnapshot({ ...sample, fetchedAt: midnight - 1 }, plan, midnight), null)
}
assert.equal(scnetTokenPlanWindows({ '2026-01-31': monthEndUsage }, { planCredits: 60000, planStart: '2026-01-31' },
  new Date(2026, 0, 31, 12).getTime()).used, 6171, '开通当天的用量应计入首期')

const root = mkdtempSync(join(tmpdir(), 'cm-scnet-snapshot-'))
const oldHome = process.env.DSH_HOME
const disposers = []
try {
  const dir = join(root, 'storages', 'cost-meter')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, 'scnet_official.json')
  assert.equal(await readScnetSnapshot(path, entry, now), null, '文件不存在正常回退')
  writeFileSync(path, JSON.stringify(sample))
  assert.equal((await readScnetSnapshot(path, entry, now)).windows.monthly.percent, 40.564533)
  for (const content of ['{', 'null', '[]', JSON.stringify(sample) + ' '.repeat(SCNET_SNAPSHOT_MAX_BYTES)]) {
    writeFileSync(path, content)
    assert.equal(await readScnetSnapshot(path, entry, now), null, '损坏/非对象/超大文件正常回退')
  }
  assert.equal(await readScnetSnapshot(dir, entry, now), null, '只读普通文件')
  rmSync(path)
  process.env.DSH_HOME = root
  const ledgerPath = join(dir, 'ledger.json')
  writeFileSync(ledgerPath, JSON.stringify({ version: 1, config: { locale: 'zh', hideOfficialBalance: true, goQuota: { enabled: false }, codingPlans: { scnet: { enabled: true, planCredits: 240000 } } }, days: {} }))
  let svc
  apply({
    on: () => () => {},
    effect: fn => { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
    inject() {}, provide: (name, value) => { if (name === 'costMeter') svc = value },
    get: key => key === 'settings' ? { get: () => ({}) } : undefined,
    logger: console,
  })
  const baseline = await svc.getState()
  assert.match(baseline.codingPlans.scnet.windows.credits.text, /^— \/ 240,000 Credits \(est\.\)/)
  assert.equal(baseline.codingPlans.scnet.windows.monthly, undefined)
  const initialLedger = readFileSync(ledgerPath, 'utf8')
  const captured = Date.now() - 60000
  const current = { ...sample, fetchedAt: captured, resetsAt: new Date(Date.now() + 86400000).toISOString() }
  writeFileSync(path, JSON.stringify(current))
  const official = await svc.getState()
  assert.equal(official.codingPlans.scnet.windows.monthly.percent, 40.564533, '真实服务优先使用快照，包含 DSH 之外的用量')
  assert.equal(official.codingPlans.scnet.fetchedAt, captured)
  assert.equal(official.codingPlans.scnet.windows.monthly.resetsAt, current.resetsAt)
  assert.deepEqual(official.today, baseline.today, '外部用量不混入本地账本')
  assert.equal(readFileSync(ledgerPath, 'utf8'), initialLedger, '读取快照不改写账本')
  stateSchema.parse(official)
  assert.equal((await svc.getState()).codingPlans.scnet.fetchedAt, captured, '重复查询不刷新采集时间')
  writeFileSync(path, JSON.stringify({ ...current, used: 30000 }))
  const refreshed = await svc.refreshCodingPlan('scnet')
  assert.equal(refreshed.ok, true)
  assert.equal(refreshed.state.codingPlans.scnet.windows.monthly.percent, 50, '手动刷新重新读取外部文件')
  for (const bad of [{ ...current, fetchedAt: Date.now() - SCNET_SNAPSHOT_MAX_AGE_MS - 1000 }, { ...current, resetsAt: 'bad-date' }, { ...current, used: null }]) {
    writeFileSync(path, JSON.stringify(bad))
    assert.deepEqual((await svc.getState()).codingPlans.scnet.windows, baseline.codingPlans.scnet.windows, '坏快照回退估算而不污染其他状态')
  }
  writeFileSync(path, JSON.stringify(current))
  await svc.updateConfig({ locale: 'en' })
  assert.match((await svc.getState()).codingPlans.scnet.windows.credits.text, /external console snapshot/)
  const [duringDisable] = await Promise.all([
    svc.getState(),
    svc.updateConfig({ codingPlans: { scnet: { display: 'off' } } }),
  ])
  assert.equal(duringDisable.codingPlans.scnet.status, 'off', '进行中的文件读取不能恢复已关闭的来源')
  assert.equal((await svc.getState()).codingPlans.scnet.status, 'off', '关闭显示仍遵守门控')
  await svc.updateConfig({ codingPlans: { scnet: { display: 'settings', enabled: false } } })
  assert.equal((await svc.getState()).codingPlans.scnet.status, 'off', '关闭来源仍遵守门控')
} finally {
  for (const dispose of disposers.reverse()) await dispose()
  if (oldHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = oldHome
  assert.equal(dirname(resolve(root)), resolve(tmpdir()))
  rmSync(root, { recursive: true, force: true })
}
console.log('[ok] SCNet 外部快照：真实服务优先级、精度/双语、采集/重置时间、过期/周期/坏文件回退与账本隔离')
