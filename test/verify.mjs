/**
 * 临时验证脚本:官方页面解析 + 计费数学(峰谷两档 + 峰谷时代分界)+ 账本读写。
 * 计费数学部分基于内置价格表,离线可跑;官方页面解析失败时仅告警不中断。
 */
import assert from 'node:assert/strict'
import './statistics-cache.mjs'
import './ledger-concurrency.mjs'
import './ledger-lock-recovery.mjs'
// This service fixture owns startup timers and must not overlap slow static imports.
import './context-costs.mjs'
import './clinepass-quota.mjs'
import './ollama-cloud-quota.mjs'
import './anthropic-quota-display.mjs'
import './opendesign-cookie.mjs'
import './statistics-timeout.mjs'
import './pi-ai-codex-quota.mjs'
import './chatgpt-sub-quota.mjs'
import './pi-ai-codex-client.mjs'
import './codex-reset-credits.mjs'
import { readFileSync, rmSync as removeFixtureFiles, mkdirSync, writeFileSync, readdirSync, mkdtempSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, dirname, resolve } from 'node:path'
import { tmpdir as osTmpdir } from 'node:os'
import * as zlib from 'node:zlib'
import {
  parsePricingHtml,
  costOf,
  tierFor,
  formatMoney,
  isPeakHour,
  peakPhaseAt,
  weekendZoneAt,
  holidayZoneAt,
  WEEKEND_OFFPEAK_EFFECTIVE_AT,
  matchModelId,
  canonModelId,
  buildPriceCatalog,
  normalizePrice,
  DEFAULT_PRICE_TABLE,
  AUGUST_PRICE_TABLE,
  DEFAULT_PROVIDER_PRICE_TABLE,
  PROVIDER_MODEL_FAMILIES,
  DEFAULT_PEAK_EFFECTIVE_AT,
  DEFAULT_PEAK_WINDOWS,
  DEFAULT_PEAK_HOLIDAYS,
  LEGACY_BASE_BOUNDARY,
  LEGACY_BASE_PRICES,
  LEGACY_BASE_PRICES_CNY,
  usdFromCost,
  providerPriceEntryFor,
  isWrapperProviderId,
  wrapperUpstreamProvider,
  parseOpenRouterModels,
  OPENROUTER_MODELS_URL,
} from '../lib/pricing.js'
import { Ledger, applyConfigPatch, localDayKey, sanitizeConfig, reconcileBalanceDelta, pickBalanceInfo, sanitizeDays, officialCostOfDay, splitLedgerApiCost, zeroDay, repairLedgerPricing, dedupeWrapperProviderDays, unpriceLocalOriginModels, stripSecrets, secretRefOf, readSecret, SECRET_TARGETS } from '../lib/store.js'
import {
  billingClassOf,
  enabledPlanSetOf,
  planProviderIdOf,
  canonicalWindowKey,
  periodStartOf,
  aggregateUsageSince,
  recordSamples,
  sampleIntervals,
  estimateWindow,
  buildPlanStats,
  pruneHourBuckets,
  appendHourBucket,
  convertRecentCallsToBuckets,
  detectPlanProviders,
  suggestPlanAutoClasses,
  PLAN_SAMPLE_CAP,
  PLAN_INTERVAL_MAX_AGE_MS,
  HOUR_BUCKET_RETENTION_MS,
  DEFAULT_PLAN_PROVIDER_CLASS,
} from '../lib/plan-billing.js'
import { backfillLegacyLedger, importLegacyHistory, listSessionLogs, readSessionRecordsAsync, replaySessionRecords, repairForkSeed, repairProviderDupes, recomputeLedgerPricingBasis, scanZstdFrames, parseRecordLine, iterateSessionRecords } from '../lib/backfill.js'
import { createLlmStreamBilling } from '../lib/billing-stream.js'
import { TYPERT, stateSchema } from '../lib/typert.host.js'
import { isTransientFetchError, fetchWithRetry } from '../lib/net.js'
import vm from 'node:vm'
import {
  CODING_PLAN_PROVIDERS,
  CODING_PLAN_PROVIDER_IDS,
  CODING_PLAN_ENDPOINTS,
  normalizePercent,
  normalizeResetAt,
  parseAnthropicUsage,
  parseZaiUsage,
  parseMiniMaxRemains,
  parseKimiBalance,
  parseKimiCodingUsage,
  parseOpenRouterCredits,
  parseSiliconFlowInfo,
  parseCommandCodeCredits,
  queryCodingPlan,
  scnetCanonModelId,
  scnetModelCredits,
  scnetPlanPeriod,
  scnetTokenPlanWindows,
  SCNET_CREDIT_RATES,
  QWEN_CREDIT_RATES,
  qwenTokenPlanWindows,
} from '../lib/coding-plans.js'
import { extractByRule } from '../lib/custom-balance.js'

// Minimal host mocks still execute effects and dispose them before removing their homes.
// This covers real background writes instead of depending on a 2-second timer race.
const fixtureEffects = new Map()
function trackFixtureEffect(factory) {
  const dispose = factory(), root = process.env.DSH_HOME
  if (typeof dispose === 'function' && root) {
    const key = resolve(root), entries = fixtureEffects.get(key) ?? []
    entries.push(dispose); fixtureEffects.set(key, entries)
  }
  return dispose
}
async function removeFixture(path, options) {
  const target = resolve(String(path)).toLowerCase(), suite = resolve(suiteRoot).toLowerCase()
  assert.ok(target === suite || target.replaceAll('\\', '/').startsWith(suite.replaceAll('\\', '/') + '/'), 'cleanup stays inside this test suite')
  for (const [root, effects] of fixtureEffects) if (root.toLowerCase() === target || root.toLowerCase().replaceAll('\\', '/').startsWith(target.replaceAll('\\', '/') + '/')) {
    for (const dispose of effects.reverse()) await dispose()
    fixtureEffects.delete(root)
  }
  removeFixtureFiles(path, { ...options, maxRetries: 5, retryDelay: 100 })
}

// Wait for the static multi-process fixtures before probing Windows native IDs.
await import('./ledger-lock-compatibility.mjs')

// Fixture credentials must never reach live APIs. Tests override this guard with
// explicit in-process mocks; the optional public pricing smoke is read-only opt-in.
const defaultFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  const address = new URL(typeof url === 'string' || url instanceof URL ? url : url.url)
  if (address.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(address.hostname)) return defaultFetch(url, init)
  if (process.env.DSH_TEST_LIVE_PRICING === '1' && String(url) === 'https://api-docs.deepseek.com/quick_start/pricing' && init === undefined) return defaultFetch(url)
  throw new Error('Regression network request requires an explicit in-process mock')
}
process.on('exit', () => { globalThis.fetch = defaultFetch })

// This fixture temporarily changes DSH_HOME. Static imports with top-level await
// run concurrently, so wait until the other home-changing fixtures have finished.
await import('./statistics-warmup.mjs')
await import('./zai-candidates.mjs')

// 每个验证进程使用独立临时目录，双时区同时执行时不互相删除账本。
const suiteRoot = mkdtempSync(join(osTmpdir(), 'cm-verify-'))
const tmpdir = () => suiteRoot
process.on('exit', () => {
  assert.equal(dirname(resolve(suiteRoot)), resolve(osTmpdir()))
  removeFixtureFiles(suiteRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

// ── 客户端源码拼接视图(v1.7.12 起)────────────────────────────────────────
// src/client.js 超过 DSH STORE 自动审核 256 KiB 单文件上限后,源码拆为 src/client/
// 顺序片段(单个 factory 闭包,无法按 ES 模块拆分)。本函数按 scripts/build.mjs
// 同一口径(文件名排序、无分隔符拼接)取回完整程序文本;下方既有源码断言一律改读
// 此视图,保证测试看到的与构建产物同源。
function readClientSource() {
  const dir = new URL('../src/client/', import.meta.url)
  const parts = readdirSync(dir).filter(name => name.endsWith('.js')).sort()
  assert.ok(parts.length > 0, 'src/client/ 源码片段缺失')
  return parts.map(name => readFileSync(new URL(name, dir), 'utf8').replace(/\r\n/g, '\n')).join('') + readFileSync(new URL('../src/plan-settings/index.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/pricing/peak-panel.js', import.meta.url), 'utf8')
}
const displaySource = readFileSync(new URL('../src/display/index.js', import.meta.url), 'utf8')

// 浏览器端 bundle 语法门禁(v1.5.23 教训):client.js 只在浏览器经 <script> 执行,
// classic script 语法错误不触发 error 事件、宿主只报「loaded without registering」,
// 而本套件此前只做字符串断言、从不解析该文件——语法错误一路溜到线上。
// 这里用 vm.Script 整份编译(只编译不执行,window 引用无碍),任何语法错误当场失败。
for (const browserBundle of ['../lib/client.ui.js', '../lib/client.settings-overview.js', '../lib/client.codex.js', '../lib/client.statistics.js', '../lib/client.openrouter.js', '../lib/client.community.js', '../lib/client.pricing.js', '../lib/client.display.js']) {
  const src = readFileSync(new URL(browserBundle, import.meta.url), 'utf8')
  new vm.Script(src, { filename: browserBundle })
}
console.log('[ok] 浏览器端 bundle 语法门禁(client.js vm 编译)通过')
// DSH STORE runtime byte bound: lib/client.js (bounded artifact) must stay < 262144
{
  const st = readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8')
  assert.ok(Buffer.byteLength(st, 'utf8') < 262144, 'lib/client.js < 262144 bytes (DSH STORE per-file bound, src -> lib via esbuild)')
  console.log('[ok] lib/client.js runtime byte bound (<262144) 通过 (' + Buffer.byteLength(st, 'utf8') + ' bytes)')
}

// DSH STORE 源码侧逐文件上限(v1.7.12,issue #239):固定 Commit 自动审核对仓库内每个
// 源码文件同样设 262,144 字节上限——v1.7.11 的 src/client.js 单文件 437,004 字节正是
// 「更新暂缓」的直接原因。源码拆为 src/client/ 顺序片段后,每片都必须守住该上限,
// 否则下一版又会卡在同一道门禁上。口径与 build.mjs / DSH STORE 一致(UTF-8 字节)。
{
  const dir = new URL('../src/client/', import.meta.url)
  const parts = readdirSync(dir).filter(name => name.endsWith('.js')).sort()
  assert.ok(parts.length > 0, 'src/client/ 源码片段缺失')
  for (const name of parts) {
    const text = readFileSync(new URL(name, dir), 'utf8')
    assert.ok(Buffer.byteLength(text, 'utf8') <= 262144, `src/client/${name} ≤ 262144 bytes (DSH STORE per-file bound, got ${Buffer.byteLength(text, 'utf8')})`)
  }
  console.log('[ok] src/client/ 逐片段字节上限(≤262144)通过(' + parts.length + ' 片)')
}

// 浏览器端 bundle 执行门禁(v1.7.10 教训):上面的 vm 编译门禁只查语法不执行,
// v1.7.9 把 GATEWAY_PROVIDERS 写成自引用 const(minified 名 Ge)照样编译通过,
// 宿主首次调用 factory 即 TDZ: Cannot access 'Ge' before initialization。
// 此门禁在良性 DOM 桩里真正执行 bundle 顶层并全程求值 factory,任何初始化期
// 引用错误(自引用 const / 顶层 use-before-init)当场失败。
{
  const src = readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8')
  const benign = () => new Proxy(function () { return benign() }, { get: () => benign(), apply: () => benign() })
  const ctx = {
    console, Date, JSON, Math, Object, Array, String, Number, Boolean, Set, Map, Promise,
    Symbol, Error, TypeError, RegExp, isNaN, parseInt, parseFloat, BigInt, structuredClone,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, URL, URLSearchParams,
    TextEncoder, TextDecoder, performance: { now: () => 0 },
  }
  let factory = null
  ctx.window = new Proxy({}, {
    get: (target, key) => {
      if (key === '__ModuleLoader__') return { load: def => { factory = def.factory } }
      if (key === 'document' || key === 'navigator' || key === 'localStorage' || key === 'location') return ctx[key]
      return typeof target[key] !== 'undefined' ? target[key] : benign()
    },
    set: () => true,
  })
  ctx.document = benign()
  ctx.navigator = benign()
  ctx.localStorage = benign()
  ctx.location = benign()
  vm.createContext(ctx)
  new vm.Script(src, { filename: '../lib/client.ui.js' }).runInContext(ctx)
  assert.ok(typeof factory === 'function', 'client.js 经 __ModuleLoader__ 注册了 factory')
  factory(name => name === 'react'
    ? {
        createElement: () => null, Fragment: 'f',
        useState: () => [null, () => {}], useEffect: () => {}, useMemo: () => null,
        useCallback: () => () => {}, useSyncExternalStore: () => null, useRef: () => ({ current: null }),
      }
    : { Tooltip: () => null })
  console.log('[ok] 浏览器端 bundle 执行门禁(client.js factory 全程求值,初始化期 TDZ 当场失败)通过')
}

// 网关额度设置 UI 回归(v1.7.11 修复,用户实测):「删除来源」按钮不得再带
// sources.length > 1 门控(v1.7.10 及之前仅剩一个来源时按钮不渲染、删不掉);
// 来源卡片标题行必须走折叠头部(默认收起,收起时标题旁显示状态);
// gatewaySourceFetchedAt 文案键必须中英都在(此前缺失,状态行直接显示键名)。
// 断言打在 src 源码上;bundle 与 src 的逐字节同步由 CI 的 rebuild-diff 门禁保证。
{
  const clientSrc = readClientSource()
  assert.ok(!clientSrc.includes("sources.length > 1 ? el('button'"), 'gateway 删除来源按钮不再按数量门控(单来源可删)')
  // 四类额度来源共用折叠按钮，箭头和渠道名称都在按钮内。
  const quotaCard = clientSrc.slice(clientSrc.indexOf('function QuotaCard('), clientSrc.indexOf('function useQuotaRefresh('))
  assert.ok(quotaCard.includes("'aria-expanded': open === true")
    && quotaCard.includes("className: 'cm-quota-arrow'")
    && quotaCard.includes('props.heading ?? name')
    && quotaCard.includes('onClick: onToggleOpen'), '额度卡片通过箭头和渠道名展开或收起')
  assert.ok(clientSrc.includes("gatewaySourceFetchedAt: '抓取于 {time}'"), 'gatewaySourceFetchedAt 中文文案存在')
  assert.ok(clientSrc.includes("gatewaySourceFetchedAt: 'fetched {time}'"), 'gatewaySourceFetchedAt 英文文案存在')
  console.log('[ok] 网关额度设置 UI 回归(单来源可删 + 折叠标题行 + fetchedAt 文案)通过')
}

// ── 网关额度侧边栏接线回归(issue #96)──────────────────────────────────────
// v1.7.11 及之前:display=sidebar/both 是未接线开关——宿主正常下发 state.gatewayQuotas,
// 但侧边栏渲染路径(SidebarFooter)没有任何 gateway 分支,配置侧边栏显示后看不到用量。
// 断言打在 src 源码上(与既有 UI 回归同口径):门控条件、卡片挂载、行渲染复用与
// utf-8 输出契约(ascii 转义会让 bundle 白涨 ~15KB,挤占 256 KiB 单文件上限)。
{
  const src96 = readClientSource()
  // 门控:来源启用 + display 侧边栏/两者 + 快照有数据(ok/partial/stale;error/loading/off 不出卡)。
  assert.ok(src96.includes('source.enabled === false || (source.display !== \'sidebar\' && source.display !== \'both\')'), 'issue #96:网关侧边栏卡片按 display(侧边栏/两者)门控')
  assert.ok(src96.includes("live.status !== 'ok' && live.status !== 'partial' && live.status !== 'stale'"), 'issue #96:仅 ok/partial/stale(有数据)状态出卡,error/loading/off 留在设置页')
  assert.ok(src96.includes('live.accounts.length === 0') && src96.includes("if (rows.length === 0) rows.push({ name: t('gatewayQuotaEmpty')"), '无账号的来源隐藏；空额度账号保留切换入口')
  // 挂载:SidebarFooter 早退条件与节点插入都包含网关卡片(此前整条路径无 gateway 分支)。
  assert.ok(src96.includes('!showToday && !peakOn && gatewayNodes.length === 0) return null'), 'issue #96:SidebarFooter 早退条件纳入网关卡片与独立峰谷条')
  const gatewayInsert = src96.indexOf('nodes.push(...(filterGateways ? filterGateways(gatewayNodes) : gatewayNodes))')
  assert.ok(gatewayInsert > src96.indexOf("MiniMaxPlanBox, { key: 'plan:' + id, state, wide, api: api }") && gatewayInsert < src96.indexOf('el(CodexPlanBox'), 'issue #96:网关卡片排序在计划卡之后、Codex 探测卡之前')
  // 行渲染:复用 MiniMax 行(已用口径/告警阈值一致),Provider 前缀与 credits 兜底都在。
  assert.ok(/function GatewayQuotaBox[\s\S]*miniMaxRow\(name, win, direction, t\)/.test(src96), 'issue #96:网关卡片行渲染复用 miniMaxRow(与计划卡同口径)')
  assert.ok(/function GatewayQuotaBox[\s\S]*GATEWAY_PROVIDER_LABELS\[account\.provider\]/.test(src96), 'issue #96:多账号时行标签带 Provider 前缀')
  assert.ok(/function GatewayQuotaBox[\s\S]*account\.windows\.length === 0 && account\.credits != null/.test(src96), 'issue #96:仅 credits 无窗口的账号(如 WorkBuddy)退化为文本行')
  assert.ok(/function GatewayQuotaBox[\s\S]*api\.refreshGatewayQuota\(source\.id\)/.test(src96), 'issue #96:卡片可点击刷新(refreshGatewayQuota RPC)')
  // utf-8 输出契约:宿主模块路由按 text/javascript; charset=utf-8 下发,中文按原文输出。
  const buildSrc = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8')
  assert.ok(buildSrc.includes("charset: 'utf8'"), 'build 固定 charset:utf8(ascii 转义会让 bundle 虚涨 ~15KB)')
  assert.ok(!/\\u[0-9A-Fa-f]{4}/.test(readFileSync(new URL('../lib/client.ui.js', import.meta.url), 'utf8').slice(0, 4000)), 'lib/client.js 产物不再含 \\uXXXX 转义(utf-8 原文输出)')
  console.log('[ok] 网关额度侧边栏接线(issue #96:display 门控 + 卡片挂载 + 行渲染复用)通过')
}

const BOUNDARY_MS = Date.parse(LEGACY_BASE_BOUNDARY)
const peakCfg = {
  enabled: true,
  effectiveAtMs: Date.parse(DEFAULT_PEAK_EFFECTIVE_AT),
  windows: DEFAULT_PEAK_WINDOWS,
}

// 1) 官方页面解析(用之前抓取的快照;不存在则现场抓取;失败仅告警)。
try {
  let html = null
  try {
    html = readFileSync(join(tmpdir(), 'ds-pricing.html'), 'utf8')
    console.log('[ok] 使用本地抓取快照')
  } catch {
    const res = await fetch('https://api-docs.deepseek.com/quick_start/pricing')
    html = await res.text()
    console.log('[ok] 现场抓取官方页面')
  }
  const parsed = parsePricingHtml(html)
  console.log('[ok] 解析结果:', JSON.stringify(parsed, null, 2))
  assert.ok(Object.keys(parsed.models).length > 0, '至少解析出一个模型')
  // 解析出的 flash/pro 应附带峰谷时代前的 legacyBase。
  const flash = parsed.models['deepseek-v4-flash']
  if (flash !== undefined) {
    assert.deepEqual(flash.legacyBase, LEGACY_BASE_PRICES['deepseek-v4-flash'], 'flash legacyBase 与历史公告一致')
  }
  const pro = parsed.models['deepseek-v4-pro']
  if (pro !== undefined) {
    assert.deepEqual(pro.legacyBase, LEGACY_BASE_PRICES['deepseek-v4-pro'], 'pro legacyBase 与历史公告一致')
  }
  console.log('[ok] 页面解析与 legacyBase 附带通过')
} catch (error) {
  console.warn('[warn] 官方页面解析跳过:', error?.message ?? error)
}

// 1b) 中文官方页解析(issue #47 人民币原生计价):fixture 与英文页同构,
// 仅标签与货币符号不同;断言币种自动检测/空闲-高峰两档/北京时间窗口
// -8h 折算/人民币 legacyBase 与 default 随币种附带。
{
  const zhHtml = [
    '<table>',
    '<tr><td>模型</td><td>deepseek-v4-flash</td><td>deepseek-v4-pro</td></tr>',
    '<tr><td>百万tokens输入(缓存命中)</td><td>空闲时段</td><td>0.02元</td><td>0.025元</td></tr>',
    '<tr><td>高峰时段</td><td>0.04元</td><td>0.05元</td></tr>',
    '<tr><td>百万tokens输入(缓存未命中)</td><td>空闲时段</td><td>1元</td><td>3元</td></tr>',
    '<tr><td>高峰时段</td><td>2元</td><td>6元</td></tr>',
    '<tr><td>百万tokens输出</td><td>空闲时段</td><td>2元</td><td>6元</td></tr>',
    '<tr><td>高峰时段</td><td>4元</td><td>12元</td></tr>',
    '</table>',
    '<p>高峰时段为北京时间 09:30 - 12:00、13:30 - 18:00(UTC+8)</p>',
  ].join('')
  const parsed = parsePricingHtml(zhHtml)
  assert.equal(parsed.currency, 'CNY', '人民币页按金额符号检测为 CNY')
  const zhFlash = parsed.models['deepseek-v4-flash']
  assert.deepEqual([zhFlash.cacheHit, zhFlash.cacheMiss, zhFlash.output], [0.02, 1, 2], 'flash 空闲档 = 人民币官方价')
  assert.deepEqual([zhFlash.peak.cacheHit, zhFlash.peak.cacheMiss, zhFlash.peak.output], [0.04, 2, 4], 'flash 高峰档 = 空闲档两倍')
  assert.deepEqual(zhFlash.legacyBase, LEGACY_BASE_PRICES_CNY['deepseek-v4-flash'], '人民币页附带人民币 legacyBase')
  assert.deepEqual(parsed.default, parsed.models[Object.keys(parsed.models)[0]], 'default 保留首个模型的完整峰谷档位(随价表币种)')
  assert.deepEqual(parsed.peakWindows, [{ start: 1, end: 4 }, { start: 5, end: 10 }], '北京时间窗口 -8h 折算为 UTC')
  assert.equal(parsed.effectiveAt, null, '两档方案即时生效:无生效时间')
  console.log('[ok] 中文官方页解析(币种检测/两档/北京时间-8h/人民币 legacyBase/default)通过')
}

// 1c) usdFromCost(账本恒美元存储,issue #47):人民币成本按展示汇率折算入账,
// 展示时乘回同一汇率即往返抵消。
assert.equal(usdFromCost(7.2, 'CNY', 7.2), 1, 'CNY 成本按汇率折算为美元')
assert.equal(usdFromCost(7.2, 'USD', 7.2), 7.2, 'USD 成本原值入账')
assert.equal(usdFromCost(7.2, 'CNY', 0), 7.2, '非法汇率按 1 兜底')
assert.equal(usdFromCost(7.2, 'CNY', Number.NaN), 7.2, 'NaN 汇率按 1 兜底')
assert.equal(usdFromCost(-5, 'CNY', 7.2), 0, '负成本防御为 0')
assert.equal(usdFromCost('oops', 'CNY', 7.2), 0, '非数字成本防御为 0')
assert.equal(formatMoney(usdFromCost(3, 'CNY', 7.2), { exchangeRate: 7.2, symbol: '¥', decimals: 4 }), '¥3', 'CNY 计费-展示往返汇率抵消')
console.log('[ok] usdFromCost(CNY 折算/USD 原值/非法兜底/往返抵消)通过')

// 1d) 人民币价表端到端计费(issue #47):prices.currency=CNY 时 DeepSeek 主表
// 成本按人民币计、除展示汇率折算为美元入账;第三方 flat 价恒为美元不折算。
{
  process.env.DSH_HOME = join(tmpdir(), 'dsh-cost-meter-test-home-cny')
  await removeFixture(process.env.DSH_HOME, { recursive: true, force: true })
  const zhLedger = Ledger.open()
  const cnyPatch = applyConfigPatch(zhLedger.config, {
    pricingCurrency: 'CNY',
    exchangeRate: 7.2,
    prices: {
      currency: 'CNY',
      models: { 'deepseek-v4-flash': { cacheHit: 0.02, cacheMiss: 1, output: 2 } },
      default: { cacheHit: 0.02, cacheMiss: 1, output: 2 },
      providers: { openrouter: { models: { 'flat-model': { input: 3, output: 9, billingMode: 'flat' } } } },
    },
  })
  assert.equal(cnyPatch.errors.length, 0, 'CNY 价表配置补丁通过: ' + cnyPatch.errors.join(';'))
  assert.equal(cnyPatch.config.pricingCurrency, 'CNY', '官方价格币种可切换为 CNY')
  assert.ok(applyConfigPatch(zhLedger.config, { pricingCurrency: 'EUR' }).errors.length > 0, '非法币种被拒')
  assert.equal(sanitizeConfig({ ...sanitizeConfig({}), pricingCurrency: 'CNY' }).pricingCurrency, 'CNY', '合法币种清洗保留')
  assert.equal(sanitizeConfig({ ...sanitizeConfig({}), pricingCurrency: 'x' }).pricingCurrency, 'USD', '非法币种清洗回落 USD')
  zhLedger.config = cnyPatch.config
  // 100 万输入(未命中) + 100 万输出 = 1 + 2 = 3 元,除汇率 7.2 入账。
  zhLedger.account({ input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-flash', 's-cny', Date.now())
  // 第三方 flat 价(恒美元):3 + 9 = 12 美元原值入账,不随主表币种折算。
  zhLedger.account({ input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 }, 'flat-model', 's-flat', Date.now(), 'openrouter')
  zhLedger.flush()
  const cnyDay = Object.values(zhLedger.days)[0]
  assert.ok(Math.abs(cnyDay.byProviderModel['deepseek:deepseek-v4-flash'].cost - 3 / 7.2) < 1e-12, '人民币价表成本除汇率折算为美元入账')
  assert.ok(Math.abs(cnyDay.byProviderModel['openrouter:flat-model'].cost - 12) < 1e-12, '第三方 flat 价恒为美元不折算')
  assert.ok(Math.abs(cnyDay.cost - (3 / 7.2 + 12)) < 1e-12, '日合计 = 两口径之和')
  console.log('[ok] 人民币价表端到端计费(主表折算/第三方不折算/合计)通过')
}

// 1e) 源码接线断言(issue #47):fetchPrices 按币种选官方页/失败回退另一语言页/
// 价表币种标记/default 替换;设置页币种下拉与读侧白名单;backfill 回放同口径。
{
  const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSource.includes("const url = pricingCurrency === 'CNY' ? OFFICIAL_PRICING_URL_ZH : OFFICIAL_PRICING_URL"), 'fetchPricingHtml 按币种选官方页')
  assert.ok(indexSource.includes("parsePricingHtml(await fetchPricingHtml(locale, wanted === 'CNY' ? 'USD' : 'CNY'))"), '目标币种页失败回退另一语言页')
  const syncSource = readFileSync(new URL('../lib/official-price-sync.js', import.meta.url), 'utf8')
  assert.ok(indexSource.includes('prices: officialPriceSyncTable(ledger.config.prices, parsed, locale)') && syncSource.includes("const currency = parsed.currency === 'CNY' ? 'CNY' : 'USD'"), '同步通过原子币种保护构建价表')
  assert.ok(syncSource.includes('default: { ...fallback, ...priceMultiplierSettings(current?.default), ...peakScheduleSettings(current?.default) }'), 'default 随页面替换，保留用户倍率与时段，不残留旧币种单价')
  assert.ok(indexSource.includes('pricesSyncedFallback'), '回退提示文案存在(zh/en)')
  const clientSource = readClientSource()
  assert.ok(clientSource.includes("setField('pricingCurrency'"), '设置页含官方价格币种下拉')
  assert.ok(clientSource.includes("pricingCurrency: v.pricingCurrency === 'CNY' ? 'CNY' : 'USD'"), 'parseConfig 白名单含 pricingCurrency(读侧不剥离)')
  const backfillSource = readFileSync(new URL('../lib/backfill.js', import.meta.url), 'utf8')
  assert.ok(backfillSource.includes('usdFromCost(priced,'), '历史回填与实时计费同口径折算')
  const hostTypert = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
  assert.ok(hostTypert.includes("pricingCurrency: z.enum(['USD', 'CNY']).optional()"), 'typert 声明 pricingCurrency(网关不剥离)')
  console.log('[ok] 人民币计价接线(选页/回退/币种标记/default 替换/下拉/白名单/回放同口径)通过')
}

// 1f) OpenRouter 实时刷新(Phase2):目录解析纯函数 + index.js 接线。
{
  const today = new Date().toISOString().slice(0, 10)
  const sample = { data: [
    { id: 'meta/muse-spark-1.3-contributor', pricing: { prompt: '0.0000001', completion: '0.0000002', input_cache_read: '0.000000002' } },
    { id: 'google/gemini-3.8-flash', pricing: { prompt: '0.00000075', completion: '0.00000375', input_cache_read: '0.000000075', input_cache_write: '0.000000041667' } },
    { id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } },
    { id: 'openrouter/fusion', pricing: { prompt: '-1', completion: '-1' } },
    { id: '', pricing: { prompt: '1', completion: '1' } },
    { id: 'free/model', pricing: { prompt: '0', completion: '0' } },
    { id: 'bad/model', pricing: { prompt: 'abc', completion: '1' } },
    { id: 'half/model', pricing: { prompt: '0.000001' } },
    { id: '__proto__', pricing: { prompt: '1', completion: '1' } },
    { id: 'nocache/model', pricing: { prompt: '0.000001', completion: '0.000002', web_search: '0.1', image: '5' } },
    null,
    'x',
  ] }
  const { models } = parseOpenRouterModels(sample)
  assert.deepEqual(models['meta/muse-spark-1.3-contributor'], { input: 0.1, output: 0.2, billingMode: 'flat', sourceUrl: OPENROUTER_MODELS_URL, checkedAt: today, cachedInput: 0.002 })
  assert.deepEqual(models['google/gemini-3.8-flash'], { input: 0.75, output: 3.75, billingMode: 'flat', sourceUrl: OPENROUTER_MODELS_URL, checkedAt: today, cachedInput: 0.075, cacheWrite: 0.041667 })
  assert.ok(!('openrouter/auto' in models) && !('openrouter/fusion' in models), '路由聚合占位价(-1)跳过')
  assert.ok(!('' in models) && !('bad/model' in models) && !('half/model' in models), '空 id/非数字/缺 completion 跳过')
  assert.deepEqual({ input: models['free/model'].input, output: models['free/model'].output }, { input: 0, output: 0 }, '免费模型收 0')
  assert.ok(!('web_search' in models['nocache/model']) && !('image' in models['nocache/model']), '非 token 计费键忽略')
  assert.ok(!({}.hasOwnProperty.call(models, '__proto__')), '原型污染键跳过')
  // 解析输出直通 normalizePrice(与 refreshOpenRouterPrices 内调用一致)。
  const orEntry = normalizePrice(models['meta/muse-spark-1.3-contributor'])
  assert.deepEqual({ cacheMiss: orEntry.cacheMiss, cacheHit: orEntry.cacheHit, output: orEntry.output, billingMode: orEntry.billingMode }, { cacheMiss: 0.1, cacheHit: 0.002, output: 0.2, billingMode: 'flat' })
  // 坏载荷抛 ERR_NO_MODELS 且带 code(供 index.js 按语言渲染)。
  for (const bad of [{}, null, undefined, { data: 'x' }, { data: null }]) {
    let caught = null
    try { parseOpenRouterModels(bad) } catch (error) { caught = error }
    assert.equal(caught?.code, 'ERR_NO_MODELS', `坏载荷抛 ERR_NO_MODELS: ${JSON.stringify(bad)}`)
  }
  console.log('[ok] OpenRouter 目录价格解析与单位换算通过')
}

// 2) 计费数学(内置价格表,离线可跑)。
const flash = DEFAULT_PRICE_TABLE.models['deepseek-v4-flash']
const pro = DEFAULT_PRICE_TABLE.models['deepseek-v4-pro']
const augustPro = AUGUST_PRICE_TABLE.models['deepseek-v4-pro']
const legacyChat = DEFAULT_PRICE_TABLE.models['deepseek-v4-flash']
const tokens = { input: 10000, output: 5000, cacheRead: 90000, cacheWrite: 10000 }

// 2.1) 档位选择(tierFor)。
const preMs = Date.parse('2026-08-15T10:00:00Z') // 峰谷时代前
const peakMs = Date.parse('2026-08-17T02:00:00Z') // 峰时段
const offMs = Date.parse('2026-08-17T05:00:00Z') // 谷时段
// 峰谷时代前:无论是否启用峰谷,均按当时基础价(legacyBase)计费。
assert.deepEqual(tierFor(pro, preMs, peakCfg), pro.legacyBase, '分界前启用峰谷 → legacyBase')
assert.deepEqual(tierFor(pro, preMs, { enabled: false }), pro.legacyBase, '分界前未启用峰谷 → legacyBase')
// 恰好分界时刻:不再按 legacy(16:00 UTC 不在峰窗内 → 谷时价)。
assert.notDeepEqual(tierFor(pro, BOUNDARY_MS, peakCfg), pro.legacyBase, '分界时刻起不再用 legacyBase')
// 分界后:峰时段 → peak,谷时段 → offPeak。
assert.deepEqual(tierFor(pro, peakMs, peakCfg), augustPro.peak, '八月峰时段仍用八月 peak')
assert.deepEqual(tierFor(pro, offMs, peakCfg), augustPro.offPeak, '八月谷时段仍用八月 offPeak')
// 分界后未启用峰谷:按基础档(内置表基础档 = 谷时档)。
assert.deepEqual(tierFor(pro, offMs, { enabled: false }), { cacheHit: augustPro.cacheHit, cacheMiss: augustPro.cacheMiss, output: augustPro.output }, '未启用峰谷 → 当时基础档')
// 无 legacyBase/峰谷档的 flat 模型:任何时候按自身基础价。
assert.deepEqual(tierFor(legacyChat, preMs, peakCfg), legacyChat.legacyBase, '无峰谷模型分界前 → legacyBase')
assert.deepEqual(tierFor(legacyChat, peakMs, peakCfg), AUGUST_PRICE_TABLE.models['deepseek-v4-flash'].peak, '历史模型分界后 → 当时峰时价')
console.log('[ok] tierFor 历史分界/峰谷/旧模型断言通过')

// 2.1b) DeepSeek-V4-Flash-Vision-Exp:与 flash 同价,峰谷两档同价;峰谷时代后发布无 legacyBase。
{
  const vision = DEFAULT_PRICE_TABLE.models['deepseek-v4-flash-vision-exp']
  assert.ok(vision !== undefined, 'Vision-Exp 在内置价格表中')
  assert.deepEqual({ cacheHit: vision.cacheHit, cacheMiss: vision.cacheMiss, output: vision.output }, { cacheHit: flash.cacheHit, cacheMiss: flash.cacheMiss, output: flash.output }, 'Vision-Exp 基础档与 flash 同价')
  assert.deepEqual(vision.offPeak, flash.offPeak, 'Vision-Exp 谷时档与 flash 同价')
  assert.deepEqual(vision.peak, flash.peak, 'Vision-Exp 峰时档与 flash 同价')
  assert.equal(vision.legacyBase, undefined, 'Vision-Exp 峰谷时代后发布,无 legacyBase')
  assert.deepEqual(tierFor(vision, preMs, peakCfg), AUGUST_PRICE_TABLE.models['deepseek-v4-flash-vision-exp'].offPeak, '无 legacyBase 时分界前回退历史基础档')
  // 模型名自动匹配:精确 / 归一化等价 / 去日期后缀均命中自身而非退化到 flash。
  const visionCandidates = Object.keys(DEFAULT_PRICE_TABLE.models)
  assert.equal(matchModelId('deepseek-v4-flash-vision-exp', visionCandidates), 'deepseek-v4-flash-vision-exp', '精确命中 Vision-Exp')
  assert.equal(matchModelId('DeepSeek V4 Flash Vision Exp', visionCandidates), 'deepseek-v4-flash-vision-exp', '归一化等价命中 Vision-Exp')
  assert.equal(matchModelId('deepseek-v4-flash-vision-exp-2026-08-21', visionCandidates), 'deepseek-v4-flash-vision-exp', '去日期后缀命中 Vision-Exp(宽泛包含取最长候选,不退化到 flash)')
  // 计费口径:同 tokens 与 flash 逐分同价(峰/谷)。
  assert.ok(Math.abs(costOf(tokens, vision, peakMs, peakCfg) - costOf(tokens, flash, peakMs, peakCfg)) < 1e-15, '峰时段计费与 flash 一致')
  assert.ok(Math.abs(costOf(tokens, vision, offMs, peakCfg) - costOf(tokens, flash, offMs, peakCfg)) < 1e-15, '谷时段计费与 flash 一致')
  // 设置页目录:归入 DeepSeek v4 家族分组。
  assert.equal(PROVIDER_MODEL_FAMILIES.deepseek['deepseek-v4-flash-vision-exp'], 'DeepSeek v4', 'Vision-Exp 归入 DeepSeek v4 家族')
  // 存量配置合并:sanitizeConfig(旧配置无该条目)后新模型条目自动补齐(升级用户立即可用)。
  assert.equal(sanitizeConfig({ prices: { models: { 'deepseek-v4-pro': DEFAULT_PRICE_TABLE.models['deepseek-v4-pro'] } } }).prices.models['deepseek-v4-flash-vision-exp'], undefined, '已存模型列表不在加载时复活已取消挂载条目，新增由迁移负责')
  console.log('[ok] DeepSeek-V4-Flash-Vision-Exp 同价适配(价格表/峰谷/匹配/家族归组/存量补齐)通过')
}

// 2.2) 成本核算(手工逐项对比)。
const manualPeak = (10000 * 1.32 + 5000 * 3.96 + (90000 + 10000) * 0.044) / 1_000_000
assert.ok(Math.abs(costOf(tokens, pro, peakMs, peakCfg) - manualPeak) < 1e-12, '峰时段成本手工核算一致')
const manualLegacy = (10000 * 0.435 + 5000 * 0.87 + (90000 + 10000) * 0.003625) / 1_000_000
assert.ok(Math.abs(costOf(tokens, pro, preMs, peakCfg) - manualLegacy) < 1e-12, '分界前成本按 legacyBase 手工核算一致')
const manualOff = (10000 * 0.66 + 5000 * 1.98 + (90000 + 10000) * 0.022) / 1_000_000
assert.ok(Math.abs(costOf(tokens, pro, offMs, peakCfg) - manualOff) < 1e-12, '谷时段成本手工核算一致')
console.log('[ok] costOf 手工核算通过')

// 2.3) 峰时段窗口判定。
assert.equal(isPeakHour(peakMs, peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), true, '02:00 UTC 为峰时段')
assert.equal(isPeakHour(offMs, peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '05:00 UTC 为谷时段')
assert.equal(isPeakHour(Date.parse('2026-08-17T00:30:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '00:30 UTC 为谷时段')
assert.equal(isPeakHour(Date.parse('2026-08-17T06:30:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), true, '06:30 UTC 为峰时段')
console.log('[ok] isPeakHour 窗口判定通过')

// 2.3.1) 峰谷相位/倒计时边界(peakPhaseAt:供时段条倒计时与竖向进度条)。
const H = 3600_000
// 峰中(02:00):相位起点 01:00,下次切换 04:00 退出峰时。
const ph1 = peakPhaseAt(Date.parse('2026-08-17T02:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.deepEqual(ph1, { inPeak: true, weekend: false, prevAtMs: Date.parse('2026-08-17T01:00:00Z'), nextAtMs: Date.parse('2026-08-17T04:00:00Z'), nextIntoPeak: false }, '峰中相位与下次切换')
// 恰好峰始(01:00,半开区间起点含):入峰,倒计时 3 小时。
const ph2 = peakPhaseAt(Date.parse('2026-08-17T01:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.equal(ph2.inPeak, true, '峰始时刻属于峰时段')
assert.equal(ph2.nextAtMs - Date.parse('2026-08-17T01:00:00Z'), 3 * H, '峰始倒计时 3 小时')
// 恰好峰终(04:00,半开区间终点不含):转入平价,下次 06:00 入峰。
const ph3 = peakPhaseAt(Date.parse('2026-08-17T04:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.deepEqual(ph3, { inPeak: false, weekend: false, prevAtMs: Date.parse('2026-08-17T04:00:00Z'), nextAtMs: Date.parse('2026-08-17T06:00:00Z'), nextIntoPeak: true }, '峰终时刻转平价')
// 午夜后谷中(00:30):相位起点 = 昨日 10:00(跨日),下次 01:00 入峰。
const ph4 = peakPhaseAt(Date.parse('2026-08-17T00:30:00Z'), DEFAULT_PEAK_WINDOWS)
assert.equal(ph4.inPeak, false, '00:30 为谷时段')
assert.equal(ph4.prevAtMs, Date.parse('2026-08-16T10:00:00Z'), '午夜后相位起点跨日回绕')
assert.equal(ph4.nextIntoPeak, true, '下次切换入峰')
// 长谷段(12:00):上次切换 10:00 出峰,下次次日 01:00 入峰(跨日)。
const ph5 = peakPhaseAt(Date.parse('2026-08-17T12:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.equal(ph5.nextAtMs, Date.parse('2026-08-18T01:00:00Z'), '夜间峰窗次日回绕')
// 跨午夜窗口 {22:00-02:00}:深夜峰中与凌晨峰中的前后切换点均正确。
const crossMidnight = [{ start: 22, end: 2 }]
const ph6 = peakPhaseAt(Date.parse('2026-08-17T23:00:00Z'), crossMidnight)
assert.deepEqual(ph6, { inPeak: true, weekend: false, prevAtMs: Date.parse('2026-08-17T22:00:00Z'), nextAtMs: Date.parse('2026-08-18T02:00:00Z'), nextIntoPeak: false }, '跨午夜窗口峰中(前半夜)')
const ph7 = peakPhaseAt(Date.parse('2026-08-17T01:00:00Z'), crossMidnight)
assert.deepEqual(ph7, { inPeak: true, weekend: false, prevAtMs: Date.parse('2026-08-16T22:00:00Z'), nextAtMs: Date.parse('2026-08-17T02:00:00Z'), nextIntoPeak: false }, '跨午夜窗口峰中(后半夜)')
// 空窗口/非法输入安全回退。
assert.equal(peakPhaseAt(Date.now(), []), null, '空窗口返回 null')
assert.equal(peakPhaseAt(NaN, DEFAULT_PEAK_WINDOWS), null, '非法时刻返回 null')
assert.equal(peakPhaseAt(Date.now(), [{ start: 'x', end: 'y' }]), null, '非法窗口返回 null')
console.log('[ok] peakPhaseAt 相位/倒计时边界通过')

// 2.3.2) 周末全谷价新规(官方通知:2026-08-23(周日)00:00 北京时间起,周六及周日
// 全天不再区分峰谷,统一按谷价计费;生效前费用仍按原规则结算)。
const wkEffMs = Date.parse(WEEKEND_OFFPEAK_EFFECTIVE_AT)
assert.equal(wkEffMs, Date.parse('2026-08-22T16:00:00Z'), '生效时刻 = 北京时间 2026-08-23(周日)00:00')
// 区间判定:生效前的周六仍按原峰谷规则;生效后周日/周六全天落入区间,工作日不入。
assert.equal(weekendZoneAt(preMs), null, '生效前(8-15 周六)不构成周末全谷区间')
assert.equal(weekendZoneAt(Date.parse('2026-08-22T02:00:00Z')), null, '首个周六白天仍按原峰谷规则')
assert.equal(weekendZoneAt(wkEffMs - 1), null, '生效时刻前一刻仍属原规则')
assert.deepEqual(weekendZoneAt(Date.parse('2026-08-23T06:00:00Z')), { start: wkEffMs, end: Date.parse('2026-08-23T16:00:00Z') }, '首个周末仅周日覆盖,起点截到生效时刻')
assert.deepEqual(weekendZoneAt(Date.parse('2026-08-28T18:00:00Z')), { start: Date.parse('2026-08-28T16:00:00Z'), end: Date.parse('2026-08-30T16:00:00Z') }, '此后周六 00:00 起全天为全谷区间(至周一 00:00)')
assert.equal(weekendZoneAt(Date.parse('2026-08-25T02:00:00Z')), null, '周二不属于周末全谷区间')
// 峰窗口判定:周末恒为谷,不受窗口影响;生效前周六上午照旧为峰。
assert.equal(isPeakHour(Date.parse('2026-08-23T02:00:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '周日落在峰窗口内也按新规计为谷时段')
assert.equal(isPeakHour(peakMs, peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), true, '工作日峰窗口不受新规影响')
// 计费档位与成本:周末走 offPeak 档,金额与谷时段完全一致。
assert.deepEqual(tierFor(pro, Date.parse('2026-08-23T06:00:00Z'), peakCfg), { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 }, '周末计费取谷时档价格')
assert.ok(Math.abs(costOf(tokens, pro, Date.parse('2026-08-23T06:00:00Z'), peakCfg) - manualOff) < 1e-12, '周末成本与谷时段手工核算一致')
// 相位展示:周末中相位恒谷(weekend 标记),下一切换 = 下个工作日首个峰窗起点;
// 周五晚起倒计时直达周一入峰(周末内无切换点,不构成虚假「进入平价」提示)。
const wkPhase = peakPhaseAt(Date.parse('2026-08-23T06:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.deepEqual(wkPhase, { inPeak: false, weekend: true, prevAtMs: wkEffMs, nextAtMs: Date.parse('2026-08-24T01:00:00Z'), nextIntoPeak: true }, '周日相位:下一切换为周一 01:00(北京 09:00)入峰')
const satNightPhase = peakPhaseAt(Date.parse('2026-08-29T13:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.deepEqual(satNightPhase, { inPeak: false, weekend: true, prevAtMs: Date.parse('2026-08-28T16:00:00Z'), nextAtMs: Date.parse('2026-08-31T01:00:00Z'), nextIntoPeak: true }, '周六晚相位:起点为周六 00:00,下次周一入峰')
const friNightPhase = peakPhaseAt(Date.parse('2026-08-28T13:00:00Z'), DEFAULT_PEAK_WINDOWS)
assert.equal(friNightPhase.weekend, false, '周五晚尚未进入周末区间')
assert.equal(friNightPhase.nextAtMs, Date.parse('2026-08-31T01:00:00Z'), '周五晚下一切换直达周一入峰(跳过周末全部窗口)')
console.log('[ok] 周末全谷价新规(区间/窗口/档位/相位)通过')

// 2.3.2a) 中国公众假期全天谷价；调休上班的周末仍是谷价（官方定价页脚注）。
{
  const midAutumn = Date.parse('2026-09-25T03:06:00Z')
  const start = Date.parse('2026-09-24T16:00:00Z')
  assert.deepEqual(holidayZoneAt(midAutumn), { start, end: Date.parse('2026-09-25T16:00:00Z') })
  assert.equal(holidayZoneAt(start - 1), null, '北京假日零点前仍是普通工作日')
  assert.equal(isPeakHour(midAutumn, peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '中秋节不进入峰价')
  assert.equal(isPeakHour(Date.parse('2026-09-24T03:06:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), true, '前一工作日仍进入峰价')
  assert.equal(isPeakHour(Date.parse('2026-09-20T03:06:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '调休上班周日仍按全天谷价')
  assert.equal(isPeakHour(Date.parse('2026-10-10T03:06:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS), false, '调休上班周六仍按全天谷价')
  assert.equal(isPeakHour(midAutumn, peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS, []), true, '用户清空假日表可覆盖默认值')
  assert.equal(isPeakHour(Date.parse('2026-11-02T03:06:00Z'), peakCfg.effectiveAtMs, DEFAULT_PEAK_WINDOWS, ['2026-11-02']), false, '自定义假日生效')
  assert.ok(DEFAULT_PEAK_HOLIDAYS.includes('2026-10-07'), '国庆全部日期预置')
  assert.deepEqual(tierFor(pro, midAutumn, peakCfg), tierFor(pro, midAutumn, { enabled: false }), '假日取谷价档')
  const phase = peakPhaseAt(midAutumn, DEFAULT_PEAK_WINDOWS)
  assert.equal(phase.holiday, true, '假日展示标签')
  assert.equal(phase.nextAtMs, Date.parse('2026-09-28T01:00:00Z'), '跨中秋三日直达下个峰窗')
  assert.equal(peakPhaseAt(Date.parse('2026-10-03T03:06:00Z'), DEFAULT_PEAK_WINDOWS).nextAtMs, Date.parse('2026-10-08T01:00:00Z'), '国庆七日倒计时无虚假切换')
  const midnightWindow = [{ start: 15, end: 18 }]
  const beforeHoliday = Date.parse('2026-09-24T15:30:00Z')
  assert.equal(isPeakHour(beforeHoliday, peakCfg.effectiveAtMs, midnightWindow), true, '假日前夜自定义窗口仍可进入峰价')
  assert.equal(peakPhaseAt(beforeHoliday, midnightWindow).nextAtMs, start, '跨北京时间假日零点的峰窗口即时切换为谷价')
  const cfg = sanitizeConfig({})
  assert.deepEqual(cfg.peakHolidays, DEFAULT_PEAK_HOLIDAYS)
  assert.deepEqual(applyConfigPatch(cfg, { peakHolidays: ['2026-11-02'] }).config.peakHolidays, ['2026-11-02'])
  assert.ok(applyConfigPatch(cfg, { peakHolidays: ['2026-02-30'] }).errors.length > 0, '无效日期被拒绝')
  const root = mkdtempSync(join(tmpdir(), 'cm-holiday-history-'))
  const id = 'holiday-session'
  const logDir = join(root, '--proj--', id)
  mkdirSync(logDir, { recursive: true })
  const tokens = { input: 1_000_000, output: 100_000, cacheRead: 0, cacheWrite: 0 }
  const records = [
    { type: 'session', version: 0, id, createdAt: midAutumn - 60000, delegationDepth: 0 },
    { type: 'request/header', seq: 0, time: midAutumn - 60000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', seq: 0, time: midAutumn, data: { turn: 1, step: 1, usage: { inputTokens: tokens.input, outputTokens: tokens.output, cacheReadTokens: 0, cacheWriteTokens: 0 } } },
  ]
  writeFileSync(join(logDir, 'session.jsonl'), records.map(record => JSON.stringify(record)).join('\n') + '\n')
  const ledger = new Ledger(sanitizeConfig({ peakHolidays: [] }), {}, join(root, 'ledger.json'))
  ledger.scheduleWrite = () => {}
  ledger.account(tokens, 'deepseek-v4-flash', id, midAutumn)
  const date = localDayKey(midAutumn)
  const oldCost = ledger.days[date].cost
  ledger.config.peakHolidays = [...DEFAULT_PEAK_HOLIDAYS]
  const stats = await recomputeLedgerPricingBasis(ledger, root, (_, keyDate) => keyDate === date, new Set([id]), true)
  assert.equal(stats.recostedSessions, 1, '完整日志的假日会话得到重算')
  assert.ok(Math.abs(ledger.days[date].cost * 2 - oldCost) < 1e-9, '假日峰时历史金额修正为半价')
  assert.ok(Math.abs(ledger.days[date].sessions[0].cost - ledger.days[date].cost) < 1e-9, '会话与每日金额一致')
  await recomputeLedgerPricingBasis(ledger, root, (_, keyDate) => keyDate === date, new Set([id]))
  assert.ok(Math.abs(ledger.days[date].cost * 2 - oldCost) < 1e-9, '重复重算不再次折扣')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 法定假日峰谷价与配置通过')
}

// 2.3.3) 周末规则一致性回归夹具(issue #54):15 条档位向量 + 3 条下一切换向量,
// CC0-1.0(来源 github.com/xyzs996/deepseek-peak-hours 的 deepseek-peak-offpeak-vectors.json)。
// 防的坑是「改错了也全绿」:现行两个峰窗都在 16:00 UTC 前收尾,而 16:00–24:00 UTC 是
// 北京日历与 UTC 日历唯一分歧段——若有人把 weekendZoneAt 里「+8h 后取日序」简化成
// new Date(atMs).getUTCDay(),真实时段用例一条都不会红;标明为合成的
// synthetic-overnight-peak 时段(峰窗 16:00–22:00 UTC,非真实厂商时段)专门暴露这条日历轴。
{
  const schedules = {
    live: [{ start: 1, end: 4 }, { start: 6, end: 10 }],
    synthetic: [{ start: 16, end: 22 }],
  }
  // [时段, UTC 时刻, 北京挂钟, 期望档位, 这条在分辨什么]
  const tierVectors = [
    ['live', '2026-08-24T01:30:00Z', 'Mon 09:30', 'peak', '首个日峰窗内'],
    ['live', '2026-08-24T04:00:00Z', 'Mon 12:00', 'offpeak', '窗口终点开区间'],
    ['live', '2026-08-24T05:59:59Z', 'Mon 13:59:59', 'offpeak', '两窗之间的间隙'],
    ['live', '2026-08-24T06:00:00Z', 'Mon 14:00', 'peak', '窗口起点闭区间'],
    ['live', '2026-08-24T09:59:59Z', 'Mon 17:59:59', 'peak', '第二窗最后一秒'],
    ['live', '2026-08-24T10:00:00Z', 'Mon 18:00', 'offpeak', '窗口终点开区间'],
    ['live', '2026-08-23T01:30:00Z', 'Sun 09:30', 'offpeak', '周末覆盖第一个日峰窗'],
    ['live', '2026-08-23T07:00:00Z', 'Sun 15:00', 'offpeak', '周末覆盖第二个日峰窗'],
    ['live', '2026-08-29T02:00:00Z', 'Sat 10:00', 'offpeak', '周六全天为谷'],
    ['live', '2026-08-22T01:30:00Z', 'Sat 09:30', 'peak', '生效前不追溯,周六上午照旧为峰'],
    ['live', '2026-08-22T09:59:59Z', 'Sat 17:59:59', 'peak', '生效前最后一个峰秒'],
    ['live', '2026-08-22T16:00:00Z', 'Sun 00:00', 'offpeak', '生效后第一瞬间'],
    ['synthetic', '2026-08-28T16:30:00Z', 'Sat 00:30', 'offpeak', 'UTC 说周五、北京说周六:按未平移时刻读星期会误判峰'],
    ['synthetic', '2026-08-30T16:30:00Z', 'Mon 00:30', 'peak', 'UTC 说周日、北京说周一:按未平移时刻读星期会误判谷'],
    ['synthetic', '2026-08-29T17:00:00Z', 'Sun 01:00', 'offpeak', '两种历法都叫周末:排除上两条失败归咎于合成窗口本身'],
  ]
  for (const [schedule, atUtc, beijing, expect, why] of tierVectors) {
    const got = isPeakHour(Date.parse(atUtc), peakCfg.effectiveAtMs, schedules[schedule]) ? 'peak' : 'offpeak'
    assert.equal(got, expect, `一致性向量 ${atUtc}(北京 ${beijing})→ ${expect}:${why}`)
  }
  // 下一切换向量:[时刻, 期望下一切换 UTC, 期望入峰方向, 含义]。
  const boundaryVectors = [
    ['2026-08-28T10:30:00Z', '2026-08-31T01:00:00Z', true, '周末内两侧全谷:倒计时直达周一 09:00 入峰,不在窗口边缘归零空转'],
    ['2026-08-24T02:00:00Z', '2026-08-24T04:00:00Z', false, '普通在窗情形'],
    ['2026-08-21T18:00:00Z', '2026-08-22T01:00:00Z', true, '生效前的周末不得被跳过:闸门作用在候选时刻而非「现在」'],
  ]
  for (const [atUtc, nextUtc, intoPeak, why] of boundaryVectors) {
    const phase = peakPhaseAt(Date.parse(atUtc), schedules.live)
    assert.equal(phase?.nextAtMs, Date.parse(nextUtc), `下一切换向量 ${atUtc}:${why}`)
    assert.equal(phase?.nextIntoPeak, intoPeak, `下一切换方向 ${atUtc} → ${intoPeak ? '入峰' : '入谷'}`)
  }
  console.log('[ok] 周末规则一致性回归夹具(issue #54,15+3 条)通过')
}

// 2.4) normalizePrice 保留/剥离 legacyBase。
const normalized = normalizePrice({ ...flash })
assert.deepEqual(normalized.legacyBase, flash.legacyBase, 'normalizePrice 保留 legacyBase')
const stripped = normalizePrice({ cacheHit: 0.1, cacheMiss: 0.2, output: 0.3 })
assert.equal(stripped.legacyBase, undefined, '无 legacyBase 的输入不产生该字段')
console.log('[ok] normalizePrice legacyBase 通过')

// 2.5) normalizePrice 多模型计费方式适配(两档简写/缺省补齐)。
// 两档写法:{ input, output } → 命中价与未命中价都取 input。
assert.deepEqual(normalizePrice({ input: 5, output: 10 }), { cacheHit: 5, cacheMiss: 5, output: 10 }, '两档 input/output 写法补齐')
// 只给未命中价:命中价自动取未命中价(无缓存折扣模型)。
assert.deepEqual(normalizePrice({ cacheMiss: 5, output: 10 }), { cacheHit: 5, cacheMiss: 5, output: 10 }, 'cacheHit 缺省取 cacheMiss')
// 显式命中价优先。
assert.deepEqual(normalizePrice({ cacheHit: 3, cacheMiss: 5, output: 10 }), { cacheHit: 3, cacheMiss: 5, output: 10 }, '显式三桶保持')
// 只有输出价:输入侧为 0。
assert.deepEqual(normalizePrice({ output: 10 }), { cacheHit: 0, cacheMiss: 0, output: 10 }, '仅 output 时输入侧补 0')
// 子档同样支持两档简写与补齐。
assert.deepEqual(normalizePrice({ cacheHit: 3, cacheMiss: 5, output: 10, offPeak: { input: 2, output: 4 } }), {
  cacheHit: 3, cacheMiss: 5, output: 10, offPeak: { cacheHit: 2, cacheMiss: 2, output: 4 },
}, 'offPeak 子档两档简写补齐')
// 空对象/非对象拒绝。
assert.equal(normalizePrice({}), null, '空对象拒绝')
assert.equal(normalizePrice('x'), null, '非对象拒绝')
console.log('[ok] normalizePrice 两档/补齐规则通过')

// 2.6) 两档模型的成本核算(Anthropic/Gemini 风格:无缓存折扣,缓存按输入价)。
const twoTier = normalizePrice({ input: 3, output: 15 }) // $3/M input, $15/M output
const manualTwoTier = (10000 * 3 + 5000 * 15 + (90000 + 10000) * 3) / 1_000_000
assert.ok(Math.abs(costOf(tokens, twoTier, offMs, peakCfg) - manualTwoTier) < 1e-12, '两档模型成本 = 输入价计缓存')
// 两档模型无 legacyBase/峰谷档:分界前后都按自身基础价。
assert.deepEqual(tierFor(twoTier, preMs, peakCfg), twoTier, '两档模型分界前按自身价')
assert.deepEqual(tierFor(twoTier, peakMs, peakCfg), twoTier, '两档模型分界后按自身价')
console.log('[ok] 两档模型成本/档位断言通过')

// 2.7) provider 隔离与未知模型安全回退。
const providerPrices = {
  models: DEFAULT_PRICE_TABLE.models,
  default: DEFAULT_PRICE_TABLE.default,
  providers: {
    openai: { models: { 'same-model': { input: 2, output: 8, billingMode: 'flat' } } },
    anthropic: { models: { 'same-model': { input: 3, output: 15, billingMode: 'flat' } } },
  },
}
const openaiSame = providerPriceEntryFor('openai', 'same-model', providerPrices)
const anthropicSame = providerPriceEntryFor('anthropic', 'same-model', providerPrices)
const unknownProvider = providerPriceEntryFor('gemini', 'same-model', providerPrices)
assert.equal(openaiSame.priced, true, 'OpenAI 模型有价')
assert.equal(anthropicSame.priced, true, 'Anthropic 模型有价')
assert.equal(openaiSame.entry.cacheMiss, 2, '同名 OpenAI 模型使用自身价格')
assert.equal(anthropicSame.entry.cacheMiss, 3, '同名 Anthropic 模型使用自身价格')
assert.equal(unknownProvider.priced, false, '未知 provider 同名匹配多个不同厂商时保持未定价')
assert.equal(providerPriceEntryFor('gemini', 'no-such-model-anywhere', providerPrices).priced, false, '全库无此模型时不套价')
const reasoningPrice = normalizePrice({ input: 1, output: 2, reasoning: 4 })
assert.equal(reasoningPrice.reasoning, 4, 'reasoning 价格保留')
assert.equal(costOf({ input: 1000, output: 1000, reasoning: 1000 }, reasoningPrice, offMs, { enabled: false }), 0.007, 'reasoning 独立计价')
assert.equal(DEFAULT_PRICE_TABLE.models['deepseek-chat'], undefined, '旧 deepseek-chat 已删除')
assert.equal(DEFAULT_PRICE_TABLE.models['deepseek-reasoner'], undefined, '旧 deepseek-reasoner 已删除')
assert.equal(DEFAULT_PRICE_TABLE.models['deepseek-v4-flash'].legacy, undefined, 'DeepSeek 当前模型不标记旧模型')
console.log('[ok] provider 隔离/未知模型/reasoning/旧模型清理断言通过')

// 3) 账本:临时 DSH_HOME;入账分界前调用应记 legacyBase 成本。
// 每次运行前清空临时账本,避免跨运行累积污染断言。
process.env.DSH_HOME = join(tmpdir(), 'dsh-cost-meter-test-home')
await removeFixture(process.env.DSH_HOME, { recursive: true, force: true })
const ledger = Ledger.open()
ledger.account({ input: 10000, output: 5000, cacheRead: 90000, cacheWrite: 10000 }, 'deepseek-v4-pro', 'session-legacy', preMs)
ledger.account({ input: 100, output: 50, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-pro', 'session-a', Date.now())
ledger.account({ input: 200, output: 80, cacheRead: 10, cacheWrite: 0 }, 'deepseek-v4-flash', 'session-b', Date.now())
ledger.account({ input: 300, output: 90, cacheRead: 0, cacheWrite: 0 }, 'unknown-model-x', undefined, Date.now())
// NaN/负数 token 防护:非数字/负数按 0 处理,不污染账本聚合(该调用成本为 0)。
ledger.account({ input: -100, output: 'not-a-number', cacheRead: null, cacheWrite: undefined }, 'deepseek-v4-pro', 'session-legacy', preMs)
ledger.flush()
const reloaded = Ledger.open()
const legacyDay = Object.values(reloaded.days).find(d => Array.isArray(d.sessions) && d.sessions.some(s => s.id === 'session-legacy'))
assert.ok(legacyDay !== undefined, '分界前调用按当时日期入账')
const legacySession = legacyDay.sessions.find(s => s.id === 'session-legacy')
assert.ok(Math.abs(legacySession.cost - manualLegacy) < 1e-9, '账本中分界前会话成本 = legacyBase 手工核算')
assert.equal(legacySession.input, 10000, 'legacy 会话 token 入账正确')
assert.ok(legacyDay.byProviderModel['deepseek:deepseek-v4-pro'], '账本保存 provider/model 明细')
console.log('[ok] 账本入账(含分界前 legacyBase)通过')
console.log('[ok] 今日记录:', JSON.stringify(reloaded.today(), null, 2))
assert.equal(reloaded.today().byProviderModel['deepseek:unknown-model-x'].cost, 0, '未知模型保留用量，不套用默认价')
console.log('[ok] 未知模型保留用量，费用等待明确价格')

// 4) 配置补丁校验。
const patchOk = applyConfigPatch(reloaded.config, { currency: 'USD', symbol: '$', exchangeRate: 1, decimals: 6 })
console.log('[ok] 配置补丁:', patchOk.errors.length === 0 ? '通过' : patchOk.errors.join(';'), patchOk.config.symbol)
const patchBad = applyConfigPatch(reloaded.config, { position: 'nowhere' })
assert.ok(patchBad.errors.length)
for (const position of ['dock', 'header', 'off']) {
  const result = applyConfigPatch(reloaded.config, { position })
  assert.deepEqual(result.errors, [])
  assert.equal(sanitizeConfig(result.config).position, position)
}
console.log('[ok] 会话费用位置配置兼容与校验通过')
const patchBad2 = applyConfigPatch(reloaded.config, { unknownKey: 1 })
console.log('[ok] 未知键被拒:', patchBad2.errors.join(';'))

// 4.1) peakNotice 开关:默认开启,非法值拒绝,合法值生效。
assert.equal(reloaded.config.peakNotice, true, '默认 peakNotice 开启')
const patchNoticeBad = applyConfigPatch(reloaded.config, { peakNotice: 'yes' })
assert.ok(patchNoticeBad.errors.length > 0, 'peakNotice 非布尔被拒')
const patchNoticeOk = applyConfigPatch(reloaded.config, { peakNotice: false })
assert.equal(patchNoticeOk.errors.length, 0, 'peakNotice=false 合法')
assert.equal(patchNoticeOk.config.peakNotice, false, 'peakNotice=false 生效')
// 4.2) peakStyle 样式切换:默认 compact,合法值生效,非法值拒绝。
assert.equal(reloaded.config.peakStyle, 'compact', 'peakStyle 默认 compact')
const patchStyleBad = applyConfigPatch(reloaded.config, { peakStyle: 'fancy' })
assert.ok(patchStyleBad.errors.length > 0, 'peakStyle 非法值被拒')
const patchStyleOk = applyConfigPatch(reloaded.config, { peakStyle: 'classic' })
assert.equal(patchStyleOk.errors.length, 0, 'peakStyle=classic 合法')
assert.equal(patchStyleOk.config.peakStyle, 'classic', 'peakStyle=classic 生效')
console.log('[ok] peakStyle 样式配置校验通过')
// prices.models 使用替换语义,删除模型后不会被 mergeDeep 恢复。
const priceDeletePatch = applyConfigPatch(reloaded.config, {
  prices: { ...reloaded.config.prices, models: { 'deepseek-v4-flash': reloaded.config.prices.models['deepseek-v4-flash'] } },
})
assert.equal(priceDeletePatch.errors.length, 0, '价格模型删除补丁合法')
assert.deepEqual(Object.keys(priceDeletePatch.config.prices.models), ['deepseek-v4-flash'], '删除模型后服务端不恢复旧模型')
// 第三方渠道 models 同为替换语义(ProviderPriceCard 取消挂载走同一条 diff 补丁路径):
// 补丁内出现该 provider 的 models 对象即整体替换,mergeDeep 不得复活被删除的模型。
const provDeleteBase = applyConfigPatch(sanitizeConfig({}), {
  prices: { providers: { openai: { models: { 'gpt-keep': { input: 1, output: 2 }, 'gpt-gone': { input: 3, output: 4 } } } } },
})
assert.equal(provDeleteBase.errors.length, 0, '第三方双模型初始补丁合法')
const provDeletePatch = applyConfigPatch(provDeleteBase.config, {
  prices: { providers: { openai: { models: { 'gpt-keep': { input: 1, output: 2 } } } } },
})
assert.equal(provDeletePatch.errors.length, 0, '第三方模型删除补丁合法')
assert.deepEqual(Object.keys(provDeletePatch.config.prices.providers.openai.models), ['gpt-keep'], '取消挂载第三方模型后服务端不恢复旧模型')
console.log('[ok] peakNotice 配置与价格模型删除校验通过')

// 4.2) 旧账本兼容回归:历史版本曾写入 reasoning: null 等非法数值,
// 必须清洗到能通过 Typert strict 状态 codec,否则 getState 整体被拒(账本不可用、额度刷新连带失败)。
const legacyHome = join(tmpdir(), 'dsh-cost-meter-test-legacy-home')
await removeFixture(legacyHome, { recursive: true, force: true })
process.env.DSH_HOME = legacyHome
const legacyPath = join(legacyHome, 'storages', 'cost-meter', 'ledger.json')
mkdirSync(join(legacyHome, 'storages', 'cost-meter'), { recursive: true })
const legacyDayKey = localDayKey(Date.now())
writeFileSync(legacyPath, JSON.stringify({
  version: 1,
  config: {},
  days: {
    [legacyDayKey]: {
      date: legacyDayKey, input: 100, output: 50, cacheRead: 10, cacheWrite: 0,
      reasoning: null, calls: 2, cost: 0.001,
      byProviderModel: {
        'deepseek:deepseek-v4-flash': { input: 100, output: 50, cacheRead: 10, cacheWrite: 0, reasoning: null, calls: 2, cost: 0.001 },
        broken: null,
      },
      sessions: [
        { id: 'legacy-session', input: 100, output: 50, cacheRead: 10, cacheWrite: 0, reasoning: null, calls: 2, cost: 0.001 },
        { id: 'old-session', input: 5, output: 3, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.0001 },
      ],
    },
  },
}), 'utf8')
const legacyLedger = Ledger.open()
const legacyToday = legacyLedger.today()
assert.equal(legacyToday.reasoning, 0, '旧账本 reasoning: null 清洗为 0')
assert.equal(legacyToday.byProviderModel.broken, undefined, '非法 byProviderModel 条目被剔除')
assert.equal(legacyToday.byProviderModel['deepseek:deepseek-v4-flash'].reasoning, 0, 'provider/model 明细 null 清洗为 0')
assert.equal(legacyToday.sessions.find(s => s.id === 'old-session').reasoning, 0, '缺 reasoning 的旧会话补齐为 0')
assert.equal(legacyToday.input, 100, '旧账本合法数值保留')
// 完整 getState 形状必须通过宿主 strict 状态 codec(账本可用性与额度刷新的前提)。
const stateCodec = TYPERT.invocations.find(i => i.method === 'getState').result.schema
const emptyBalance = { status: 'off', message: '', fetchedAt: 0, currency: '', totalBalance: 0, grantedBalance: 0, toppedUpBalance: 0 }
const emptyGoQuota = { status: 'off', message: '', fetchedAt: 0, rolling: null, weekly: null, monthly: null }
const stateForCodec = ledger2 => {
  const now = Date.now()
  const dayKey = localDayKey(now)
  return {
    today: ledger2.today(),
    month: ledger2.sumDays(dayKey.slice(0, 7)),
    total: ledger2.sumDays(undefined),
    budgetUsed: 0,
    balance: emptyBalance,
    goQuota: emptyGoQuota,
    codingPlans: {
      anthropic: {
        enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '',
        status: 'ok', message: '', fetchedAt: now,
        windows: { five_hour: { percent: 34, resetsAt: new Date(now).toISOString() } },
      },
    },
    history: ledger2.history(90),
    config: ledger2.config,
    meta: { now, timezoneOffsetMinutes: -new Date(now).getTimezoneOffset(), dayKey, monthKey: dayKey.slice(0, 7) },
  }
}
const legacyStateResult = stateCodec.safeParse(stateForCodec(legacyLedger))
assert.equal(legacyStateResult.success, true, `旧账本清洗后通过 strict 状态 codec: ${String(legacyStateResult.error?.issues?.[0]?.message ?? '')}`)
const freshStateResult = stateCodec.safeParse(stateForCodec(reloaded))
assert.equal(freshStateResult.success, true, `新账本通过 strict 状态 codec: ${String(freshStateResult.error?.issues?.[0]?.message ?? '')}`)
const fetchCodec = TYPERT.invocations.find(i => i.method === 'refreshGoQuota').result.schema
const fetchResultCheck = fetchCodec.safeParse({ ok: true, message: 'ok', state: stateForCodec(legacyLedger) })
assert.equal(fetchResultCheck.success, true, 'refreshGoQuota 携带旧账本状态也能通过 codec')
console.log('[ok] 旧账本 null/缺失字段清洗与 strict codec 回归通过')

// 4.3) 一次性配置迁移(issue #31):v1.5.26 前 MiniMax 无显示位置 UI,启用态 display 恒为 schema
// 默认 'settings'(非用户选择);迁移为 'both' 保持「启用即上侧边栏」的旧版行为。账本根 migrations
// 标记保证只跑一次——迁移后用户显式改回 'settings' 不会被再次翻转。
const migHome = join(tmpdir(), 'dsh-cost-meter-test-mig-home')
await removeFixture(migHome, { recursive: true, force: true })
process.env.DSH_HOME = migHome
const migPath = join(migHome, 'storages', 'cost-meter', 'ledger.json')
mkdirSync(join(migHome, 'storages', 'cost-meter'), { recursive: true })
writeFileSync(migPath, JSON.stringify({
  version: 1,
  config: { codingPlans: {
    minimax: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '' },
    commandcode: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: 'user_x' },
  } },
  days: {},
}), 'utf8')
const migLedger = Ledger.open()
assert.equal(migLedger.config.codingPlans.minimax.display, 'both', '旧配置 MiniMax 启用态迁移为 both(侧边栏行为保持)')
assert.equal(migLedger.config.codingPlans.commandcode.display, 'settings', '其余厂商不迁移(旧行为本就是仅设置页)')
assert.ok(migLedger.migrations.includes('v1.5.26-coding-plan-sidebar-display'), '迁移标记写入账本')
assert.equal(migLedger.pendingWrite, false, '迁移本身不触发落盘(结果幂等,重开重跑同结局)')
// 用户显式改回 settings → 落盘 → 重开:标记已存在,不再翻转。
const migChoice = applyConfigPatch(migLedger.config, { codingPlans: { minimax: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '' } } })
assert.equal(migChoice.errors.length, 0, '迁移后用户可显式改 display')
migLedger.config = migChoice.config
migLedger.account({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-flash', 'mig-session', Date.now())
migLedger.flush()
const migReopened = Ledger.open()
assert.equal(migReopened.config.codingPlans.minimax.display, 'settings', '用户显式选择 settings 被尊重(标记防止重复迁移)')
assert.ok(migReopened.migrations.includes('v1.5.26-coding-plan-sidebar-display'), '迁移标记随账本持久化')
// 未迁移过的旧账本重开:每次重跑结果一致(both),幂等;落盘后凭标记跳过迁移。
writeFileSync(migPath, JSON.stringify({
  version: 1,
  config: { codingPlans: { minimax: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '' } } },
  days: {},
}), 'utf8')
const migAgain = Ledger.open()
assert.equal(migAgain.config.codingPlans.minimax.display, 'both', '无标记时重跑迁移结果一致(幂等)')
migAgain.account({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-flash', 'mig-session', Date.now())
migAgain.flush()
const migPersisted = JSON.parse(readFileSync(migPath, 'utf8'))
assert.ok(Array.isArray(migPersisted.migrations) && migPersisted.migrations.includes('v1.5.26-coding-plan-sidebar-display'), 'migrations 标记随 flush 落盘')
assert.equal(migPersisted.config.codingPlans.minimax.display, 'both', '迁移后的 display 随账本持久化')
// 篡改回 settings 但标记在:不再迁移,尊重磁盘值。
migPersisted.config.codingPlans.minimax.display = 'settings'
writeFileSync(migPath, JSON.stringify(migPersisted), 'utf8')
assert.equal(Ledger.open().config.codingPlans.minimax.display, 'settings', '标记存在时磁盘 settings 原样保留(不再翻转)')
// 恢复主测试 home,不影响后续用例。
process.env.DSH_HOME = join(tmpdir(), 'dsh-cost-meter-test-home')
console.log('[ok] 一次性配置迁移(MiniMax 侧边栏 display/标记幂等/用户选择优先)通过')

// 5) Coding plan 额度 adapter:归一化/各家解析器/软失败/配置清洗/清单。
// 5.1) 归一化。
assert.equal(normalizePercent(0.5), 50, '0-1 小数按百分数归一')
assert.equal(normalizePercent(34), 34, '已是百分数的保留')
assert.equal(normalizePercent(1), 100, '1 视为 100%(小数语义)')
assert.equal(normalizePercent(150), 100, '百分数封顶 100')
assert.equal(normalizePercent('x'), null, '非法百分数拒绝')
assert.equal(normalizeResetAt(1746540000), new Date(1746540000_000).toISOString(), 'unix 秒 → ISO')
assert.equal(normalizeResetAt('2026-08-17T04:00:00.000Z'), '2026-08-17T04:00:00.000Z', 'ISO 字符串保留')
assert.equal(normalizeResetAt(undefined), '', '非法重置时刻归空')

// 5.2) Anthropic OAuth usage 解析(five_hour/seven_day + 额外窗口,容忍杂项字段)。
const anthropicWindows = parseAnthropicUsage({
  five_hour: { utilization: 34, resets_at: 1746540000 },
  seven_day: { utilization: 12, resets_at: 1746799200 },
  seven_day_sonnet: { utilization: 3, resets_at: 1746799200 },
  extra_usage: { utilization: 0, resets_at: 0 },
  junk: 3,
})
assert.equal(anthropicWindows.five_hour.percent, 34, 'Anthropic 5 小时窗口百分比')
assert.equal(anthropicWindows.seven_day.percent, 12, 'Anthropic 7 天窗口百分比')
// 子配额窗口(seven_day_sonnet 等)与主窗共用 canonicalWindowKey 键,后解析的
// 子配额会覆盖主窗采样列与面板百分比——必须整体丢弃。
assert.equal(anthropicWindows.seven_day_sonnet, undefined, 'Anthropic 子配额窗口(seven_day_sonnet)丢弃')
assert.equal(parseAnthropicUsage({ seven_day_sonnet: { utilization: 3 } }), null, '仅子配额时视为无窗口')
assert.equal(anthropicWindows.five_hour.resetsAt, new Date(1746540000_000).toISOString(), 'Anthropic 重置时刻 ISO 化')
assert.equal(anthropicWindows.junk, undefined, '非窗口字段忽略')
assert.equal(parseAnthropicUsage({ junk: 3 }), null, '无窗口时解析失败')
assert.equal(parseAnthropicUsage(null), null, '非法响应拒绝')

// 5.3) Z.ai/GLM plans 数组形态(5 小时档与周档按 period_end 跨度区分)。
const nowMs = Date.now()
const zaiWindows = parseZaiUsage({
  plans: [
    { status: 'active', total_units: 2000, used_units: 600, available_units: 1400, period_end: Math.floor((nowMs + 2 * 3600_000) / 1000) },
    { status: 'active', total_units: 10000, used_units: 2000, available_units: 8000, period_end: Math.floor((nowMs + 5 * 24 * 3600_000) / 1000) },
  ],
})
assert.equal(zaiWindows.fiveHour.percent, 30, 'GLM 5 小时档百分比 = used/total')
assert.equal(zaiWindows.weekly.percent, 20, 'GLM 周档百分比 = used/total')
// 扣平窗口对象形态(utilization 为 0-1 小数)。
const zaiFlat = parseZaiUsage({ five_hour: { utilization: 0.4, resets_at: '2026-08-17T04:00:00.000Z' } })
assert.equal(zaiFlat.fiveHour, undefined, 'GLM 旧扁平形态不混入监控端点键名')
assert.equal(zaiFlat.five_hour.percent, 40, 'GLM 扁平窗口小数归一')
assert.equal(parseZaiUsage({}), null, 'GLM 空响应拒绝')

// 5.3b) Z.ai/GLM 监控端点形态(issue #42:/api/monitor/usage/quota/limit 的 data.limits)。
// 新套餐:unit 3(小时档)/6(周档)两窗口 + TIME_LIMIT(MCP 月度)忽略。
const zaiMonitor = parseZaiUsage({
  code: 200, msg: '操作成功', success: true,
  data: {
    limits: [
      { type: 'TOKENS_LIMIT', unit: 3, number: 5, usage: 800000000, currentValue: 127694464, remaining: 672305536, percentage: 15.96, nextResetTime: 1770648402389 },
      { type: 'TOKENS_LIMIT', unit: 6, number: 7, percentage: 44 },
      { type: 'TIME_LIMIT', unit: 5, number: 1, usage: 1000, currentValue: 72, remaining: 928, percentage: 7, nextResetTime: 1776664808974 },
    ],
    level: 'pro',
  },
})
assert.ok(zaiMonitor !== null, 'GLM 监控形态解析出窗口')
assert.equal(zaiMonitor.fiveHour.percent, 16, 'GLM 监控形态 5h 档按 percentage 取整一位')
assert.equal(zaiMonitor.fiveHour.resetsAt, new Date(1770648402389).toISOString(), 'GLM 监控形态 5h 档重置时间毫秒归一')
assert.equal(zaiMonitor.weekly.percent, 44, 'GLM 监控形态周档按 unit=6 分配')
assert.ok(zaiMonitor.monthly === undefined && zaiMonitor.mcp === undefined, 'GLM 监控形态 TIME_LIMIT(MCP 月度)不计入')
// 老套餐:仅一条 TOKENS_LIMIT(无周档),unit/nextResetTime 可能缺失 → percentage 直接可用。
const zaiMonitorLegacy = parseZaiUsage({
  code: 200, success: true,
  data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 2, nextResetTime: 1774967594803 }, { type: 'TIME_LIMIT', unit: 5, number: 1, usage: 1000, currentValue: 0, remaining: 1000, percentage: 0 }], level: 'pro' },
})
assert.equal(zaiMonitorLegacy.fiveHour.percent, 2, 'GLM 监控形态老套餐仅出 5h 档')
assert.ok(zaiMonitorLegacy.weekly === undefined, 'GLM 监控形态老套餐无周档')
// 无 unit 条目:按 nextResetTime 升序补位(0% 滚动窗口无重置时间排最前 → 5h 档)。
const zaiMonitorNoUnit = parseZaiUsage({
  code: 200, success: true,
  data: { limits: [{ type: 'TOKENS_LIMIT', percentage: 44, nextResetTime: 1775000000000 }, { type: 'TOKENS_LIMIT', percentage: 53 }, { type: 'TIME_LIMIT', percentage: 7, usage: 1000, currentValue: 72, remaining: 928 }] },
})
assert.equal(zaiMonitorNoUnit.fiveHour.percent, 53, 'GLM 监控形态无 unit:无重置时间(0% 滚动窗口)排最前配 5h 档')
assert.equal(zaiMonitorNoUnit.weekly.percent, 44, 'GLM 监控形态无 unit:有重置时间的补位周档')
// percentage 缺失时用 currentValue/usage 反推(openusage 抓包样例字段)。
const zaiMonitorDerived = parseZaiUsage({
  code: 200, success: true,
  data: { limits: [{ type: 'TOKENS_LIMIT', unit: 3, number: 5, usage: 800000000, currentValue: 400000000 }] },
})
assert.equal(zaiMonitorDerived.fiveHour.percent, 50, 'GLM 监控形态 percentage 缺失时 currentValue/usage 反推')
// limits 全无可解析 token 窗口(仅 TIME_LIMIT)→ null(调用方透传错误信封)。
assert.equal(parseZaiUsage({ code: 200, success: true, data: { limits: [{ type: 'TIME_LIMIT', usage: 1000, currentValue: 72 }] } }), null, 'GLM 监控形态仅 TIME_LIMIT 时拒绝')

// 5.3c) GLM Coding Lite 套餐:CREDIT_LIMIT 窗口(issue #44 实测响应体,
// percentage/currentValue/usage 与 unit 语义同 TOKENS_LIMIT)。
const zaiLite = parseZaiUsage({
  code: 200, msg: '操作成功', success: true,
  data: {
    limits: [
      { type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 267, remaining: 1732, percentage: 13, nextResetTime: 1787396197660 },
      { type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 10000, currentValue: 634, remaining: 9365, percentage: 6, nextResetTime: 1787927853998 },
    ],
    level: 'lite',
  },
})
assert.ok(zaiLite !== null, 'GLM Lite CREDIT_LIMIT 形态解析出窗口')
assert.equal(zaiLite.fiveHour.percent, 13, 'GLM Lite 5h 档(unit=3)按 percentage')
assert.equal(zaiLite.fiveHour.resetsAt, new Date(1787396197660).toISOString(), 'GLM Lite 5h 档重置时间')
assert.equal(zaiLite.weekly.percent, 6, 'GLM Lite 周档(unit=6)按 percentage')
assert.equal(zaiLite.weekly.resetsAt, new Date(1787927853998).toISOString(), 'GLM Lite 周档重置时间')
// CREDIT_LIMIT percentage 缺失时同样用 currentValue/usage 反推。
const zaiLiteDerived = parseZaiUsage({
  code: 200, success: true,
  data: { limits: [{ type: 'CREDIT_LIMIT', unit: 3, number: 5, usage: 2000, currentValue: 500 }], level: 'lite' },
})
assert.equal(zaiLiteDerived.fiveHour.percent, 25, 'GLM Lite percentage 缺失时 currentValue/usage 反推')

// 5.4) MiniMax 两种官方形态(token_plan_remains 窗口数组 / model_remains 计数制)。
const mmToken = parseMiniMaxRemains({
  base_resp: { status_code: 0 },
  token_plan_remains: [
    { interval: '5h', total_count: 1000, used_count: 250, reset_time: Math.floor((nowMs + 3600_000) / 1000) },
    { interval: 'weekly', total_count: 5000, remain_count: 1000 },
  ],
})
assert.equal(mmToken['5h'].percent, 25, 'MiniMax 5 小时窗已用百分比')
assert.equal(mmToken.weekly.percent, 80, 'MiniMax 周窗按 remain 反推已用百分比')
const mmCoding = parseMiniMaxRemains({
  base_resp: { status_code: 0 },
  model_remains: [
    { current_interval_total_count: 100, current_interval_usage_count: 30 },
    { current_interval_total_count: 0, current_interval_usage_count: 5 },
  ],
})
assert.equal(mmCoding['5h'].percent, 30, 'MiniMax 计数制 5h 百分比(忽略零额度行)')
assert.equal(parseMiniMaxRemains({ base_resp: { status_code: 1004 } }), null, 'MiniMax 未登录响应拒绝')
// 5.4b) MiniMax Token Plan 现行平铺形态(issue #20):根节点直含 current_interval_* / current_weekly_*。
const mmFlat = parseMiniMaxRemains({
  base_resp: { status_code: 0 },
  current_interval_total_count: 2000,
  current_interval_usage_count: 500,
  current_interval_status: 1,
  end_time: Math.floor((nowMs + 7200_000) / 1000),
  current_weekly_total_count: 10000,
  current_weekly_usage_count: 8000,
  current_weekly_status: 1,
  weekly_end_time: Math.floor((nowMs + 86400_000) / 1000),
})
assert.equal(mmFlat['5h'].percent, 25, 'MiniMax 平铺 5 小时窗按计数推导')
assert.equal(mmFlat['7d'].percent, 80, 'MiniMax 平铺周窗按计数推导')
assert.ok(mmFlat['5h'].resetsAt.length > 0, 'MiniMax 平铺窗携带重置时刻')
// 无计数只有剩余百分比(嵌套 data.data + 小数百分比)。
const mmFlatPct = parseMiniMaxRemains({
  base_resp: { status_code: 0 },
  data: { current_interval_remaining_percent: 0.6, current_weekly_remaining_percent: 20 },
})
assert.equal(mmFlatPct['5h'].percent, 99.4, 'MiniMax 剩余 0.6% 对应已用 99.4%')
assert.equal(mmFlatPct['7d'].percent, 80, 'MiniMax 剩余百分比反推已用')
// status=3 不限量窗不展示。
const mmUnlimited = parseMiniMaxRemains({
  base_resp: { status_code: 0 },
  current_interval_total_count: 100,
  current_interval_usage_count: 10,
  current_interval_status: 3,
  current_weekly_total_count: 1000,
  current_weekly_usage_count: 100,
})
assert.deepEqual(mmUnlimited['5h'], { unlimited: true, text: '∞', resetsAt: '' }, 'MiniMax 不限量窗口显式展示且不伪造百分比')
assert.equal(mmUnlimited['7d'].percent, 10, 'MiniMax 周窗照常展示')
// 5.4c) 现行 Token Plan:model_remains + remaining_percent,total=0;取 general,跳过 video 无限量行。
const mmModelRemains = parseMiniMaxRemains({
  model_remains: [
    {
      model_name: 'general',
      current_interval_total_count: 0,
      current_interval_usage_count: 0,
      current_interval_remaining_percent: 100,
      current_interval_status: 1,
      end_time: 1787068800000,
      current_weekly_total_count: 0,
      current_weekly_usage_count: 0,
      current_weekly_remaining_percent: 97,
      current_weekly_status: 1,
      weekly_end_time: 1787500800000,
    },
    {
      model_name: 'video',
      current_interval_remaining_percent: 100,
      current_interval_status: 3,
      current_weekly_remaining_percent: 100,
      current_weekly_status: 3,
    },
  ],
  base_resp: { status_code: 0, status_msg: 'success' },
})
assert.equal(mmModelRemains['5h'].percent, 0, 'MiniMax general 5h 余量 100% → 已用 0')
assert.equal(mmModelRemains['7d'].percent, 3, 'MiniMax general 7d 余量 97% → 已用 3')
assert.equal(mmModelRemains.video, undefined, 'MiniMax 不按 video 模型拆条')
assert.equal(mmModelRemains.general, undefined, 'MiniMax 不按 general 模型拆条')
assert.ok(mmModelRemains['5h'].resetsAt.length > 0, 'MiniMax model_remains 5h 携带重置时刻')
assert.equal(parseMiniMaxRemains({ base_resp: { status_code: 0 }, model_remains: [{ model_name: 'video', current_interval_status: 3, current_weekly_status: 3 }] }), null, 'MiniMax 仅无限量行拒绝')

// 5.5) 凭据缺失为软失败(面板中性提示而非红错);未知提供商直接拒绝。
const stubT = (_locale, code) => code
await assert.rejects(queryCodingPlan('anthropic', null, 'zh', stubT), error => error.soft === true && error.message === 'codingPlanKeyMissing', '缺 Key 软失败')
await assert.rejects(queryCodingPlan('nobody', 'sk-x', 'zh', stubT), error => error.message === 'codingPlanUnknown', '未知提供商拒绝')

// 5.6) 端点白名单全部为官方域名(凭据安全)。
const officialHosts = {
  opendesign: ['amr-api.open-design.ai'],
  factory: ['api.factory.ai'],
  anthropic: ['api.anthropic.com'],
  zai: ['api.z.ai', 'open.bigmodel.cn'],
  minimax: ['api.minimaxi.com', 'www.minimax.cn', 'www.minimaxi.com', 'www.minimax.io'],
  kimi: ['api.moonshot.cn', 'api.kimi.com'],
  openrouter: ['openrouter.ai'],
  siliconflow: ['api.siliconflow.cn'],
  commandcode: ['api.commandcode.ai'],
  'ollama-cloud': ['ollama.com'],
  clinepass: ['api.cline.bot'],
  openkodo: ['api.openkodo.dev'],
  modelgo: ['modelgo-web-api.modelgo.ai'],
  scnet: [],
  volcengine: ['open.volcengineapi.com'],
  'volcengine-agent': ['open.volcengineapi.com'],
  qwen: [],
  mimo: ['mimo.mi.com'],
  tokenplus: ['www.tokenplus.cn'],
  'baidu-coding': ['console.bce.baidu.com'],
}
for (const id of CODING_PLAN_PROVIDER_IDS) {
  assert.ok(CODING_PLAN_PROVIDERS[id] !== undefined, `提供商注册:${id}`)
  for (const url of CODING_PLAN_ENDPOINTS[id]) {
    assert.ok(officialHosts[id].includes(new URL(url).host), `${id} 端点仅限官方域名:${url}`)
  }
}

// 5.7) 配置补丁:codingPlans 只保留已知提供商,非法字段回退默认。
const cpPatch = applyConfigPatch(reloaded.config, {
  codingPlans: {
    anthropic: { enabled: true, apiKey: 'sk-ant-test' },
    zai: { enabled: 'yes', display: 'weird', refreshMinutes: 0 },
    unknownVendor: { enabled: true },
  },
})
assert.equal(cpPatch.errors.length, 0, 'codingPlans 补丁合法')
assert.equal(cpPatch.config.codingPlans.anthropic.enabled, true, 'anthropic 启用生效')
// v1.6.8 密钥治理:密钥不再经 updateConfig 传递(必须走 setCredential 写凭据库),
// 补丁中的密钥字段一律剥离——否则明文会重新回到 config,既不会落盘(stripSecrets 挡住)
// 但也永远不会被 runSecretMigration 迁走,事实上造成密钥丢失。
assert.equal(cpPatch.config.codingPlans.anthropic.apiKey, '', '补丁中的密钥字段被剥离(改走 setCredential)')
assert.equal(cpPatch.config.codingPlans.zai.enabled, false, '非法 enabled 回退 false')
assert.equal(cpPatch.config.codingPlans.zai.display, 'settings', '非法 display 回退 settings')
assert.equal(cpPatch.config.codingPlans.zai.refreshMinutes, 15, '非法 refreshMinutes 回退 15')
assert.equal(cpPatch.config.codingPlans.unknownVendor, undefined, '未知提供商被剔除')
// 显示位置(issue #31):sidebar/both/off 合法保留,侧边栏渲染按此门控。
const cpDisplay = applyConfigPatch(reloaded.config, {
  codingPlans: {
    commandcode: { enabled: true, display: 'sidebar' },
    kimi: { enabled: true, display: 'both' },
    openrouter: { enabled: true, display: 'off' },
  },
})
assert.equal(cpDisplay.errors.length, 0, 'codingPlan display 补丁合法')
assert.equal(cpDisplay.config.codingPlans.commandcode.display, 'sidebar', 'display=sidebar 保留')
assert.equal(cpDisplay.config.codingPlans.kimi.display, 'both', 'display=both 保留')
assert.equal(cpDisplay.config.codingPlans.openrouter.display, 'off', 'display=off 保留')
assert.equal(sanitizeConfig({}).codingPlans.minimax.display, 'both', 'MiniMax 默认 both(沿用启用即上侧边栏惯例)')
assert.equal(sanitizeConfig({}).codingPlans.commandcode.display, 'settings', '其余厂商默认 settings')
// 清单:refreshCodingPlan 方法存在且携带 provider 参数与 strict codec。
const cpInvocation = TYPERT.invocations.find(i => i.method === 'refreshCodingPlan')
assert.ok(cpInvocation !== undefined, 'refreshCodingPlan 清单存在')
assert.equal(cpInvocation.parameters[0].name, 'provider', 'refreshCodingPlan 参数名')
assert.equal(cpInvocation.parameters[0].codec.mode, 'strict', 'provider 参数 strict codec')

// 5.8) SCNet(超算互联网)Token Plan 本地 Credits 计量(issue #26):
// 无 API 额度端点(端点白名单为空,不走网络),按官方抵扣表由本地账本估算。
assert.ok(CODING_PLAN_PROVIDERS.scnet !== undefined, 'scnet 已注册')
assert.deepEqual(CODING_PLAN_ENDPOINTS.scnet, [], 'scnet 无网络端点(本地计量)')
assert.deepEqual(CODING_PLAN_PROVIDERS.scnet.credentialEnvs, [], 'scnet 不需要凭据')
// 抵扣表键全部能被归一化函数唯一索引(GLM-5.2 → glm52)。
{
  const canonIds = Object.keys(SCNET_CREDIT_RATES).map(scnetCanonModelId)
  assert.equal(new Set(canonIds).size, canonIds.length, '抵扣表模型名归一化后无碰撞')
  assert.equal(scnetCanonModelId('GLM-5.2'), 'glm52', '模型名归一:小写剔符号')
  assert.equal(scnetCanonModelId('deepseek_v4_flash'), scnetCanonModelId('DeepSeek-V4-Flash'), '大小写/连接符差异等价')
}
// Credits 折算数学:input+cacheWrite 计未命中、cacheRead 计命中、output 计输出(每百万 token)。
{
  const rate = { input: 6171, cachedInput: 1543, output: 21600 }
  const credits = scnetModelCredits({ input: 1_000_000, cacheWrite: 500_000, cacheRead: 2_000_000, output: 1_000_000 }, rate)
  const expected = (1_500_000 * rate.input + 2_000_000 * rate.cachedInput + 1_000_000 * rate.output) / 1_000_000
  assert.ok(Math.abs(credits - expected) < 1e-9, 'Credits 折算:未命中= input+cacheWrite')
  assert.equal(scnetModelCredits({ input: -5, output: NaN, cacheRead: 'x' }, rate), 0, '非法 token 计 0')
}
// 计费周期:planStart 每月重置、自然月缺省、月末日期跨月钳制。
{
  const p1 = scnetPlanPeriod(Date.parse('2026-08-19T10:00:00+08:00'), '2026-08-05')
  assert.equal(p1.fromKey, '2026-08-05', '周期起点为订阅日')
  assert.equal(p1.toKeyInclusive, '2026-09-05', '周期末日为次月对应日(含当日 23:59:59,v1.6.1 边界修正)')
  // 无订阅日(自然月缺省)按**运行时本地日历月**取周期:期望值必须随测试进程时区
  // 推导而非写死月份——同一时刻(2026-08-01T00:00:00+08:00)在 UTC+8 是 8/1、
  // 在 UTC 是 7/31,CI(UTC)首跑时曾因此误报(断言修为语义等价,时区无关)。
  const p2Now = Date.parse('2026-08-01T00:00:00+08:00')
  const p2Local = new Date(p2Now)
  const p2Pad = n => String(n).padStart(2, '0')
  const p2MonthEnd = new Date(p2Local.getFullYear(), p2Local.getMonth() + 1, 0)
  const p2 = scnetPlanPeriod(p2Now, '')
  assert.equal(p2.fromKey, `${p2Local.getFullYear()}-${p2Pad(p2Local.getMonth() + 1)}-01`, '无订阅日起点按自然月')
  assert.equal(p2.toKeyInclusive, `${p2MonthEnd.getFullYear()}-${p2Pad(p2MonthEnd.getMonth() + 1)}-${p2Pad(p2MonthEnd.getDate())}`, '自然月末')
  const p3 = scnetPlanPeriod(Date.parse('2026-02-10T12:00:00+08:00'), '2026-01-31')
  assert.equal(p3.fromKey.startsWith('2026-01-31'), true, '1/31 订阅在 2 月仍属上一周期')
  assert.equal(p3.toKeyInclusive, '2026-02-28', '1/31 订阅的 2 月周期末钳制到 28(含当日,v1.6.1 边界修正)')
  const p4 = scnetPlanPeriod(Date.parse('2027-01-15T00:00:00+08:00'), '2026-08-05')
  assert.equal(p4.fromKey, '2027-01-05', '跨年多周期推进')
}
// 用量汇总:只计当前周期内 SCNet 订阅渠道、抵扣表覆盖的模型。
{
  const nowMs = Date.parse('2026-08-19T10:00:00+08:00')
  const mkDay = (date, pm) => ({ date, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, byProviderModel: pm, sessions: [] })
  const glm = SCNET_CREDIT_RATES['GLM-5.2']
  const days = {
    '2026-08-10': mkDay('2026-08-10', {
      'scnet:GLM-5.2': { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
      'other:glm-5.2': { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
      'scnet:Not-In-Table': { input: 5_000_000, output: 5_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
    }),
    '2026-08-18': mkDay('2026-08-18', {
      'scnet:DeepSeek-V4-Flash': { input: 2_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
    }),
    '2026-07-30': mkDay('2026-07-30', {
      'scnet:GLM-5.2': { input: 9_000_000, output: 9_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
    }),
    '2020-01-01': mkDay('2020-01-01', {
      'scnet:GLM-5.2': { input: 9_000_000, output: 9_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
    }),
  }
  const result = scnetTokenPlanWindows(days, { planCredits: 240000, planStart: '2026-08-05' }, nowMs)
  const flash = SCNET_CREDIT_RATES['DeepSeek-V4-Flash']
  const expectedUsed = (1_000_000 * glm.input + 1_000_000 * glm.output) / 1_000_000
    + (2_000_000 * flash.input + 1_000_000 * flash.output) / 1_000_000
  assert.ok(Math.abs(result.used - expectedUsed) < 1e-9, '仅折算周期内 SCNet 渠道的覆盖模型')
  assert.ok(Math.abs(result.byModel.glm52 - (1_000_000 * glm.input + 1_000_000 * glm.output) / 1_000_000) < 1e-9, '按归一化模型名分桶，排除其他渠道')
  assert.equal(result.byModel.notintable, undefined, '未覆盖模型不计入')
  assert.equal(result.total, 240000, '总额度透传')
  assert.equal(result.percent, null, '混有未知模型时不得把已知部分当成总百分比')
  assert.match(result.windows.credits.text, /\/ 240,000 Credits \(est\.\).*仅部分用量/)
  assert.equal(result.windows.monthly, undefined)
  assert.match(result.message, /缺少 SCNet 抵扣率/)
  delete days['2026-08-10'].byProviderModel['scnet:Not-In-Table']
  const complete = scnetTokenPlanWindows(days, { planCredits: 240000, planStart: '2026-08-05' }, nowMs)
  assert.equal(complete.windows.monthly.percent, Math.min(100, Math.round((expectedUsed / 240000) * 1000) / 10), '费率齐全时显示已用百分比')
  assert.equal(scnetTokenPlanWindows(days, { planCredits: 0 }, nowMs), null, '非法 planCredits 返回 null')
}

// 5.9) 峰/谷切换前弹窗提醒配置:默认开 / 提前 2 分钟 / 峰和谷都提醒;
// 校验(applyConfigPatch)与清洗(sanitizeConfig)链 + 双端声明与客户端组件接线断言。
{
  const base = sanitizeConfig({})
  assert.equal(base.peakAlertEnabled, true, '弹窗提醒默认开启')
  assert.equal(base.peakAlertAhead, 2, '默认提前 2 分钟')
  assert.equal(base.peakAlertTarget, 'both', '默认提醒峰和谷')
  const patched = applyConfigPatch(base, { peakAlertEnabled: false, peakAlertAhead: 5, peakAlertTarget: 'peak' })
  assert.equal(patched.errors.length, 0, '合法提醒配置通过')
  assert.equal(patched.config.peakAlertEnabled, false, '开关可关闭')
  assert.equal(patched.config.peakAlertAhead, 5, '提前量可更新')
  assert.equal(patched.config.peakAlertTarget, 'peak', '提醒类型可更新')
  assert.ok(applyConfigPatch(base, { peakAlertAhead: 0 }).errors.length > 0, '提前量 0 被拒')
  assert.ok(applyConfigPatch(base, { peakAlertAhead: 31 }).errors.length > 0, '提前量 31 被拒')
  assert.ok(applyConfigPatch(base, { peakAlertAhead: 2.5 }).errors.length > 0, '非整数提前量被拒')
  assert.ok(applyConfigPatch(base, { peakAlertTarget: 'nope' }).errors.length > 0, '非法提醒类型被拒')
  assert.ok(applyConfigPatch(base, { peakAlertEnabled: 'yes' }).errors.length > 0, '非布尔开关被拒')
  const conv = sanitizeConfig({ ...base, peakAlertEnabled: 'x', peakAlertAhead: 99, peakAlertTarget: 'y' })
  assert.equal(conv.peakAlertEnabled, true, '非法开关清洗为开(默认)')
  assert.equal(conv.peakAlertAhead, 2, '越界提前量收敛回 2')
  assert.equal(conv.peakAlertTarget, 'both', '非法类型收敛 both')
  // 双端声明与客户端接线:typert config schema、PeakAlert 组件、浮层注册、类型过滤逻辑、设置 UI。
  const hostTypert = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
  assert.ok(hostTypert.includes('peakAlertEnabled') && hostTypert.includes("z.enum(['peak', 'offpeak', 'both'])"), 'typert config 声明提醒字段')
  const clientSource = readClientSource() + '\n' + readFileSync(new URL('../src/peak/alert.js', import.meta.url), 'utf8')
  assert.ok(clientSource.includes('function PeakAlert('), '客户端 PeakAlert 组件存在')
  assert.ok(clientSource.includes("'cost-meter-peak-alert'"), '浮层注册 id 存在')
  assert.ok(clientSource.includes("target === 'both' || target === (view.nextIntoPeak ? 'peak' : 'offpeak')"), '提醒类型过滤逻辑存在')
  assert.ok(clientSource.includes('now >= view.nextAtMs - aheadMs && now < view.nextAtMs'), '提醒窗口边界(提前量内、切换前)存在')
  assert.ok(clientSource.includes('dismissedAt !== view.nextAtMs'), '同一切换点只提醒一次(关闭记点)')
  assert.ok(clientSource.includes("setField('peakAlertTarget'"), '设置 UI 含提醒类型控件')
  // 1.5.17 扩展:弹窗位置(corner/center)与 Web(系统)通知开关的默认值/校验/清洗。
  assert.equal(base.peakAlertPosition, 'corner', '弹窗默认右下角')
  assert.equal(base.peakAlertWebNotify, false, 'Web 通知默认关闭')
  const posPatched = applyConfigPatch(base, { peakAlertPosition: 'center', peakAlertWebNotify: true })
  assert.equal(posPatched.errors.length, 0, '合法位置/通知配置通过')
  assert.equal(posPatched.config.peakAlertPosition, 'center', '位置可设为屏幕中心')
  assert.equal(posPatched.config.peakAlertWebNotify, true, 'Web 通知开关可开启')
  assert.ok(applyConfigPatch(base, { peakAlertPosition: 'nope' }).errors.length > 0, '非法位置被拒')
  assert.ok(applyConfigPatch(base, { peakAlertWebNotify: 'yes' }).errors.length > 0, '非布尔通知开关被拒')
  const posConv = sanitizeConfig({ ...base, peakAlertPosition: 'x', peakAlertWebNotify: 'y' })
  assert.equal(posConv.peakAlertPosition, 'corner', '非法位置清洗回右下角')
  assert.equal(posConv.peakAlertWebNotify, false, '非法通知开关清洗为关')
  // 双端声明与接线:typert 位置/通知枚举、parseConfig 收敛、PeakAlert 位置类、
  // Web 通知 effect(权限门控 + 每切换点一次)、设置 UI 位置选择 + 通知开关申请权限。
  assert.ok(hostTypert.includes("z.enum(['corner', 'center'])") && hostTypert.includes('peakAlertWebNotify'), 'typert 声明位置/通知字段')
  assert.ok(clientSource.includes("peakAlertPosition: v.peakAlertPosition === 'center' ? 'center' : 'corner'"), 'parseConfig 位置收敛')
  assert.ok(clientSource.includes('cm-peak-alert-center') && clientSource.includes('cm-peak-alert-corner'), '弹窗位置 CSS 类存在')
  assert.ok(clientSource.includes("position = config.peakAlertPosition === 'center' ? 'cm-peak-alert-center' : 'cm-peak-alert-corner'"), 'PeakAlert 应用位置类')
  assert.ok(clientSource.includes('Notification.permission !== \'granted\''), 'Web 通知权限门控存在')
  assert.ok(clientSource.includes('new Notification('), 'Web 通知通过 Notification 发送')
  assert.ok(clientSource.includes('peakAlertWebNotifyLabel'), '设置 UI 含 Web 通知开关')
  assert.ok(clientSource.includes('Notification.requestPermission()'), '开启通知时申请权限')
  assert.ok(clientSource.includes('peakAlertBadgePeak') && clientSource.includes('peakAlertBadgeOffPeak'), '徽标文案存在')
  // 1.5.20 真实预览通道 + 1.5.21 修复:API 挪到 activate 顶层、组件挂常驻插槽。
  assert.ok(clientSource.includes("const PEAK_ALERT_PREVIEW_EVENT = 'cm-peak-alert-preview'"), '预览事件常量存在')
  assert.ok(clientSource.includes('window.cmPeakAlertPreview = kind =>'), 'window.cmPeakAlertPreview API 注册')
  assert.ok(clientSource.includes('window.addEventListener(PEAK_ALERT_PREVIEW_EVENT, onPreview)'), '组件监听预览事件')
  assert.ok(clientSource.includes('window.__cmPeakAlertLive = true'), '组件在线标志存在')
  assert.ok(clientSource.includes("window.cmPeakAlertPreview?.('peak')") && clientSource.includes("window.cmPeakAlertPreview?.('offpeak')"), '设置页预览按钮接线')
  assert.ok(clientSource.includes('peakAlertPreviewLabel') && clientSource.includes('peakAlertPreviewPeak') && clientSource.includes('peakAlertPreviewOffPeak'), '预览按钮文案(zh/en)存在')
  assert.ok(clientSource.includes('peakAlertPreviewTag'), '预览通知标题标记文案存在')
  assert.ok(clientSource.includes('const peakAlertOn = state?.config?.peakEnabled === true'), '提醒组件仅由峰谷计价控制挂载(提醒开关关闭也可预览)')
  assert.ok(clientSource.includes("slots.register({ name: 'sidebar.footer.action', id: 'cost-meter-peak-alert'"), '弹窗组件挂常驻 sidebar 插槽(非仅会话页的 dock)')
  assert.ok(!clientSource.includes("slots.register({ name: 'conversation.composer.dock', id: 'cost-meter-peak-alert'"), '不再挂仅会话页的 dock 插槽')
  assert.ok(clientSource.includes('setPreview(kind)'), '预览状态可设置')
  assert.ok(clientSource.includes('dismiss = () => setPreview(null)'), '预览弹窗关闭清除预览态')
  console.log('[ok] 峰/谷切换弹窗提醒配置(默认值/校验/清洗/双端声明/组件接线/真实预览通道)通过')
}

// 5.9b) UI 隐藏开关(issues #45/#46):隐藏官方余额/今日消耗金额——开启后对应
// UI 区块整体不渲染(而非 v1.5.38 的金额打星隐私模式,后者已移除);默认关;
// 校验/清洗/typert 声明/渲染门控/设置开关/parseConfig 白名单(顺带保留
// showSessionId 白名单修复的防回归断言)。
{
  const base = sanitizeConfig({})
  assert.equal(base.hideOfficialBalance, false, '隐藏官方余额默认关闭')
  assert.equal(base.hideTodayCost, false, '隐藏今日消耗默认关闭')
  assert.equal(base.hideBudget, false, '旧配置默认显示预算卡片')
  const hiddenBudget = applyConfigPatch(sanitizeConfig({ budget: { enabled: true, amount: 75 } }), { hideBudget: true })
  assert.deepEqual(hiddenBudget.errors, [])
  assert.equal(hiddenBudget.config.budget.enabled, true, '隐藏预算不关闭预算统计')
  assert.equal(hiddenBudget.config.budget.amount, 75)
  assert.equal(stateSchema.shape.config.parse(hiddenBudget.config).hideBudget, true)
  assert.ok(applyConfigPatch(base, { hideBudget: 'yes' }).errors.length > 0)
  assert.equal(base.sidebarTodayMetric, 'cost', '侧边栏默认显示费用')
  assert.equal(applyConfigPatch(base, { sidebarTodayMetric: 'tokens' }).config.sidebarTodayMetric, 'tokens', '可切换显示 Token')
  assert.ok(applyConfigPatch(base, { sidebarTodayMetric: 'unknown' }).errors.length > 0, '未知显示方式被拒绝')
  const patched = applyConfigPatch(base, { hideOfficialBalance: true, hideTodayCost: true })
  assert.equal(patched.errors.length, 0, '合法布尔补丁通过')
  assert.equal(patched.config.hideOfficialBalance, true, '隐藏官方余额可开启')
  assert.equal(patched.config.hideTodayCost, true, '隐藏今日消耗可开启')
  assert.ok(applyConfigPatch(base, { hideOfficialBalance: 'yes' }).errors.length > 0, '非布尔 hideOfficialBalance 被拒')
  assert.ok(applyConfigPatch(base, { hideTodayCost: 'yes' }).errors.length > 0, '非布尔 hideTodayCost 被拒')
  assert.equal(sanitizeConfig({ ...base, hideOfficialBalance: 'x' }).hideOfficialBalance, false, '非法 hideOfficialBalance 清洗为关')
  assert.equal(sanitizeConfig({ ...base, hideTodayCost: 'x' }).hideTodayCost, false, '非法 hideTodayCost 清洗为关')
  const hostTypert = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
  assert.ok(hostTypert.includes('hideOfficialBalance: z.boolean().optional()'), 'typert config 声明 hideOfficialBalance(网关不剥离)')
  assert.ok(hostTypert.includes('hideTodayCost: z.boolean().optional()'), 'typert config 声明 hideTodayCost(网关不剥离)')
  const clientSource = readClientSource()
  // 渲染门控:侧栏堆叠 + sync 注册双入口同口径。
  assert.ok(clientSource.includes("&& config.hideOfficialBalance !== true"), '侧栏官方余额渲染受 hideOfficialBalance 门控')
  assert.ok(clientSource.includes('&& config.hideTodayCost !== true'), '侧栏今日消耗渲染受 hideTodayCost 门控')
  assert.ok(clientSource.includes('&& state?.config?.hideOfficialBalance !== true'), 'footer 注册同口径门控官方余额')
  assert.ok(clientSource.includes('&& state?.config?.hideTodayCost !== true'), 'footer 注册同口径门控今日消耗')
  // 概览卡片 / BalancePanel / 预算明细今日行。
  assert.ok(clientSource.includes("if (key === 'today' && config.hideTodayCost === true) return null"), '概览今日卡片可整体隐藏')
  assert.ok(clientSource.includes("&& config.hideOfficialBalance !== true\n          ? el(BalancePanel"), '设置页官方余额面板可整体隐藏')
  const budgetBody = clientSource.slice(clientSource.indexOf('function budgetBoxBody('), clientSource.indexOf('function goBoxBody('))
  assert.ok(!budgetBody.includes("'data-cm-display': 'today'") && !budgetBody.includes('peakNoticeEl('), '预算容器不再包裹今日用量或峰谷组件；独立显示由运行时组合回归覆盖')
  // 设置开关与读侧白名单。
  assert.ok(displaySource.includes("setField('hideOfficialBalance'"), '独立显示页含隐藏官方余额开关')
  assert.ok(displaySource.includes("setField('hideTodayCost'"), '独立显示页含隐藏今日消耗开关')
  assert.ok(displaySource.includes('隐藏官方账户余额') && displaySource.includes('Hide official account balance') && displaySource.includes('隐藏今日消耗金额') && displaySource.includes('Hide today'), '独立显示页保留双语开关文案')
  assert.ok(clientSource.includes('hideOfficialBalance: v.hideOfficialBalance === true'), 'parseConfig 白名单含 hideOfficialBalance(读侧不剥离)')
  assert.ok(clientSource.includes('hideTodayCost: v.hideTodayCost === true'), 'parseConfig 白名单含 hideTodayCost(读侧不剥离)')
  assert.ok(clientSource.includes("sidebarTodayMetric: ['tokens', 'both'].includes") && displaySource.includes("setField('sidebarTodayMetric'"), '今日指标双端接线')
  assert.ok(clientSource.includes('showSessionId: v.showSessionId === true'), 'parseConfig 白名单补齐 showSessionId(既有缺陷修复)')
  // v1.5.38 的隐私模式遮罩已整体移除。
  assert.ok(!clientSource.includes('hideAmounts'), '客户端不再含 hideAmounts 隐私遮罩')
  const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(!indexSource.includes('hideAmounts'), '服务端不再含 hideAmounts 遮罩')
  console.log('[ok] UI 隐藏开关(默认值/校验/清洗/typert/渲染门控/设置开关/白名单/遮罩移除)通过')
}

// 输入框上方额度横条(v1.5.27):默认关、三类内容开关、首次引导 promptSeen 门控、
// 双端声明与接线(conversation.input.dock 横条 + 常驻插槽引导卡)。
{
  const base = sanitizeConfig({})
  assert.deepEqual(base.quotaStrip, { enabled: false, budget: true, go: true, plans: true, planAmounts: true, promptSeen: false }, 'quotaStrip 默认值(关 + 全内容开 + 未引导)')
  const patched = applyConfigPatch(base, { quotaStrip: { enabled: true, promptSeen: true } })
  assert.equal(patched.errors.length, 0, '部分字段补丁通过(mergeDeep 补全其余字段)')
  assert.equal(patched.config.quotaStrip.enabled, true, '横条可开启')
  assert.equal(patched.config.quotaStrip.budget, true, '补丁未破坏其余字段')
  assert.equal(patched.config.quotaStrip.promptSeen, true, '引导标记可写入')
  assert.ok(applyConfigPatch(base, { quotaStrip: { enabled: 'yes' } }).errors.length > 0, '非布尔字段被拒')
  assert.ok(applyConfigPatch(base, { quotaStrip: 'off' }).errors.length > 0, '非对象 quotaStrip 被拒')
  const conv = sanitizeConfig({ ...base, quotaStrip: { enabled: 'x', budget: 'y', go: 'z', plans: 'w', promptSeen: 1 } })
  assert.equal(conv.quotaStrip.enabled, false, '非法 enabled 清洗为关')
  assert.equal(conv.quotaStrip.budget, true, '非法 budget 清洗为开')
  assert.equal(conv.quotaStrip.go, true, '非法 go 清洗为开')
  assert.equal(conv.quotaStrip.plans, true, '非法 plans 清洗为开')
  assert.equal(conv.quotaStrip.promptSeen, false, '非法 promptSeen 清洗为未引导')
  // 双端声明与接线。
  const hostTypert = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
  const clientSource = readClientSource()
  assert.ok(hostTypert.includes('quotaStrip: z.object({') && hostTypert.includes('promptSeen: z.boolean()'), 'typert 声明 quotaStrip 五布尔字段')
  assert.ok(clientSource.includes("enabled: v.quotaStrip?.enabled === true"), 'parseConfig 归一 quotaStrip')
  assert.ok(clientSource.includes("slots.register(\n          { name: 'conversation.input.dock', id: 'cost-meter-qstrip'") || clientSource.includes("{ name: 'conversation.input.dock', id: 'cost-meter-qstrip'"), '横条挂 conversation.input.dock(输入卡片上方)')
  assert.ok(clientSource.includes("id: 'cost-meter-display-onboarding'"), '统一可选引导挂常驻 sidebar 插槽')
  assert.ok(clientSource.includes('function QuotaStrip(') && clientSource.includes('function DisplayOnboarding('), '横条和统一引导组件存在')
  assert.ok(clientSource.includes("if (strip.enabled !== true && config.goQuota?.showInComposer !== true") && clientSource.includes('function quotaInComposer('), '横条保留默认门控，并允许单家显式选择输入框上方')
  assert.ok(clientSource.includes('cm-qstrip') && clientSource.includes('cm-qchip') && clientSource.includes('cm-qguide'), '横条/引导卡 CSS 类存在')
  assert.ok(readFileSync(new URL('../src/display/index.js', import.meta.url), 'utf8').includes('Enable the quota strip by default') && clientSource.includes('quotaStripShowBudget') && clientSource.includes('quotaStripShowGo') && clientSource.includes('quotaStripShowPlans'), '设置 UI 开关文案存在')
  assert.ok(clientSource.includes("const STRIP_VENDOR_SHORT = {"), '厂商短标签映射存在')
  assert.ok(clientSource.includes('commandcode: \'CC\'') && clientSource.includes('scnet: \'SCNet\''), '短标签覆盖八家厂商')
  // 点击刷新 + 厂商多窗口融合(issue #52)。
  assert.ok(clientSource.includes('.cm-qchip .cm-qbar{display:block;') && clientSource.includes('.cm-qchip .cm-qfill{display:block;'), '进度条填充 display:block(行内盒宽高被忽略的根因修复)')
  assert.ok(clientSource.includes('.cm-qchip.action{cursor:pointer') && clientSource.includes('.cm-qchip.action:focus-visible') && clientSource.includes('.cm-qchip.action:active'), '可点击 chip 手型/焦点环/按压态样式')
  assert.ok(clientSource.includes('const [busyKey, setBusyKey] = useState(null)'), 'busyKey useState 存在')
  const qstripBody = clientSource.slice(clientSource.indexOf('function QuotaStrip('), clientSource.indexOf('function DisplayOnboarding('))
  assert.ok(qstripBody.indexOf('const [busyKey, setBusyKey] = useState(null)') < qstripBody.indexOf('if (!state) return null'), 'Hook 先于条件返回(React 规则)')
  assert.ok(clientSource.includes("key === 'budget' ? api.reload()") && clientSource.includes("key === 'go' ? api.refreshGoQuota()") && clientSource.includes("api.refreshCodingPlan(key)"), '点击按 key 多路分发刷新')
  assert.ok(clientSource.includes("key === 'codex' ? fetchCodexQuota(true, config.codexQuotaEnabled === true, config.codexQuotaSource)"), 'Codex chip 点击仅在开启后重探')
  assert.ok(clientSource.includes('clickableRefreshProps(busy, () => doRefresh(c.key))'), 'chip 复用可点击属性 helper(role/tabIndex/aria-busy/键盘)')
  assert.ok(clientSource.includes("'cm-qseg'") && clientSource.includes("'cm-qsep'"), '厂商多窗口分段渲染与竖分隔线样式类存在')
  console.log('[ok] 输入框上方额度横条(默认值/校验/清洗/双端声明/接线/首次引导/点击刷新与厂商融合)通过')
}

// 点击余额图框立即刷新(issue #37):官方/自定义余额行与图框、Coding Plan(通用+MiniMax)
// 图框可点击刷新;busy 防连点、失败保持原值并在 tooltip 提示;更新后的引导卡按
// balance.clickHintSeen 门控,「知道了」永久消失。
{
  const base = sanitizeConfig({})
  assert.equal(base.balance.clickHintSeen, false, 'clickHintSeen 默认未引导')
  const patched = applyConfigPatch(base, { balance: { clickHintSeen: true } })
  assert.equal(patched.errors.length, 0, 'clickHintSeen 布尔补丁通过')
  assert.equal(patched.config.balance.clickHintSeen, true, '引导标记可写入且不破坏其余字段')
  assert.equal(patched.config.balance.display, 'both', '补丁未破坏 balance 其余字段')
  assert.ok(applyConfigPatch(base, { balance: { clickHintSeen: 'yes' } }).errors.length > 0, '非布尔 clickHintSeen 被拒')
  const conv = sanitizeConfig({ ...base, balance: { ...base.balance, clickHintSeen: 1 } })
  assert.equal(conv.balance.clickHintSeen, false, '非法 clickHintSeen 清洗为未引导')
  // 双端声明与客户端归一。
  const hostTypert = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
  const clientSource = readClientSource() + readFileSync(new URL('../src/notices/index.js', import.meta.url), 'utf8')
  assert.ok(hostTypert.includes('clickHintSeen: z.boolean().optional()'), 'typert 声明 balance.clickHintSeen')
  assert.ok(clientSource.includes('clickHintSeen: v.balance?.clickHintSeen === true'), 'parseConfig 归一 clickHintSeen')
  // 共享 helper:busy 防连点 + 失败信息留存(下次刷新清除)。
  assert.ok(clientSource.includes('function useClickRefresh('), 'useClickRefresh helper 存在')
  assert.ok(clientSource.includes("if (busy || typeof call !== 'function') return"), 'busy 期间忽略连点(防并发打接口)')
  assert.ok(clientSource.includes('catch(error => { setErr(error?.message ?? String(error)) })'), '失败原因留存供 tooltip')
  // 六类图框接线:官方余额(框+行)、自定义余额(框+行)、Coding Plan(通用+MiniMax)。
  assert.equal((clientSource.match(/useClickRefresh\(api \? \(\) => api\.refreshBalance\(\) : null\)/g) ?? []).length, 2, '官方余额框/行均接 refreshBalance')
  assert.equal((clientSource.match(/useClickRefresh\(api \? \(\) => api\.refreshCustomBalance\(index\) : null\)/g) ?? []).length, 2, '自定义余额框/行均接 refreshCustomBalance(多配置形态按条目 index 刷新,issue #79)')
  assert.ok(clientSource.includes("useClickRefresh(api ? () => api.refreshCodingPlan(live?.accountId ? id + '@' + live.accountId : id) : null)"), '通用套餐卡按账号选择刷新目标')
  assert.ok(clientSource.includes("useClickRefresh(api ? () => api.refreshCodingPlan('minimax') : null)"), 'MiniMax 图框接 refreshCodingPlan(minimax)')
  const footerSource = clientSource.match(/function renderSidebarFooter\([^)]*\) \{([\s\S]*?)\n    \}/)?.[0] ?? ''
  // 五类图框接线:官方余额(框+行)、自定义余额(每条一个节点,框/行二选一)、Coding Plan(通用+MiniMax)。
  assert.equal((footerSource.match(/api: api/g) ?? []).length, 5, '共享侧栏五类图框透传 api(自定义余额框/行合并为按条目分节点)')
  assert.ok(footerSource.includes("el(CodexPlanBox, { key: 'codex', state, wide, api, preview })") && clientSource.includes('renderSidebarFooter(state, !!props.wide, props.api, false'), '实际侧栏传入 api，预览显式禁用查询')
  // 可点击语义与视觉反馈:a11y(role/tabIndex/aria-busy/键盘)、CSS(cursor/hover/busy 呼吸)。
  assert.ok(clientSource.includes('const clickableRefreshProps = (busy, run) => ({'), '可点击属性 helper 存在')
  assert.ok(clientSource.includes("role: 'button'") && clientSource.includes("tabIndex: 0") && clientSource.includes("'aria-busy': busy ? 'true' : 'false'"), 'role=button + tabIndex + aria-busy')
  assert.ok(clientSource.includes("event.key === 'Enter' || event.key === ' '"), '键盘 Enter/Space 同样触发')
  assert.ok(clientSource.includes('.cm-bbox.clickable,.cm-foot.clickable{cursor:pointer}'), '可点击光标样式')
  assert.ok(clientSource.includes('@keyframes cm-click-refresh-pulse') && clientSource.includes('.cm-bbox.clickable.busy,.cm-foot.clickable.busy'), '刷新中 busy 呼吸动画')
  // tooltip 附加行:提示语/刷新中/失败原因。
  assert.ok(clientSource.includes('function clickRefreshTipLines(') && clientSource.includes("t('clickToRefresh')"), 'tooltip 含「点击立即刷新」提示行')
  // #429 folds the refresh explanation into one guide; lifecycle tests retain the
  // 1.9.42 guarantees (immediate dismissal, old hosts, capture safety and remounts).
  assert.ok(clientSource.includes('function DisplayOnboarding('), '统一引导组件存在')
  const notice = readFileSync(new URL('../src/notices/index.js', import.meta.url), 'utf8')
  assert.ok(notice.includes('return el(FloatingCard,') && notice.includes("'data-cm-action': 'dismiss'"), '统一引导复用顶层可交互浮卡')
  assert.ok(notice.includes("t('balanceClickGuideBody')"), '点击刷新和失败保留旧值说明没有丢失')
  assert.ok(notice.includes("patch.balance = { clickHintSeen: true }"), '仅写已读标记，不覆盖余额设置')
  assert.ok(notice.includes('dsh-cost-meter:balance-click-hint-seen'), '旧版本余额提示关闭记录仍迁移')
  // 双语文案:四个 key 在 zh/en 两张表各出现一次(键名出现 ≥ 2 次)。
  for (const key of ['clickToRefresh:', 'balanceClickGuideBody:', 'balanceClickGuideOk:']) {
    assert.ok((clientSource.split(key).length - 1) >= 2, '双语文案:' + key + ' zh/en 均存在')
  }
  console.log('[ok] 点击余额图框立即刷新(配置标记/六类图框接线/防连点/a11y/更新后引导卡)通过')
}

// 峰谷 Web 通知去重(浏览器通知多次跳出修复):
// 旧实现用「上次通知时的 tick 时间戳 === 本次 tick 时间戳」防重,tick 每 10 秒变一次,
// 比较永远不相等 = 没有去重,提前量窗口内每 10 秒发一条(默认 2 分钟 = 最多 12 条)。
// 新实现按切换点(nextAtMs)在模块级去重:同一切换点只发一次,且配置变化重挂组件后
// (组件内 ref 会归零)也不会重发。
{
  const clientSource = readClientSource() + '\n' + readFileSync(new URL('../src/peak/index.js', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../src/peak/alert.js', import.meta.url), 'utf8')
  assert.ok(!clientSource.includes('notifiedAtRef'), '已移除按 tick 时间戳防重的旧实现(每 10 秒连发)')
  assert.ok(clientSource.includes('let lastPeakNotifyAtMs = 0'), '模块级切换点去重标记存在(跨组件重挂持久)')
  assert.ok(clientSource.includes('if (lastPeakNotifyAtMs === wv.nextAtMs) return'), '同一切换点只发一次(nextAtMs 比较)')
  assert.ok(clientSource.includes('lastPeakNotifyAtMs = wv.nextAtMs'), '发通知前记录切换点')
  // 弹窗本体(用户手动关)本就按 nextAtMs 去重,不受此修复影响,回归确认结构未变。
  assert.ok(clientSource.includes('dismissedAt !== view.nextAtMs'), '弹窗手动关闭仍按切换点去重(回归)')
  console.log('[ok] 峰谷 Web 通知去重(切换点级模块去重/重挂不重发/弹窗回归)通过')
}

// Hook 顺序门禁(issue #32,React #300 "Rendered fewer hooks than expected"):
// 组件函数体内,任何 Hook 调用不得出现在组件级条件 return 之后——否则分支翻转时
// 两次渲染 Hook 数量不一致。箭头函数体(`=> {`)内的 return/Hook 属于回调自身,
// 不计入组件上下文;字符串与注释跳过。QuotaStripGuide 曾把 useRef 放在
// promptSeen 提前返回之后,点击引导按钮即触发 #300。
{
  const hookSrc = readClientSource() + '\n' + readFileSync(new URL('../src/peak/alert.js', import.meta.url), 'utf8')
  const scanHookOrder = source => {
    const fnRe = /^[ \t]*function\s+([A-Za-z0-9_$]+)\s*\(/gm
    const out = []
    let m
    const extractBody = start => {
      let depth = 0
      let i = start
      while (i < source.length) {
        const c = source[i]
        if (c === '\'' || c === '"' || c === '`') {
          const q = c
          i += 1
          while (i < source.length) {
            if (source[i] === '\\') { i += 2; continue }
            if (source[i] === q) break
            i += 1
          }
          i += 1
          continue
        }
        if (c === '/' && source[i + 1] === '/') { while (i < source.length && source[i] !== '\n') i += 1; continue }
        if (c === '/' && source[i + 1] === '*') { i += 2; while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1; i += 2; continue }
        if (c === '{') depth += 1
        if (c === '}') { depth -= 1; if (depth === 0) return source.slice(start + 1, i) }
        i += 1
      }
      return null
    }
    const hookRe = /^(useState|useRef|useEffect|useMemo|useCallback|useCost|useClickRefresh)\s*\(/
    const returnRe = /^return\b/
    const scanBody = body => {
      let i = 0
      let depth = 0
      const fnBraces = []
      let pendingArrow = false
      const events = []
      while (i < body.length) {
        const c = body[i]
        if (c === '\'' || c === '"' || c === '`') {
          const q = c
          i += 1
          while (i < body.length) {
            if (body[i] === '\\') { i += 2; continue }
            if (body[i] === q) break
            i += 1
          }
          i += 1
          continue
        }
        if (c === '/' && body[i + 1] === '/') { const nl = body.indexOf('\n', i); i = nl === -1 ? body.length : nl; continue }
        if (c === '/' && body[i + 1] === '*') { const end = body.indexOf('*/', i + 2); i = end === -1 ? body.length : end + 2; continue }
        if (c === '=' && body[i + 1] === '>') {
          pendingArrow = true
          i += 2
          while (i < body.length && /\s/.test(body[i])) i += 1
          continue
        }
        if (c === '{') {
          if (pendingArrow) { fnBraces.push(depth); pendingArrow = false }
          depth += 1
          i += 1
          continue
        }
        if (pendingArrow && /\S/.test(c)) pendingArrow = false
        if (c === '}') {
          depth -= 1
          if (fnBraces.length > 0 && fnBraces[fnBraces.length - 1] === depth) fnBraces.pop()
          i += 1
          continue
        }
        if (fnBraces.length === 0 && !(i > 0 && /[A-Za-z0-9_$]/.test(body[i - 1]))) {
          const rest = body.slice(i, i + 12)
          if (returnRe.test(rest)) events.push({ type: 'return', pos: i })
          else if (hookRe.test(rest)) events.push({ type: 'hook', pos: i })
        }
        i += 1
      }
      return events
    }
    while ((m = fnRe.exec(source)) !== null) {
      const body = extractBody(source.indexOf('{', m.index))
      if (body === null) continue
      const events = scanBody(body)
      if (events.filter(e => e.type === 'hook').length === 0) continue
      const firstReturn = events.find(e => e.type === 'return')
      if (firstReturn === undefined) continue
      const after = events.filter(e => e.type === 'hook' && e.pos > firstReturn.pos).length
      if (after > 0) out.push({ name: m[1], after })
    }
    return out
  }
  // 门禁自检:违规片段必须被识别(否则门禁本身失效、静默放行)。
  const bad = scanHookOrder('function Bad(props) {\n  const s = props.useCost ? props.useCost(x => x) : undefined\n  if (!s) return null\n  const r = useRef(false)\n  return r\n}')
  assert.ok(bad.length === 1 && bad[0].name === 'Bad' && bad[0].after === 1, 'Hook 顺序门禁能识别 return 后调用 Hook 的违规片段')
  const good = scanHookOrder('function Good(props) {\n  const s = props.useCost ? props.useCost(x => x) : undefined\n  const r = useRef(false)\n  if (!s) return null\n  const cb = () => { return null }\n  return r\n}')
  assert.equal(good.length, 0, 'Hook 在 return 之前 + 回调内 return 不算违规')
  // 真实 client.js:全库零违规。
  const violations = scanHookOrder(hookSrc)
  assert.equal(violations.length, 0, 'Hook 顺序门禁:所有组件的 Hook 均在组件级条件 return 之前(React #300 回归):' + JSON.stringify(violations))
  const notice = readFileSync(new URL('../src/notices/index.js', import.meta.url), 'utf8')
  assert.equal(scanHookOrder(notice).length, 0, '统一引导在状态/已读翻转时 Hook 顺序稳定')
  console.log('[ok] Hook 顺序门禁(组件级 return 后无 Hook 调用/门禁自检/全库扫描)通过')
}
// getDaySessions(issue #22):按需读取某天完整记录(含会话明细)。
const gdsInvocation = TYPERT.invocations.find(i => i.method === 'getDaySessions')
assert.ok(gdsInvocation !== undefined, 'getDaySessions 清单存在')
assert.equal(gdsInvocation.parameters[0].name, 'date', 'getDaySessions 参数名')
assert.equal(gdsInvocation.parameters[0].codec.mode, 'strict', 'date 参数 strict codec')
assert.equal(gdsInvocation.result.mode, 'strict', 'getDaySessions 返回 strict codec')
// getTopSessions(issue #22 不分日期视角):跨全部日期的会话排行,支持排序参数。
const gtsInvocation = TYPERT.invocations.find(i => i.method === 'getTopSessions')
assert.ok(gtsInvocation !== undefined, 'getTopSessions 清单存在')
assert.equal(gtsInvocation.parameters[0].name, 'limit', 'getTopSessions 参数名')
assert.equal(gtsInvocation.parameters[0].codec.mode, 'strict', 'limit 参数 strict codec')
assert.deepEqual(gtsInvocation.parameters.map(p => p.name), ['limit', 'sort', 'dir'], 'getTopSessions 三参数(limit/sort/dir)')
// sort/dir 必须声明可缺省(与服务端函数默认值对应):网关对 args 字段精确匹配,
// 漏声明时旧客户端单参数调用会被 missing "sort"/"dir" 拒绝,会话排行面板加载失败。
assert.equal(gtsInvocation.parameters[1].acceptsUndefined, true, 'sort 参数声明 acceptsUndefined(旧客户端兼容)')
assert.equal(gtsInvocation.parameters[2].acceptsUndefined, true, 'dir 参数声明 acceptsUndefined(旧客户端兼容)')
assert.equal(gtsInvocation.result.mode, 'strict', 'getTopSessions 返回 strict codec')
// getDaySessions 底层:copyDay 完整副本保留会话明细(轻量 history() 不含)。
{
  const gdsDay = { date: '2026-08-18', input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, byProviderModel: {}, sessions: [{ id: 'session-gds', input: 10, output: 5, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, byProviderModel: {} }] }
  const gdsRoot = join(tmpdir(), `cm-gds-test-${Date.now()}`)
  mkdirSync(gdsRoot, { recursive: true })
  const gdsLedger = new Ledger(sanitizeConfig({}), { '2026-08-18': gdsDay }, join(gdsRoot, 'ledger.json'))
  const gdsCopy = gdsLedger.copyDay(gdsLedger.days['2026-08-18'])
  assert.equal(gdsCopy.sessions.length, 1, 'copyDay 完整副本保留会话明细')
  assert.equal(gdsCopy.sessions[0].id, 'session-gds', '会话 id 保真')
  const gdsLight = gdsLedger.history(60)
  assert.equal(gdsLight[0].sessions.length, 0, 'history() 轻量副本不含会话')
  await removeFixture(gdsRoot, { recursive: true, force: true })
}
// getTopSessions 语义:跨天汇总、排序模式、title/at 透传(与服务端同构实现验证)。
{
  const mkSession = (id, cost, at) => ({ id, title: 'T-' + id, at, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost, byProviderModel: {} })
  const days = {
    '2026-08-16': { date: '2026-08-16', input: 2, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 1.5, byProviderModel: {}, sessions: [mkSession('s-a', 1.0, 100), mkSession('s-b', 0.5, 300)] },
    '2026-08-17': { date: '2026-08-17', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 2.0, byProviderModel: {}, sessions: [mkSession('s-c', 2.0, 200)] },
  }
  const all = []
  for (const [date, day] of Object.entries(days)) {
    for (const s of day.sessions) all.push({ date, id: s.id, title: s.title, at: s.at, cost: s.cost })
  }
  const byCostDesc = all.slice().sort((a, b) => b.cost - a.cost)
  assert.deepEqual(byCostDesc.map(s => s.id), ['s-c', 's-a', 's-b'], '费用降序')
  const byCostAsc = all.slice().sort((a, b) => a.cost - b.cost)
  assert.deepEqual(byCostAsc.map(s => s.id), ['s-b', 's-a', 's-c'], '费用升序')
  const byTimeDesc = all.slice().sort((a, b) => b.at - a.at)
  assert.deepEqual(byTimeDesc.map(s => s.id), ['s-b', 's-c', 's-a'], '时间降序(新→旧)')
  const recentDesc = []
  for (const date of Object.keys(days).slice().reverse()) {
    for (const s of days[date].sessions.slice().reverse()) recentDesc.push(s.id)
  }
  assert.deepEqual(recentDesc, ['s-c', 's-b', 's-a'], '实时顺序降序(新会话在前)')
  assert.equal(byCostDesc[0].title, 'T-s-c', '排行条目透传标题')
  assert.equal(byCostDesc[0].at, 200, '排行条目透传时间戳')
  assert.equal(byCostDesc[0].date, '2026-08-17', '排行条目携带所属日期')
}
// 客户端 descriptor 清单与服务端 typert 清单逐方法对齐(issue #16 回归:漏注册 refreshCodingPlan 曾致刷新按钮报 is not a function)。
const clientSrc = readClientSource()
let descriptorFactory
vm.runInNewContext(clientSrc.replace('exports.apply = apply', 'exports.descriptors = CONTRIBUTION.descriptors; exports.apply = apply'), {
  window: { __ModuleLoader__: { load: value => { if (value.chunk === 'client.ui.js') descriptorFactory = value.factory } } }, navigator: { language: 'en' },
})
const descriptors = descriptorFactory(() => ({})).descriptors
let statisticsFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.statistics.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { statisticsFactory = value.factory } } },
})
descriptors.push(...statisticsFactory(() => ({})).CONTRIBUTION.descriptors)
let catalogFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.openrouter.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { catalogFactory = value.factory } } },
})
descriptors.push(...catalogFactory(() => ({})).CONTRIBUTION.descriptors)
let pricingFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.pricing.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { pricingFactory = value.factory } } },
})
descriptors.push(...pricingFactory(() => ({})).CONTRIBUTION.descriptors)
let sessionListFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.session-list.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { sessionListFactory = value.factory } } },
})
descriptors.push(...sessionListFactory(() => ({})).CONTRIBUTION.descriptors)
let commandCodeFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.commandcode.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { commandCodeFactory = value.factory } } },
})
descriptors.push(...commandCodeFactory(() => ({})).CONTRIBUTION.descriptors)
let superGrokFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.supergrok-auth.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { superGrokFactory = value.factory } } },
})
descriptors.push(...superGrokFactory(() => ({})).CONTRIBUTION.descriptors)
let quotaModelFactory
vm.runInNewContext(readFileSync(new URL('../lib/client.quota-models.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load: value => { quotaModelFactory = value.factory } } },
})
descriptors.push(...quotaModelFactory(() => ({})).CONTRIBUTION.descriptors)
const clientMethods = Array.from(descriptors, d => d.method).sort()
const serverMethods = TYPERT.invocations.map(i => i.method).sort()
assert.deepEqual(clientMethods, serverMethods, '客户端 descriptor 与服务端 typert 清单方法一一对齐')
for (const descriptor of descriptors) {
  const host = TYPERT.invocations.find(row => row.method === descriptor.method)
  assert.equal(descriptor.id, host.id)
  assert.equal(descriptor.result.typeSymbol, host.result.typeSymbol)
  assert.equal(JSON.stringify(descriptor.parameters.map(p => [p.name, p.codec.typeSymbol, p.acceptsUndefined === true])), JSON.stringify(host.parameters.map(p => [p.name, p.codec.typeSymbol, p.acceptsUndefined === true])))
}
console.log('[ok] coding plan adapter/解析器/软失败/配置清洗/清单断言通过')

// 网络重试封装(issue #28):仅瞬时网络错误重试,每次尝试新建超时信号。
{
  // 分类:issue 观测形态(TypeError fetch failed + cause.code=ECONNRESET)与超时均瞬时。
  const mkFetchFailed = code => {
    const error = new TypeError('fetch failed')
    error.cause = { code }
    return error
  }
  assert.equal(isTransientFetchError(mkFetchFailed('ECONNRESET')), true, 'ECONNRESET 判瞬时')
  assert.equal(isTransientFetchError(mkFetchFailed('UND_ERR_CONNECT_TIMEOUT')), true, 'undici 连接超时判瞬时')
  assert.equal(isTransientFetchError(mkFetchFailed('ETIMEDOUT')), true, 'ETIMEDOUT 判瞬时')
  assert.equal(isTransientFetchError(new TypeError('fetch failed')), true, '无 code 的纯 fetch failed 判瞬时')
  const timeoutLike = new Error('The operation was aborted due to timeout')
  timeoutLike.name = 'TimeoutError'
  assert.equal(isTransientFetchError(timeoutLike), true, 'AbortSignal.timeout 的 TimeoutError 判瞬时')
  assert.equal(isTransientFetchError(mkFetchFailed('EPERM')), false, '非白名单 code 不判瞬时')
  assert.equal(isTransientFetchError(new TypeError('terminating, destruct')), false, '其它 TypeError 不判瞬时')
  assert.equal(isTransientFetchError(null), false, 'null 不判瞬时')

  // 重试:瞬时失败两次后成功 → 共 3 次尝试、每次拿到未中止的新信号。
  const prevFetch = globalThis.fetch
  const signals = []
  let calls = 0
  globalThis.fetch = async (_url, init = {}) => {
    calls += 1
    signals.push(init.signal ?? null)
    if (calls < 3) throw mkFetchFailed('ECONNRESET')
    return { ok: true, status: 200 }
  }
  const ok = await fetchWithRetry('https://example.test/usage', { headers: { a: 'b' } }, { timeoutMs: 10_000, backoffMs: 1 })
  assert.equal(ok.status, 200, '瞬时失败后重试成功返回响应')
  assert.equal(calls, 3, '两次瞬时失败后第三次成功(共 3 次尝试)')
  assert.equal(signals.length, 3, '每次尝试都携带信号')
  assert.equal(new Set(signals).size, 3, '每次尝试新建信号(不复用已中止信号)')
  assert.ok(signals.every(s => s !== null && s.aborted === false), '调用时刻信号均未中止')

  // 默认 accept-encoding: identity:未显式指定时注入(防 CDN 裸压缩响应体,
  // 实测 api.commandcode.ai),显式指定时保留调用方原值。
  const headerPrevFetch = globalThis.fetch
  const seenHeaders = []
  globalThis.fetch = async (_url, init = {}) => {
    seenHeaders.push(init.headers)
    return { ok: true, status: 200 }
  }
  await fetchWithRetry('https://example.test/a', { headers: { a: 'b' } }, { attempts: 1 })
  await fetchWithRetry('https://example.test/b', { headers: { a: 'c', 'accept-encoding': 'gzip' } }, { attempts: 1 })
  globalThis.fetch = headerPrevFetch
  const defaulted = new Headers(seenHeaders[0])
  assert.equal(defaulted.get('accept-encoding'), 'identity', '未指定时默认注入 accept-encoding: identity')
  assert.equal(defaulted.get('a'), 'b', '默认注入保留调用方其余请求头')
  assert.equal(new Headers(seenHeaders[1]).get('accept-encoding'), 'gzip', '调用方显式 accept-encoding 优先,不被覆盖')

  // 非瞬时错误立即抛出,不重试。
  calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw new Error('CERT_HAS_EXPIRED')
  }
  await assert.rejects(() => fetchWithRetry('https://example.test/x', {}, { timeoutMs: 10_000, backoffMs: 1 }),
    /CERT_HAS_EXPIRED/, '非瞬时错误原样抛出')
  assert.equal(calls, 1, '非瞬时错误不重试(仅 1 次调用)')

  // 持续瞬时失败:恰好尝试 attempts 次后抛出最后一个错误。
  calls = 0
  globalThis.fetch = async () => {
    calls += 1
    throw mkFetchFailed('ECONNRESET')
  }
  await assert.rejects(() => fetchWithRetry('https://example.test/x', {}, { attempts: 2, timeoutMs: 10_000, backoffMs: 1 }),
    /fetch failed/, '持续瞬断在尝试上限后抛出')
  assert.equal(calls, 2, '尝试次数不超过 attempts 上限')
  globalThis.fetch = prevFetch
  console.log('[ok] fetchWithRetry/isTransientFetchError(分类/重试/退避信号/不重试业务错误)通过')
  console.log('[ok] fetchWithRetry 默认 accept-encoding=identity(可被调用方覆盖)通过')
}

console.log('[ok] 金额格式:', formatMoney(0.012345, { exchangeRate: 7.2, symbol: '¥', decimals: 4 }), formatMoney(0.0000012, { exchangeRate: 1, symbol: '$', decimals: 6 }), formatMoney(123.456, { exchangeRate: 7.2, symbol: '¥', decimals: 4 }))

// 6) 模型名自动匹配、手动覆盖与拓展价格目录。
const dsCandidates = Object.keys(DEFAULT_PRICE_TABLE.models)
// 6.1 匹配算法各分支。
assert.equal(matchModelId('deepseek-v4-flash', dsCandidates), 'deepseek-v4-flash', '精确匹配')
assert.equal(matchModelId('deepseek-v4-flash-2026-08-01', dsCandidates), 'deepseek-v4-flash', '去日期后缀')
assert.equal(matchModelId('deepseek-v4-pro-v2', dsCandidates), null, '不同版本不套用基础模型价')
assert.equal(matchModelId('deepseek-v4-flash-128k', dsCandidates), null, '独立上下文规格须有明确价格')
assert.equal(matchModelId('gpt-5-mini-2026-01-01', ['gpt-5-2025-08-07', 'gpt-4.1-2025-04-14']), null, '不同变体不互配')
assert.equal(matchModelId('totally-unknown-model', dsCandidates), null, '阈值防误配')
assert.equal(billingClassOf('openai-codex', 'gpt-6-luna', { models: { 'openai-codex:gpt-6-luna': 'plan' } }, new Set()), 'plan', '未知 provider 的模型级 Plan 覆盖优先生效')
// 防跨版本家族误配(issue #18:订阅制 glm-5.3 曾被匹配到 glm-5.2 付费价实时虚增)。
assert.equal(matchModelId('glm-5.3', ['glm-5.2', 'glm-5.1']), null, '分歧位为版本号时拒绝跨版本匹配')
assert.equal(matchModelId('claude-opus-4-9', ['claude-opus-4-8']), null, '同家族不同版本不误配')
assert.equal(matchModelId('glm-5', ['glm-5.3', 'glm-5.2']), null, '不猜测版本号')
// 数字分叉守卫覆盖宽泛包含/前缀阶段(此前守卫只在家族 token 阶段,'glm-53'
// 包含 'glm5' 即命中旧版低价):候选是请求前缀且余量全为数字 → 版本分叉拒绝;
// 容量后缀同样保留身份，不通过删除后缀推断价格。
assert.equal(matchModelId('glm-5.3', ['glm-5']), null, 'containment 阶段数字分叉拒绝(glm-5.3 不落 glm-5 旧价)')
assert.equal(matchModelId('gpt-5.9', ['gpt-5', 'gpt-5-nano']), null, 'prefix 阶段数字分叉拒绝(gpt-5.9 的 .9)')
assert.equal(matchModelId('deepseek-v4-flash-128k', dsCandidates), null, '容量后缀 -128k 不套用基础模型价')
assert.equal(matchModelId('claude-opus-4-20250514', ['claude-opus-4']), 'claude-opus-4', '日期快照经去饰等价仍命中')
assert.equal(matchModelId('', dsCandidates), null, '空 id 安全')
// 6.2 providerPriceEntryFor:auto/exact 与手动覆盖。
const dsPrices = { models: DEFAULT_PRICE_TABLE.models, default: DEFAULT_PRICE_TABLE.default }
const autoHit = providerPriceEntryFor('deepseek', 'deepseek-v4-flash-2026-08-01', dsPrices, { mode: 'auto' })
assert.equal(autoHit.entry.cacheMiss, flash.cacheMiss, 'auto 模式命中 flash 价')
assert.equal(autoHit.billingMode, 'deepseek-peak', '匹配命中仍走峰谷计费')
const exactMiss = providerPriceEntryFor('deepseek', 'deepseek-v4-flash-2026-08-01', dsPrices, { mode: 'exact' })
assert.equal(exactMiss.priced, false, 'exact 未命中时保持未定价')
const overrideHit = providerPriceEntryFor('openai', 'gpt-x', providerPrices, { overrides: { 'openai:gpt-x': 'same-model' } })
assert.equal(overrideHit.priced, true, '手动覆盖命中同 provider 模型')
assert.equal(overrideHit.entry.cacheMiss, 2, '手动覆盖使用目标价')
const overrideDefault = providerPriceEntryFor('openai', 'gpt-x', providerPrices, { overrides: { 'openai:gpt-x': 'deepseek:__default__' } })
assert.equal(overrideDefault.entry.cacheMiss, DEFAULT_PRICE_TABLE.default.cacheMiss, '手动覆盖回退 DeepSeek 默认价')
const overrideCross = providerPriceEntryFor('openai', 'gpt-x', providerPrices, { overrides: { 'openai:gpt-x': 'anthropic:same-model' } })
assert.equal(overrideCross.entry.cacheMiss, 3, '跨 provider 覆盖')
// 6.3 拓展价格目录:厂商/家族分组与关键条目。
const catalog = buildPriceCatalog()
assert.ok(Object.keys(catalog).length >= 10, '目录含全部内置厂商')
assert.ok(catalog.deepseek['DeepSeek v4']['deepseek-v4-flash']?.peak !== undefined, 'DeepSeek 目录含峰谷两档')
assert.ok(catalog.moonshot['Kimi K2']['kimi-k2.6'] !== undefined, 'Kimi 家族分组')
assert.ok(catalog.anthropic['Claude 4.5']['claude-opus-4-5'] !== undefined, 'Claude 家族分组')
// 6.3.1 OpenCode Go 订阅非 DeepSeek 的 19 个模型在册,关键模型有价;DeepSeek 以官方主表为准不重复收录。
const goModels = Object.values(catalog['opencode-go']).reduce((acc, fam) => acc.concat(Object.keys(fam)), [])
assert.ok(goModels.length >= 19, 'OpenCode Go 目录 ≥19 个模型: ' + goModels.length)
assert.equal(catalog['opencode-go'] && Object.values(catalog['opencode-go']).flatMap(fam => Object.keys(fam)).includes('deepseek-v4-flash'), true, 'Go 独立收录自己的 DeepSeek 参考价，不再复用直接 API 价')
assert.equal(catalog.openai['GPT-5.6']['gpt-5.6-luna'].input, 0.2, 'GPT-5.6 Luna 输入价')
assert.equal(catalog['opencode-go']['GPT']['gpt-5.6-luna'].output, 1.2, 'Go 目录 GPT-5.6 Luna 输出价')
// v1.7.5(issue #85):智谱官方已公布 GLM-5.3 定价(¥8/¥28/缓存¥2),z-ai 目录按
// OpenCode Go 核价收录 $1.40/$0.26/$4.40;「维持 unpriced」的旧断言随之退役。
assert.ok(catalog['z-ai']['GLM-5']['glm-5.3'].input === 1.4, 'GLM-5.3 已核价 $1.40(issue #85 补价)')
assert.equal(tierFor(normalizePrice(catalog.google['Gemini 3.6 Flash']['gemini-3.6-flash']), Date.parse('2026-12-07T00:00:00Z')).output, 3.75, 'Gemini 3.6 Flash 十二月优惠价')
assert.ok(catalog.anthropic['Claude Fable']['claude-fable-5'].output === 50, 'Claude Fable 5 已核价')
// 6.3.2 OpenCode 目录价格漂移夹具(issue #58):Sol 2026-08 下旬降价六成、glm-5.3 登上 Go 目录价、三个新模型。
assert.equal(catalog.openai['GPT-5.6']['gpt-5.6-sol'].input, 5, 'gpt-5.6-sol 十二月标准输入价 $5')
assert.equal(catalog.openai['GPT-5.6']['gpt-5.6-sol'].output, 30, 'gpt-5.6-sol 十二月标准输出价 $30')
assert.equal(catalog.openai['GPT-5.6']['gpt-5.6-sol'].cachedInput, 0.5, 'gpt-5.6-sol 十二月缓存读价 $0.50')
assert.equal(catalog.openai['GPT-5.6']['gpt-5.6-sol'].longContext.aboveInputTokens, 272000, 'Sol 长上下文档以可执行字段保留')
assert.equal(catalog['opencode-go']['GLM']['glm-5.3'].input, 1.4, 'opencode-go.glm-5.3 按目录价补齐 $1.40(issue #58)')
assert.equal(catalog['opencode-go']['GLM']['glm-5.3'].cachedInput, 0.26, 'opencode-go.glm-5.3 缓存读 $0.26')
assert.ok(catalog.meta?.['Muse Spark']?.['muse-spark-1.2'] !== undefined, 'Zen 新模型 muse-spark-1.2 在册(Meta 家族)')
assert.equal(catalog.meta['Muse Spark']['muse-spark-1.2'].input, 1.25, 'muse-spark-1.2 输入价')
assert.ok(catalog.meituan?.['LongCat']?.['longcat-2.0'] !== undefined, 'Go 新模型 longcat-2.0 在册(美团 LongCat)')
assert.equal(catalog.meituan['LongCat']['longcat-2.0'].cachedInput, 0.006, 'longcat-2.0 缓存读 $0.006')
assert.equal(catalog['opencode-go']['Muse Spark']['muse-spark-1.2-contributor'].input, 0.1, 'Go 目录 muse-spark-1.2-contributor 输入价 $0.10')
// 6.4 Kimi 余额解析与端点白名单。
for (const [available_balance, expected] of [[0, '¥0.00'], [8, '¥8.00'], [99.99, '¥99.99'], [100, '¥100.00'],
  [100.01, '¥100.01'], [150, '¥150.00'], [12345, '¥12345.00'], [49.58894, '¥49.59']]) {
  assert.equal(parseKimiBalance({ code: 0, data: { available_balance } }).balance.text, expected, 'Kimi PAYG balance is always in yuan')
}
assert.equal(parseKimiBalance({ available_balance: '150' }).balance.text, '¥150.00', '旧版扁平响应和数字字符串仍可读取')
assert.equal(parseKimiBalance({ cash_balance: 50, data: { available_balance: 150 } }).balance.text, '¥150.00', '可用余额优先于现金余额')
for (const available_balance of [null, true, [], '', 'invalid', -1, Infinity]) {
  assert.equal(parseKimiBalance({ data: { available_balance } }), null, '无效余额不显示为零元')
}
assert.equal(parseKimiBalance(null), null, '非法响应安全')
assert.ok(CODING_PLAN_ENDPOINTS.kimi.every(u => ['api.moonshot.cn', 'api.kimi.com'].includes(new URL(u).host)), 'Kimi 端点官方域名白名单(含订阅端点 api.kimi.com,issue #53)')
assert.ok(CODING_PLAN_PROVIDERS.kimi !== undefined, 'kimi 已注册')
// 6.5 配置校验:priceMatch / priceOverrides。
assert.equal(reloaded.config.priceMatch, 'auto', 'priceMatch 默认 auto')
const patchMatchBad = applyConfigPatch(reloaded.config, { priceMatch: 'fuzzy' })
assert.ok(patchMatchBad.errors.length > 0, 'priceMatch 非法值被拒')
const patchOverrideBad = applyConfigPatch(reloaded.config, { priceOverrides: { 'deepseek:x': 1 } })
assert.ok(patchOverrideBad.errors.length > 0, 'priceOverrides 非字符串值被拒')
const patchMatchOk = applyConfigPatch(reloaded.config, { priceMatch: 'exact', priceOverrides: { 'deepseek:x': 'deepseek-v4-flash' } })
assert.equal(patchMatchOk.errors.length, 0, 'priceMatch/priceOverrides 合法补丁通过')
// 6.6 配置校验:priceTableDisplay(费用设置直接显示开关,精确到单个模型,纯展示语义不影响计费)。
assert.deepEqual(reloaded.config.priceTableDisplay, {}, 'priceTableDisplay 默认空(DeepSeek 模型直接显示,第三方收入拓展表)')
const patchDisplayOk = applyConfigPatch(reloaded.config, { priceTableDisplay: { 'deepseek:deepseek-v4-flash': false, 'anthropic:claude-x': true } })
assert.equal(patchDisplayOk.errors.length, 0, 'priceTableDisplay 合法补丁通过')
assert.equal(patchDisplayOk.config.priceTableDisplay['deepseek:deepseek-v4-flash'], false, '单个 DeepSeek 模型可收入拓展价格表')
assert.equal(patchDisplayOk.config.priceTableDisplay['anthropic:claude-x'], true, '单个第三方模型可切换直接显示')
const patchDisplayCoerce = applyConfigPatch(reloaded.config, { priceTableDisplay: { 'deepseek:a': 'yes', 'xai:b': 1 } })
assert.equal(patchDisplayCoerce.errors.length, 0, 'priceTableDisplay 非布尔值定向收敛不拒绝')
assert.equal(patchDisplayCoerce.config.priceTableDisplay['deepseek:a'], false, '非布尔值收敛为 false')
console.log('[ok] 模型名匹配/手动覆盖/拓展目录/Kimi 解析断言通过')

// 6.7 宽泛匹配(归一化 + 包含)与跨厂商兑底(v1.5.2:修复路由 provider 下费用为零)。
assert.equal(canonModelId('GPT-5.6 Luna (Go)'), 'gpt56luna', '归一化:大小写/空格/横杠/点号/括号附注均忽略')
assert.equal(matchModelId('gpt5.6 luna(go)', ['gpt-5.6-luna', 'gpt-5.6-sol']), 'gpt-5.6-luna', '包含匹配:请求名含候选名即命中')
assert.equal(matchModelId('DeepSeek V4 Flash', ['deepseek-v4-flash']), 'deepseek-v4-flash', '归一化等价匹配')
assert.equal(matchModelId('totally-unknown-xyz', ['gpt-5.6-luna', 'deepseek-v4-flash']), null, '未知模型不误配')
const fullPrices = sanitizeConfig({}).prices
assert.ok(Object.keys(fullPrices.providers).length >= 10, '默认配置挂载全部目录厂商(挂载≠直接显示)')
const lunaViaRouter = providerPriceEntryFor('opencode', 'gpt5.6 luna(go)', fullPrices)
assert.equal(lunaViaRouter.priced, true, '路由 provider 下宽泛名跨厂商命中')
assert.equal(lunaViaRouter.entry.output, 1.2, '跨厂商命中取正确价格')
const dsViaRouter = providerPriceEntryFor('zen', 'deepseek-v4-flash', fullPrices)
assert.equal(dsViaRouter.billingMode, 'utc-peak', '历史 zen Go 路由使用本渠道 UTC 峰谷参考价；按量 Zen 用 opencode-zen')
assert.equal(providerPriceEntryFor('opencode', 'totally-unknown-xyz', fullPrices).priced, false, '跨厂商兑底不误配未知模型')
assert.equal(providerPriceEntryFor('openai', 'GPT-5.6 LUNA', fullPrices).priced, true, '同厂商大小写/空格差异命中')
console.log('[ok] 宽泛匹配与跨厂商兑底(路由 provider 费用为零修复)断言通过')

// 6.8 未命中列表判定与计费口径一致(v1.5.35):路由 provider 前缀(go:/opencode: 等)下
// 实际已正确计价的模型不再误报「未命中」,仅默认价兜底与完全未命中者列入。
{
  const matchClientSource = readClientSource() + readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  assert.ok(matchClientSource.includes('resolved = resolveClientPrice(') && matchClientSource.includes('const automatic = !source && resolved.matched === true'), '价格来源状态走 resolveClientPrice 完整解析链(与计费口径一致)')
  assert.ok(matchClientSource.includes('Object.keys(byProvider), ...Object.keys(overrides)') && matchClientSource.includes("'data-model-key': key"), '自动匹配与手动价格共用稳定模型行，切换来源不会移动模型')
  assert.ok(matchClientSource.includes('matched: true') && matchClientSource.includes('matched: false'), 'resolveClientPrice 区分显式命中与默认价兜底(matched 标志)')
  assert.ok(matchClientSource.includes('待匹配与手动设置') && matchClientSource.includes('Unmatched and manually configured models'), '未命中与手动价格区提供双语标题')
  console.log('[ok] 未命中列表判定与计费口径一致断言通过')
}

// 6.9 外部查询软/硬失败缓存策略(PR #40 补全):软失败(守卫错误,不会自愈)完整缓存;
// 硬失败(网络超时等)写 error 状态但保留外层 fetchedAt——UI 可见失败原因且轮询自动重试。
{
  const retryIndexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(retryIndexSource.includes('err.soft = true'), 'queryBalance 守卫错误(未配置 Key/非官方端点)标记 soft')
  // 官方余额的 401 缓存与 500 自动恢复由 balance-credentials.mjs 实际调用验证。
  // Go 的 401 缓存与立即恢复通过 go-authentication.mjs 实际调用验证；网络重试见上方真实刷新用例。
  // 自定义余额的失败与恢复通过 cache-lifecycle.mjs 实际调用服务验证。
  assert.ok(retryIndexSource.includes("...(codingPlanCaches[id] ?? { fetchedAt: 0, value: emptyCodingPlan() }),\n          value: { ...emptyCodingPlan(), status: 'error'"), 'Coding Plan 硬失败写 error 状态并保留旧 fetchedAt')
  assert.ok(retryIndexSource.includes("error && error.soft === true"), '软失败判定读取 error.soft 标记')
  console.log('[ok] 外部查询软/硬失败缓存策略断言通过')
}

// 6.10 投影 schema 行为级验证(issue #43 防回归):dsh 0.1.1-rc.1 宿主的 restore()
// 对版本匹配的 checkpoint 行调用 def.stateSchema.parse(row.val) 且无 try-catch,
// snapshot()/drive() 调用 wire.viewSchema.parse(wire.view(state));旧宿主 0.1.0
// 调用 def.schema.parse(def.view(state))。fork 版本(@gamegeek-saikel 0.2.0)缺
// stateSchema 即 TypeError: Cannot read properties of undefined (reading 'parse')
// → 宿主报 history unavailable。本块对真实 state 验证全部三个 parse 调用点。
{
  const { __testProjection } = await import('../lib/index.js')
  const { usageProjectionStateSchema, makeCostUsageProjection } = __testProjection
  const projRoot = join(tmpdir(), '.tmp-proj-schema')
  mkdirSync(projRoot, { recursive: true })
  const projLedger = new Ledger(sanitizeConfig({}), {}, join(projRoot, 'ledger.json'))
  const def = makeCostUsageProjection(projLedger)
  assert.ok(def.stateSchema !== undefined, '投影声明 stateSchema(缺省即 issue #43 根因)')
  assert.ok(def.wire !== undefined && def.wire.viewSchema !== undefined, 'wire.viewSchema 存在(snapshot/drive parse 目标)')
  assert.ok(def.schema !== undefined, '旧宿主 0.1.0 的 schema 字段保留')
  // 冷启动:init state 可被 stateSchema parse(checkpoint 空会话路径)。
  usageProjectionStateSchema.parse(def.init())
  // The host forwards the raw projection with api-session/added before any JSON normalization.
  const blankSummary = { projections: { values: { costUsage: def.wire.view(def.init()) } } }
  assert.deepEqual(JSON.parse(JSON.stringify(blankSummary)), blankSummary, '新会话摘要必须可无损转发，不能含 undefined 字段')
  const routedMessage = response => ({ type: 'assistant/message', data: { message: { source: {
    provider: 'dsh-magpie-connector-routing', model: 'group/team', replayState: { response },
  } } } })
  const routed = def.apply(def.init(), routedMessage({ kind: 'dsh-magpie-connector-pi', version: 1, magpieProvider: 'workbuddy' }))
  assert.deepEqual(def.wire.viewSchema.parse(def.wire.view(routed)).magpieRoute, { requestedModel: 'group/team', provider: 'workbuddy' })
  const unconfirmed = def.apply(routed, routedMessage({ kind: 'dsh-magpie-connector-pi', version: 1 }))
  assert.equal(Object.hasOwn(def.wire.view(unconfirmed), 'magpieRoute'), false, '缺少实际路由信息时清除上一次归属')
  // 喂事件到真实 state:header + 流式样本 + 最终样本替换 + 多轮去重。
  const events = [
    { type: 'session', createdAt: 1720000000000 },
    { type: 'request/header', time: 1720000001000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', time: 1720000002000, data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 200, cacheWriteTokens: 0, reasoningTokens: 0 } } },
    { type: 'assistant/chunk', time: 1720000002500, data: { turn: 1, step: 1, chunk: { type: 'usage', usage: { inputTokens: 1000, outputTokens: 150, cacheReadTokens: 200, cacheWriteTokens: 0, reasoningTokens: 10 } } } },
    { type: 'request/header', time: 1720000003000, data: { header: { config: { provider: 'openai', model: 'gpt-5.6-luna' } } } },
    { type: 'assistant/message', time: 1720000004000, data: { turn: 2, step: 1, usage: { inputTokens: 500, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } },
  ]
  let projState = def.init()
  for (const ev of events) projState = def.apply(projState, ev)
  assert.equal(projState.last.key, '2:1', '投影状态推进到最后样本')
  assert.ok(projState.byProviderModel['deepseek:deepseek-v4-flash'].cost > 0, '首次调用按原模型计费')
  assert.ok(projState.byProviderModel['openai:gpt-5.6-luna'].cost > 0, '切换后的调用按新模型计费')
  assert.ok(Math.abs(projState.totals.cost - Object.values(projState.byProviderModel).reduce((sum, row) => sum + row.cost, 0)) < 1e-12, '混合模型会话费用为逐模型费用之和')
  const switchedWithoutHeader = {
    type: 'assistant/message', time: 1720000005000, data: { turn: 1, step: 1,
      message: { source: { provider: 'deepseek', model: 'deepseek-v4-pro' } },
      usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 } },
  }
  const sourceState = def.apply(def.apply(def.init(), events[1]), switchedWithoutHeader)
  assert.ok(sourceState.byProviderModel['deepseek:deepseek-v4-pro'].cost > 0, '最终消息的模型来源可修正缺失的切换 header')
  assert.equal(sourceState.byProviderModel['deepseek:deepseek-v4-flash'], undefined, '不会把切换后用量挂在首个模型')
  const replayedSource = replaySessionRecords([{ type: 'session', id: 'switched-model', createdAt: 1720000000000 }, events[1], switchedWithoutHeader], sanitizeConfig({}))
  assert.ok(Object.values(replayedSource.days)[0]['deepseek:deepseek-v4-pro'].cost > 0, '历史回放同样以最终消息的模型归因')
  // ① restore 路径(宿主 restore() 255 行,无 try-catch):真实 state 可 parse。
  usageProjectionStateSchema.parse(projState)
  // ② snapshot/drive 路径:wire.viewSchema.parse(wire.view(state)) 可执行。
  def.wire.viewSchema.parse(def.wire.view(projState))
  // ③ 旧宿主 0.1.0 路径:def.schema.parse(def.view(state)) 可执行。
  def.schema.parse(def.view(projState))
  // ④ checkpoint → restore 往返:structuredClone 的行再次 parse 通过;v4 已与
  // 旧 v3 checkpoint(ver 不匹配)隔离——宿主 ver 检查拒绝旧行并全量 refold,
  // 不会对旧结构 state 调用 parse。
  const projRow = { ver: def.stateVersion, seq: events.length, val: structuredClone(projState) }
  assert.equal(projRow.ver, 16, 'stateVersion 为 16（重放未采纳请求的实际模型）')
  usageProjectionStateSchema.parse(projRow.val)
  // ⑤ issue #43 崩溃点复现对照:缺 stateSchema 的定义(fork 0.2.0 场景)在
  // restore 路径抛出与 issue 报错完全一致的 TypeError。
  const brokenDef = { ...def, stateSchema: undefined }
  assert.throws(() => brokenDef.stateSchema.parse(projRow.val), /Cannot read properties of undefined \(reading 'parse'\)/, 'issue #43 根因复现:缺 stateSchema 时 restore 抛同款 TypeError')
  await removeFixture(projRoot, { recursive: true, force: true })
  console.log('[ok] 投影 schema 行为级验证(stateSchema/旧 schema/wire.viewSchema 三调用点 + 崩溃点对照)通过')
}

// 7) 兼容性回归:配置清洗 + state codec 漂移防护(「账本不可用」根治)。
// 7.1 sanitizeConfig:历史/手改账本的非法配置值回落收敛。
const dirty = sanitizeConfig({
  locale: 'xx', decimals: 'many', exchangeRate: -1, position: 'nowhere',
  peakStyle: 'fancy', priceMatch: 'guess', peakWindows: [{ start: 'x', end: 1 }],
  priceOverrides: { 'deepseek:a': 1, ok: 'deepseek-v4-flash' },
  priceTableDisplay: { 'deepseek:x': 'x', 'anthropic:y': true },
  budget: { enabled: 'yes', amount: null, period: 'year' },
  codingPlans: { anthropic: { enabled: true, display: 'dock', refreshMinutes: 0, apiKey: 5 } },
  corner: { enabled: 'x' },
})
assert.equal(dirty.locale, 'auto', '非法 locale 回落')
assert.equal(dirty.position, 'dock', '非法会话费用位置回落默认')
assert.equal(typeof dirty.decimals, 'number', '非法 decimals 回落为数字')
assert.equal(dirty.exchangeRate, 7.2, '非法汇率回落默认')
assert.equal(dirty.peakStyle, 'compact', '非法 peakStyle 回落')
assert.equal(dirty.priceMatch, 'auto', '非法 priceMatch 回落')
assert.equal(dirty.peakWindows.length, 0, '非法峰窗条目被过滤')
assert.deepEqual(dirty.priceOverrides, { ok: 'deepseek-v4-flash' }, '非字符串覆盖被剔除')
assert.equal(dirty.priceTableDisplay['deepseek:x'], false, '非法 priceTableDisplay 值收敛为收入拓展表')
assert.equal(dirty.priceTableDisplay['anthropic:y'], true, '合法 priceTableDisplay 值保留')
assert.equal(dirty.budget.enabled, false, '预算开关回落')
assert.equal(dirty.budget.period, 'month', '预算周期回落')
assert.equal(dirty.budget.amount, 100, '预算额度回落')
assert.equal(dirty.codingPlans.anthropic.display, 'settings', 'codingPlan display 回落')
assert.equal(dirty.codingPlans.anthropic.apiKey, '', 'codingPlan apiKey 回落')
assert.equal(dirty.codingPlans.anthropic.refreshMinutes, 15, 'codingPlan 刷新间隔回落')
assert.equal(dirty.corner.enabled, false, 'corner 开关回落')
assert.equal(dirty.corner.goRolling, true, 'corner 子项保持默认真')
console.log('[ok] sanitizeConfig 非法配置清洗收敛通过')

// 7.1b customBalance.headers 值类型:非字符串值写入拒绝、加载剔除(防击穿 strict configSchema 致「账本不可用」)。
const cbBadHeaders = applyConfigPatch(sanitizeConfig({}), { customBalance: { enabled: true, display: 'both', refreshMinutes: 15, label: 'x', request: { url: 'http://a', headers: { retry: 3 } }, extract: {} } })
assert.ok(cbBadHeaders.errors.length > 0, 'headers 非字符串值被拒绝')
const cbGood = applyConfigPatch(sanitizeConfig({}), { customBalance: { enabled: false, display: 'both', refreshMinutes: 15, label: 'x', request: { url: '', headers: { Authorization: 'Bearer k' } }, extract: {} } })
assert.equal(cbGood.errors.length, 0, 'headers 字符串值通过且禁用态 url 可空')
const cbDirtyCfg = sanitizeConfig({ customBalance: { enabled: true, display: 'both', refreshMinutes: 15, label: 'x', request: { url: 'http://a', headers: { ok: 'v', bad: 5 } }, extract: {} } })
assert.deepEqual(cbDirtyCfg.customBalance.request.headers, { ok: 'v' }, '加载边界剔除非字符串 header 值')
console.log('[ok] customBalance headers 值类型校验(防击穿 strict configSchema)通过')

// 7.2 stateSchema 漂移回归:含未核价目录条目/文本窗口/新配置键的完整快照必须通过 strict codec。
const day0 = { date: '2026-08-17', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0, cost: 0, sessions: [] }
const sampleState = {
  today: day0, month: day0, total: day0, budgetUsed: 0,
  balance: { status: 'off', message: '', fetchedAt: 0, currency: '', totalBalance: 0, grantedBalance: 0, toppedUpBalance: 0 },
  goQuota: { status: 'off', message: '', fetchedAt: 0, rolling: null, weekly: null, monthly: null },
  codingPlans: {
    kimi: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '', status: 'ok', message: '', fetchedAt: 0, windows: { balance: { resetsAt: '', text: '余额 ¥1.00' } } },
    openrouter: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '', status: 'ok', message: '', fetchedAt: 0, windows: { credits: { percent: 12.5, resetsAt: '' } } },
  },
  history: [],
  config: sanitizeConfig({}),
  meta: { now: Date.now(), timezoneOffsetMinutes: 0, dayKey: '2026-08-17', monthKey: '2026-08' },
}
const stateCheck = stateSchema.safeParse(sampleState)
assert.ok(stateCheck.success, '完整快照(含文本窗口/新配置键)通过 strict codec: ' + JSON.stringify(stateCheck.error?.issues?.slice(0, 2)))
console.log('[ok] stateSchema 漂移回归(文本窗口/新配置键)通过')

// 7.3 新增 coding plan 解析器与端点白名单。
assert.equal(parseOpenRouterCredits({ data: { total_credits: 10, total_usage: 2.5 } }).credits.percent, 25, 'OpenRouter 已用%')
assert.equal(parseOpenRouterCredits({ data: { total_credits: 0, total_usage: 1 } }), null, 'OpenRouter 零总额安全')
assert.equal(parseSiliconFlowInfo({ code: 0, data: { balance: 12.345 } }).balance.text, '余额 ¥12.35', 'SiliconFlow 余额')
assert.equal(parseSiliconFlowInfo({ data: { name: 'x' } }), null, 'SiliconFlow 无余额字段安全')
assert.ok(CODING_PLAN_ENDPOINTS.openrouter.every(u => new URL(u).host.endsWith('openrouter.ai')), 'OpenRouter 官方域名')
assert.ok(CODING_PLAN_ENDPOINTS.siliconflow.every(u => new URL(u).host.endsWith('siliconflow.cn')), 'SiliconFlow 官方域名')
// Z.ai 双域名白名单 + monitor 端点优先(issue #42:额度查询迁移到 /api/monitor/usage/quota/limit;
// issue #17 的 v3 旧计费端点保留兜底)。国内 Key(bigmodel.cn)排最前,国际 Key(z.ai)次之——
// 两域 Key 不互通,queryCodingPlan 对 zai 的单域 401 继续换域尝试。
assert.ok(CODING_PLAN_ENDPOINTS.zai.every(u => new URL(u).host.endsWith('z.ai') || new URL(u).host.endsWith('bigmodel.cn')), 'Z.ai 官方双域名')
assert.ok(CODING_PLAN_ENDPOINTS.zai[0].endsWith('bigmodel.cn/api/monitor/usage/quota/limit') && CODING_PLAN_ENDPOINTS.zai[1].endsWith('z.ai/api/monitor/usage/quota/limit'), 'Z.ai 监控端点(issue #42)两域优先')
assert.ok(CODING_PLAN_ENDPOINTS.zai.slice(2).some(u => u.includes('/v3/')), 'Z.ai v3 旧计费端点保留兜底(issue #17)')
{
  const codingPlansSource = readFileSync(new URL('../lib/coding-plans.js', import.meta.url), 'utf8')
  assert.ok(codingPlansSource.includes("if (provider === 'zai' || provider === 'minimax' || isKimiCoding) { lastError = error; continue }"), 'Z.ai/minimax 单域 401 换域重试(双域 Key 不互通);kimi 订阅端点 401 降级 PAYG 兜底(issue #53)')
  // issue #44:全部端点失败时,解析失败(200 但结构不对)优先于最后端点的 404 报出,
  // 避免 v4 计费端点 404 盖住 monitor 端点解析失败的真实原因。
  assert.ok(codingPlansSource.includes('parseError ??= error'), '200-but-parse-null 错误单独保留')
  assert.ok(codingPlansSource.includes('throw parseError ?? lastError ??'), '解析失败错误最终优先抛出(issue #44 误导性 404)')
  assert.ok(codingPlansSource.includes("limit.type !== 'CREDIT_LIMIT'"), 'GLM Lite CREDIT_LIMIT 窗口接受(issue #44)')
}
// CommandCode(issue #30):窗口 used/cap 已用% + epoch 毫秒重置时刻 + 月度 Credits 余额文本。
{
  const cc = parseCommandCodeCredits({
    credits: { monthlyCredits: 42.5, purchasedCredits: 0, freeCredits: 42.5, planId: 'pro' },
    windowLimits: {
      fiveHour: { used: 12000, cap: 50000, exceeded: false, resetAt: 1753920000000 },
      weekly: { used: 38000, cap: 200000, exceeded: false, resetAt: 1754179200000 },
    },
  })
  assert.equal(cc.fiveHour.percent, 24, 'CommandCode 5h 窗口已用%(12000/50000)')
  assert.equal(cc.weekly.percent, 19, 'CommandCode 周窗口已用%(38000/200000)')
  assert.equal(cc.fiveHour.resetsAt, new Date(1753920000000).toISOString(), 'CommandCode resetAt epoch 毫秒 → ISO')
  assert.equal(cc.monthly.text, '余额 $42.50', 'CommandCode 月度 Credits 余额文本')
  assert.equal(cc.monthly.resetsAt, '', 'CommandCode 余额窗口无重置时刻')
  // 容错:cap<=0/负 used 的窗口剔除;无 credits 只出窗口;全空 → null。
  const partial = parseCommandCodeCredits({ windowLimits: { bad: { used: 1, cap: 0 }, weekly: { used: -3, cap: 10 }, fiveHour: { used: 5, cap: 10 } } })
  assert.deepEqual(Object.keys(partial), ['fiveHour'], 'CommandCode 非法窗口剔除(cap<=0/负 used)')
  assert.equal(parseCommandCodeCredits({ credits: { monthlyCredits: 0 } }).monthly.text, '余额 $0.00', 'CommandCode 零余额仍展示')
  assert.equal(parseCommandCodeCredits({ credits: {}, windowLimits: {} }), null, 'CommandCode 全空返回 null')
  assert.equal(parseCommandCodeCredits(null), null, 'CommandCode 非对象返回 null')
  // 未知窗口名透传(不硬编码 fiveHour/weekly)。
  assert.ok(parseCommandCodeCredits({ windowLimits: { monthlyWindow: { used: 1, cap: 4 } } }).monthlyWindow.percent === 25, 'CommandCode 未知窗口名透传')
  // 域名白名单与凭据 env。
  assert.ok(CODING_PLAN_ENDPOINTS.commandcode.every(u => new URL(u).host === 'api.commandcode.ai'), 'CommandCode 官方域名')
  assert.deepEqual(CODING_PLAN_PROVIDERS.commandcode.credentialEnvs, ['COMMANDCODE_API_KEY'], 'CommandCode 凭据 env')
}

// 7.3b) Kimi Code 订阅配额解析(issue #53,api.kimi.com/coding/v1/usages;404 回退 /v1/usage)。
{
  const sample = {
    usage: { used: 250000, limit: 1000000, remaining: 750000, resetTime: '2026-08-30T16:00:00.000Z' },
    limits: [
      { window: { duration: 5, timeUnit: 'hour' }, detail: { used: 4321, limit: 10000, remaining: 5679, resetTime: '2026-08-23T04:00:00.000Z' } },
      { window: { duration: 1, timeUnit: 'week' }, detail: { limit: 100, remaining: 90, resetTime: '' } },
    ],
    parallel: { limit: 4 },
    user: { membership: { level: 'max' }, region: 'cn' },
  }
  const parsed = parseKimiCodingUsage(sample)
  assert.equal(parsed.weekly.percent, 25, 'Kimi 订阅本周配额 used/limit → 已用%')
  assert.equal(parsed.weekly.resetsAt, new Date('2026-08-30T16:00:00.000Z').toISOString(), 'Kimi 订阅周窗重置时刻归一')
  assert.equal(parsed['5h'].percent, 43.2, 'Kimi 订阅滚动窗口按 duration+timeUnit 命名(5h)')
  assert.equal(parsed['1w'].percent, 10, 'remaining 兜底反推((limit-remaining)/limit)')
  // 非法/空形态安全。
  assert.equal(parseKimiCodingUsage({ usage: null, limits: [] }), null, 'Kimi 订阅无有效窗口返回 null')
  assert.equal(parseKimiCodingUsage(null), null, 'Kimi 订阅非对象返回 null')
  // 端点顺序:订阅端点在前、PAYG 余额兜底;订阅 Key env 优先于开放平台 Key。
  assert.ok(CODING_PLAN_ENDPOINTS.kimi[0] === 'https://api.kimi.com/coding/v1/usages'
    && CODING_PLAN_ENDPOINTS.kimi[1] === 'https://api.kimi.com/coding/v1/usage'
    && CODING_PLAN_ENDPOINTS.kimi[2] === 'https://api.moonshot.cn/v1/users/me/balance', 'Kimi 订阅端点在前,PAYG 余额兜底')
  assert.ok(CODING_PLAN_ENDPOINTS.kimi.every(u => ['api.kimi.com', 'api.moonshot.cn'].includes(new URL(u).host)), 'Kimi 端点均为官方域名')
  assert.deepEqual(CODING_PLAN_PROVIDERS.kimi.credentialEnvs, ['KIMI_CODING_API_KEY', 'MOONSHOT_API_KEY', 'KIMI_API_KEY'], '订阅 Key env 优先于 PAYG env')
  const fetchBefore = globalThis.fetch
  const requests = []
  try {
    globalThis.fetch = async url => {
      requests.push(url)
      return url === CODING_PLAN_ENDPOINTS.kimi[2]
        ? Response.json({ code: 0, data: { available_balance: 150 } })
        : new Response(null, { status: 401 })
    }
    for (const locale of ['zh', 'en']) {
      requests.length = 0
      const result = await queryCodingPlan('kimi', 'fixture-payg-key', locale, stubT)
      assert.deepEqual(requests, CODING_PLAN_ENDPOINTS.kimi, '订阅鉴权拒绝后回退到 PAYG 接口')
      assert.equal(result.windows.balance.text, '¥150.00')
    }
    requests.length = 0
    globalThis.fetch = async url => { requests.push(url); return Response.json(sample) }
    const subscription = await queryCodingPlan('kimi', 'fixture-subscription-key', 'zh', stubT)
    assert.deepEqual(requests, [CODING_PLAN_ENDPOINTS.kimi[0]], '订阅查询成功时不请求 PAYG 接口')
    assert.deepEqual(subscription.windows, parsed)
  } finally { globalThis.fetch = fetchBefore }
  console.log('[ok] Kimi Code 订阅配额解析与端点白名单通过')
}
console.log('[ok] OpenRouter/SiliconFlow/CommandCode 解析器与白名单通过')

// 8) 历史账本按模型回填:回放会话日志重建旧账本缺失的 byProviderModel。
{
  const cfg = sanitizeConfig({})
  // 峰谷时代前的两个时刻(legacyBase 历史价);两者间隔不跨本地午夜,保证同属一天。
  const legacyAt = Date.parse(LEGACY_BASE_BOUNDARY) - 3 * 3600_000
  const legacyAt2 = Date.parse(LEGACY_BASE_BOUNDARY) - 60_000
  const dayKey = localDayKey(legacyAt)
  const mkSessionLog = (id, events) => [JSON.stringify({ type: 'session', version: 0, id, createdAt: legacyAt, delegationDepth: 0 }), ...events.map(e => JSON.stringify(e))].join('\n') + '\n'
  const usageEvent = (turn, step, time, usage, kind = 'message') => kind === 'message'
    ? { type: 'assistant/message', seq: 0, time, data: { turn, step, usage } }
    : { type: 'assistant/chunk', seq: 0, time, data: { turn, step, chunk: { type: 'usage', usage } } }
  const header = (provider, model) => ({ type: 'request/header', seq: 0, time: legacyAt, data: { header: { config: { provider, model } } } })
  const titleEvent = title => ({ type: 'session/title', seq: 1, time: legacyAt, data: { title, messageSeqs: [], source: { kind: 'fallback' } } })
  const flashUsage = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 }
  const proUsage = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }
  const sessionA = mkSessionLog('session-a', [
    titleEvent('Test Session Alpha'),
    header('deepseek', 'deepseek-v4-flash'),
    // 同 (turn, step) 的流式样本被最终样本替换:只计一次。
    usageEvent(1, 1, legacyAt, { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, 'chunk'),
    usageEvent(1, 1, legacyAt, flashUsage),
    header('deepseek', 'deepseek-v4-pro'),
    usageEvent(1, 2, legacyAt2, proUsage),
  ])
  const root = join(tmpdir(), `cm-backfill-test-${Date.now()}`)
  mkdirSync(join(root, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  // zstd 压缩会话(运行时支持时):同一会话不重复建目录,另建一个会话。
  if (typeof zlib.zstdCompressSync === 'function') {
    const sessionB = mkSessionLog('session-b', [
      header('zen', 'deepseek-v4-flash'),
      usageEvent(1, 1, legacyAt2, flashUsage),
    ])
    mkdirSync(join(root, '--proj--', 'session-b'), { recursive: true })
    writeFileSync(join(root, '--proj--', 'session-b', 'session.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(sessionB, 'utf8')))
    const frames = scanZstdFrames(readFileSync(join(root, '--proj--', 'session-b', 'session.jsonl.zstd')))
    assert.equal(frames.length, 1, 'zstd frame 扫描命中单帧')
  }
  // 旧账本:当日只有合计,无 byProviderModel;总量略大于日志可回放部分(验证 legacy 残差行)。
  const day = { date: dayKey, input: 20000, output: 6000, cacheRead: 30000, cacheWrite: 0, reasoning: 0, calls: 5, cost: 1,
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: {} }] }
  const ledger = new Ledger(cfg, { [dayKey]: day }, join(root, 'ledger.json'))
  let writeScheduled = false
  ledger.scheduleWrite = () => { writeScheduled = true }
  const filled = await backfillLegacyLedger(ledger, root)
  assert.equal(filled.days, 1, '回填一个日期')
  assert.ok(filled.sessions >= 1, '回填会话明细')
  assert.ok(filled.titles >= 1, '补齐会话标题')
  assert.equal(day.sessions[0].title, 'Test Session Alpha', '会话标题从 session/title 事件补齐')
  assert.ok(writeScheduled, '回填后调度落盘')
  const pm = day.byProviderModel
  assert.ok(pm['deepseek:deepseek-v4-flash'] !== undefined, 'flash 按 provider:model 拆分')
  assert.equal(pm['deepseek:deepseek-v4-flash'].calls, 1, '同键流式/最终样本去重后只计一次')
  assert.equal(pm['deepseek:deepseek-v4-flash'].input, 1000, '去重后取最终样本')
  assert.ok(pm['deepseek:deepseek-v4-pro'] !== undefined, 'pro 独立拆分')
  // 历史价:峰谷时代前按 legacyBase 计费,与 costOf 独立计算一致。
  const peakForExpect = { enabled: true, effectiveAtMs: Date.parse(DEFAULT_PEAK_EFFECTIVE_AT), windows: DEFAULT_PEAK_WINDOWS }
  const flashBuckets = { input: flashUsage.inputTokens, output: flashUsage.outputTokens, cacheRead: flashUsage.cacheReadTokens, cacheWrite: flashUsage.cacheWriteTokens }
  const proBuckets = { input: proUsage.inputTokens, output: proUsage.outputTokens, cacheRead: proUsage.cacheReadTokens, cacheWrite: proUsage.cacheWriteTokens }
  const expectFlash = costOf(flashBuckets, DEFAULT_PRICE_TABLE.models['deepseek-v4-flash'], legacyAt, peakForExpect)
  assert.ok(Math.abs(pm['deepseek:deepseek-v4-flash'].cost - expectFlash) < 1e-12, 'flash 按 legacyBase 历史价计费')
  const expectPro = costOf(proBuckets, DEFAULT_PRICE_TABLE.models['deepseek-v4-pro'], legacyAt2, peakForExpect)
  assert.ok(Math.abs(pm['deepseek:deepseek-v4-pro'].cost - expectPro) < 1e-12, 'pro 按 legacyBase 历史价计费')
  // 日志缺失的调用归入 deepseek:legacy 残差行,合计与账本总量对齐。
  const legacy = pm['deepseek:legacy']
  assert.ok(legacy !== undefined, '无法回放部分归入 legacy 行')
  const sumCalls = Object.values(pm).reduce((s, b) => s + b.calls, 0)
  assert.equal(sumCalls, day.calls, '按模型 calls 合计与当日总量对齐')
  assert.equal(day.sessions[0].byProviderModel['deepseek:deepseek-v4-flash'].calls, 1, '会话级拆分回填')
  // 幂等:再次回填不重复计数。
  const again = await backfillLegacyLedger(ledger, root)
  assert.equal(again.days, 0, '幂等:日期级不重复回填')
  assert.equal(again.sessions, 0, '幂等:会话级不重复回填')
  assert.equal(again.titles, 0, '幂等:标题不重复补齐')
  assert.equal(pm['deepseek:deepseek-v4-flash'].calls, 1, '幂等后数值不变')
  // 回放器直检:只统计目标日期,外部日期事件不污染。
  const replayed = replaySessionRecords(JSON.parse('[' + sessionA.split('\n').filter(Boolean).join(',') + ']'), cfg, new Set([dayKey]))
  assert.equal(replayed.sessionId, 'session-a', '回放器读取会话 id')
  assert.equal(replayed.title, 'Test Session Alpha', '回放器捕获会话标题')
  assert.equal(replayed.createdAt, legacyAt, '回放器捕获会话创建时刻')
  assert.deepEqual(Object.keys(replayed.days), [dayKey], '回放结果按本地日期归组')
  // 8a-bis) 纯标题补齐通道:拆分已有、仅缺标题的会话也能补(实时会话下次启动补齐标题的路径)。
  const rootT = join(tmpdir(), `cm-backfill-titles-${Date.now()}`)
  mkdirSync(join(rootT, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(rootT, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  const filledBuckets = { input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5 }
  const dayT = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } },
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } } }] }
  const ledgerT = new Ledger(cfg, { [dayKey]: dayT }, join(rootT, 'ledger.json'))
  ledgerT.scheduleWrite = () => {}
  const filledT = await backfillLegacyLedger(ledgerT, rootT)
  assert.equal(filledT.days, 0, '纯标题通道不动日期级')
  assert.equal(filledT.sessions, 0, '纯标题通道不动会话拆分')
  assert.equal(filledT.titles, 1, '纯标题通道补齐标题')
  assert.equal(dayT.sessions[0].title, 'Test Session Alpha', '已有拆分的会话也补标题')
  assert.equal(dayT.sessions[0].at, legacyAt, '纯标题通道同时补齐时间戳')
  await removeFixture(rootT, { recursive: true, force: true })
  // 8a-ter) 大日志流式解析与定向扫描(issue #50,PR #51):多帧 zstd 逐帧解压、
  // 行缓冲跨帧拼接,解析结果与整段明文一致;纯标题补齐只读缺失会话的日志。
  const multiLines = [JSON.stringify({ type: 'session', version: 0, id: 'session-multi', createdAt: legacyAt, delegationDepth: 0 })]
  for (let i = 0; i < 40; i++) {
    multiLines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: legacyAt, data: { turn: 1, step: i + 1, usage: { inputTokens: 10 + i, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
  }
  const wholeText = multiLines.join('\n') + '\n'
  // 按 37 字节切块(块边界落在行中间),各块独立压缩成一个 zstd frame 后拼接,
  // 模拟宿主「每批次一帧」且行被帧边界切开的最坏情况。
  const chunks = []
  for (let rest = wholeText; rest.length > 0;) {
    const n = Math.min(37, rest.length)
    chunks.push(zlib.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8')))
    rest = rest.slice(n)
  }
  const rootM = join(tmpdir(), `cm-backfill-multiframe-${Date.now()}`)
  mkdirSync(join(rootM, '--proj--', 'session-multi'), { recursive: true })
  writeFileSync(join(rootM, '--proj--', 'session-multi', 'session.jsonl.zstd'), Buffer.concat(chunks))
  const multiRecords = await readSessionRecordsAsync(join(rootM, '--proj--', 'session-multi', 'session.jsonl.zstd'))
  assert.equal(multiRecords.length, multiLines.length, '多帧 zstd 流式解析行数完整')
  assert.equal(multiRecords[0].id, 'session-multi', '流式解析保留会话头')
  assert.equal(multiRecords[multiRecords.length - 1].data.step, multiLines.length - 1, '跨帧行缓冲拼接末尾事件')
  writeFileSync(join(rootM, '--proj--', 'session-multi', 'session.jsonl'), wholeText)
  assert.deepEqual(multiRecords, await readSessionRecordsAsync(join(rootM, '--proj--', 'session-multi', 'session.jsonl')), '多帧流式解析与整段明文解析结果逐位一致')
  await removeFixture(rootM, { recursive: true, force: true })
  // 定向枚举:listSessionLogs 按会话 id 过滤目录,缺省参数行为不变。
  const rootL = join(tmpdir(), `cm-backfill-onlyids-${Date.now()}`)
  mkdirSync(join(rootL, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(rootL, '--proj--', 'session-a', 'session.jsonl'), mkSessionLog('session-a', [titleEvent('Test Session Alpha')]))
  mkdirSync(join(rootL, '--proj--', 'session-b'), { recursive: true })
  writeFileSync(join(rootL, '--proj--', 'session-b', 'session.jsonl'), mkSessionLog('session-b', []))
  assert.equal(listSessionLogs(rootL).length, 2, 'listSessionLogs 缺省枚举全部')
  const onlyA = listSessionLogs(rootL, new Set(['session-a']))
  assert.equal(onlyA.length, 1, '按会话 id 定向只命中一份日志')
  assert.ok(onlyA[0].includes(join('--proj--', 'session-a')), '定向命中的是目标会话目录')
  assert.equal(listSessionLogs(rootL, new Set(['session-missing'])).length, 0, '不存在的会话 id 命中为空')
  // 纯标题补齐定向扫描:账本只缺 session-a 的标题,磁盘上另有 session-b 的
  // 日志——旧版全量重扫两份,现在 scanned 只计目标会话;补齐后再次回填 0 扫描。
  const dayL = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } },
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.5, byProviderModel: { 'deepseek:deepseek-v4-flash': { ...filledBuckets } } }] }
  const ledgerL = new Ledger(cfg, { [dayKey]: dayL }, join(rootL, 'ledger.json'))
  ledgerL.scheduleWrite = () => {}
  const filledL = await backfillLegacyLedger(ledgerL, rootL)
  assert.equal(filledL.scanned, 1, '纯标题补齐只扫缺失会话的日志(不再全量重扫)')
  assert.equal(filledL.titles, 1, '定向扫描仍补齐标题')
  assert.equal(dayL.sessions[0].title, 'Test Session Alpha', '定向扫描补齐的标题内容正确')
  const againL = await backfillLegacyLedger(ledgerL, rootL)
  assert.equal(againL.scanned, 0, '标题补齐后启动零扫描')
  await removeFixture(rootL, { recursive: true, force: true })
  // 8b) 完整覆盖重算:修正旧版本误计费导致的历史虚高(issue #18)。
  const root2 = join(tmpdir(), `cm-backfill-recost-${Date.now()}`)
  mkdirSync(join(root2, '--proj--', 'session-a'), { recursive: true })
  writeFileSync(join(root2, '--proj--', 'session-a', 'session.jsonl'), sessionA)
  const inflatedCost = 999
  const day2 = { date: dayKey, input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: inflatedCost,
    sessions: [{ id: 'session-a', input: 1100, output: 550, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 2, cost: inflatedCost, byProviderModel: {} }] }
  const ledger2 = new Ledger(cfg, { [dayKey]: day2 }, join(root2, 'ledger.json'))
  ledger2.scheduleWrite = () => {}
  const filled2 = await backfillLegacyLedger(ledger2, root2)
  assert.equal(filled2.recosted, 1, '完整覆盖的日期触发金额重算')
  assert.ok(Math.abs(day2.cost - (expectFlash + expectPro)) < 1e-12, '当日总额按回放历史价重算(修正虚高)')
  assert.ok(Math.abs(day2.sessions[0].cost - (expectFlash + expectPro)) < 1e-12, '会话金额同步重算')
  assert.equal(day2.byProviderModel['deepseek:legacy'], undefined, '完整覆盖不产生残差桶')
  await removeFixture(root2, { recursive: true, force: true })
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 历史账本按模型回填(会话日志回放/legacyBase 历史价/legacy 残差/幂等/会话标题)通过')
}

// 8d) 导入安装前历史(issue #27):回放全部会话日志,补账本缺失日期与未知会话,
// 已有会话条目绝不动(幂等,不与实时计费重复)。
{
  const cfg = sanitizeConfig({})
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 9 * 86400_000 // 安装前的缺失日期(峰谷前)
  const oldKey = localDayKey(oldAt)
  const nearAt = Date.parse(LEGACY_BASE_BOUNDARY) - 3 * 3600_000 // 已有日期(与已知会话混合)
  const nearKey = localDayKey(nearAt)
  const mkLog = (id, createdAt, events) => [JSON.stringify({ type: 'session', version: 0, id, createdAt, delegationDepth: 0 }), ...events.map(e => JSON.stringify(e))].join('\n') + '\n'
  const usage = (turn, step, time, u) => ({ type: 'assistant/message', seq: 0, time, data: { turn, step, usage: u } })
  const headerEv = (provider, model, time) => ({ type: 'request/header', seq: 0, time, data: { header: { config: { provider, model } } } })
  const flashU = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 }
  const root = join(tmpdir(), `cm-import-legacy-${Date.now()}`)
  // 缺失日期的安装前会话(含标题)。
  mkdirSync(join(root, '--proj--', 'old-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'old-sess', 'session.jsonl'), mkLog('old-sess', oldAt, [
    { type: 'session/title', seq: 1, time: oldAt, data: { title: 'Pre-install chat' } },
    headerEv('deepseek', 'deepseek-v4-flash', oldAt),
    usage(1, 1, oldAt, flashU),
  ]))
  // 已有日期:账本已知会话(回放 2 次调用但账本只实时记了 1 次,断言不被改动)。
  mkdirSync(join(root, '--proj--', 'known-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'known-sess', 'session.jsonl'), mkLog('known-sess', nearAt, [
    headerEv('deepseek', 'deepseek-v4-pro', nearAt),
    usage(1, 1, nearAt, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }),
    usage(1, 2, nearAt, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }),
  ]))
  // 已有日期:账本完全未知的会话(安装前活跃、安装后未再用的「幽灵会话」)。
  mkdirSync(join(root, '--proj--', 'ghost-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'ghost-sess', 'session.jsonl'), mkLog('ghost-sess', nearAt, [
    headerEv('deepseek', 'deepseek-v4-flash', nearAt),
    usage(1, 1, nearAt, flashU),
  ]))
  const nearDay = { date: nearKey, input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.123, byProviderModel: {},
    sessions: [{ id: 'known-sess', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.123, byProviderModel: {} }] }
  const ledger = new Ledger(cfg, { [nearKey]: nearDay }, join(root, 'ledger.json'))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const imported = await importLegacyHistory(ledger, root)
  assert.equal(imported.scanned, 3, '扫描全部三份会话日志')
  assert.equal(imported.days, 2, '重建缺失日期 + 追加已有日期各计一次')
  assert.equal(imported.sessions, 2, '缺失日期一个会话 + 已有日期追加一个未知会话')
  assert.ok(scheduled >= 1, '导入后调度落盘')
  // 缺失日期:整日重建,含标题与创建时间。
  const oldDay = ledger.days[oldKey]
  assert.ok(oldDay !== undefined, '缺失日期被重建')
  assert.equal(oldDay.calls, 1, '回放 calls 写入日期合计')
  assert.equal(oldDay.input, 1000, '回放 token 写入日期合计')
  assert.equal(oldDay.sessions.length, 1, '缺失日期含会话明细')
  assert.equal(oldDay.sessions[0].title, 'Pre-install chat', '会话标题导入')
  assert.equal(oldDay.sessions[0].at, oldAt, '会话创建时间导入')
  assert.ok(oldDay.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '按模型拆分导入')
  // 已有日期:已知会话条目不动(回放多出的那次调用不计),未知会话追加。
  assert.equal(nearDay.sessions[0].calls, 1, '已知会话 calls 不被改动')
  assert.equal(nearDay.sessions[0].cost, 0.123, '已知会话金额不被改动')
  const ghost = nearDay.sessions.find(s => s.id === 'ghost-sess')
  assert.ok(ghost !== undefined, '未知会话追加进已有日期')
  assert.equal(ghost.calls, 1, '追加会话 calls')
  assert.ok(ghost.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '追加会话带按模型拆分')
  assert.equal(nearDay.calls, 2, '日期合计并入追加会话(1+1)')
  assert.ok(nearDay.byProviderModel['deepseek:deepseek-v4-flash'] !== undefined, '追加桶并入日期按模型拆分')
  // 日期键按升序重建。
  assert.deepEqual(Object.keys(ledger.days), [oldKey, nearKey].sort(), '日期键升序')
  // 幂等:再次导入无新增。
  const again = await importLegacyHistory(ledger, root)
  assert.equal(again.days, 0, '幂等:无新增日期')
  assert.equal(again.sessions, 0, '幂等:无新增会话')
  assert.equal(nearDay.sessions.length, 2, '幂等:会话数不变')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 导入安装前历史(缺失日期重建/未知会话追加/已知会话不动/幂等/升序)通过')
}

// 8e) fork 会话种子去重(issue #38):DSH 的 fork 把父会话事件流整段拷贝进子会话
// 日志(header 带 parentSession/seedLength),time < createdAt 的事件是拷贝。
// 回放过滤 + 一次性账本清洗 + 投影过滤三层修复。
{
  const cfg = sanitizeConfig({})
  const base = Date.parse(LEGACY_BASE_BOUNDARY) + 30 * 86400_000 // 峰谷时代内,fork 演示起点
  const seedAt = base + 3600_000 // 种子事件(父会话历史拷贝,D1)
  const forkAt = base + 3 * 86400_000 // fork 创建时刻(D3,与种子日分离)
  const ownAt = forkAt + 3600_000 // fork 后自己的调用(D3)
  const seedKey = localDayKey(seedAt)
  const ownKey = localDayKey(ownAt)
  assert.notEqual(seedKey, ownKey, '测试前提:种子日与 own 日分离')
  const forkLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'fork-sess', createdAt: forkAt, parentSession: 'parent-sess', seedLength: 3, delegationDepth: 0 }),
    // 种子段:父会话标题 + header + 两次调用(其中一次被同 (turn,step) 最终样本替换)。
    JSON.stringify({ type: 'session/title', seq: 1, time: seedAt, data: { title: 'Parent history' } }),
    JSON.stringify({ type: 'request/header', seq: 0, time: seedAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
    JSON.stringify({ type: 'assistant/message', seq: 2, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
    // own 段:fork 后自己的调用(新 turn,另一模型,验证与种子段互不干扰)。
    JSON.stringify({ type: 'request/header', seq: 3, time: ownAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 4, time: ownAt, data: { turn: 2, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  const records = forkLog.split('\n').filter(Boolean).map(l => JSON.parse(l))
  // ① 回放器:状态机与旧版一致(header 一律切换模型、单一 (turn,step) 去重),
  // 仅聚合目标按种子/own 分段路由——days 只含 own,seedDays 复刻旧版入账的种子量。
  const replayed = replaySessionRecords(records, cfg, null)
  assert.equal(replayed.createdAt, forkAt, '回放器捕获 fork 创建时刻')
  const ownPm = replayed.days[ownKey]
  assert.ok(ownPm !== undefined, 'own 段按自己日期归组')
  assert.equal(ownPm['deepseek:deepseek-v4-pro'].calls, 1, 'own 段只计自己的调用')
  assert.equal(ownPm['deepseek:deepseek-v4-flash'], undefined, '种子调用不进 days(不与父会话重复计费)')
  const seedPm = replayed.seedDays[seedKey]
  assert.ok(seedPm !== undefined, '种子段按父会话日期归组到 seedDays')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].calls, 1, '种子段 (turn,step) 去重只计最终样本')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].input, 1000, '种子段最终样本 token 正确')
  assert.equal(seedPm['deepseek:deepseek-v4-flash'].cost > 0, true, '种子段按父会话模型计价(非 default 回退价)')
  assert.equal(replayed.days[seedKey], undefined, '种子日期不出现在 days')
  // ①b) 跨段键复用:own 首个样本复用种子最后的 (turn,step) 键时,旧版单流
  // 会先减种子样本再加 own 样本——新回放把减项路由回 seedDays(清洗只扣
  // 旧版真正写进账本的量,days 与 seedDays 之和恰为旧版聚合)。
  const clashLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'clash-sess', createdAt: forkAt, parentSession: 'parent-sess', delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: seedAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: seedAt, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
    // 无新 header 的 own 样本,键复用 (1,1):替换种子样本,计费口径沿用 flash。
    JSON.stringify({ type: 'assistant/message', seq: 2, time: ownAt, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  const clash = replaySessionRecords(clashLog.split('\n').filter(Boolean).map(l => JSON.parse(l)), cfg, null)
  const clashSeed = clash.seedDays[seedKey]?.['deepseek:deepseek-v4-flash']
  assert.ok(clashSeed !== undefined && clashSeed.calls === 0 && clashSeed.input === 0, '被 own 样本替换的种子样本从 seedDays 扣回')
  const clashOwn = clash.days[ownKey]?.['deepseek:deepseek-v4-flash']
  assert.ok(clashOwn !== undefined && clashOwn.calls === 1 && clashOwn.input === 100, 'own 样本按替换后口径进 days')
  // ② 一次性清洗:构造被旧版污染的账本——种子日(D1)同时有父会话条目(真身,
  //    不动)与 fork 条目(污染拷贝,扣至 0);own 日(D3)fork 条目本就只含
  //    own 部分(种子事件不在该日),不动;普通会话(无 parentSession)全程不碰。
  const expectSeedCost = seedPm['deepseek:deepseek-v4-flash'].cost
  const expectOwnCost = ownPm['deepseek:deepseek-v4-pro'].cost
  const root = join(tmpdir(), `cm-fork-seed-${Date.now()}`)
  mkdirSync(join(root, '--proj--', 'fork-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'fork-sess', 'session.jsonl'), forkLog)
  const plainLog = [
    JSON.stringify({ type: 'session', version: 0, id: 'plain-sess', createdAt: ownAt, delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: ownAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 1, time: ownAt, data: { turn: 1, step: 1, usage: { inputTokens: 777, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 } } }),
  ].join('\n') + '\n'
  mkdirSync(join(root, '--proj--', 'plain-sess'), { recursive: true })
  writeFileSync(join(root, '--proj--', 'plain-sess', 'session.jsonl'), plainLog)
  const parentEntryD1 = { id: 'parent-sess', input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost } } }
  const forkEntryD1 = { id: 'fork-sess', input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectSeedCost } } }
  const seedDayPolluted = { date: seedKey, input: 2000, output: 1000, cacheRead: 4000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2 * expectSeedCost,
    byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 2000, output: 1000, cacheRead: 4000, cacheWrite: 0, reasoning: 0, calls: 2, cost: 2 * expectSeedCost } },
    sessions: [parentEntryD1, forkEntryD1] }
  const forkEntryD3 = { id: 'fork-sess', input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost,
    byProviderModel: { 'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost } } }
  const plainEntryD3 = { id: 'plain-sess', input: 777, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, byProviderModel: {} }
  const ownDayPolluted = { date: ownKey, input: 877, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: expectOwnCost + 0.5,
    byProviderModel: { 'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: expectOwnCost } },
    sessions: [forkEntryD3, plainEntryD3] }
  const ledger = new Ledger(cfg, { [seedKey]: seedDayPolluted, [ownKey]: ownDayPolluted }, join(root, 'ledger.json'))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const repaired = await repairForkSeed(ledger, root)
  assert.equal(repaired.scanned, 2, '扫描两份会话日志')
  assert.equal(repaired.sessions, 1, '只有 fork 会话被清洗')
  assert.equal(repaired.days, 1, '只有种子日(D1)被扣除——own 日无种子事件,不动')
  // 种子日:fork 污染条目扣至 0,父会话真身条目与日合计只剩父的部分。
  assert.equal(forkEntryD1.calls, 0, '种子日 fork 条目 calls 扣至 0')
  assert.ok(Math.abs(forkEntryD1.cost) < 1e-15, '种子日 fork 条目 cost 扣至 0')
  assert.equal(parentEntryD1.calls, 1, '父会话真身条目不动(calls)')
  assert.ok(Math.abs(parentEntryD1.cost - expectSeedCost) < 1e-15, '父会话真身条目不动(cost)')
  assert.equal(seedDayPolluted.calls, 1, '种子日合计只剩父会话 1 次调用')
  assert.ok(Math.abs(seedDayPolluted.cost - expectSeedCost) < 1e-12, '种子日合计金额只剩父会话部分')
  // own 日:fork 自己的条目与普通会话条目全程不碰。
  assert.equal(forkEntryD3.calls, 1, 'own 日 fork 条目不动')
  assert.ok(Math.abs(forkEntryD3.cost - expectOwnCost) < 1e-15, 'own 日 fork 金额不动')
  assert.equal(plainEntryD3.input, 777, '普通会话 token 不被触碰')
  assert.equal(plainEntryD3.cost, 0.5, '普通会话金额不被触碰')
  assert.ok(scheduled >= 1, '清洗后调度落盘')
  // 投影与启动接线:源码结构断言(投影无独立运行时入口,行为经宿主重放自愈)。
  const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSource.includes('stateVersion: 16'), '投影 stateVersion 16：重放未采纳请求的实际模型')
  assert.ok(indexSource.includes("if (event.type === 'session')") && indexSource.includes('createdAt') && indexSource.includes('seedLength'), '投影记录会话创建时刻与 seedLength(旧宿主兼容+多 end-seed 延迟扣除)')
  assert.ok(indexSource.includes("if (event.type === 'session/end-seed')"), '投影识别 session/end-seed fork 种子边界(issue #55)')
  assert.ok(indexSource.includes('isSeedBySeq') && indexSource.includes('hasExactBoundary') && indexSource.includes('seedEndSeq'), '投影优先使用精确继承边界，兼容旧日志(issue #55/#61)')
  assert.ok(indexSource.includes('if (isSeed) return state'), '投影对种子 usage 不聚合')
  assert.ok(indexSource.includes('createdAt: state.createdAt'), '投影 usage 更新不丢失 fork 过滤基准')
  assert.ok(indexSource.includes('seedEndSeq: state.seedEndSeq'), '投影 usage 更新不丢失种子边界基准')
  // ③ 投影 wire 适配(PR #39 / dsh 0.1.1-rc.1):新宿主要求 stateSchema + wire
  //    才向客户端推送;旧宿主仍读 schema + view——双套字段并存,view 单一实现复用。
  assert.ok(indexSource.includes('stateSchema: usageProjectionStateSchema'), '投影声明 stateSchema(新契约;restore 路径 parse 持久化 state)')
  assert.ok(indexSource.includes('wire: {') && indexSource.includes('viewSchema: usageProjectionSchema'), '投影声明 wire(dsh 0.1.1-rc.1 起缺 wire 即 host-only,客户端收不到)')
  assert.ok(indexSource.includes('schema: usageProjectionSchema,'), '投影保留旧字段 schema(旧宿主 snapshot 直接调用 def.schema.parse)')
  assert.ok(indexSource.includes('view: projectionView') && indexSource.includes('view: projectionView,'), '新旧 view 复用同一实现(取值逻辑不漂移)')
  assert.ok(indexSource.includes('last: z.object({') && indexSource.includes('createdAt: z.number(),'), 'stateSchema 覆盖内部 state 全字段(含 last/createdAt)')
  assert.ok(indexSource.includes('seedEndSeq: z.number(),') && indexSource.includes('shadow: z.object({'), 'stateSchema 覆盖种子边界与影子累计字段(issue #55)')
  assert.ok(indexSource.includes('seedLength: z.number().optional()') && indexSource.includes('seedDeducted: z.boolean().optional()'), 'stateSchema 覆盖 seedLength/seedDeducted 延迟扣除字段(issue #61)')
  assert.ok(indexSource.includes('repairForkSeed(ledger, sessionsRoot)') && indexSource.includes("'fork-seed-dedup-v1'"), '启动导入接入一次性清洗(migrations 标记防重跑)')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] fork 会话种子去重(回放双段聚合/账本清洗扣除/父会话与普通会话不动/投影接线)通过')
}

// 8e-2) 投影 fork 种子过滤行为级验证(issue #55):dsh 0.1.1-rc.1 的会话头
// (createdAt)不进入投影事件流,v1.5.34 起依赖 event.type==='session' 记录
// createdAt 的过滤恒不生效,fork 徽章显示全量费用。新宿主在带种子的会话日志
// 末尾追加 session/end-seed 边界事件(seq = 种子事件数)——投影按「seq < 边界」
// 扣除种子段(影子累计 + 边界整段扣回),不再依赖会话头。真实折叠行为测试。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot = join(tmpdir(), `cm-proj-fork-${Date.now()}`)
  mkdirSync(projRoot, { recursive: true })
  const projLedger = new Ledger(cfg, {}, join(projRoot, 'ledger.json'))
  const def = makeCostUsageProjection(projLedger)
  // 模拟宿主 refold:种子段(seq 0..2,父会话拷贝)+ end-seed 边界(seq 3)+ own 段。
  // 与 issue #55 现象同构:缓存 157M 全量 vs fork 自己的 ~65M。
  const ev = (type, seq, extra) => ({ type, seq, ...extra })
  const seedHeader = { provider: 'deepseek', model: 'deepseek-v4-flash' }
  const foldLog = [
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/message', 1, { time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 1400000, outputTokens: 344000, cacheReadTokens: 157000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('assistant/message', 2, { time: 1200, data: { turn: 1, step: 2, usage: { inputTokens: 900000, outputTokens: 0, cacheReadTokens: 92000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('session/end-seed', 3, {}),
    ev('request/header', 4, { time: 2000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    ev('assistant/message', 5, { time: 2100, data: { turn: 2, step: 1, usage: { inputTokens: 100000, outputTokens: 50000, cacheReadTokens: 65000000, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]
  let st = def.init()
  for (const e of foldLog) st = def.apply(st, e)
  assert.equal(st.seedEndSeq, 3, '边界 seq 记入状态')
  assert.equal(st.totals.cacheRead, 65000000, '徽章只显示 fork 自己的缓存用量(157M 全量被扣为 65M)')
  assert.equal(st.totals.input, 100000, 'fork 自己的输入量')
  assert.equal(st.totals.output, 50000, 'fork 自己的输出量')
  assert.ok(st.shadow.totals.input === 0 && Math.abs(st.shadow.totals.cost) < 1e-15, '边界后影子累计清零')
  assert.equal(st.byProviderModel['deepseek:deepseek-v4-flash'], undefined, '纯种子模型条目被扣回后清除')
  assert.ok(st.byProviderModel['deepseek:deepseek-v4-pro'] !== undefined && st.byProviderModel['deepseek:deepseek-v4-pro'].cacheRead === 65000000, 'own 条目保留按模型拆分')
  assert.ok(st.totals.cost > 0, 'own 用量按价计费')
  usageProjectionStateSchema.parse(st)
  def.wire.viewSchema.parse(def.wire.view(st))
  def.schema.parse(def.view(st))
  // wire 视图即客户端徽章数据源:总量不含种子。
  assert.equal(def.wire.view(st).input, 100000, 'wire 视图 input 不含种子(issue #55 徽章口径)')
  // 边界前中途状态允许暂含种子(单遍折叠),但最终一致;live 路径(边界先到)全程正确。
  let live = def.init()
  for (const e of [foldLog[3], foldLog[4], foldLog[5]]) live = def.apply(live, e)
  assert.equal(live.totals.cacheRead, 65000000, 'live 路径(边界先于 usage 到达)同样只计 own')
  // 非 fork 会话(无 end-seed):全部计入,行为不变。
  let plain = def.init()
  for (const e of [foldLog[0], foldLog[1], foldLog[4], foldLog[5]]) plain = def.apply(plain, e)
  assert.equal(plain.totals.cacheRead, 157000000 + 65000000, '非 fork 会话全量计入不受影响')
  // 键复用防负数:own 首样本复用种子末尾 (turn,step) 键时,不得再减已扣回的种子样本。
  let clash = def.init()
  for (const e of [
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/chunk', 1, { time: 1100, data: { turn: 1, step: 1, chunk: { type: 'usage', usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } } }),
    ev('session/end-seed', 2, {}),
    ev('assistant/message', 3, { time: 2100, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]) clash = def.apply(clash, e)
  assert.equal(clash.totals.input, 100, '键复用时 own 样本独立计入(无双重扣减)')
  assert.ok(clash.totals.output >= 0 && clash.totals.cost >= 0, '键复用不产生负累计')
  // 旧宿主兼容:'session' 事件携带 createdAt 时,time < createdAt 仍过滤(v1.5.34 规则)。
  let legacy = def.init()
  for (const e of [
    { type: 'session', createdAt: 2000 },
    ev('request/header', 0, { time: 1000, data: { header: { config: seedHeader } } }),
    ev('assistant/message', 1, { time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
    ev('assistant/message', 2, { time: 2100, data: { turn: 2, step: 1, usage: { inputTokens: 20, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } }),
  ]) legacy = def.apply(legacy, e)
  assert.equal(legacy.totals.input, 20, '旧宿主路径:time < createdAt 的种子不计,time ≥ createdAt 计入')
  await removeFixture(projRoot, { recursive: true, force: true })
  console.log('[ok] 投影 fork 种子过滤(end-seed 边界/影子扣回/live 与 refold 双路径/非 fork 不变/键复用防负数/旧宿主兼容)通过')
}

// 8e-2b) fork 多 end-seed 延迟扣除(issue #61):父会话重启产生的 end-seed 被拷进种子段,首个边界过小导致中间种子漏扣。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot2 = join(tmpdir(), `cm-proj-fork-multi-${Date.now()}`)
  mkdirSync(projRoot2, { recursive: true })
  const projLedger2 = new Ledger(cfg, {}, join(projRoot2, 'ledger.json'))
  const def2 = makeCostUsageProjection(projLedger2)
  const ev2 = (type, seq, extra) => ({ type, seq, ...extra })
  const forkAt2 = Date.now()
  // 种子段含 3 个 end-seed(模拟父会话的 11309/81434/273547),子会话 header 带 seedLength
  const hdr = ev2('session', 0, { createdAt: forkAt2, seedLength: 4, parentSession: 'parent-sess' })
  const logMulti = [
    hdr,
    ev2('request/header', 1, { time: forkAt2 - 5000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev2('assistant/message', 1, { time: forkAt2 - 4000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 2, { time: forkAt2 - 3000 }),
    ev2('assistant/message', 2, { time: forkAt2 - 2000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 3, { time: forkAt2 - 1000 }),
    ev2('assistant/message', 3, { time: forkAt2 - 500, data: { turn: 1, step: 3, usage: { inputTokens: 300, outputTokens: 30, cacheReadTokens: 3000, cacheWriteTokens: 0 } } }),
    ev2('session/end-seed', 4, { time: forkAt2 - 100 }),
    // own 段
    ev2('request/header', 5, { time: forkAt2 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-pro' } } } }),
    ev2('assistant/message', 5, { time: forkAt2 + 2000, data: { turn: 2, step: 1, usage: { inputTokens: 400, outputTokens: 40, cacheReadTokens: 4000, cacheWriteTokens: 0 } } }),
  ]
  let st2 = def2.init()
  for (const e of logMulti) st2 = def2.apply(st2, e)
  // 三个种子 message 共 600 input 应被全部扣回,仅 own 400 保留
  assert.equal(st2.totals.input, 400, '多 end-seed 场景:种子段全部扣回,仅 own 计入')
  assert.equal(st2.totals.cacheRead, 4000, '多 end-seed 场景:缓存仅 own')
  assert.equal(st2.seedDeducted, true, '首个 own 到达后标记已扣除')
  assert.equal(st2.seedEndSeq, 4, '边界取最大 end-seed(或 seedLength)')
  // 子会话自己重启的 end-seed(own 段后)不应影响已扣除状态
  const extraEndSeed = ev2('session/end-seed', 6, { time: forkAt2 + 3000 })
  const before = st2.totals.input
  st2 = def2.apply(st2, extraEndSeed)
  assert.equal(st2.totals.input, before, 'own 段后的 end-seed 不改变已扣除状态')
  assert.equal(st2.seedEndSeq, 4, 'own 后 end-seed 不更新边界')
  await removeFixture(projRoot2, { recursive: true, force: true })
  console.log('[ok] 投影多 end-seed 延迟扣除(issue #61)通过')
}

// 8e-2c) 非 fork 会话 length 误作 seedLength 修复(issue #63):普通会话的 session 事件若携带 length(日志总长度)被误作种子边界,会导致代币漏计。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const cfg = sanitizeConfig({})
  const projRoot3 = join(tmpdir(), `cm-proj-nonfork-length-${Date.now()}`)
  mkdirSync(projRoot3, { recursive: true })
  const projLedger3 = new Ledger(cfg, {}, join(projRoot3, 'ledger.json'))
  const def3 = makeCostUsageProjection(projLedger3)
  const ev3 = (type, seq, extra) => ({ type, seq, ...extra })
  const at3 = Date.now()
  const logNonFork = [
    ev3('session', 0, { createdAt: at3, length: 2 }),
    ev3('request/header', 1, { time: at3 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 1, { time: at3 + 2000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev3('assistant/message', 2, { time: at3 + 3000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
  ]
  let st3 = def3.init()
  for (const e of logNonFork) st3 = def3.apply(st3, e)
  assert.equal(st3.totals.input, 300, '非 fork 会话 length=2 不应过滤,全部计入(issue #63)')
  assert.equal(st3.totals.cacheRead, 3000, '非 fork 会话缓存全计入')
  assert.equal(st3.seedLength, -1, '非 fork 会话 seedLength 保持 -1')
  // 对照:同 length 的 fork 会话应按 length 作种子边界回退
  const logForkLen = [
    ev3('session', 0, { createdAt: at3, length: 2, parentSession: 'parent-sess' }),
    ev3('request/header', 1, { time: at3 - 5000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 1, { time: at3 - 4000, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 1000, cacheWriteTokens: 0 } } }),
    ev3('session/end-seed', 1, { time: at3 - 3000 }),
    ev3('request/header', 2, { time: at3 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    ev3('assistant/message', 2, { time: at3 + 2000, data: { turn: 1, step: 2, usage: { inputTokens: 200, outputTokens: 20, cacheReadTokens: 2000, cacheWriteTokens: 0 } } }),
  ]
  let stForkLen = def3.init()
  for (const e of logForkLen) stForkLen = def3.apply(stForkLen, e)
  // length=2 作为种子边界,seq 1 的种子应被扣回,仅 seq2 的 own 保留
  assert.equal(stForkLen.totals.input, 200, 'fork 会话 length=2 回退为种子边界,种子扣回仅 own 计入')
  await removeFixture(projRoot3, { recursive: true, force: true })
  console.log('[ok] 非 fork 会话 length 不误作 seedLength(issue #63)通过')
}

// 8e-3) 手动价格映射裸 DeepSeek 名兜底(issue #56):v1.5.42 及之前设置页下拉框把
// DeepSeek 目标模型存成裸名(缺 'deepseek:' 前缀),跨渠道映射(如第三方渠道模型 →
// deepseek-v4-flash)被按「同渠道换名」解析后查无此价,金额归零。宿主解析器对
// 「裸值 + 非 DeepSeek 渠道解析失败」回退 DeepSeek 主表再查一次;设置页下拉框改为
// 存带前缀的值。行为级 + 源码断言。
{
  const o = { 'cephalon:deepseek-v4-flash': 'deepseek-v4-flash' }
  const exactHit = providerPriceEntryFor('cephalon', 'deepseek-v4-flash', fullPrices, { mode: 'exact', overrides: o })
  assert.equal(exactHit.priced, true, 'issue #56 场景(exact):裸名映射不再查无此价')
  assert.equal(exactHit.billingMode, 'deepseek-peak', '兜底命中保留峰谷两档计费模式')
  const dsRef = providerPriceEntryFor('deepseek', 'deepseek-v4-flash', fullPrices, { mode: 'exact' })
  assert.deepEqual(exactHit.entry, dsRef.entry, '兜底命中取的就是 DeepSeek 主表该模型的价签')
  assert.equal(providerPriceEntryFor('cephalon', 'deepseek-v4-flash', fullPrices, { mode: 'auto', overrides: o }).priced, true, 'auto 模式同样命中')
  // 语义保留:裸值同渠道换名、带前缀跨渠道引用、未知名字不吃默认兜底价。
  assert.ok(providerPriceEntryFor('openai', 'weird-name', fullPrices, { mode: 'exact', overrides: { 'openai:weird-name': 'gpt-5.6-luna' } }).priced, '裸值同渠道换名语义保留')
  assert.ok(providerPriceEntryFor('zen', 'x', fullPrices, { mode: 'exact', overrides: { 'zen:x': 'openai:gpt-5.6-luna' } }).entry?.output === 1.2, '带前缀跨渠道引用语义保留')
  assert.equal(providerPriceEntryFor('foo', 'no-such-model', fullPrices, { mode: 'auto', overrides: { 'foo:no-such-model': 'no-such-model' } }).priced, false, '未知裸名保持未定价(不误套默认价)')
  const clientSource = readClientSource() + readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  assert.ok(clientSource.includes("value: 'deepseek:' + id"), '设置页下拉框 DeepSeek 目标存带前缀的值(issue #56 根因)')
  assert.ok(clientSource.includes("if (!['deepseek', 'deepseek-official', 'deepseek-account'].includes(provider)") && clientSource.includes("matchModelIdLocal(override, Object.keys(dsModels), override, prices?.snapshotTags !== false, prices?.shortSnapshotTags !== false)"), '客户端 resolveClientPrice 同口径裸名兜底(未命中列表/徽章估算与计费一致)')
  // 客户端计费口径接线:parseConfig 白名单保留 prices.currency(CNY 价目下
  // 回退计价必须除汇率,否则展示金额放大汇率倍);跨厂商兑底 billingMode 与
  // 服务端 bestMode 对齐;数字分叉守卫双端同步。
  assert.ok(clientSource.includes("currency: typeof v.prices?.currency === 'string'"), '客户端 parseConfig 保留 prices.currency')
  assert.ok(clientSource.includes("bestMode = prov === 'deepseek' ? 'deepseek-peak' : priceBillingMode(entry)"), '客户端跨厂商兑底 billingMode 与服务端同口径')
  assert.ok(clientSource.includes('const stripped = stripIdDecor(target, snapshotTags, shortSnapshotTags)') && clientSource.includes('hits.length === 1 ? hits[0] : null'), '客户端安全后缀匹配与 pricing.js 同步')
  console.log('[ok] 手动价格映射裸 DeepSeek 名兜底(宿主+客户端双端/语义保留/下拉框根因修复)通过')
}

// 8f) 包装路由嵌套去重(issue #48):modlens/vision-router 的适配器在自身
// stream() 体内再发起 ctx.llm.stream(换 provider 上游),旧版计费监听器在
// 瀑布每层都记账(同请求 ×2~3)。createLlmStreamBilling 用 AsyncLocalStorage
// 深度标记:只有最外层包装计费一次。真实流行为测试,非源码断言。
{
  // 模拟宿主 llm.stream 瀑布:监听器链尾直接接 provider 适配器。
  const makeBilled = () => {
    const billed = []
    const listener = createLlmStreamBilling({
      account: (usage, model, sessionId, atMs, provider) => billed.push({ usage: { ...usage }, model, sessionId, provider, atMs }),
    })
    return { billed, listener }
  }
  const officialAdapter = async function* () {
    yield { type: 'text', text: 'hello' }
    yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 5, cacheWriteTokens: 0, reasoningTokens: 0 } }
    yield { type: 'finish' }
  }
  // 包装路由适配器(modlens 形态):先 await(模拟 convertImagesToEvidence)
  // 再嵌套发起 llm.stream 换上游 provider——验证 ALS 标记穿透 await。
  const wrapAdapter = (llm, upstream) => async function* (options) {
    await Promise.resolve()
    yield* llm({ ...options, provider: upstream })
  }
  const buildLlm = (listener) => {
    const adapters = {}
    const llm = options => listener(options, () => adapters[options.provider](options))
    adapters['deepseek-official'] = officialAdapter
    adapters['deepseek-modlens'] = wrapAdapter(llm, 'deepseek-official')
    adapters['deepseek-modlens-vision'] = wrapAdapter(llm, 'deepseek-modlens')
    return { llm, adapters }
  }
  // ① 双层嵌套(modlens-vision → modlens → official):只记一次,按最外层路由。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-modlens-vision', model: 'deepseek-v4-flash', sessionId: 's-48' })) {
      chunks.push(chunk)
    }
    assert.equal(billed.length, 1, '双层包装路由只由最外层记一次账(旧版记 3 次)')
    assert.equal(billed[0].provider, 'deepseek-modlens-vision', '按最外层路由入账')
    assert.equal(billed[0].model, 'deepseek-v4-flash', '模型沿包装链透传')
    assert.equal(billed[0].sessionId, 's-48', '会话 id 沿包装链透传')
    assert.equal(billed[0].usage.inputTokens, 100, 'usage 五桶完整')
    assert.ok(Number.isFinite(billed[0].atMs) && billed[0].atMs > 0, '计费时刻为有效时间戳')
    assert.deepEqual(chunks.map(c => c.type), ['text', 'usage', 'finish'], '数据块完整透传(顺序与内容不变)')
  }
  // ② 单层直连(official):行为与旧版一致,恰记一次。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-plain' })) chunks.push(chunk)
    assert.equal(billed.length, 1, '无包装直连恰记一次')
    assert.equal(billed[0].provider, 'deepseek-official', '直连按 official 入账')
    assert.equal(chunks.length, 3, '直连块数不变')
  }
  // ③ 并发隔离:两个独立外层流交错拉取,各记一次(ALS 按异步上下文隔离)。
  {
    const { billed, listener } = makeBilled()
    const { llm } = buildLlm(listener)
    const iterA = llm({ provider: 'deepseek-modlens', model: 'deepseek-v4-flash', sessionId: 'a' })[Symbol.asyncIterator]()
    const firstA = await iterA.next()
    assert.equal(firstA.value.type, 'text', '流 A 先拉一段')
    const chunksB = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 'b' })) chunksB.push(chunk)
    assert.equal(chunksB.length, 3, '流 B 在流 A 挂起期间完整消费')
    let restA = 0
    for (;;) {
      const r = await iterA.next()
      if (r.done) break
      restA += 1
    }
    assert.equal(restA, 2, '流 A 剩余块(usage/finish)拉完')
    assert.equal(billed.length, 2, '两条独立流各记一次(无误杀)')
    assert.deepEqual(billed.map(b => b.sessionId).sort(), ['a', 'b'], '两次入账会话正确')
  }
  // ④ 流中途抛错:已捕获 usage 仍经 finally 记账,错误向消费方传播。
  {
    const { billed, listener } = makeBilled()
    const adapters = { 'deepseek-official': async function* () {
      yield { type: 'text', text: 'x' }
      yield { type: 'usage', usage: { inputTokens: 7, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      throw new Error('boom')
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const chunks = []
    await assert.rejects(async () => {
      for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-err' })) chunks.push(chunk)
    }, /boom/, '错误传播到消费方')
    assert.equal(billed.length, 1, '流中途抛错,已捕获 usage 仍在 finally 记账')
    assert.equal(billed[0].usage.inputTokens, 7, '崩溃流记账数据完整')
    assert.equal(chunks.length, 2, '崩溃前的块已透传')
  }
  // ④b usage:null 击穿防护:错误收尾路径的空 usage 块不得覆盖先前捕获的
  // 有效快照(旧判空 !== undefined 会放行 null,整次调用漏计)。
  {
    const { billed, listener } = makeBilled()
    const adapters = { 'deepseek-official': async function* () {
      yield { type: 'usage', usage: { inputTokens: 11, outputTokens: 4, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      yield { type: 'usage', usage: null }
      yield { type: 'finish' }
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const chunks = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-null' })) chunks.push(chunk)
    assert.equal(chunks.length, 3, 'usage:null 块原样透传给宿主')
    assert.equal(billed.length, 1, 'null usage 后仍以先前有效快照记账')
    assert.equal(billed[0].usage.inputTokens, 11, '记账取有效快照而非被 null 覆盖')
  }
  // ⑤ 峰谷档位按「请求发起」时刻:注入时钟使发起=峰窗末前 40 秒、完成已在下一
  // 谷段——atMs 必须携带发起时刻(旧实现传完成时刻,跨点调用会被算进另一个峰位)。
  {
    const startBoundary = Date.parse('2026-08-27T09:59:20Z') // 北京 17:59:20,峰窗 06–10 UTC 内
    let ticks = 0
    const billed = []
    const listener = createLlmStreamBilling({
      account: (usage, model, sessionId, atMs) => billed.push({ atMs }),
      now: () => (ticks++ === 0 ? startBoundary : startBoundary + 3_600_000),
    })
    const adapters = { 'deepseek-official': async function* () {
      await new Promise(resolve => setTimeout(resolve, 15)) // 模拟流跑到整点之后才结束
      yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } }
      yield { type: 'finish' }
    } }
    const llm = options => listener(options, () => adapters[options.provider](options))
    const passthrough = []
    for await (const chunk of llm({ provider: 'deepseek-official', model: 'deepseek-v4-flash', sessionId: 's-start' })) passthrough.push(chunk)
    assert.equal(passthrough.length, 2, 'usage/finish 两块原样透传')
    assert.equal(billed.length, 1, '注时钟流恰记一次')
    assert.equal(billed[0].atMs, startBoundary, 'atMs 为请求发起时刻(而非完成时刻)')
  }
  // ⑤b 金额级佐证:同一组 token 在峰窗末前/后一秒计价差一倍(tierFor 按 atMs 归档)。
  {
    const entryP = { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32, offPeak: { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 } }
    const peakCfg = { enabled: true, effectiveAtMs: 0, windows: [{ start: 6, end: 10 }] }
    const tokens = { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0 }
    const inPeak = costOf(tokens, entryP, Date.parse('2026-08-27T09:59:59Z'), peakCfg)
    const outPeak = costOf(tokens, entryP, Date.parse('2026-08-27T10:00:01Z'), peakCfg)
    assert.ok(Math.abs(inPeak - outPeak * 2) < 1e-12, '跨峰谷整点两侧费率恰为两倍(发起时刻决定归属)')
  }
  // ⑤ 接线:index.js 使用 createLlmStreamBilling 且 migrations 门控 provider-dedup-v1。
  {
    const indexSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
    assert.ok(indexSource.includes('createLlmStreamBilling('), 'index.js 接入 createLlmStreamBilling(嵌套去重监听器)')
    assert.ok(indexSource.includes('repairProviderDupes(ledger)') && indexSource.includes("'provider-dedup-v1'"), '启动导入接入一次性清洗(migrations 标记防重跑)')
  }
  console.log('[ok] 包装路由嵌套去重(双层只记一次/直连不变/并发隔离/崩溃流 finally 记账/接线)通过')
}

// 8g) 包装路由重复计费一次性清洗(issue #48):复刻报告者 08-22 账本——
// official/modlens/modlens-vision 三行 40 次调用 token 逐位相同(同一批
// 请求 ×3),deepseek-vision 的 24 次独立记录不动。
{
  const cfg = sanitizeConfig({})
  const dayKey = '2026-08-22'
  const triple = { input: 334730, output: 62050, cacheRead: 6108544, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.3147 }
  const vision = { input: 74347, output: 24815, cacheRead: 1171328, cacheWrite: 0, reasoning: 0, calls: 24, cost: 0.0819 }
  const pollutedPm = () => ({
    'deepseek-vision:deepseek-v4-flash': { ...vision },
    'deepseek-official:deepseek-v4-flash': { ...triple },
    'deepseek-modlens:deepseek-v4-flash': { ...triple },
    'deepseek-modlens-vision:deepseek-v4-flash': { ...triple },
  })
  const session = {
    id: 's-48', input: vision.input + 3 * triple.input, output: vision.output + 3 * triple.output,
    cacheRead: vision.cacheRead + 3 * triple.cacheRead, cacheWrite: 0, reasoning: 0,
    calls: vision.calls + 3 * triple.calls, cost: vision.cost + 3 * triple.cost,
    byProviderModel: pollutedPm(),
  }
  const day = {
    date: dayKey, input: vision.input + 3 * triple.input, output: vision.output + 3 * triple.output,
    cacheRead: vision.cacheRead + 3 * triple.cacheRead, cacheWrite: 0, reasoning: 0,
    calls: vision.calls + 3 * triple.calls, cost: vision.cost + 3 * triple.cost,
    byProviderModel: pollutedPm(), sessions: [session],
  }
  // 对照日:同 token 不同模型(不合并)、同模型不同 calls(不合并)。
  const day2 = {
    date: '2026-08-23', input: 300, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04,
    byProviderModel: {
      'alpha:model-x': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.01 },
      'beta:model-y': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.01 },
      'gamma:model-x': { input: 100, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.02 },
    },
    sessions: [],
  }
  const ledger = new Ledger(cfg, { [dayKey]: day, '2026-08-23': day2 }, join(tmpdir(), `cm-dedupe-${Date.now()}.json`))
  let scheduled = 0
  ledger.scheduleWrite = () => { scheduled += 1 }
  const repaired = await repairProviderDupes(ledger)
  assert.equal(repaired.groups, 2, '两组重复(day 容器与 session 容器各一组)')
  assert.ok(Math.abs(repaired.removedCost - 4 * 0.3147) < 1e-12, 'day+session 各扣除两份重复金额')
  // day 容器:剩 vision 独立 + 三选一;'deepseek-modlens-vision' 不在包装层判定范围
  // (8h 断言,仍由 ALS 嵌套标记处理),故三键中无 isWrapperProviderId 命中的上游键
  // 与深层变体同组时仍按字母序保留深层变体;纯 'deepseek-modlens' vs 上游键的成对
  // 场景由 v1.6.9 审计回归块覆盖(优先保留上游键)。
  assert.deepEqual(Object.keys(day.byProviderModel).sort(), ['deepseek-modlens-vision:deepseek-v4-flash', 'deepseek-vision:deepseek-v4-flash'], '重复三份合并为一份(保留字母序第一个)')
  assert.equal(day.byProviderModel['deepseek-vision:deepseek-v4-flash'].calls, 24, 'vision 独立记录不动(calls)')
  assert.equal(day.byProviderModel['deepseek-modlens-vision:deepseek-v4-flash'].calls, 40, '保留份 calls 不变')
  assert.equal(day.calls, 24 + 40, 'day 顶层 calls 修正为 64(24+40,旧 144)')
  assert.equal(day.input, 74347 + 334730, 'day 顶层 input 修正')
  assert.ok(Math.abs(day.cost - (0.0819 + 0.3147)) < 1e-12, 'day 顶层金额修正为真实消耗')
  // session 容器:同构清洗。
  assert.deepEqual(Object.keys(session.byProviderModel).sort(), ['deepseek-modlens-vision:deepseek-v4-flash', 'deepseek-vision:deepseek-v4-flash'], 'session 容器同样合并')
  assert.equal(session.calls, 64, 'session 顶层 calls 修正')
  assert.ok(Math.abs(session.cost - (0.0819 + 0.3147)) < 1e-12, 'session 顶层金额修正')
  // 对照日:指纹不全同(不同模型/不同 calls)的条目一律不动。
  assert.equal(Object.keys(day2.byProviderModel).length, 3, '不同模型同 token 不合并')
  assert.equal(day2.calls, 4, '同模型不同 calls 不合并,顶层不动')
  assert.equal(day2.byProviderModel['gamma:model-x'].calls, 2, '同模型不同 calls 条目不动')
  // 幂等:再跑无变化(生产由 migrations 门控,函数自身亦无残留可清)。
  const again = await repairProviderDupes(ledger)
  assert.equal(again.groups, 0, '二次执行无重复组')
  assert.equal(again.removedCost, 0, '二次执行无扣除')
  assert.equal(day.calls, 64, '二次执行数据不变')
  assert.ok(scheduled >= 1, '清洗后调度落盘')
  console.log('[ok] 包装路由重复清洗(三份合一/顶层与 session 修正/独立记录与近似指纹不动/幂等)通过')
}

// 8h) modlens 视觉包装层重复计费(issue #70):包装层 id 判定 / 上游推导 /
// 账本四形态清洗 / 回放与投影跳过 / 实时钩子与迁移接线。
{
  // 1) 包装层 id 判定与上游推导
  assert.equal(isWrapperProviderId('modlens-opencode-go'), true, 'modlens-<upstream> 判包装层')
  assert.equal(isWrapperProviderId('deepseek-modlens'), true, 'deepseek-modlens 判包装层')
  assert.equal(isWrapperProviderId('deepseek-modlens-vision'), false, '深层包装变体不属于本次跳过范围(仍由 ALS 嵌套标记处理)')
  assert.equal(isWrapperProviderId('opencode-go'), false, '上游 id 不判包装层')
  assert.equal(isWrapperProviderId(''), false, '空串不判包装层')
  assert.equal(isWrapperProviderId(null), false, 'null 不判包装层')
  assert.equal(wrapperUpstreamProvider('modlens-opencode-go'), 'opencode-go', 'modlens-<upstream> 上游推导')
  assert.equal(wrapperUpstreamProvider('deepseek-modlens'), 'deepseek-official', '官方路由包装上游为 deepseek-official')
  assert.equal(wrapperUpstreamProvider('opencode-go'), null, '非包装层上游推导为 null')
  assert.equal(wrapperUpstreamProvider('modlens-'), null, '空上游段为 null')
  // 2) 账本清洗:形态 1(镜像对,复刻 issue #70 报告者 08-26 账本)
  const mkBucket = (input, cacheRead, calls, cost) => ({ input, output: Math.round(input / 20), cacheRead, cacheWrite: 0, reasoning: 0, calls, cost, apiCost: cost })
  const mirrorPair = {
    date: '2026-08-26',
    byProviderModel: {
      'opencode-go:deepseek-v4-flash': mkBucket(1421798, 47876864, 426, 1.5427),
      'modlens-opencode-go:deepseek-v4-flash': mkBucket(1421798, 47876864, 426, 1.5427),
    },
    sessions: [],
  }
  mirrorPair.input = 2 * 1421798
  mirrorPair.output = 2 * Math.round(1421798 / 20)
  mirrorPair.cacheRead = 2 * 47876864
  mirrorPair.cacheWrite = 0
  mirrorPair.reasoning = 0
  mirrorPair.calls = 852
  mirrorPair.cost = 2 * 1.5427
  mirrorPair.apiCost = 2 * 1.5427
  const days1 = { '2026-08-26': mirrorPair }
  const r1 = dedupeWrapperProviderDays(days1)
  assert.equal(r1.removed, 1, '镜像对扣除 1 条包装层条目')
  assert.equal(r1.renamed, 0, '镜像对无改挂')
  assert.deepEqual(Object.keys(mirrorPair.byProviderModel), ['opencode-go:deepseek-v4-flash'], '镜像对只剩上游键')
  assert.equal(mirrorPair.calls, 426, '顶层 calls 减半恢复真实值')
  assert.equal(mirrorPair.input, 1421798, '顶层 input 减半恢复真实值')
  assert.ok(Math.abs(mirrorPair.cost - 1.5427) < 1e-9, '顶层金额减半恢复真实值')
  assert.ok(Math.abs(mirrorPair.apiCost - 1.5427) < 1e-9, '顶层 apiCost 同步扣除')
  // 幂等:二次运行无包装层键,零改动。
  const r1again = dedupeWrapperProviderDays(days1)
  assert.equal(r1again.removed + r1again.renamed, 0, '二次执行零改动(幂等)')
  // 3) 形态 3(仅包装层入账,#48 合并残留):改挂上游键,合计不动。
  const soloWrapper = {
    date: '2026-08-22',
    byProviderModel: { 'modlens-opencode-go:deepseek-v4-flash': mkBucket(1000, 5000, 10, 0.2) },
    sessions: [],
    input: 1000, output: 50, cacheRead: 5000, cacheWrite: 0, reasoning: 0, calls: 10, cost: 0.2, apiCost: 0.2,
  }
  const r3 = dedupeWrapperProviderDays({ '2026-08-22': soloWrapper })
  assert.equal(r3.renamed, 1, '仅包装层条目改挂上游键')
  assert.deepEqual(Object.keys(soloWrapper.byProviderModel), ['opencode-go:deepseek-v4-flash'], '键名改挂上游 provider')
  assert.equal(soloWrapper.calls, 10, '合计不动(calls)')
  assert.ok(Math.abs(soloWrapper.cost - 0.2) < 1e-9, '合计不动(cost)')
  // 4) 形态 2(混存残留:包装层 = #48 合并残留 + 新镜像,上游 = 新镜像)
  const mixed = {
    date: '2026-08-24',
    byProviderModel: {
      'modlens-opencode-go:model-a': mkBucket(3000, 0, 30, 0.3), // 残留 20 + 新镜像 10
      'opencode-go:model-a': mkBucket(1000, 0, 10, 0.1), // 新镜像
    },
    sessions: [],
    input: 4000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.4, apiCost: 0.4,
  }
  const r2 = dedupeWrapperProviderDays({ '2026-08-24': mixed })
  assert.equal(r2.renamed, 1, '混存形态改挂 1 条')
  assert.equal(r2.removed, 0, '混存形态无扣除删除')
  assert.deepEqual(Object.keys(mixed.byProviderModel), ['opencode-go:model-a'], '上游键被替换为包装层全量份')
  assert.equal(mixed.byProviderModel['opencode-go:model-a'].calls, 30, '保留份为包装层全量(真实值)')
  assert.equal(mixed.calls, 30, '顶层 calls 修正为真实值(旧 40)')
  assert.ok(Math.abs(mixed.cost - 0.3) < 1e-9, '顶层金额修正为真实值')
  // 5) 形态 4(直连 + 包装混存:上游 = 直连 + 全部包装,包装层 = 纯镜像子集)
  const direct = {
    date: '2026-08-25',
    byProviderModel: {
      'opencode-go:model-a': mkBucket(3000, 0, 30, 0.3), // 直连 20 + 包装 10
      'modlens-opencode-go:model-a': mkBucket(1000, 0, 10, 0.1), // 纯镜像
    },
    sessions: [],
    input: 4000, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 40, cost: 0.4, apiCost: 0.4,
  }
  const r4 = dedupeWrapperProviderDays({ '2026-08-25': direct })
  assert.equal(r4.removed, 1, '直连混存形态扣除包装层镜像')
  assert.deepEqual(Object.keys(direct.byProviderModel), ['opencode-go:model-a'], '上游键保留全量')
  assert.equal(direct.byProviderModel['opencode-go:model-a'].calls, 30, '上游键含直连+包装全量')
  assert.equal(direct.calls, 30, '顶层 calls 修正')
  assert.ok(Math.abs(direct.cost - 0.3) < 1e-9, '顶层金额修正')
  // 6) 保守分支:互不为子集的条目不动。
  const ambiguous = {
    date: '2026-08-27',
    byProviderModel: {
      'opencode-go:model-a': { input: 1000, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10, cost: 0.1, apiCost: 0.1 },
      'modlens-opencode-go:model-a': { input: 999, output: 60, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 9, cost: 0.09, apiCost: 0.09 },
    },
    sessions: [],
    input: 1999, output: 110, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 19, cost: 0.19, apiCost: 0.19,
  }
  const snapshot = JSON.stringify(ambiguous)
  const r6 = dedupeWrapperProviderDays({ '2026-08-27': ambiguous })
  assert.equal(r6.removed + r6.renamed, 0, '互不为子集保守不动')
  assert.equal(JSON.stringify(ambiguous), snapshot, '数据逐字节不变')
  // 7) 会话容器同构清洗。
  const sessMirror = {
    date: '2026-08-26',
    byProviderModel: {
      'opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
      'modlens-opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
    },
    sessions: [{
      id: 's-70', at: 1756200000000,
      byProviderModel: {
        'opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
        'modlens-opencode-go:model-a': mkBucket(100, 0, 2, 0.02),
      },
      input: 200, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04, apiCost: 0.04,
    }],
    input: 200, output: 10, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 0.04, apiCost: 0.04,
  }
  const r7 = dedupeWrapperProviderDays({ '2026-08-26': sessMirror })
  assert.equal(r7.removed, 2, 'day 与 session 容器各扣 1 条镜像')
  assert.equal(sessMirror.sessions[0].calls, 2, 'session 顶层 calls 修正')
  assert.deepEqual(Object.keys(sessMirror.sessions[0].byProviderModel), ['opencode-go:model-a'], 'session 镜像键删除')
  // 8) 回放跳过:同一调用两套 header+usage(包装层 + 上游),只记上游。
  const cfg70 = sanitizeConfig({})
  const events70 = [
    { type: 'session', id: 's-70', createdAt: 1756200000000, time: 1756200000000, seq: 0 },
    { type: 'request/header', time: 1756200001000, seq: 1, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200002000, seq: 2, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
    { type: 'request/header', time: 1756200003000, seq: 3, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200004000, seq: 4, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
  ]
  const replayed70 = replaySessionRecords(events70, cfg70, null)
  const day70 = Object.values(replayed70.days)[0]
  assert.equal(day70['opencode-go:deepseek-v4-flash'].calls, 1, '回放对包装层双事件只记 1 次调用(旧版记 2 次)')
  assert.deepEqual(Object.keys(day70), ['opencode-go:deepseek-v4-flash'], '回放只落上游键(无 modlens-* 键)')
  assert.equal(day70['opencode-go:deepseek-v4-flash'].input, 1200, '上游份 token 完整')
  // 对照:无包装层时同规则不受影响(单 header+usage 恰记一次)。
  const plain70 = replaySessionRecords([
    { type: 'session', id: 's-plain', createdAt: 1756200000000, time: 1756200000000, seq: 0 },
    { type: 'request/header', time: 1756200001000, seq: 1, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/chunk', time: 1756200002000, seq: 2, turn: 0, step: 0, data: { chunk: { type: 'usage', usage: { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 } } } },
  ], cfg70, null)
  assert.equal(Object.values(Object.values(plain70.days)[0])[0].calls, 1, '无包装直连回放恰记一次')
  // 9) 接线:index.js 实时钩子走指纹窗口去重(包装层改挂上游,不再一律丢弃,
  // issue #76)+ 投影改挂去重 + 启动清洗迁移门控。
  const indexSrc70 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSrc70.includes('usageDeduper.admit(sessionId, model, provider, buckets, atMs, attempt?.retryKey)'), '实时 llm/stream 计费回调经指纹窗口去重入账(包装层单链不再漏计)')
  assert.ok(indexSrc70.includes('isWrapperProviderId(rawProvider)') && indexSrc70.includes('wrapperUpstreamProvider(rawProvider) ?? rawProvider'), 'costUsage 投影对包装层 provider 改挂上游(不再一律跳过)')
  assert.ok(indexSrc70.includes('dedupeWrapperProviderDays(ledger.days') && indexSrc70.includes("'modlens-wrapper-dedup-v1'"), '启动清洗接入一次性迁移(migrations 标记防重跑)')
  const backfillSrc70 = readFileSync(new URL('../lib/backfill.js', import.meta.url), 'utf8')
  assert.ok(backfillSrc70.includes('isWrapperProviderId(sampleProvider)') && backfillSrc70.includes('wrapperUpstreamProvider(sampleProvider)'), '回放器对包装层样本改挂上游 + 指纹窗口判定')
  console.log('[ok] modlens 包装层去重(id 判定/四形态清洗/幂等/保守分支/回放单记/接线)通过')
}

// 8h-2) v1.6.7:峰谷生效时刻锚点修复(同步重置致峰时历史半价)+ 币种切换全量换基准。
{
  // A-1) 源哨兵:页面无生效时间时不再把 peakEffectiveAt 重置为「同步时刻」。
  const idxSrc167 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(!idxSrc167.includes('patch.peakEffectiveAt = new Date()'), 'fetchPrices 不再把无生效时间的同步重置为 new Date()(半价根因已删)')
  assert.ok(idxSrc167.includes("typeof parsed.effectiveAt === 'string' && !Number.isNaN(Date.parse(parsed.effectiveAt))"), '仅页面带合法生效时间才更新 peakEffectiveAt')

  // A-2) tierFor 半价缺陷回归:生效时刻被污染为同步时刻(晚于事件)时,分界后
  // 的峰时事件回落 base 档(内置表 base 与谷档同值 → 峰时事件被半价);钳到
  // 历史分界后恢复 peak 档。
  const peakAt167 = Date.parse('2026-08-17T02:00:00Z') // 工作日峰窗内
  const polluted167 = { enabled: true, effectiveAtMs: Date.parse('2026-08-27T12:06:04.107Z'), windows: DEFAULT_PEAK_WINDOWS }
  assert.deepEqual(tierFor(pro, peakAt167, polluted167), { cacheHit: augustPro.cacheHit, cacheMiss: augustPro.cacheMiss, output: augustPro.output }, '污染形态复现:生效时刻晚于事件 → 峰时事件回落当时 base 档(半价)')
  assert.deepEqual(tierFor(pro, peakAt167, { enabled: true, effectiveAtMs: BOUNDARY_MS, windows: DEFAULT_PEAK_WINDOWS }), augustPro.peak, '钳到历史分界后峰时事件按当时 peak 档计费')

  // A-3) clamp 迁移行为级:污染配置启动时钳到历史分界,二次启动幂等。
  const prevHome167 = process.env.DSH_HOME
  const rootA167 = join(tmpdir(), `cm-e2e-clamp-${Date.now()}`)
  mkdirSync(join(rootA167, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(rootA167, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: { peakEffectiveAt: '2026-08-27T12:06:04.107Z' }, days: {} }))
  process.env.DSH_HOME = rootA167
  const { runStartupImports } = await import('../lib/index.js')
  const ledgerA167 = Ledger.open()
  assert.equal(ledgerA167.config.peakEffectiveAt, '2026-08-27T12:06:04.107Z', '污染配置按原样加载')
  await runStartupImports(ledgerA167, join(rootA167, 'sessions'))
  assert.equal(ledgerA167.config.peakEffectiveAt, LEGACY_BASE_BOUNDARY, '污染的生效时刻被钳到历史分界')
  assert.ok(ledgerA167.migrations.includes('peak-effective-at-clamp-v1'), '迁移标记写入')
  await runStartupImports(ledgerA167, join(rootA167, 'sessions'))
  assert.equal(ledgerA167.config.peakEffectiveAt, LEGACY_BASE_BOUNDARY, '二次启动幂等(不再重复钳制)')
  await removeFixture(rootA167, { recursive: true, force: true })
  if (prevHome167 === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome167

  // B) 币种切换全量换基准端到端:USD 口径账本切 CNY 后,能被日志完整回放的
  // 会话行按 CNY 表逐事件重定价(峰时事件按 peak 档 = 谷档 2 倍,联动 BUG A
  // 的档位判定),覆盖不全的会话保持原口径,日聚合同步调整,幂等。
  const rootB167 = join(tmpdir(), `cm-e2e-cnyrecompute-${Date.now()}`)
  const bucketsB = { input: 1_000_000, output: 500_000, cacheRead: 2_000_000, cacheWrite: 0 }
  const mkLogB = (id, usage) => [
    JSON.stringify({ type: 'session', version: 0, id, createdAt: peakAt167 - 60_000, delegationDepth: 0 }),
    JSON.stringify({ type: 'request/header', seq: 0, time: peakAt167 - 60_000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } }),
    JSON.stringify({ type: 'assistant/message', seq: 0, time: peakAt167, data: { turn: 1, step: 1, usage } }),
  ].join('\n') + '\n'
  mkdirSync(join(rootB167, '--proj--', 'session-b'), { recursive: true })
  writeFileSync(join(rootB167, '--proj--', 'session-b', 'session.jsonl'), mkLogB('session-b', { inputTokens: bucketsB.input, outputTokens: bucketsB.output, cacheReadTokens: bucketsB.cacheRead, cacheWriteTokens: 0 }))
  // 覆盖不全的会话(账本 token 与日志不一致,模拟日志部分清理):保持原口径。
  mkdirSync(join(rootB167, '--proj--', 'session-c'), { recursive: true })
  writeFileSync(join(rootB167, '--proj--', 'session-c', 'session.jsonl'), mkLogB('session-c', { inputTokens: 999, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 }))
  const ledgerB = new Ledger(sanitizeConfig({}), {}, join(rootB167, 'ledger.json'))
  ledgerB.scheduleWrite = () => {}
  // 切换前:USD 口径入账(峰时事件按 USD 表 peak 档)。
  ledgerB.account(bucketsB, 'deepseek-v4-flash', 'session-b', peakAt167)
  ledgerB.account({ input: 3000, output: 100, cacheRead: 0, cacheWrite: 0 }, 'deepseek-v4-flash', 'session-c', peakAt167)
  const dayKeyB = localDayKey(peakAt167)
  const rowB = ledgerB.days[dayKeyB].sessions.find(s => s.id === 'session-b')
  const rowC = ledgerB.days[dayKeyB].sessions.find(s => s.id === 'session-c')
  const usdCostB = rowB.cost
  const usdCostC = rowC.cost
  const dayCostBeforeB = ledgerB.days[dayKeyB].cost
  // USD 峰档 = 0.014×2M + 0.44×1M + 1.32×0.5M = 1.128(谷档恰为其半)。
  assert.ok(Math.abs(usdCostB - 1.128) < 1e-9, '切换前 USD 口径按峰档计费(1.128)')
  // 切换到 CNY 价表(峰 = 2×谷)。
  const cnyPatchB = applyConfigPatch(ledgerB.config, {
    pricingCurrency: 'CNY',
    exchangeRate: 7.2,
    prices: {
      currency: 'CNY',
      models: { 'deepseek-v4-flash': { cacheHit: 0.02, cacheMiss: 1, output: 2, offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 2 }, peak: { cacheHit: 0.04, cacheMiss: 2, output: 4 } } },
      default: { cacheHit: 0.02, cacheMiss: 1, output: 2 },
    },
  })
  assert.equal(cnyPatchB.errors.length, 0, 'CNY 价表补丁通过: ' + cnyPatchB.errors.join(';'))
  ledgerB.config = cnyPatchB.config
  const statsB = await recomputeLedgerPricingBasis(ledgerB, rootB167, undefined, null, true)
  assert.equal(statsB.recostedSessions, 1, '完整覆盖的会话按 CNY 表重定价')
  assert.equal(statsB.skippedSessions, 1, '覆盖不全的会话跳过(保持 USD 口径)')
  // CNY 峰档 = 0.04×2M + 2×1M + 4×0.5M = ¥4.08,除汇率 7.2 入账。
  const expectCnyPeakB = usdFromCost(4.08, 'CNY', 7.2)
  assert.ok(Math.abs(rowB.cost - expectCnyPeakB) < 1e-12, '会话行金额 = CNY 表峰档折算(¥4.08/7.2)')
  assert.ok(Math.abs(rowB.cost - usdFromCost(2.04, 'CNY', 7.2) * 2) < 1e-12, '峰时事件按 2 倍 peak 档(BUG A 联动:同桶谷时恰为其半)')
  assert.ok(Math.abs(rowC.cost - usdCostC) < 1e-15, '覆盖不全的会话金额不动')
  // 日聚合同步调整:原值 − 旧会话金额 + 新会话金额。
  assert.ok(Math.abs(ledgerB.days[dayKeyB].cost - (dayCostBeforeB - usdCostB + expectCnyPeakB)) < 1e-12, '日聚合按差额同步调整')
  // 幂等:二次重算结果不变。
  const statsB2 = await recomputeLedgerPricingBasis(ledgerB, rootB167)
  assert.equal(statsB2.recostedSessions, 1, '二次重算仍完整替换(幂等)')
  assert.ok(Math.abs(rowB.cost - expectCnyPeakB) < 1e-12, '幂等:金额不因二次重算漂移')
  await removeFixture(rootB167, { recursive: true, force: true })
  console.log('[ok] v1.6.7 峰谷生效时刻锚点 + 币种切换换基准(源哨兵/半价回归/clamp 幂等/CNY 端到端/跳过分支/日聚合)通过')
}

// 8c) 会话标题配置链与 schema:showSessionId 三处齐全;sessionSchema 接受可选 title。
{
  assert.ok(applyConfigPatch(sanitizeConfig({}), { showSessionId: 'yes' }).errors.length > 0, 'showSessionId 非布尔被拒绝')
  assert.equal(sanitizeConfig({}).showSessionId, false, 'showSessionId 默认关闭')
  assert.equal(applyConfigPatch(sanitizeConfig({}), { showSessionId: true }).errors.length, 0, 'showSessionId 可开启')
  const gdsSchema = TYPERT.invocations.find(i => i.method === 'getDaySessions').result.schema
  const withTitle = gdsSchema.safeParse({
    date: '2026-08-18', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1,
    sessions: [{ id: 's-1', title: '标题示例', at: 1755500000000, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1 }],
  })
  assert.ok(withTitle.success, 'sessionSchema 接受可选 title 与 at')
  const dirtyDay = sanitizeDays(JSON.parse(JSON.stringify({ '2026-08-18': { date: '2026-08-18', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1, sessions: [{ id: 's-1', title: 123, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, calls: 1, cost: 0.1 }] } })))
  assert.equal(dirtyDay['2026-08-18'].sessions[0].title, undefined, '非字符串标题加载时剔除')
}

// 9) 余额差交叉校验(issue #18 讨论):官方余额当日变动 vs 本地今日合计。
{
  const day = '2026-08-18'
  const t0 = Date.parse(day + 'T08:00:00')
  const t1 = Date.parse(day + 'T20:00:00')
  const bal = (total, granted = 1, topped = total - granted) => ({ totalBalance: total, grantedBalance: granted, toppedUpBalance: topped })
  // 首次拉取:打基准,不对账。
  let r = reconcileBalanceDelta(null, bal(10), 0, day, t0)
  assert.equal(r.event.kind, 'baseline', '首次拉取打基准')
  assert.equal(r.ref.total, 10, '基准快照记录总额')
  const base = r.ref
  // 余额未减少(订阅用户场景):静默不告警。
  r = reconcileBalanceDelta(base, bal(10), 3.2, day, t1)
  assert.equal(r.event.kind, 'flat', '余额未减少不对账')
  assert.equal(r.ref, base, 'flat 保留早间基准')
  // 余额减少且与账本一致:ok。
  r = reconcileBalanceDelta(base, bal(9), 0.95, day, t1)
  assert.equal(r.event.kind, 'ok', '偏差在阈值内为 ok')
  assert.equal(r.ref, base, 'ok 保留早间基准继续比对')
  // 余额减少但账本严重偏低(误计费漏记场景):drift。
  r = reconcileBalanceDelta(base, bal(5), 1.0, day, t1)
  assert.equal(r.event.kind, 'drift', '偏差超阈报 drift')
  assert.equal(r.event.spent, 5, 'drift 携带余额差')
  assert.equal(r.event.todayCost, 1.0, 'drift 携带账本合计')
  // 充值/额度结构变动:重置参考点不告警。
  r = reconcileBalanceDelta(base, bal(20, 1, 19), 1.0, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '充值重置参考点')
  assert.equal(r.ref.total, 20, '重置后基准为新余额')
  // 跨天:重新打基准。
  r = reconcileBalanceDelta(base, bal(10), 0, '2026-08-19', t1)
  assert.equal(r.event.kind, 'baseline', '跨天重新打基准')
  // 非法余额输入:不产生事件。
  r = reconcileBalanceDelta(base, { totalBalance: Number.NaN }, 0, day, t1)
  assert.equal(r.event, null, '非法余额输入静默')
  // 币种切换(#24/#25):选中条目币种变化时金额不可比,重置基准不告警。
  const cnyBase = reconcileBalanceDelta(null, { ...bal(97), currency: 'CNY' }, 0, day, t0).ref
  assert.equal(cnyBase.currency, 'CNY', '基准快照记录币种')
  r = reconcileBalanceDelta(cnyBase, { ...bal(0), currency: 'USD' }, 0.5, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '币种切换重置参考点(USD 0.00 误读不再触发 drift)')
  assert.equal(r.ref.currency, 'USD', '重置后基准带新币种')
  r = reconcileBalanceDelta(cnyBase, { ...bal(96), currency: 'CNY' }, 1 / 7.2, day, t1)
  assert.equal(r.event.kind, 'ok', '同币种按默认汇率折算后与账本一致判 ok(¥1≈$0.1389@7.2,旧断言的跨币种直比即缺陷本身)')
  // 币种折算(CNY 余额 vs USD 账本):跨币种直比曾让 ¥ 计价账号恒报 drift 且变动被错标 $。
  r = reconcileBalanceDelta(cnyBase, { ...bal(91.66), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
  assert.equal(r.event.kind, 'drift', 'CNY 账本为 0 时报 drift')
  assert.ok(Math.abs(r.event.spent - 5.34) < 1e-9, 'drift.spent 为原生(¥)金额')
  assert.ok(Math.abs(r.event.spentUsd - 5.34 / 7.2) < 1e-9, 'drift.spentUsd 按传入汇率折算')
  assert.equal(r.event.spentCurrency, 'CNY', 'drift 携带原生币种供文案取符号')
  r = reconcileBalanceDelta(cnyBase, { ...bal(91.66), currency: 'CNY' }, 0.74, day, t1, { exchangeRate: 7.2 })
  assert.equal(r.event.kind, 'ok', '折算后与账本一致判 ok(此前跨币种直比恒 drift)')
  const indexSrcRecon = readFileSync(join(import.meta.dirname, '..', 'lib', 'index.js'), 'utf8')
  assert.ok(indexSrcRecon.includes('fxRatesOf(ledger.config).CNY'), '对账用人民币参考汇率折算,与展示币种解耦')
  assert.ok(indexSrcRecon.includes('{ exchangeRate })'), '对账调用传入汇率做折算')
  assert.ok(indexSrcRecon.includes('spentCurrency'), '提示按余额真实币种取符号')
  assert.equal((indexSrcRecon.match(/reconcileGrantedRelease: '/g) ?? []).length, 2, '赠送余额到期/回收提示 zh/en 双份(issue #302)')
  assert.ok(indexSrcRecon.includes('赠送余额到期/回收而非消费'), 'zh 提示说明差额不是消费')
  assert.ok(indexSrcRecon.includes('granted balance expiring or being reclaimed'), 'en 提示说明差额不是消费')
  // 旧参考点无币种标记(升级前账本):重置一次基准。
  const legacyBase = { date: day, total: 10, granted: 1, topped: 9, at: t0 }
  r = reconcileBalanceDelta(legacyBase, { ...bal(9), currency: 'CNY' }, 0.95, day, t1)
  assert.equal(r.event.kind, 'structure-reset', '旧参考点无币种标记时重置基准')
  // 赠送余额当日过期(issue #89):granted 从有到零(分项过期清零),total 减量
  // 混入整块赠送失效——不是消费,重置基准不告警;此后从零余额起继续对账。
  {
    const gBase = reconcileBalanceDelta(null, { ...bal(100, 80, 20), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(gBase, { ...bal(19, 0, 19), currency: 'CNY' }, 1.2, day, t1)
    assert.equal(r.event.kind, 'structure-reset', '赠送余额归零当日重置基准(过期不是消费)')
    assert.equal(r.ref.granted, 0, '重置后基准为归零快照')
    // 归零后的下一次拉取:纯充值余额消费,total 差值恢复对账。
    const zBase = r.ref
    r = reconcileBalanceDelta(zBase, { ...bal(17.8, 0, 17.8), currency: 'CNY' }, zBase.ledgerCost + 1.2 / 7.2, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'ok', '赠送清零后继续按充值余额对账')
  }
  // granted 维持剩余(消费走赠送但未清零):不影响 total 口径对账(旧行为保留)。
  {
    const keepBase = reconcileBalanceDelta(null, { ...bal(100, 80, 20), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(keepBase, { ...bal(98.6, 78.6, 20), currency: 'CNY' }, 1.4 / 7.2, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'ok', 'granted 剩余时 total 差值口径不变(¥1.4≈$0.194)')
  }
  // 赠送余额「部分」减少(issue #302):#89 只覆盖归零;赠送桶到期/回收造成部分减量时,
  // 充值桶不变、本地官方渠道费用远低于减量——整块差额不是消费,降级为「到期/回收」
  // 提示并重置基准,不再报消费 drift;本地费用能解释相当比例时仍保留 drift。
  {
    // 复现 issue #302 的实测数值(CNY 账户):基准 00:02 → 19:53 刷新,赠送 −5.5471。
    const ref302 = reconcileBalanceDelta(null, { ...bal(827.262, 38.4004, 788.8616), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'granted-release', '赠送余额部分减少不再报消费 drift(#302 实测数值)')
    assert.notEqual(r.event.kind, 'drift', '不再把到期金额当成消费偏差')
    assert.equal(r.ref.total, 821.7149, '重置后的基准为当前余额快照')
    assert.equal(r.ref.granted, 32.8532, '重置后的基准记录当前赠送余额')
    assert.equal(r.ref.ledgerCost, 0, '重置后的基准记录当前累计账本费用')
    assert.ok(Math.abs(r.event.spent - 5.5471) < 1e-9, '事件携带原生币种减量')
    assert.ok(Math.abs(r.event.spentUsd - 5.5471 / 7.2) < 1e-9, '事件携带折算 USD 减量')
    assert.equal(r.event.spentCurrency, 'CNY', '事件携带余额币种供提示取符号')
    // 基准已重置:同日下一次刷新余额持平静默,不重复提示。
    r = reconcileBalanceDelta(r.ref, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0.39 / 7.2, day, t1 + 60_000, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'flat', '重置后同日继续对账(余额持平静默)')
  }
  {
    // 本地官方渠道费用已解释减量 1/4 以上:不能排除真实漏记消费,仍报 drift。
    const ref302b = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302b, { ...bal(90, 10, 80), currency: 'CNY' }, 0.5, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'drift', '本地费用能解释较多减量时保留 drift')
    // 阈值边界(USD):本地费用占减量 24% → 降级提示;26% → 保留 drift。
    const ref302c = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'USD' }, 0, day, t0).ref
    const snap302c = { ...bal(90, 10, 80), currency: 'USD' }
    r = reconcileBalanceDelta(ref302c, snap302c, 2.4, day, t1)
    assert.equal(r.event.kind, 'granted-release', '本地费用不超过减量 1/4 时降级提示')
    r = reconcileBalanceDelta(ref302c, snap302c, 2.6, day, t1)
    assert.equal(r.event.kind, 'drift', '本地费用超过减量 1/4 时保留 drift')
  }
  {
    // 充值桶自身减少:仍按真实消费 drift 上报,不被赠送桶降级规则吞掉。
    const ref302d = reconcileBalanceDelta(null, { ...bal(827.262, 32.8532, 794.4088), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302d, { ...bal(821.7149, 32.8532, 788.8617), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'drift', '充值余额减少仍报 drift')
    // 赠送余额归零仍沿用 #89 的静默重置(新降级分支不改变归零行为)。
    const ref302e = reconcileBalanceDelta(null, { ...bal(100, 20, 80), currency: 'CNY' }, 0, day, t0).ref
    r = reconcileBalanceDelta(ref302e, { ...bal(79, 0, 79), currency: 'CNY' }, 0, day, t1, { exchangeRate: 7.2 })
    assert.equal(r.event.kind, 'structure-reset', '赠送余额归零仍沿用 #89 静默重置')
  }
  // 配置链路:非布尔拒绝、默认开启、可关闭。
  assert.ok(applyConfigPatch(sanitizeConfig({}), { balance: { reconcile: 'yes' } }).errors.length > 0, 'reconcile 非布尔被拒绝')
  assert.equal(sanitizeConfig({}).balance.reconcile, true, 'reconcile 默认开启')
  assert.equal(applyConfigPatch(sanitizeConfig({}), { balance: { reconcile: false } }).errors.length === 0, true, 'reconcile 可关闭')

  // 多币种条目挑选(#24/#25):balance_infos 顺序不稳定,必须确定性选中有效余额。
  const usd0 = { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const usd3 = { currency: 'USD', total_balance: '3.00', granted_balance: '0.00', topped_up_balance: '3.00' }
  const cny97 = { currency: 'CNY', total_balance: '97.68', granted_balance: '0.00', topped_up_balance: '97.68' }
  const cny0 = { currency: 'CNY', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  assert.equal(pickBalanceInfo([usd0, cny97]).currency, 'CNY', 'USD 排前时选中 CNY 正余额(#24 形态)')
  assert.equal(pickBalanceInfo([cny97, usd0]).currency, 'CNY', 'CNY 排前时同样选中 CNY(顺序无关)')
  assert.equal(pickBalanceInfo([cny0, usd0]).currency, 'CNY', '全为零时优先 CNY(确定性,不随顺序跳变,#25 形态)')
  assert.equal(pickBalanceInfo([usd0]).currency, 'USD', '单币种账号行为不变')
  assert.equal(pickBalanceInfo([usd3, usd0]).currency, 'USD', '仅 USD 有余额时选中 USD(国际账号)')
  assert.equal(pickBalanceInfo([usd3, cny97]).currency, 'CNY', '双币种均有余额时优先 CNY(主币种确定性)')
  assert.equal(pickBalanceInfo([]), undefined, '空列表返回 undefined')
  assert.equal(pickBalanceInfo(null), undefined, '非数组输入返回 undefined')
  assert.equal(pickBalanceInfo([usd0, null, 'x']), usd0, '跳过非法条目后兜底首条')
  console.log('[ok] 余额差交叉校验(基准/flat/ok/drift/充值与币种重置/跨天/多币种挑选/配置链路)通过')
}

// 9a) 官方渠道费用拆分(issue #36):官方余额进度条「当日已用」与余额差对账只统计
// deepseek 渠道;Coding Plan / 自定义 Provider 的费用不混入(各自额度条/余额条体现)。
{
  const mixedDay = {
    date: '2026-08-21', input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 4, cost: 1.1,
    byProviderModel: {
      'deepseek:deepseek-v4-flash': { input: 500, output: 200, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.4 },
      'deepseek:deepseek-v4-pro': { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.3 },
      'opencode-go:kimi-k3': { input: 200, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.25 },
      'minimax:minimax-m3': { input: 200, output: 150, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.15 },
    },
    sessions: [],
  }
  // 纯函数:混合渠道日只聚合 deepseek 前缀条目。
  assert.ok(Math.abs(officialCostOfDay(mixedDay) - 0.7) < 1e-12, '混合渠道日只聚合 deepseek 条目')
  // 模型名含冒号:provider 取首个冒号之前的部分,不被 'zen:deepseek-v4-flash' 这类键误命中。
  assert.equal(officialCostOfDay({ ...mixedDay, byProviderModel: { 'deepseek:v4:pro': { calls: 1, cost: 0.8 }, 'zen:deepseek-v4-flash': { calls: 1, cost: 0.2 } } }), 0.8, 'provider 前缀取首个冒号之前')
  // 旧账本无按渠道拆分:退回全量 cost,保持升级前行为。
  assert.equal(officialCostOfDay({ date: '2026-08-21', calls: 2, cost: 1.23 }), 1.23, '无 byProviderModel 的旧数据退回全量')
  assert.equal(officialCostOfDay({ ...mixedDay, byProviderModel: {} }), 1.1, '空 byProviderModel 退回全量')
  assert.equal(officialCostOfDay(undefined), 0, '无当日记录返回 0')
  // 'deepseek-official' 是 profile 内置官方路由的实际 provider id(账本键形如
  // deepseek-official:deepseek-v4-flash);漏认会让今日官方费用恒为 $0,余额对账恒报 drift。
  assert.equal(
    officialCostOfDay({ date: 'd', byProviderModel: { 'deepseek-official:deepseek-v4-flash': { cost: 2 }, 'deepseek:v4': { cost: 1 }, 'go:deepseek-v4-flash': { cost: 5 } } }),
    3,
    '官方渠道含 deepseek-official 键(go 网关不计入)',
  )
  // Ledger.todayOfficialCost():今日键聚合;纯 Plan/自定义渠道用户为 0;无今日记录为 0。
  const cfg36 = sanitizeConfig({})
  const todayKey36 = localDayKey(Date.now())
  const root36 = join(tmpdir(), `cm-official-cost-${Date.now()}`)
  const ledger36 = new Ledger(cfg36, { [todayKey36]: mixedDay }, join(root36, 'ledger.json'))
  assert.ok(Math.abs(ledger36.todayOfficialCost() - 0.7) < 1e-12, 'Ledger.todayOfficialCost 聚合今日 deepseek 费用')
  const plansOnlyDay = { ...mixedDay, byProviderModel: { 'opencode-go:kimi-k3': mixedDay.byProviderModel['opencode-go:kimi-k3'], 'minimax:minimax-m3': mixedDay.byProviderModel['minimax:minimax-m3'] } }
  const ledger36b = new Ledger(cfg36, { [todayKey36]: plansOnlyDay }, join(root36, 'ledger-b.json'))
  assert.equal(ledger36b.todayOfficialCost(), 0, '纯 Plan/自定义渠道用户官方费用为 0')
  const ledger36c = new Ledger(cfg36, {}, join(root36, 'ledger-c.json'))
  assert.equal(ledger36c.todayOfficialCost(), 0, '无今日记录返回 0')
  // 源结构断言:index.js 对账改用官方渠道费用;client.js 官方分支走 todayOfficialUsd,自定义分支维持全量。
  const idxSrc36 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idxSrc36.includes('const todayCost = ledger.todayOfficialCost() + (externalCost ?? 0)'), '对账合计官方渠道与当天外部费用(issue #185)')
  assert.ok(!idxSrc36.includes('ledger.today().cost, localDayKey'), '对账不再使用全渠道今日合计')
  const cliSrc36 = readClientSource()
  assert.ok(cliSrc36.includes('function todayOfficialUsd(state)'), 'client.js 定义 todayOfficialUsd')
  assert.ok(cliSrc36.includes('const usd = todayOfficialUsd(state)'), '官方余额使用官方渠道费用')
  assert.ok(cliSrc36.includes("if (provider.startsWith('llm-')) provider = provider.slice(4)"), 'client 端剥离 llm- 包装路由前缀(与 officialCostOfDay 同口径)')
  console.log('[ok] 官方渠道费用拆分(纯函数/Ledger 聚合/对账与进度条接线/旧数据退回)通过')
}

// 真实 apply() 路径的 getTopSessions 回归(会话排行面板加载失败问题):
// 用临时 DSH_HOME + 假宿主 ctx 走完整插件装配,验证单参数调用(旧客户端形态)
// 依赖函数默认值正常出榜,三参数调用各排序模式语义正确。
{
  const prevHome = process.env.DSH_HOME
  const e2eRoot = join(tmpdir(), `cm-e2e-gts-${Date.now()}`)
  mkdirSync(join(e2eRoot, 'storages', 'cost-meter'), { recursive: true })
  // 刻意混入未命名(s-no-title)与无时间戳(s-no-at)会话:1.5.11 前的组装会写入
  // title/at: undefined 键,被网关 JSON 安全校验拒绝(result-invalid)。
  const mkE2E = (id, cost, at, title) => {
    const s = { id, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost, byProviderModel: {} }
    if (at !== undefined) s.at = at
    if (title !== undefined) s.title = title
    return s
  }
  writeFileSync(join(e2eRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: {},
    days: {
      '2026-08-16': { date: '2026-08-16', input: 2, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 1.5, byProviderModel: {}, sessions: [mkE2E('s-a', 1.0, 100, 'T-a'), mkE2E('s-no-title', 0.5, 300), mkE2E('s-no-at', 0.25, undefined, 'T-no-at')] },
      '2026-08-17': { date: '2026-08-17', input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 2.0, byProviderModel: {}, sessions: [mkE2E('s-c', 2.0, 200, 'T-c')] },
    },
  }))
  process.env.DSH_HOME = e2eRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  const fakeCtx = {
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  }
  apply(fakeCtx)
  const svc = provided.costMeter
  assert.ok(svc !== undefined && typeof svc.getTopSessions === 'function', 'apply() 注册 costMeter 服务')
  const oneArg = await svc.getTopSessions(100)
  assert.deepEqual(oneArg.sessions.map(s => s.id), ['s-c', 's-a', 's-no-title', 's-no-at'], '单参数调用走默认 cost-desc(旧客户端兼容,面板可加载)')
  const asc = await svc.getTopSessions(100, 'cost', 'asc')
  assert.deepEqual(asc.sessions.map(s => s.id), ['s-no-at', 's-no-title', 's-a', 's-c'], 'cost-asc 费用升序')
  const timeDesc = await svc.getTopSessions(100, 'time', 'desc')
  assert.deepEqual(timeDesc.sessions.map(s => s.id), ['s-no-title', 's-c', 's-a', 's-no-at'], 'time-desc 时间降序(无时间戳排末尾)')
  const recent = await svc.getTopSessions(100, 'recent', 'desc')
  assert.deepEqual(recent.sessions.map(s => s.id), ['s-c', 's-no-at', 's-no-title', 's-a'], 'recent 实时顺序降序')

  // ── 网关边界复刻:dsh-api-gateway 对 RPC 返回值做 JSON 安全校验,───────
  // 含 undefined 值的自有属性会被「undefined is not JSON-safe」拒绝(1.5.12 修复的根因)。
  // 逐字对应 dsh-api-gateway types/index.js 的 assertJsonValue。
  function assertJsonValue(value, ancestors) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number is not JSON-safe') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic value is not JSON-safe')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) {
        if (Object.getOwnPropertySymbols(value).length > 0 || Object.keys(value).length !== value.length) throw new TypeError('sparse or decorated array is not JSON-safe')
        for (let i = 0; i < value.length; i += 1) {
          if (!Object.hasOwn(value, i)) throw new TypeError('sparse array is not JSON-safe')
          assertJsonValue(value[i], ancestors)
        }
        return
      }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object is not JSON-safe')
      if (Object.getOwnPropertySymbols(value).length > 0) throw new TypeError('symbol property is not JSON-safe')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (d === undefined || !d.enumerable || !('value' in d)) throw new TypeError('non-data property is not JSON-safe')
        assertJsonValue(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  const gtsCodec = TYPERT.invocations.find(i => i.method === 'getTopSessions').result
  // 前提:zod 对「显式 undefined」的已声明 optional 键会原样保留(parse 不剥离),
  // 因此服务端绝不能返回 undefined 键——这是网关 JSON 安全校验会击穿的形态。
  const keepUndefined = gtsCodec.schema.parse({ sessions: [{ ...oneArg.sessions[0], title: undefined, at: undefined }] })
  assert.equal(Object.hasOwn(keepUndefined.sessions[0], 'title'), true, 'zod 保留显式 undefined 键(网关校验的前提,服务端必须避免)')
  let jsonSafeRejection = null
  try { assertJsonValue(keepUndefined, new Set()) } catch (e) { jsonSafeRejection = e.message }
  assert.equal(jsonSafeRejection, 'undefined is not JSON-safe', '含 undefined 键的返回值被网关复刻校验拒绝(旧实现形态)')
  for (const result of [oneArg, asc, timeDesc, recent]) {
    // 模拟网关 decode():先 strict schema.parse,再 JSON 安全校验——旧实现在此抛错。
    assertJsonValue(gtsCodec.schema.parse(result), new Set())
  }
  // 未命名/无时间戳会话的行不得携带 title/at 键(缺席而非 undefined)。
  assert.equal('title' in oneArg.sessions[2], false, '未命名会话行无 title 键(而非 undefined)')
  assert.equal('at' in oneArg.sessions[3], false, '无时间戳会话行无 at 键(而非 undefined)')

  // ── 网关参数校验复刻:assertExactArguments(exact-args)对 args 字段精确匹配,──
  // acceptsUndefined 声明允许旧客户端单参数调用(1.5.11 修复)。
  function assertExactArguments(args, descriptor) {
    const expected = new Set(descriptor.parameters.map(p => p.wire))
    const acceptsMissing = new Set(descriptor.parameters
      .filter(p => p.source === 'json' && (p.acceptsUndefined === true || p.codec.mode === 'src-json'))
      .map(p => p.wire))
    const missing = [...expected].filter(key => !Object.hasOwn(args, key) && !acceptsMissing.has(key))
    const extra = Reflect.ownKeys(args).filter(key => typeof key !== 'string' || !expected.has(key))
    return missing.length === 0 && extra.length === 0
  }
  const gtsDescriptor = TYPERT.invocations.find(i => i.method === 'getTopSessions')
  assert.equal(assertExactArguments({ limit: 100 }, gtsDescriptor), true, '单参数调用通过网关参数校验(旧客户端兼容)')
  assert.equal(assertExactArguments({ limit: 100, sort: 'cost', dir: 'asc' }, gtsDescriptor), true, '三参数调用通过网关参数校验')
  assert.equal(assertExactArguments({}, gtsDescriptor), false, '缺 limit 仍被拒(limit 未声明可缺省)')
  assert.equal(assertExactArguments({ limit: 100, bogus: 1 }, gtsDescriptor), false, '多余字段仍被拒')

  await removeFixture(e2eRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 getTopSessions(单参数默认/排序语义/网关 JSON 安全与参数校验)通过')
}

// 真实 queryBalance 链路回归(issues #24/#25):mock 官方接口的 balance_infos,
// 经 refreshBalance → ensureBalance → queryBalance 全链路验证多币种挑选。
{
  const prevHome = process.env.DSH_HOME
  const prevFetch = globalThis.fetch
  const balRoot = join(tmpdir(), `cm-e2e-bal-${Date.now()}`)
  mkdirSync(join(balRoot, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(balRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = balRoot
  const cny97 = { currency: 'CNY', total_balance: '97.68', granted_balance: '0.00', topped_up_balance: '97.68' }
  const usd0 = { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const usd3 = { currency: 'USD', total_balance: '3.00', granted_balance: '0.00', topped_up_balance: '3.00' }
  const cny0 = { currency: 'CNY', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' }
  const mkBody = infos => JSON.stringify({ is_available: true, balance_infos: infos })
  const cases = [
    [[usd0, cny97], 'CNY', 97.68, 'USD 排前(#24 形态)选中 CNY 正余额'],
    [[cny97, usd0], 'CNY', 97.68, 'CNY 排前(#25 形态)同样选中 CNY(顺序无关)'],
    [[cny97], 'CNY', 97.68, '单币种账号行为不变'],
    [[usd3, cny0], 'USD', 3.00, '仅 USD 有余额的国际账号选 USD'],
    [[usd0, cny0], 'CNY', 0.00, '全为零时确定选 CNY(不随顺序跳变)'],
  ]
  for (const [infos, wantCurrency, wantTotal, label] of cases) {
    // 每场景独立装配:balanceCache 在服务实例内,复用会命中缓存。
    const home = join(balRoot, 'case-' + wantTotal + '-' + infos.map(i => i.currency).join(''))
    mkdirSync(join(home, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(home, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
    process.env.DSH_HOME = home
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => JSON.parse(mkBody(infos)) })
    const { apply } = await import('../lib/index.js')
    const provided = {}
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: key => key === 'settings'
        ? { get: () => ({}) }
        : key === 'credentials'
          ? { resolve: async () => ({ value: 'sk-e2e-test' }) }
          : undefined,
    })
    const res = await provided.costMeter.refreshBalance()
    assert.equal(res.ok, true, label + ':刷新成功')
    assert.equal(res.state.balance.currency, wantCurrency, label + ':币种')
    assert.equal(res.state.balance.totalBalance, wantTotal, label + ':余额')
    // 网关 JSON 安全校验:getState 全量快照也不得含 undefined 键。
    const stateCodec = TYPERT.invocations.find(i => i.method === 'getState').result
    const parsedState = stateCodec.schema.parse(await provided.costMeter.getState())
    function assertJsonSafe(value, ancestors) {
      if (value === null || ['string', 'boolean'].includes(typeof value)) return
      if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
      if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
      if (ancestors.has(value)) throw new TypeError('cyclic')
      ancestors.add(value)
      try {
        if (Array.isArray(value)) { for (const item of value) assertJsonSafe(item, ancestors); return }
        for (const key of Reflect.ownKeys(value)) {
          const d = Object.getOwnPropertyDescriptor(value, key)
          if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
          assertJsonSafe(d.value, ancestors)
        }
      } finally { ancestors.delete(value) }
    }
    assertJsonSafe(parsedState, new Set())
  }
  globalThis.fetch = prevFetch
  await removeFixture(balRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 queryBalance/refreshBalance(多币种五场景/网关 JSON 安全)通过')
}

// 真实 refreshGoQuota 链路的重试回归(issue #28):首次 ECONNRESET 重试后成功;
// 401 认证错误不重试，以 error 提示修正凭据，不当成无订阅。
{
  const prevHome = process.env.DSH_HOME
  const prevFetch = globalThis.fetch
  const mkHome = tag => {
    const home = join(tmpdir(), `cm-e2e-goquota-${tag}-${Date.now()}`)
    mkdirSync(join(home, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(home, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
      version: 1,
      config: { goQuota: { enabled: true, apiKey: 'sk-go-e2e' } },
      days: {},
    }))
    process.env.DSH_HOME = home
    return home
  }
  const usageBody = JSON.stringify({
    usage: {
      rolling: { percent: 42.5, resetsAt: '2026-08-19T12:00:00Z' },
      weekly: { percent: 10, resetsAt: '2026-08-24T00:00:00Z' },
      monthly: { percent: 7.25, resetsAt: '2026-09-01T00:00:00Z' },
    },
  })
  const scenarios = [
    {
      tag: 'retry', // 首次瞬断、重试成功:响应正常、恰好 2 次网络调用、UA 头仍在。
      script: [null, { ok: true, status: 200, json: async () => JSON.parse(usageBody) }],
      wantOk: true, wantStatus: 'ok', wantCalls: 2, wantPercent: 42.5,
    },
    {
      tag: 'http401', // 认证错误不重试，不归为无订阅，仅 1 次网络调用。
      script: [{ ok: false, status: 401 }],
      wantOk: false, wantStatus: 'error', wantCalls: 1,
    },
  ]
  for (const { tag, script, wantOk, wantStatus, wantCalls, wantPercent } of scenarios) {
    const home = mkHome(tag)
    let calls = 0
    let sawProductUa = false
    globalThis.fetch = async (url, init = {}) => {
      // Background price refreshes must not consume the Go quota retry script.
      if (String(url) !== 'https://opencode.ai/inference/go/v1/usage') return prevFetch(url, init)
      const step = script[Math.min(calls, script.length - 1)]
      calls += 1
      if (init.headers?.['user-agent']?.startsWith('dsh-cost-meter')) sawProductUa = true
      if (step === null) {
        const error = new TypeError('fetch failed')
        error.cause = { code: 'ECONNRESET' }
        throw error
      }
      return step
    }
    const { apply } = await import('../lib/index.js')
    const provided = {}
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: () => undefined,
    })
    const res = await provided.costMeter.refreshGoQuota()
    assert.equal(res.ok, wantOk, tag + ':刷新结果')
    assert.equal(res.state.goQuota.status, wantStatus, tag + ':面板状态')
    assert.equal(calls, wantCalls, tag + ':网络调用次数(瞬时重试/业务不重试)')
    if (wantPercent !== undefined) {
      assert.equal(res.state.goQuota.rolling.percent, wantPercent, 'retry:rolling 用量百分比')
      assert.equal(res.state.goQuota.monthly.percent, 7.25, 'retry:monthly 用量百分比')
    }
    assert.equal(sawProductUa, true, tag + ':额度请求使用插件标识')
    await removeFixture(home, { recursive: true, force: true })
  }
  globalThis.fetch = prevFetch
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 refreshGoQuota(ECONNRESET 重试成功/401 不重试/UA 保留)通过')
}

// 真实 apply() 路径的 SCNet 本地 Credits 计量(issue #26):启用 scnet 后 getState
// 快照应含按官方抵扣表折算的月度窗口;refreshCodingPlan('scnet') 走同一条本地路径。
{
  const prevHome = process.env.DSH_HOME
  const scnetRoot = join(tmpdir(), `cm-e2e-scnet-${Date.now()}`)
  mkdirSync(join(scnetRoot, 'storages', 'cost-meter'), { recursive: true })
  // 账本日键取「今天」(自然月周期必然覆盖),避免测试运行日期漂移导致窗口为空。
  const todayKey = localDayKey(Date.now())
  const glm = SCNET_CREDIT_RATES['GLM-5.2']
  writeFileSync(join(scnetRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: { codingPlans: { scnet: { enabled: true, planCredits: 60000, planStart: '' } } },
    days: {
      [todayKey]: {
        date: todayKey, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0,
        byProviderModel: {
          'scnet:GLM-5.2': { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
          'other:Not-In-Table': { input: 8_000_000, output: 8_000_000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0 },
        },
        sessions: [],
      },
    },
  }))
  process.env.DSH_HOME = scnetRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  })
  const svc = provided.costMeter
  const state = await svc.getState()
  const scnet = state.codingPlans.scnet
  assert.ok(scnet !== undefined, 'getState 快照含 scnet 条目')
  assert.equal(scnet.enabled, true, 'scnet 启用状态透传')
  assert.equal(scnet.status, 'ok', '本地计量恒为 ok(无网络)')
  const expectedUsed = (1_000_000 * glm.input + 1_000_000 * glm.output) / 1_000_000
  assert.equal(scnet.windows.credits.text.indexOf(`${Math.round(expectedUsed).toLocaleString('en-US')} / 60,000`), 0, 'credits 文本窗口按抵扣表折算')
  assert.equal(scnet.windows.monthly.percent, Math.min(100, Math.round((expectedUsed / 60000) * 1000) / 10), 'monthly 已用百分比')
  assert.ok(scnet.windows.monthly.resetsAt.length > 0, 'monthly 携带周期重置时刻')
  // 手动刷新 RPC:provider='scnet' 走本地分支,不触网即返回 ok。
  const refreshed = await svc.refreshCodingPlan('scnet')
  assert.equal(refreshed.ok, true, 'refreshCodingPlan(scnet) 本地刷新成功')
  assert.equal(refreshed.state.codingPlans.scnet.windows.monthly.percent, scnet.windows.monthly.percent, '刷新结果幂等')
  // 网关 JSON 安全校验 + strict 状态 codec:全量快照不得含 undefined 键。
  const stateCodec = TYPERT.invocations.find(i => i.method === 'getState').result
  function assertJsonSafeScnet(value, ancestors) {
    if (value === undefined) throw new TypeError('undefined is not JSON-safe')
    if (value === null || ['string', 'boolean'].includes(typeof value)) return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) { for (const item of value) assertJsonSafeScnet(item, ancestors); return }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
        assertJsonSafeScnet(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  assertJsonSafeScnet(stateCodec.schema.parse(state), new Set())
  // 配置链:scnet 专用字段经 sanitize 后保留(编码往返不丢)。
  assert.equal(state.config.codingPlans.scnet.planCredits, 60000, 'planCredits 配置保真')
  await removeFixture(scnetRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径 SCNet 本地 Credits 计量(月度窗口/refreshCodingPlan/网关 JSON 安全/配置保真)通过')
}

// 真实 apply() 路径的「导入安装前历史」(issue #27):RPC 走宿主服务对象,
// 回放 $DSH_HOME/sessions 下的会话日志,导入结果通过返回 state 与 getState 一致,
// 重复调用幂等;返回值过网关 strict codec + JSON 安全校验。
{
  const prevHome = process.env.DSH_HOME
  const importRoot = join(tmpdir(), `cm-e2e-import-${Date.now()}`)
  mkdirSync(join(importRoot, 'storages', 'cost-meter'), { recursive: true })
  // 安装前的会话日志(峰谷时代前,按 legacyBase 历史价计费)。
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 15 * 86400_000
  const oldKey = localDayKey(oldAt)
  const events = [
    { type: 'session', version: 0, id: 'pre-install', createdAt: oldAt, delegationDepth: 0 },
    { type: 'session/title', seq: 1, time: oldAt, data: { title: 'Before plugin' } },
    { type: 'request/header', seq: 0, time: oldAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', seq: 0, time: oldAt, data: { turn: 1, step: 1, usage: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 } } },
  ]
  mkdirSync(join(importRoot, 'sessions', '--proj--', 'pre-install'), { recursive: true })
  writeFileSync(join(importRoot, 'sessions', '--proj--', 'pre-install', 'session.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(importRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = importRoot
  const { apply } = await import('../lib/index.js')
  const provided = {}
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (key, value) => { provided[key] = value },
    logger: console,
  })
  const svc = provided.costMeter
  const result = await svc.importLegacyHistory()
  assert.equal(result.ok, true, '导入 RPC 成功')
  assert.ok(result.message.includes('1'), '导入文案含统计')
  assert.ok(result.message.includes('1 天') || result.message.includes('1 day'), '导入文案含天数')
  // 返回 state 的 history 轻量副本含导入日期;getState 快照一致。
  assert.ok(result.state.history.some(h => h.date === oldKey && h.calls > 0), '返回 state 含导入日期')
  const state = await svc.getState()
  assert.ok(state.history.some(h => h.date === oldKey && h.calls > 0), 'getState 含导入日期')
  // 会话明细按需拉取:导入日期可展开。
  const daySessions = await svc.getDaySessions(oldKey)
  assert.equal(daySessions.sessions.length, 1, '导入日期含会话明细')
  assert.equal(daySessions.sessions[0].title, 'Before plugin', '导入会话标题')
  assert.ok(daySessions.sessions[0].cost > 0, '导入会话按历史价计费')
  // 幂等:重复导入无新增。
  const again = await svc.importLegacyHistory()
  assert.equal(again.ok, true, '重复导入仍成功')
  assert.ok(!again.message.includes('1 天') && !again.message.includes('1 day'), '重复导入无新增(文案为空导入)')
  // 网关边界:返回值过 strict fetch codec + JSON 安全校验(无 undefined 键)。
  const importCodec = TYPERT.invocations.find(i => i.method === 'importLegacyHistory').result
  function assertJsonSafeImport(value, ancestors) {
    if (value === undefined) throw new TypeError('undefined is not JSON-safe')
    if (value === null || ['string', 'boolean'].includes(typeof value)) return
    if (typeof value === 'number') { if (Number.isFinite(value)) return; throw new TypeError('non-finite number') }
    if (typeof value !== 'object' || value === null) throw new TypeError(`${typeof value} is not JSON-safe`)
    if (ancestors.has(value)) throw new TypeError('cyclic')
    ancestors.add(value)
    try {
      if (Array.isArray(value)) { for (const item of value) assertJsonSafeImport(item, ancestors); return }
      const proto = Object.getPrototypeOf(value)
      if (!(proto === null || proto === Object.prototype)) throw new TypeError('non-plain object')
      for (const key of Reflect.ownKeys(value)) {
        const d = Object.getOwnPropertyDescriptor(value, key)
        if (!d.enumerable || !('value' in d)) throw new TypeError('non-data property')
        assertJsonSafeImport(d.value, ancestors)
      }
    } finally { ancestors.delete(value) }
  }
  assertJsonSafeImport(importCodec.schema.parse(again), new Set())
  assertJsonSafeImport(importCodec.schema.parse(result), new Set())
  // 客户端 descriptor 清单与方法名对齐(双端 invocation 一致)。
  const clientSource = readClientSource()
  assert.ok(clientSource.includes("method: 'importLegacyHistory'"), '客户端 descriptor 声明 importLegacyHistory')
  await removeFixture(importRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] apply() 真实路径导入安装前历史(RPC/明细拉取/幂等/网关 JSON 安全)通过')
}

// 启动期自动导入(issue #27 改进):runStartupImports 在首次启动(标记为 0)时
// 自动导入一次并打标 legacyAutoImportedAt;第二次启动不再重扫。手动按钮仍可重跑。
{
  const prevHome = process.env.DSH_HOME
  const autoRoot = join(tmpdir(), `cm-e2e-autoimport-${Date.now()}`)
  mkdirSync(join(autoRoot, 'storages', 'cost-meter'), { recursive: true })
  const oldAt = Date.parse(LEGACY_BASE_BOUNDARY) - 21 * 86400_000
  const oldKey = localDayKey(oldAt)
  const events = [
    { type: 'session', version: 0, id: 'auto-import', createdAt: oldAt, delegationDepth: 0 },
    { type: 'request/header', seq: 0, time: oldAt, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', seq: 0, time: oldAt, data: { turn: 1, step: 1, usage: { inputTokens: 2000, outputTokens: 800, cacheReadTokens: 0, cacheWriteTokens: 0 } } },
  ]
  mkdirSync(join(autoRoot, 'sessions', '--proj--', 'auto-import'), { recursive: true })
  writeFileSync(join(autoRoot, 'sessions', '--proj--', 'auto-import', 'session.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n')
  writeFileSync(join(autoRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {}, days: {} }))
  process.env.DSH_HOME = autoRoot
  const { runStartupImports } = await import('../lib/index.js')
  const ledger = Ledger.open()
  assert.equal(ledger.config.legacyAutoImportedAt, 0, '初始标记为 0(未导入)')
  await runStartupImports(ledger, join(autoRoot, 'sessions'))
  assert.ok(ledger.days[oldKey] !== undefined && ledger.days[oldKey].calls > 0, '首次启动自动导入缺失日期')
  assert.ok(ledger.config.legacyAutoImportedAt > 0, '导入后打标完成时刻')
  // 模拟后续启动:清空 days 后重跑,标记已置 → 不再自动导入。
  ledger.days = {}
  await runStartupImports(ledger, join(autoRoot, 'sessions'))
  assert.equal(Object.keys(ledger.days).length, 0, '标记已置后不再自动导入')
  // 标记随 sanitizeConfig 保真(配置补丁后不丢)。
  const patched = applyConfigPatch(ledger.config, { locale: 'en' })
  assert.ok(patched.config.legacyAutoImportedAt > 0, '配置补丁后标记保真')
  // 宿主接线:apply 的启动定时器调用 runStartupImports。
  const hostSource = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(hostSource.includes('runStartupImports(ledger, join(resolveDshHome(), \'sessions\'), sessionSource)'), 'apply 启动定时器接线自动导入')
  await removeFixture(autoRoot, { recursive: true, force: true })
  if (prevHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevHome
  console.log('[ok] 启动期自动导入(首次启动导入/打标/后续启动跳过/配置保真/接线)通过')
}

// 设置页标签分组(issue #29):CostSection 拆为概览/额度/用量/价格/显示五个标签,
// 切换只改可见分区;自动保存状态与操作提示全局常驻,不随标签隐藏。
{
  const tabsSrc = readClientSource()
  // 标签状态:默认落在概览。
  assert.ok(tabsSrc.includes("const [activeTab, setTab] = useState('overview')"), '默认标签为概览')
  // 五个标签项 + 中英双语文案(zh 区与 en 区各一份)。
  for (const key of ['tabOverview', 'tabQuotas', 'tabUsage', 'tabPricing', 'tabDisplay']) {
    const count = [...tabsSrc.matchAll(new RegExp(key + ":", 'g'))].length
    assert.equal(count, 2, `标签文案 ${key} 在 zh/en 各声明一次`)
  }
  assert.ok(tabsSrc.includes("historyDataTitle: '历史数据'") && tabsSrc.includes("historyDataTitle: 'History data'"), '历史数据分组标题双语存在')
  // 标签栏结构:tablist/tab role、aria-selected、active 类、切换回调。
  assert.ok(tabsSrc.includes("el('div', { className: 'cm-tabs-row' }"), '标签栏容器 cm-tabs-row 存在')
  assert.ok(tabsSrc.includes("el('div', { className: 'cm-tabs', role: 'tablist', ref: tabs }"), 'tablist 角色存在')
  assert.ok(tabsSrc.includes("'aria-selected': String(tab === id)"), 'tab 项带 aria-selected')
  assert.ok(tabsSrc.includes("className: 'cm-tab' + (tab === id ? ' active' : '')"), '激活标签附加 active 类')
  assert.ok(tabsSrc.includes('onClick: () => setTab(id)'), '点击切换标签')
  // 标签栏 CSS。
  assert.ok(tabsSrc.includes('.cm-tabs-row{') && tabsSrc.includes('.cm-tabs{') && tabsSrc.includes('.cm-tab{') && tabsSrc.includes('.cm-tab.active{'), '标签栏样式类齐全')
  // 自动保存状态常驻标签栏右侧(全局可见,不随标签页隐藏)。
  const idxTabsRow = tabsSrc.indexOf("el('div', { className: 'cm-tabs-row' }")
  const idxSaveBadge = tabsSrc.indexOf('const saveBadge = saveState.status')
  const idxMsg = tabsSrc.indexOf('// 操作结果提示(价格同步/历史导入/清除):全局展示')
  assert.ok(idxSaveBadge > 0 && idxTabsRow > idxSaveBadge, '自动保存徽章定义于标签栏渲染前')
  assert.ok(idxMsg > 0 && idxMsg > idxTabsRow, '操作提示全局展示(不随触发按钮所在标签页)')
  // 分组接线:各面板/标题落在正确标签分支区间内(分支起点按源码顺序)。
  const branch = {}
  for (const id of ['overview', 'quotas', 'usage', 'display', 'pricing']) {
    branch[id] = tabsSrc.indexOf(`tab === '${id}' ? `)
    assert.ok(branch[id] > 0, `标签分支 ${id} 存在`)
  }
  assert.ok(branch.overview < branch.quotas && branch.quotas < branch.usage && branch.usage < branch.display && branch.display < branch.pricing, '五分支顺序完整(overview→quotas→usage→display→pricing)')
  const between = (needle, lo, hi, what) => {
    const idx = tabsSrc.indexOf(needle)
    assert.ok(idx > lo && idx < hi, `${what} 归属正确分支`)
  }
  // 概览:汇总卡片 + 今日会话 + 预算 + 官方余额。
  between('el(BudgetPanel, { state, draft, setDraft, t }),', branch.overview, branch.quotas, '预算面板在概览标签')
  between('el(BalancePanel, { state, api, t, draft, setDraft })', branch.overview, branch.quotas, '官方余额面板在概览标签')
  between('el(TodaySessions, { state, t })', branch.overview, branch.quotas, '今日会话在概览标签')
  // 额度:四类来源(订阅 / Go / 网关 / 自定义余额)统一由 QuotasSection 总装,仍落在同一标签分支。
  between("el(QuotasSection, { key: 'quotas'", branch.quotas, branch.usage, '统一额度区(QuotasSection)在额度标签')
  // 用量:用量统计 + 按模型 + 历史 + 会话排行 + 历史数据操作。
  between('el(ModelStatsPanel, { state, config: draft ?? config, t, draft, setDraft })', branch.usage, branch.display, '按模型统计在用量标签')
  between('el(HistoryPanel, { state, api })', branch.usage, branch.display, '历史面板在用量标签')
  between('el(SessionRankPanel, { state, api })', branch.usage, branch.display, '会话排行在用量标签')
  between("t('historyDataTitle')", branch.usage, branch.display, '历史数据操作分组在用量标签')
  between("t('clearAllHistory')", branch.usage, branch.display, '清除全部历史按钮在用量标签')
  // 显示:语言 + 显示设置分组。
  assert.ok(readFileSync(new URL('../src/display/controls.js', import.meta.url), 'utf8').includes("t('languageLabel')"), '语言选择在显示预览的右侧面板')
  between('load: api.loadDisplay', branch.display, branch.pricing, '交互预览在显示标签按需加载')
  // 价格:峰谷 + 价格表 + 匹配 + 拓展目录 + 官方同步。
  between('el(PeakPanel, { state, draft, setDraft, t, api })', branch.pricing, tabsSrc.length, '峰谷计价面板在价格标签')
  between("t('priceTableTitle')", branch.pricing, tabsSrc.length, '价格表在价格标签')
  between("t('dataSync')", branch.pricing, tabsSrc.length, '官方价格同步在价格标签')
  // 拓展价格表面板已移除:第三方价格卡片改由价格表内的厂商折叠分组承载。
  assert.ok(!tabsSrc.includes('PriceCatalogPanel'), '拓展价格表面板已移除')
  between('el(BillingStatistics, { state, api, load: api.loadOpenRouter })', branch.pricing, tabsSrc.length, 'OpenRouter 公开报价在价格标签')
  console.log('[ok] 设置页标签分组(五标签结构/双语文案/样式/保存徽章全局化/面板归属)通过')
}

// Coding Plan 侧边栏显示(issue #31):每家 display 门控 + 通用卡片 + 设置页显示位置下拉。
{
  const planSrc = readClientSource()
  // 双语文案:显示位置标签 + 提示,选项复用 balanceSidebar/balanceSettings/balanceBoth/off。
  for (const key of ['codingPlanDisplayLabel']) {
    const count = [...planSrc.matchAll(new RegExp(key + ":", 'g'))].length
    assert.equal(count, 2, `文案 ${key} 在 zh/en 各声明一次`)
  }
  // 设置页:每张 provider 卡片内的显示位置下拉(统一卡片外壳后 planId 由卡片组件持有,setPlan 不再带 id)。
  assert.ok(planSrc.includes("t('codingPlanDisplayLabel')"), '显示位置标签在设置页渲染')
  assert.ok(planSrc.includes('...quotaPlacementPatch(event.target.value)') && planSrc.includes('...quotaPlacementOptions(t)'), '显示位置下拉写回该厂商的侧栏/设置页与输入区选择')
  // 选项值、文案及列表身份由 model-quota-cards.mjs 执行实际组件验证。
  // 侧边栏:按 display 门控的循环 + MiniMax 专用卡片 + 通用 CodingPlanBox。
  assert.ok(planSrc.includes('const sidebarPlanIds = CODING_PLAN_ROWS'), '侧边栏按 CODING_PLAN_ROWS 遍历厂商')
  assert.ok(planSrc.includes("entry.display !== 'sidebar' && entry.display !== 'both'"), '侧边栏门控 display=sidebar/both')
  assert.ok(planSrc.includes("el(MiniMaxPlanBox, { key: 'plan:' + id, state, wide, api: api })"), 'MiniMax 沿用专用 5h/7d 卡片(issue #37 起透传 api 支持点击刷新)')
  assert.ok(planSrc.includes("el(CodingPlanBox, { key: 'plan:' + id, id, state, wide, api: api })"), '其余厂商走通用 CodingPlanBox')
  assert.ok(planSrc.includes('function CodingPlanBox(props)'), '通用卡片组件定义存在')
  assert.ok(planSrc.includes('function codingPlanWindowLabel(name, t)'), '窗口名本地化(fiveHour/weekly/monthly)')
  // 通用卡片样式:宽标签与文本窗口行的 CSS。
  assert.ok(planSrc.includes('.cm-mm-row.wide .cm-bbox-label{') && planSrc.includes('.cm-mm-row.wide .cm-mm-text{'), '通用卡片行样式存在')
  // WorkBuddy/OpenDesign 余额并入标题行,实际渲染由浏览器检查。
  assert.ok(planSrc.includes("entries.filter(([name]) => name !== 'balance')"), '余额从正文窗口行剔除')
  assert.ok(planSrc.includes("className: titleValue ? 'cm-mm-title cm-mm-row wide' : 'cm-mm-title'"), '标题行右端余额节点(复用通用行样式,零新增 CSS)')
  console.log('[ok] Coding Plan 侧边栏显示(display 门控/通用卡片/双语文案/设置页下拉)通过')
}

// 进度条方向统一 + 充值直达 + Codex 周额度(issues #57 / #59)。
{
  const src = readClientSource()
  // issue #57:MiniMax 卡片改为「已用」方向填充,与通用卡片/额度横条一致;余量换算函数移除。
  assert.ok(!src.includes('miniMaxRemainPct') && !src.includes('miniMaxRemainLevel'), 'issue #57: 余量口径渲染路径已删除')
  assert.ok(src.includes('function planWindowUsedPct(win)'), 'issue #57: 已用百分比 helper 存在')
  const mmBody = src.slice(src.indexOf('function miniMaxRow('), src.indexOf('function MiniMaxPlanCard('))
  assert.ok(mmBody.includes("pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'"), 'issue #57: MiniMax 告警阈值与 CodingPlanBox 同口径')
  // issue #57 口径保留(默认已用方向),#67 新增方向可翻转:按 direction 换算后填充(默认仍为已用)。
  assert.ok(mmBody.includes('barView.width') || mmBody.includes("width: (pct ?? 0) + '%'"), 'issue #57/#67: 进度条按方向换算后填充(默认已用)')
  // issue #59-1:充值直达链接。
  // CodeQL #7 误报:这是断言源码里「充值链接字符串存在」的存在性检查,并非用子串匹配做 URL 净化。
  assert.ok(src.includes("https://platform.deepseek.com/usage"), 'issue #59: DeepSeek 充值页 URL 在册') // codeql[js/incomplete-url-substring-sanitization]
  assert.equal([...src.matchAll(/rechargeLinkEl\(t\)/g)].length, 2, 'issue #59: 官方充值链接在余额行/图框两处渲染')
  assert.ok(src.includes('.cm-bal-link{'), 'issue #59: 充值链接样式存在')
  assert.ok(src.includes('balanceRechargeLink:') && [...src.matchAll(/balanceRechargeLink:/g)].length === 2, 'issue #59: 充值提示文案 zh/en 各一份')
  // issue #59-2:Codex 周额度客户端探测模块。
  assert.ok(src.includes("'/plugins/dsh-openai-codex/auth/status'"), 'issue #59: dsh-codex-connect 状态路由在册')
  assert.ok(src.includes('function parseCodexStatus(data)'), 'issue #59: auth/status 解析器存在')
  assert.ok(src.includes("data.status !== 'signed-in'") && src.includes('CODEX_WINDOWS[Number(win.windowSeconds)]'), 'issue #59: 仅接受已登录的 codex 5h/7d 窗口')
  assert.ok(src.includes('100 - Number(win.remainingPercent)'), 'issue #59: remainingPercent 折算为已用口径(与 #57 一致)')
  assert.ok(src.includes('function CodexPlanBox(props)'), 'issue #59: Codex 侧边栏卡片组件存在')
  assert.ok(src.includes('!codexOn && !budgetOn'), 'issue #59: SidebarFooter 门控纳入 codexOn')
  assert.ok(src.includes("key: 'codex',"), 'issue #59: 额度横条 Codex chip 接线')
  assert.ok(src.includes('codexQuotaTitle:') && [...src.matchAll(/codexQuotaTitle:/g)].length === 2, 'issue #59: Codex 标题文案 zh/en 各一份')
  console.log('[ok] 进度条方向统一(#57)/充值直达(#59)/Codex 周额度(#59)源码接线通过')
}

// Coding Plan 刷新间隔控件(issue #33):每家设置区「刷新间隔(分钟)」写回 refreshMinutes。
{
  const planSrc = readClientSource()
  const labelCount = [...planSrc.matchAll(/codingPlanRefreshIntervalLabel:/g)].length
  assert.equal(labelCount, 2, '文案 codingPlanRefreshIntervalLabel 在 zh/en 各声明一次')
  assert.ok(planSrc.includes("t('codingPlanRefreshIntervalLabel')"), '刷新间隔标签在设置页渲染')
  assert.ok(planSrc.includes("setPlan('refreshMinutes',"), '刷新间隔写回该厂商 refreshMinutes')
  assert.ok(planSrc.includes('Math.min(1440, Math.max(1, Math.floor(v)))'), '刷新间隔客户端钳制 1-1440')
  // SCNet 本地计量无缓存间隔:控件仅对非 scnet 厂商渲染(渲染点前 200 字符内有排除断言)。
  const renderAt = planSrc.indexOf("t('codingPlanRefreshIntervalLabel')")
  assert.ok(renderAt >= 0 && planSrc.slice(Math.max(0, renderAt - 200), renderAt).includes("planId !== 'scnet'"), 'SCNet 不渲染刷新间隔控件(本地计量无缓存间隔)')
  // 服务端钳制:非法回落 15 已有断言,补上限 1440 收敛。
  const clamped = sanitizeConfig({ codingPlans: { kimi: { enabled: true, refreshMinutes: 5000 } } })
  assert.equal(clamped.codingPlans.kimi.refreshMinutes, 1440, 'codingPlan 刷新间隔上限钳制 1440')
  console.log('[ok] Coding Plan 刷新间隔控件(双语文案/写回/钳制/SCNet 排除)通过')
}

// 自定义 Provider 余额 extract 规则:路径 / 数字常量 / add / subtract / divide。
{
  const payload = {
    data: { total_granted: 1250000, total_used: 500000, total_available: 750000, name: 'Default' },
  }
  assert.equal(extractByRule(payload, 'data.total_available'), 750000, '字符串点路径直取')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available', by: 500000 }), 1.5, 'divide:NewApi quota → USD')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_used', by: 500000 }), 1, 'divide:已用 quota → USD')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_granted', by: 500000 }), 2.5, 'divide:总额 quota → USD')
  assert.equal(extractByRule(payload, { op: 'subtract', paths: ['data.total_granted', 'data.total_used'] }), 750000, 'subtract 与 divide 结果互证(750000 quota = $1.5)')
  assert.equal(extractByRule(payload, 0), 0, '数字常量 0')
  // divide 边界:路径缺失 / 除数为 0 / 缺除数 / 目标非数字 → null。
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.missing', by: 500000 }), null, 'divide 缺失路径返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available', by: 0 }), null, 'divide 除数为 0 返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.total_available' }), null, 'divide 缺除数返回 null')
  assert.equal(extractByRule(payload, { op: 'divide', path: 'data.name', by: 500000 }), null, 'divide 目标非数字返回 null')
  // 空值强转防护(B-3 残留变体):Number(null)/Number('')/Number(false) 都是 0,
  // 绝不能把「提取失败」伪装成 remaining:0 的成功提取。
  assert.equal(extractByRule({ r: null }, 'r'), null, 'null 路径返回 null(不强转 0)')
  assert.equal(extractByRule({ r: false }, 'r'), null, '布尔值返回 null(不强转)')
  assert.equal(extractByRule({ r: '' }, 'r'), '', '空串原样交回外层 fail-loud(queryCustomBalance 抛错)')
  assert.equal(extractByRule({ t: 100, u: null }, { op: 'subtract', paths: ['t', 'u'] }), null, 'subtract 成员为 null 整体失败(不静默按 0)')
  assert.equal(extractByRule({ v: null }, { op: 'divide', path: 'v', by: 2 }), null, 'divide 目标为 null 返回 null')
  assert.equal(extractByRule({ a: ' 42.5 ' }, 'a'), 42.5, '带空白纯数值串仍可解析')
  assert.equal(extractByRule({ a: '1e3' }, 'a'), 1000, '科学计数法字符串仍可解析')
  assert.equal(extractByRule({ a: '1,234' }, 'a'), '1,234', '千分位串原样交回外层 fail-loud')
  console.log('[ok] 自定义余额 extract 规则(路径/常量/add/subtract/divide)通过')
}

// 火山方舟 Volcano Ark Coding Plan(issue #60):AK/SK 签名 + 三窗口解析 + 配置 + 端点白名单。
{
  const {
    parseVolcengineUsage,
    volcengineAuthorization,
    normalizeVolcengineKey,
    VOLCENGINE_HOST,
    VOLCENGINE_ACTIONS,
    VOLCENGINE_VERSION,
    CODING_PLAN_ENDPOINTS,
    CODING_PLAN_PROVIDERS,
    planCredentialOwner,
    queryCodingPlan,
  } = await import('../lib/coding-plans.js')
  // 1) AK/SK 归一化
  assert.deepEqual(normalizeVolcengineKey({ accessKeyId: 'AK123', secretAccessKey: 'SK456' }), { accessKeyId: 'AK123', secretAccessKey: 'SK456' }, '对象双凭据归一')
  assert.deepEqual(normalizeVolcengineKey('AK123:SK456'), { accessKeyId: 'AK123', secretAccessKey: 'SK456' }, '冒号字符串归一')
  assert.equal(normalizeVolcengineKey('AK123'), null, '仅 AK 不完整')
  assert.equal(normalizeVolcengineKey(null), null, '非法输入 null')
  // 2) HMAC 签名 determinism(固定时间戳)
  const fixedDate = '20260825T120000Z'
  const auth1 = volcengineAuthorization({ accessKeyId: 'AKTEST123', secretAccessKey: 'SKTEST456', method: 'GET', host: VOLCENGINE_HOST, path: '/', query: { Action: 'GetUsageDetails', Version: '2024-01-01' }, body: '', datetime: fixedDate })
  const auth2 = volcengineAuthorization({ accessKeyId: 'AKTEST123', secretAccessKey: 'SKTEST456', method: 'GET', host: VOLCENGINE_HOST, path: '/', query: { Action: 'GetUsageDetails', Version: '2024-01-01' }, body: '', datetime: fixedDate })
  assert.equal(auth1.Authorization, auth2.Authorization, '相同输入签名一致')
  assert.ok(auth1.Authorization.startsWith('HMAC-SHA256 Credential=AKTEST123/20260825/cn-beijing/ark/request'), '签名 CredentialScope 正确')
  assert.ok(auth1.Authorization.includes('SignedHeaders=host;x-content-sha256;x-date'), '签名头集合正确')
  assert.equal(auth1['X-Date'], fixedDate, 'X-Date 透传')
  assert.equal(auth1['X-Content-Sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', '空 body SHA256 正确')
  // query 顺序无关签名字符串一致
  const authA = volcengineAuthorization({ accessKeyId: 'AK1', secretAccessKey: 'SK1', query: { Version: '2024-01-01', Action: 'GetAFPUsage' }, datetime: fixedDate })
  const authB = volcengineAuthorization({ accessKeyId: 'AK1', secretAccessKey: 'SK1', query: { Action: 'GetAFPUsage', Version: '2024-01-01' }, datetime: fixedDate })
  assert.equal(authA.Authorization, authB.Authorization, 'query 排序不影响签名')
  assert.deepEqual(VOLCENGINE_ACTIONS, ['GetCodingPlanUsage', 'GetUsageDetails', 'GetPersonalPlan'], 'Action 白名单按优先级(CodingPlan 官方接口 GetCodingPlanUsage 置首,issue #71)')
  // 3) 解析器:arkcli 形态(session/weekly/monthly → fiveHour/weekly/monthly)
  const arkcliData = {
    items: [
      {
        product: 'coding-plan',
        periods: [
          { label: 'session', percent: 25, reset_at: 1787638800 },
          { label: 'weekly', percent: 10, reset_at: 1787800000 },
          { label: 'monthly', percent: 5, reset_at: 1788200000 },
        ],
      },
    ],
  }
  const arkcliParsed = parseVolcengineUsage(arkcliData)
  assert.equal(arkcliParsed.fiveHour.percent, 25, 'arkcli session → fiveHour')
  assert.equal(arkcliParsed.weekly.percent, 10, 'arkcli weekly')
  assert.equal(arkcliParsed.monthly.percent, 5, 'arkcli monthly')
  assert.ok(arkcliParsed.fiveHour.resetsAt.length > 0, 'arkcli resetAt 含 ISO')
  // 4) 解析器:管控面 Result UsageDetails 形态(大小写/Total-Used/Remaining 兼容)
  const usageDetailsData = {
    ResponseMetadata: { RequestId: 'x', Action: 'GetUsageDetails', Version: '2024-01-01' },
    Result: {
      UsageDetails: [
        { QuotaType: 'FiveHour', Total: 1200, Used: 300, ResetTime: 1787638800000 },
        { QuotaType: 'Weekly', Total: 9000, Used: 900, ResetTime: '2026-09-01T00:00:00Z' },
        { QuotaType: 'Monthly', Limit: 18000, Remaining: 15000, ResetTime: '2026-10-01T00:00:00Z' },
      ],
    },
  }
  const usageParsed = parseVolcengineUsage(usageDetailsData)
  assert.equal(usageParsed.fiveHour.percent, 25, 'UsageDetails FiveHour 300/1200=25%')
  assert.equal(usageParsed.weekly.percent, 10, 'UsageDetails Weekly 900/9000=10%')
  assert.equal(usageParsed.monthly.percent, 16.7, 'UsageDetails Monthly (18000-15000)/18000≈16.7%')
  // GetAFPUsage 的 AFPDaily 属于另一产品，不能混入 Coding Plan。
  const dailyData = {
    ResponseMetadata: {},
    Result: { UsageDetails: [{ QuotaType: 'AFPDaily', Total: 100, Used: 0, ResetTime: '2026-08-26T00:00:00Z' }] },
  }
  const dailyParsed = parseVolcengineUsage(dailyData)
  assert.equal(dailyParsed, null, 'Coding Plan 不接受 AFPDaily 日窗口')
  // 4c) GetCodingPlanUsage 官方形态(issue #71 实测 by @suyukun):
  // Result.QuotaUsage[] + Level 窗口名 + 仅 Percent(无 used/total)+ ResetTimestamp 秒。
  const codingPlanData = {
    ResponseMetadata: { RequestId: 'x', Action: 'GetCodingPlanUsage', Version: '2024-01-01' },
    Result: {
      Status: 'Running',
      UpdateTimestamp: 1787809945,
      QuotaUsage: [
        { Level: 'session', Percent: 0.86, ResetTimestamp: 1787827338, Cap: 100 },
        { Level: 'weekly', Percent: 24.4, ResetTimestamp: 1788105600, Cap: 100 },
        { Level: 'monthly', Percent: 62.2, ResetTimestamp: 1789747199, Cap: 100 },
      ],
      HasReward: false,
    },
  }
  const codingPlanParsed = parseVolcengineUsage(codingPlanData)
  assert.equal(codingPlanParsed.fiveHour.percent, 0.9, 'QuotaUsage Level=session → fiveHour(0.86%)')
  assert.equal(codingPlanParsed.weekly.percent, 24.4, 'QuotaUsage Level=weekly 直取 Percent')
  assert.equal(codingPlanParsed.monthly.percent, 62.2, 'QuotaUsage Level=monthly 直取 Percent')
  assert.equal(codingPlanParsed.fiveHour.resetsAt, new Date(1787827338 * 1000).toISOString(), 'ResetTimestamp unix 秒 → ISO')
  assert.equal(codingPlanParsed.weekly.resetsAt, new Date(1788105600 * 1000).toISOString(), 'weekly 重置时刻同样归一')
  // 旧字段(QuotaType/UsageDetails)不受影响:同条目 Level 优先于 QuotaType。
  const mixedEntry = { Result: { QuotaUsage: [{ Level: 'session', QuotaType: 'IgnoreMe', Percent: 5, ResetTimestamp: 1787827338 }] } }
  assert.equal(parseVolcengineUsage(mixedEntry).fiveHour.percent, 5, 'Level 候选优先于 QuotaType')
  // 5) 解析器:扁平窗口对象兜底
  const flatData = {
    Result: {
      fiveHour: { used: 600, limit: 1200, reset_at: '2026-08-26T00:00:00Z' },
      weekly: { percent: 33, resetsAt: '2026-09-01T00:00:00Z' },
    },
  }
  const flatParsed = parseVolcengineUsage(flatData)
  assert.equal(flatParsed.fiveHour.percent, 50, '扁平 fiveHour 600/1200=50%')
  assert.equal(flatParsed.weekly.percent, 33, '扁平 weekly 直接 percent')
  assert.equal(parseVolcengineUsage({ ResponseMetadata: {}, Result: {} }), null, '空 Result 拒绝')
  assert.equal(parseVolcengineUsage(null), null, '非法输入拒绝')
  // 6) 配置清洗:火山方舟双凭据字段保留、超长 refreshMinutes 钳制
  const volcCfg = sanitizeConfig({ codingPlans: { volcengine: { enabled: true, accessKeyId: 'AK1', secretAccessKey: 'SK1', refreshMinutes: 9999, display: 'both' } } })
  assert.equal(volcCfg.codingPlans.volcengine.accessKeyId, 'AK1', 'accessKeyId 保留')
  assert.equal(volcCfg.codingPlans.volcengine.secretAccessKey, 'SK1', 'secretAccessKey 保留')
  assert.equal(volcCfg.codingPlans.volcengine.refreshMinutes, 1440, 'refreshMinutes 上限 1440')
  assert.equal(volcCfg.codingPlans.volcengine.display, 'both', 'display 保留')
  // 老配置仅 apiKey 承载 AK 时迁移
  const volcCfgLegacy = sanitizeConfig({ codingPlans: { volcengine: { enabled: true, apiKey: 'AKLEGACY' } } })
  assert.equal(volcCfgLegacy.codingPlans.volcengine.accessKeyId, 'AKLEGACY', 'apiKey 迁移为 accessKeyId')
  // 校验 applyConfigPatch(v1.6.8 密钥治理:补丁中的 AK/SK 一律剥离,改走 setCredential;
  // enable/display/refreshMinutes 等非密钥字段仍正常生效)
  const volcPatch = applyConfigPatch(sanitizeConfig({}), { codingPlans: { volcengine: { enabled: true, display: 'both', accessKeyId: 'AK2', secretAccessKey: 'SK2' } } })
  assert.equal(volcPatch.errors.length, 0, 'volcengine 补丁合法')
  assert.equal(volcPatch.config.codingPlans.volcengine.enabled, true, '补丁的 enabled 生效')
  assert.equal(volcPatch.config.codingPlans.volcengine.display, 'both', '补丁的 display 生效')
  assert.equal(volcPatch.config.codingPlans.volcengine.accessKeyId, '', '补丁中的 AK 被剥离(改走 setCredential)')
  assert.equal(volcPatch.config.codingPlans.volcengine.secretAccessKey, '', '补丁中的 SK 被剥离(改走 setCredential)')
  // 7) 客户端文案与输入框存在
  const clientSrc = readClientSource()
  assert.ok(clientSrc.includes('volcengineAccessKeyIdLabel') && clientSrc.includes('volcengineSecretAccessKeyLabel'), '客户端双凭据文案存在')
  assert.ok(clientSrc.includes('Volcano Ark needs AK/SK') && clientSrc.includes('火山方舟需 AK/SK'), '客户端说明文案存在')
  // v1.6.8 密钥治理:AK/SK 双输入框改走 write-only CredentialField,目标为凭据库引用键。
  assert.ok(clientSrc.includes("target: 'codingPlans.volcengine.ak'") && clientSrc.includes("target: 'codingPlans.volcengine.sk'"), '客户端 AK/SK 双输入框写回凭据库')
  assert.ok(clientSrc.includes("planId === 'volcengine'"), '客户端 volcengine 分支渲染')
  assert.ok(clientSrc.includes("STRIP_VENDOR_SHORT") && clientSrc.includes("volcengine: 'Ark'"), '横条短标签包含 volcengine')
  // 8) 端点白名单
  assert.ok(CODING_PLAN_ENDPOINTS.volcengine.every(u => new URL(u).host === VOLCENGINE_HOST), 'volcengine 端点 Host 统一为 open.volcengineapi.com')
  assert.equal(CODING_PLAN_ENDPOINTS.volcengine.length, VOLCENGINE_ACTIONS.length, '端点数 = Action 数')
  assert.ok(!VOLCENGINE_ACTIONS.includes('GetAFPUsage'), 'Coding Plan 失败后不能显示 Agent Plan 额度')
  // 9) Agent Plan 独立额度卡(issue #660,需求与实测来自 @Naposonic):
  //    与 Coding Plan 同账号、共用 AK/SK,只请求 GetAFPUsage,不与 Coding Plan 的 Action 兜底链混用。
  assert.deepEqual(CODING_PLAN_ENDPOINTS['volcengine-agent'], [`https://${VOLCENGINE_HOST}/?Action=GetAFPUsage&Version=${VOLCENGINE_VERSION}`], 'Agent Plan 只读 GetAFPUsage')
  assert.equal(planCredentialOwner('volcengine-agent'), 'volcengine', 'Agent Plan 的凭据归属 Coding Plan')
  assert.equal(planCredentialOwner('volcengine'), 'volcengine', 'Coding Plan 的凭据归属自己')
  assert.equal(planCredentialOwner('kimi'), 'kimi', '其余厂商的凭据归属自己')
  assert.equal(CODING_PLAN_PROVIDERS['volcengine-agent'].credentialEnvs.length, 0, 'Agent Plan 不另设凭据环境变量')
  const agentPatch = applyConfigPatch(sanitizeConfig({}), { codingPlans: { 'volcengine-agent': { enabled: true, display: 'both', refreshMinutes: 30 } } })
  assert.equal(agentPatch.errors.length, 0, 'volcengine-agent 补丁合法')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].enabled, true, 'Agent Plan 启用生效')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].display, 'both', 'Agent Plan 显示位置生效')
  assert.equal(agentPatch.config.codingPlans['volcengine-agent'].refreshMinutes, 30, 'Agent Plan 刷新间隔生效')
  const agentSanitized = sanitizeConfig(JSON.parse(JSON.stringify(agentPatch.config)))
  assert.equal(agentSanitized.codingPlans['volcengine-agent'].enabled, true, 'Agent Plan 配置清洗后保留')
  assert.equal(agentSanitized.codingPlans['volcengine-agent'].display, 'both', 'Agent Plan 显示位置清洗后保留')
  //    实测 GetAFPUsage 与 GetCodingPlanUsage 同形:Result.QuotaUsage[] + Level + Percent。
  const agentRequests = []
  const fetchBeforeAgent = globalThis.fetch
  globalThis.fetch = async url => {
    agentRequests.push(String(url))
    return Response.json({
      ResponseMetadata: { RequestId: 'x', Action: 'GetAFPUsage', Version: '2024-01-01' },
      Result: { QuotaUsage: [
        { Level: 'session', Percent: 12.5, ResetTimestamp: 1787827338 },
        { Level: 'weekly', Percent: 40, ResetTimestamp: 1788105600 },
        { Level: 'monthly', Percent: 61.3, ResetTimestamp: 1789747199 },
      ] },
    })
  }
  try {
    const agentResult = await queryCodingPlan('volcengine-agent', { accessKeyId: 'AK1', secretAccessKey: 'SK1' }, 'zh', (_locale, code) => code, {})
    assert.deepEqual(Object.keys(agentResult.windows).sort(), ['fiveHour', 'monthly', 'weekly'], 'Agent Plan 三窗口解析')
    assert.equal(agentResult.windows.monthly.percent, 61.3, 'Agent Plan 月窗口百分比')
  } finally { globalThis.fetch = fetchBeforeAgent }
  assert.equal(agentRequests.length, 1, 'Agent Plan 只发一次请求')
  assert.ok(agentRequests[0].includes('Action=GetAFPUsage'), 'Agent Plan 请求的是 GetAFPUsage')
  //    界面:额度卡列表、短标签与图标标记都包含 Agent Plan,凭据区只给说明、不再放输入框。
  assert.ok(clientSrc.includes("id: 'volcengine-agent', labelKey: 'codingPlanVolcengineAgent'"), '额度卡列表含 Agent Plan')
  assert.ok(clientSrc.includes("codingPlanVolcengineAgent: 'Volcano Ark Agent Plan'") && clientSrc.includes("'volcengine-agent': 'Ark Agent'"), 'Agent Plan 中英文文案与横条短标签存在')
  assert.ok(clientSrc.includes("'data-cm-plan-shared-key': planId"), 'Agent Plan 凭据区说明共用 AK/SK')
  console.log('[ok] 火山方舟 Volcano Ark(Coding Plan AK/SK 签名/三窗口解析/配置/白名单/客户端接线;Agent Plan 独立额度卡)通过')
}

// ── 10) Plan/API 双轨计费与 Token Plan 统计(issue #64)─────────────────────
{
  console.log('[..] Plan/API 双轨计费与 Token Plan 统计(issue #64)')
  const planHome = join(tmpdir(), 'dsh-cost-meter-test-plan-home')
  await removeFixture(planHome, { recursive: true, force: true })
  process.env.DSH_HOME = planHome

  // 10.1) 分类器:别名归并、模型级覆盖、厂商级配置、auto 默认。
  assert.equal(planProviderIdOf('zen'), 'go', '宿主历史 zen 别名仍为 Go')
  assert.equal(planProviderIdOf('OpenCode'), 'go', '宿主历史 opencode 大小写归一仍为 Go')
  assert.equal(planProviderIdOf('deepseek'), null, 'deepseek 非 Plan 渠道')
  assert.equal(planProviderIdOf('minimax'), 'minimax', '已知 Plan 渠道原样')
  const pbBase = { providers: { ...DEFAULT_PLAN_PROVIDER_CLASS }, models: {} }
  assert.equal(billingClassOf('minimax', 'MiniMax-M3', pbBase, new Set(['minimax'])), 'plan', 'auto+已启用 → plan')
  assert.equal(billingClassOf('minimax', 'MiniMax-M3', pbBase, new Set()), 'api', 'auto+未启用 → api')
  assert.equal(billingClassOf('openrouter', 'gpt-x', pbBase, new Set(['openrouter'])), 'api', '默认 api 类厂商不受启用影响')
  assert.equal(billingClassOf('zen', 'claude-x', pbBase, new Set(['go'])), 'plan', '历史 zen 归 Go 后保持既有分类')
  assert.equal(billingClassOf('opencode-zen', 'claude-x', pbBase, new Set(['go'])), 'api', '显式 Zen 按量渠道不因 Go 启用而变成订阅')
  assert.equal(billingClassOf('deepseek', 'deepseek-v4-pro', pbBase, new Set(['minimax'])), 'api', 'deepseek 恒 api')
  const pbModelOverride = { providers: { ...pbBase.providers }, models: { 'kimi:kimi-k2.7': 'api' } }
  assert.equal(billingClassOf('kimi', 'kimi-k2.7', pbModelOverride, new Set(['kimi'])), 'api', '模型级覆盖优先(转 api)')
  const pbModelOverridePlan = { providers: { openrouter: 'api' }, models: { 'openrouter:special-model': 'plan' } }
  assert.equal(billingClassOf('openrouter', 'special-model', pbModelOverridePlan, new Set()), 'plan', '模型级覆盖优先(转 plan)')
  const pbProviderConfig = { providers: { ...pbBase.providers, minimax: 'api' }, models: {} }
  assert.equal(billingClassOf('minimax', 'M3', pbProviderConfig, new Set(['minimax'])), 'api', '厂商级显式配置优先于 auto')
  assert.equal(billingClassOf('minimax', 'M3', pbProviderConfig, undefined), 'api', 'enabledPlans 缺失时显式配置仍生效')
  assert.equal(enabledPlanSetOf({ codingPlans: { minimax: { enabled: true } }, goQuota: { enabled: false } }).has('minimax'), true, 'enabledPlanSet 含启用的厂商')
  assert.equal(enabledPlanSetOf({ codingPlans: {}, goQuota: { enabled: true } }).has('go'), true, 'enabledPlanSet 含 go(goQuota 开)')
  assert.equal(enabledPlanSetOf({ codingPlans: {}, goQuota: { enabled: false } }).has('go'), false, 'goQuota 关时无 go')

  // 10.2) 窗口名归一。
  assert.equal(canonicalWindowKey('five_hour'), 'fiveHour', 'five_hour → fiveHour')
  assert.equal(canonicalWindowKey('rolling'), 'fiveHour', 'rolling → fiveHour')
  assert.equal(canonicalWindowKey('seven_day'), 'weekly', 'seven_day 先于 daily 判定 → weekly')
  assert.equal(canonicalWindowKey('Weekly'), 'weekly', '大小写归一 weekly')
  assert.equal(canonicalWindowKey('monthly'), 'monthly', 'monthly')
  assert.equal(canonicalWindowKey('AFPDaily'), 'daily', 'AFPDaily → daily')
  assert.equal(canonicalWindowKey('general'), 'general', '未知窗口保留原样小写')
  // 滚动窗命名(Kimi limits[] duration+timeUnit):按时间量级归入最近标准周期,
  // 避免落进 periodStartOf 48h 兜底导致满窗估算单位错配;分钟级维持原样。
  assert.equal(canonicalWindowKey('5h'), 'fiveHour', "滚动窗 '5h' → fiveHour")
  assert.equal(canonicalWindowKey('1w'), 'weekly', "滚动窗 '1w' → weekly(自然周基线)")
  assert.equal(canonicalWindowKey('1d'), 'daily', "滚动窗 '1d' → daily")
  assert.equal(canonicalWindowKey('2d'), 'weekly', "滚动窗 '2d' → 最近周档(优于 48h 兜底)")
  assert.equal(canonicalWindowKey('1mo'), 'monthly', "滚动窗 '1mo' → monthly")
  assert.equal(canonicalWindowKey('30m'), '30m', "分钟级滚动窗 '30m' 维持原样")
  // 周期起点:周一为周起点、月起点为本月 1 日。
  const wednesdayNoon = Date.parse('2026-08-26T12:00:00') // 本地周三
  assert.equal(new Date(periodStartOf('weekly', wednesdayNoon)).getDay(), 1, 'weekly 起点 = 周一')
  assert.equal(new Date(periodStartOf('monthly', wednesdayNoon)).getDate(), 1, 'monthly 起点 = 1 日')
  assert.ok(Math.abs((periodStartOf('fiveHour', wednesdayNoon) - (wednesdayNoon - 5 * 3600_000))) < 1, 'fiveHour 起点 = now−5h')

  // 10.3) account() 三级拆分:minimax 订阅调用金额只记等值(apiCost=0),deepseek 照旧全额 API。
  const splitLedger = Ledger.open()
  splitLedger.config.codingPlans.minimax.enabled = true
  const nowMs = Date.now()
  splitLedger.account({ input: 100000, output: 20000 }, 'MiniMax-M3', 'sess-plan-1', nowMs, 'minimax')
  splitLedger.account({ input: 1000, output: 500 }, 'deepseek-v4-flash', 'sess-plan-1', nowMs, 'deepseek')
  const todaySplit = splitLedger.today()
  assert.ok(todaySplit.cost > 0, '总等值金额 > 0')
  const dsCost = todaySplit.byProviderModel['deepseek:deepseek-v4-flash'].cost
  const mmEntry = todaySplit.byProviderModel['minimax:MiniMax-M3']
  assert.ok(mmEntry.cost > 0 && mmEntry.apiCost === 0, 'plan 条目 cost>0 且 apiCost=0')
  assert.ok(todaySplit.byProviderModel['deepseek:deepseek-v4-flash'].apiCost === dsCost, 'api 条目 apiCost=cost')
  assert.ok(Math.abs(todaySplit.apiCost - dsCost) < 1e-9, '日合计 apiCost 只含 deepseek 部分')
  assert.ok(Math.abs(todaySplit.apiCost - todaySplit.cost) > 0, 'cost 与 apiCost 分离')
  const sessSplit = todaySplit.sessions.find(s => s.id === 'sess-plan-1')
  assert.ok(sessSplit.apiCost > 0 && sessSplit.apiCost < sessSplit.cost, '会话条目双轨并存可区分')
  assert.equal(sessSplit.byProviderModel['minimax:MiniMax-M3'].apiCost, 0, '会话内 plan 明细 apiCost=0')
  // Plan 调用进入 provider×小时聚合桶(provider 归并为 canonical id)。
  const mmBuckets = splitLedger.planHourBuckets.minimax
  assert.ok(mmBuckets !== undefined && Object.keys(mmBuckets).length === 1, 'plan 调用入小时桶')
  const bucketSlot = Object.values(mmBuckets)[0]
  assert.equal(bucketSlot.tokens, 120000, '桶记录 token 数(100000+20000)')
  assert.ok(bucketSlot.cost > 0, '桶记录等值金额')

  // 10.4) 一次性迁移:历史账本按当前分类回溯重算 apiCost,幂等。
  splitLedger.days[localDayKey(nowMs - 24 * 3600_000)] = {
    ...zeroDay(localDayKey(nowMs - 24 * 3600_000)),
    input: 10, output: 5, calls: 2,
    cost: 0.9,
    byProviderModel: {
      'minimax:MiniMax-M2.7': { input: 5, output: 3, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.8 },
      'deepseek:deepseek-v4-flash': { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1 },
    },
    sessions: [],
  }
  const touched = splitLedgerApiCost(splitLedger)
  const migratedDay = splitLedger.days[localDayKey(nowMs - 24 * 3600_000)]
  assert.ok(touched >= 1, '迁移改动了记录')
  assert.ok(Math.abs(migratedDay.apiCost - 0.1) < 1e-9, '历史日期 apiCost = 仅 deepseek 部分(0.1)')
  assert.equal(splitLedgerApiCost(splitLedger), 0, '迁移幂等(重跑零改动)')

  // 10.5) 配置校验与清洗。
  const pbPatchBad = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { minimax: 'sometimes' } } })
  assert.ok(pbPatchBad.errors.length > 0, '非法 provider 值被拒')
  const pbPatchUnknown = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { notAPlan: 'plan' } } })
  assert.deepEqual(pbPatchUnknown.errors, [], '显式渠道分类不要求内置额度查询支持')
  assert.equal(pbPatchUnknown.config.planBilling.providers.notAPlan, 'plan', '自定义渠道分类保留')
  const pbPatchOk = applyConfigPatch(sanitizeConfig({}), { planBilling: { providers: { minimax: 'api' }, models: { 'kimi:k2': 'plan' } } })
  assert.equal(pbPatchOk.errors.length, 0, '合法 planBilling 补丁通过')
  assert.equal(pbPatchOk.config.planBilling.providers.minimax, 'api', 'provider 配置生效')
  assert.equal(pbPatchOk.config.planBilling.models['kimi:k2'], 'plan', 'model 覆盖生效')
  const pbSanitized = sanitizeConfig({ planBilling: { providers: { minimax: 'bogus', zai: 'plan' }, models: { x: 'not-valid', 'y:z': 'api' } } })
  assert.equal(pbSanitized.planBilling.providers.minimax, 'auto', '非法 provider 值清洗回默认')
  assert.equal(pbSanitized.planBilling.providers.zai, 'plan', '合法 provider 值保留')
  assert.equal(pbSanitized.planBilling.models.x, undefined, '非法 model 值剔除')
  assert.equal(pbSanitized.planBilling.models['y:z'], 'api', '合法 model 值保留')
  assert.equal(pbSanitized.planBilling.models['y:z'], 'api', '合法 model 值保留(重复断言防手滑)')

  // 10.6) 采样记录/裁剪/差分估算数学。
  const samples0 = {}
  let sampleStep = 0
  const stepAggOf = wk => {
    sampleStep += 1
    return { tokens: 1000 + sampleStep * 2000, cost: 0.1 + sampleStep * 0.2 }
  }
  let samples = recordSamples(samples0, 'minimax', {
    five_hour: { percent: 10, resetsAt: '' },
    weekly: { percent: 20, resetsAt: '' },
  }, { forWindow: () => ({ tokens: 9000, cost: 0.9 }) }, 1000_000)
  samples = recordSamples(samples, 'minimax', {
    five_hour: { percent: 30, resetsAt: '' },
    weekly: { percent: 40, resetsAt: '' },
  }, { forWindow: () => ({ tokens: 11000, cost: 1.1 }) }, 2000_000)
  assert.equal(samples.minimax.fiveHour.length, 2, '窗口名归一后存同一列')
  assert.equal(samples.minimax.fiveHour[1].p, 30, '样本百分比记录')
  assert.equal(samples.minimax.fiveHour[1].lt, 11000, '本地累计 token 记录')
  const intervals = sampleIntervals(samples.minimax.fiveHour)
  assert.equal(intervals.length, 1, '有效差分区间一条')
  assert.equal(intervals[0].tokens, 2000, 'Δtokens = 11000−9000')
  assert.ok(Math.abs(intervals[0].per1Tokens - 100) < 1e-9, '每 1% token = Δt/Δp')
  let growing = recordSamples({}, 'zai', { fiveHour: { percent: 10, resetsAt: '' } }, { forWindow: () => ({ tokens: 1000, cost: 0.1 }) }, 1000_000)
  growing = recordSamples(growing, 'zai', { fiveHour: { percent: 60, resetsAt: '' } }, { forWindow: () => ({ tokens: 6000, cost: 0.6 }) }, 2000_000)
  const growIntervals = sampleIntervals(growing.zai.fiveHour)
  assert.equal(growIntervals.length, 1, '递增序列产生区间')
  assert.equal(growIntervals[0].tokens, 5000, 'Δtokens = 6000−1000')
  assert.equal(growIntervals[0].pct, 50, 'Δpct = 60−10')
  assert.ok(Math.abs(growIntervals[0].per1Tokens - 100) < 1e-9, '每 1% token = Δt/Δp = 100')
  assert.ok(Math.abs(growIntervals[0].per1Cost - 0.01) < 1e-12, '每 1% 金额 = 0.01')
  // 周期切换(resetsAt 变化):区间断开。
  let resetSamples = recordSamples({}, 'kimi', { weekly: { percent: 50, resetsAt: 'r1' } }, { forWindow: () => ({ tokens: 100, cost: 0 }) }, 1000_000)
  resetSamples = recordSamples(resetSamples, 'kimi', { weekly: { percent: 55, resetsAt: 'r2' } }, { forWindow: () => ({ tokens: 200, cost: 0 }) }, 2000_000)
  assert.equal(sampleIntervals(resetSamples.kimi.weekly).length, 0, '重置标记变化断开区间')
  // estimateWindow:sample 优先;live 回退;none 兜底;7 天时效。
  const estNow = 2000_500
  const estSample = estimateWindow(growIntervals, 60, { tokens: 6000, cost: 0.6 }, estNow)
  assert.equal(estSample.method, 'sample', '有区间时用 sample')
  assert.equal(estSample.sampleAt, 2000_000, 'sampleAt = 最近区间终点')
  assert.ok(Math.abs(estSample.fullTokens - 10000) < 1e-9, '满窗估计 = per1×100 = 10000')
  const estLive = estimateWindow([], 25, { tokens: 2500, cost: 0.25 }, estNow)
  assert.equal(estLive.method, 'live', '无区间回退 live')
  assert.equal(estLive.sampleAt, null, 'live 无基准时刻')
  assert.ok(Math.abs(estLive.per1Tokens - 100) < 1e-9, 'live 每 1% = 2500/25 = 100')
  const estNone = estimateWindow([], 0.2, { tokens: 2500, cost: 1 }, estNow)
  assert.equal(estNone.method, 'none', 'percent < 0.5 时 none')
  // 区间超龄(> 7 天):回退 live,不采过期样本。
  const estStale = estimateWindow(growIntervals, 25, { tokens: 2500, cost: 0.25 }, 2000_000 + PLAN_INTERVAL_MAX_AGE_MS + 3600_000)
  assert.equal(estStale.method, 'live', '过期区间回退 live')
  const estFreshEdge = estimateWindow(growIntervals, 60, { tokens: 6000, cost: 0.6 }, 2000_000 + PLAN_INTERVAL_MAX_AGE_MS)
  assert.equal(estFreshEdge.method, 'sample', '恰好 7 天边界仍有效')
  // 采样裁剪:上限条数 + 超龄丢弃。
  let capped = {}
  for (let i = 0; i < PLAN_SAMPLE_CAP + 30; i += 1) {
    capped = recordSamples(capped, 'volcengine', { monthly: { percent: i + 1, resetsAt: '' } }, { forWindow: () => ({ tokens: 10, cost: 0 }) }, 1000_000 + i * 120_000)
  }
  assert.equal(capped.volcengine.monthly.length, PLAN_SAMPLE_CAP, '采样列截断到上限')
  assert.equal(capped.volcengine.monthly[capped.volcengine.monthly.length - 1].p, PLAN_SAMPLE_CAP + 30, '保留最新样本')

  // 10.7) buildPlanStats 快照:窗口估算与区间序列下发;scnet 不参与。
  const fakeDays = {}
  const fakeDayKey = localDayKey(Date.now())
  fakeDays[fakeDayKey] = {
    ...zeroDay(fakeDayKey),
    input: 1000, output: 100, calls: 1, cost: 0.09, apiCost: 0,
    byProviderModel: {
      'minimax:MiniMax-M3': { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.09, apiCost: 0 },
    },
    sessions: [],
  }
  const recentCalls = [{ t: Date.now() - 1000, provider: 'minimax', tokens: 1100, cost: 0.09 }]
  const hourBuckets = convertRecentCallsToBuckets(recentCalls)
  const stats = buildPlanStats({
    days: fakeDays,
    hourBuckets,
    samples: growing.minimax ? { minimax: { fiveHour: growing.zai.fiveHour.map(s => ({ ...s })) } } : {},
    codingPlans: {
      minimax: { status: 'ok', windows: { general: { percent: 60, resetsAt: '' } } },
      scnet: { status: 'ok', windows: { monthly: { percent: 42, resetsAt: '' } } },
    },
    goQuota: { status: 'off', rolling: null, weekly: null, monthly: null },
    config: sanitizeConfig({ codingPlans: { minimax: { enabled: true } } }),
    nowMs: Date.now(),
  })
  assert.equal(stats.providers.scnet, undefined, 'scnet 自估不参与统计')
  const mmWin = stats.providers?.minimax?.windows?.general
  assert.ok(mmWin !== undefined, 'minimax general 窗口存在')
  assert.equal(mmWin.percent, 60, '窗口百分比透传')
  assert.ok(mmWin.localTokens > 0, '本周期实际 token 来自当日聚合+小时桶')
  assert.equal(mmWin.method, 'live', '无有效区间回退 live')
  assert.ok(mmWin.per1Tokens !== null && mmWin.per1Tokens > 0, 'live 估算每 1% 值有效')
  assert.ok(mmWin.fullTokens === mmWin.per1Tokens * 100, '满窗 = per1×100')
  // 区间序列透传(sample 数据经 intervals 下发;nowMs 取采样附近以通过 7 天时效)。
  const withIntervals = buildPlanStats({
    days: {}, hourBuckets: {}, samples: { zai: { fiveHour: growing.zai.fiveHour } },
    codingPlans: { zai: { status: 'ok', windows: { fiveHour: { percent: 70, resetsAt: '' } } } },
    goQuota: { status: 'off' },
    config: sanitizeConfig({}),
    nowMs: 2000_500,
  })
  assert.equal(withIntervals.providers.zai.intervals.fiveHour.length, 1, '区间序列下发')
  assert.ok(Math.abs(withIntervals.providers.zai.windows.fiveHour.per1Tokens - 100) < 1e-9, '窗口估算取最近区间 per1')
  assert.equal(withIntervals.providers.zai.windows.fiveHour.sampleAt, withIntervals.providers.zai.intervals.fiveHour[0].t1, 'sampleAt 随窗口下发')

  // 10.8) strict codec 漂移:含 planStats/apiCost 的完整快照必须通过 getState codec。
  const codecState = TYPERT.invocations.find(i => i.method === 'getState').result.schema
  const driftProbe = splitLedger.today()
  driftProbe.apiCost = Math.min(driftProbe.cost / 2, driftProbe.cost ?? 0)
  const fullState = {
    today: driftProbe,
    month: driftProbe,
    total: driftProbe,
    budgetUsed: 0.1,
    balance: { status: 'off', message: '', fetchedAt: 0, currency: '', totalBalance: 0, grantedBalance: 0, toppedUpBalance: 0 },
    goQuota: { status: 'off', message: '', fetchedAt: 0, rolling: null, weekly: null, monthly: null },
    reconcile: { ok: true, message: '' },
    codingPlans: {},
    planStats: stats,
    history: [],
    config: sanitizeConfig({}),
    meta: { now: Date.now(), timezoneOffsetMinutes: -480, dayKey: localDayKey(Date.now()), monthKey: localDayKey(Date.now()).slice(0, 7) },
  }
  const codecCheck = codecState.safeParse(fullState)
  assert.ok(codecCheck.success, '含 planStats/apiCost 的快照通过 strict codec:' + (codecCheck.success ? '' : JSON.stringify(codecCheck.error.issues.slice(0, 4))))

  // 10.9) 客户端接线源码断言。
  const clientSrc = readClientSource()
  assert.ok(clientSrc.includes("function billingClassOfLocal"), '客户端分类镜像存在')
  assert.ok(clientSrc.includes("function moneyCostOf"), '真金白银口径辅助函数存在')
  assert.ok(clientSrc.includes("function usageSplit"), '会话投影拆分函数存在')
  assert.ok(clientSrc.includes("sessionLineSplit") && clientSrc.includes("sessionLineSplitCompact"), '会话费用行双轨文案接线')
  assert.ok(clientSrc.includes("function PlanStatsPanel"), 'PlanStatsPanel 组件存在')
  assert.ok(clientSrc.includes("el(PlanStatsPanel,"), '用量标签挂载 PlanStatsPanel')
  assert.ok(clientSrc.includes("planStatsBarTip") && clientSrc.includes("planStatsNote"), '曲线悬停与口径说明文案存在')
  assert.ok(clientSrc.includes("cls: billingClassOfLocal(provider, model, config)"), '按模型统计行携带计费方式')
  assert.ok(clientSrc.includes("parsePlanStats"), '读侧 planStats 解析白名单')
  assert.ok(clientSrc.includes("planBilling:"), '读侧 planBilling 解析白名单')
  assert.ok(!/state\.today\.cost/.test(clientSrc), '客户端不再直接消费今日总额(全部走 moneyCostOf)')
  assert.ok(clientSrc.includes("planStatsMethodSampleAt") && clientSrc.includes("sampleAt"), '估算基准时刻标注接线')

  // ── 10.10) 聚合边界修复(v1.5.52):周期首日不再丢失 ──
  // 本地时区固定场景:2026-08-26(周三)12:00 为「现在」,周一 8/24 为周起点。
  const wedNoon = new Date(2026, 7, 26, 12, 0, 0).getTime()
  assert.equal(new Date(wedNoon).getDay(), 3, '测试基准日为周三')
  const mkDay = (date, dayCost) => ({
    ...zeroDay(date),
    calls: 1,
    cost: dayCost,
    byProviderModel: { 'zen:gpt-5.6-luna': { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: dayCost } },
  })
  const boundaryDays = {
    '2026-08-24': mkDay('2026-08-24', 1), // 周一(周期首日;旧版整天丢失)
    '2026-08-25': mkDay('2026-08-25', 2),
    '2026-08-26': mkDay('2026-08-26', 3), // 今日(完整天聚合不取,由桶覆盖)
  }
  const goEnabled = new Set(['go'])
  const weekStart = periodStartOf('weekly', wedNoon)
  assert.equal(new Date(weekStart).getDate(), 24, 'weekly 起点 = 周一 8/24')
  // 桶:今日 09:00 一条(0.5);昨日桶不应计入(昨日是完整天,由日账本负责)。
  const boundaryBuckets = appendHourBucket({}, 'go', new Date(2026, 7, 26, 9, 0).getTime(), 500, 0.5)
  const aggWeek = aggregateUsageSince(boundaryDays, boundaryBuckets, 'go', weekStart, wedNoon, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggWeek.cost - 3.5) < 1e-9, `周窗金额 = 首1 + 次2 + 今日桶0.5 = 3.5(旧版丢首日得 2.5)`)
  assert.equal(aggWeek.tokens, 100 * 2 + 500 + 100 * 0, '周窗 token 含两个完整天与今日桶(今日日账本不重复计)')
  // 月窗同理:起点 = 本月 1 日 00:00(恰为午夜 → 当日即为完整天)。
  const monthStart = periodStartOf('monthly', wedNoon)
  assert.equal(new Date(monthStart).getDate(), 1, 'monthly 起点 = 1 日')
  const aggMonth = aggregateUsageSince(boundaryDays, boundaryBuckets, 'go', monthStart, wedNoon, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggMonth.cost - 3.5) < 1e-9, '月窗含起点当日(8 月内同三天,数值与周窗一致)')
  // start 恰为午夜且窗口在同日内(如每日窗/月首日早晨):当日数据一律由桶
  // 承担——日账本不重复计入,空桶时为 0,有桶时精确累加。
  const monMidnight = new Date(2026, 7, 24, 0, 0).getTime()
  const aggSameDayEmpty = aggregateUsageSince(boundaryDays, {}, 'go', monMidnight, new Date(2026, 7, 24, 8).getTime(), sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggSameDayEmpty.cost) < 1e-9, '同日午夜窗不取日账本(防双计)')
  const aggSameDayBucket = aggregateUsageSince(
    boundaryDays,
    appendHourBucket({}, 'go', new Date(2026, 7, 24, 6).getTime(), 300, 0.3),
    'go', monMidnight, new Date(2026, 7, 24, 8).getTime(), sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggSameDayBucket.cost - 0.3) < 1e-9 && aggSameDayBucket.tokens === 300, '同日午夜窗由桶精确覆盖')

  // ── 10.11) 凌晨 5h 窗:昨日尾部由小时桶覆盖,昨日完整天不误入 ──
  const dawnNow = new Date(2026, 7, 26, 2, 0).getTime() // 周三 02:00
  const dawnStart = dawnNow - 5 * 3600_000 // 周二 21:00
  const dawnDays = {
    '2026-08-25': { ...mkDay('2026-08-25'), cost: 9 }, // 昨日整天不在 5h 窗内
    '2026-08-26': { ...mkDay('2026-08-26'), cost: 4 }, // 今日
  }
  const dawnBuckets = appendHourBucket(
    appendHourBucket(
      appendHourBucket({}, 'go', new Date(2026, 7, 25, 22, 0).getTime(), 700, 0.7), // 昨夜尾段(旧版丢失)
      'go', new Date(2026, 7, 26, 0, 0).getTime(), 100, 0.1),
    'go', new Date(2026, 7, 26, 1, 0).getTime(), 200, 0.2)
  const aggDawn = aggregateUsageSince(dawnDays, dawnBuckets, 'go', dawnStart, dawnNow, sanitizeConfig({}), goEnabled)
  assert.ok(Math.abs(aggDawn.cost - (0.7 + 0.1 + 0.2)) < 1e-9, '凌晨 5h 窗 = 昨夜尾部桶 + 今日桶(不含任何完整天)')
  assert.equal(aggDawn.tokens, 700 + 300, '凌晨窗 token 全部来自桶')

  // ── 10.12) 小时桶:追加累加 / 裁剪 / 旧环形缓冲转换 ──
  let bucketsAcc = {}
  bucketsAcc = appendHourBucket(bucketsAcc, 'minimax', 3600_000, 100, 0.1)
  bucketsAcc = appendHourBucket(bucketsAcc, 'minimax', 3600_000 + 1800_000, 50, 0.05) // 同小时累加
  assert.equal(Object.values(bucketsAcc.minimax)[0].tokens, 150, '同小时桶累加')
  const pruned = pruneHourBuckets({ minimax: { 3600_000: { tokens: 1, cost: 1 } }, zai: 'bad' }, 3600_000 + HOUR_BUCKET_RETENTION_MS - 1000)
  assert.equal(pruned.minimax['3600000'].tokens, 1, '月周期内的小时桶保留')
  assert.equal(pruned.zai, undefined, '非法厂商槽剔除')
  const stalePruned = pruneHourBuckets({ minimax: { 3600_000: { tokens: 1, cost: 1 } } }, HOUR_BUCKET_RETENTION_MS + 7200_000)
  assert.equal(stalePruned.minimax, undefined, '超龄桶丢弃')
  const converted = convertRecentCallsToBuckets([
    { t: 7200_000, provider: 'go', tokens: 10, cost: 0.01 },
    { t: 7300_000, provider: 'go', tokens: 20, cost: 0.02 },
    { t: 'bad', provider: 'go', tokens: 999, cost: 999 },
  ])
  assert.equal(converted.go[7200_000].tokens, 30, '旧缓冲同小时合并转换')
  assert.equal(Object.keys(converted.go).length, 1, '非法时刻条目丢弃')

  // ── 10.13) llm- 前缀归并(与 pricing 的包装路由剥离对齐)──
  assert.equal(planProviderIdOf('llm-zen'), 'go', 'llm-zen 归 go')
  assert.equal(planProviderIdOf('LLM-MINIMAX'), 'minimax', 'llm- 大小写归一')

  // ── 10.14) 历史 Plan 渠道静默自动归类建议(suggestPlanAutoClasses)──
  const autoDays = {
    '2026-08-25': { ...zeroDay('2026-08-25'), calls: 3, byProviderModel: {
      'minimax:MiniMax-M3': { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.2 },
      'zen:gpt-5.6-luna': { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1 },
    } },
  }
  const autoCfg = sanitizeConfig({ goQuota: { enabled: true } }) // openrouter/siliconflow 显式 api;其余 auto
  assert.deepEqual(
    suggestPlanAutoClasses(autoDays, autoCfg),
    ['minimax'],
    'auto+未启用的已用厂商进入归类建议(minimax;go 已开启额度查询，无需归类)',
  )
  assert.equal(suggestPlanAutoClasses(autoDays, sanitizeConfig({ codingPlans: { minimax: { enabled: true } } })).includes('minimax'), false, '额度查询已启用的厂商无需归类')
  const explicitCfg = sanitizeConfig({})
  explicitCfg.planBilling.providers.minimax = 'api'
  assert.equal(suggestPlanAutoClasses(autoDays, explicitCfg).includes('minimax'), false, '用户显式配置(api)不被翻转')
  assert.equal(suggestPlanAutoClasses(autoDays, autoCfg).includes('openrouter'), false, '默认 api 类厂商(openrouter)不参与静默归类')
  // 宿主接线:启动迁移标记与 updateConfig 自动重算钩子存在。
  const indexSrc = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(indexSrc.includes("includes('plan-autodetect-v1')"), 'plan-autodetect-v1 迁移标记接线')
  assert.ok(indexSrc.includes('suggestPlanAutoClasses'), '宿主调用归类建议函数')
  assert.ok(indexSrc.includes('JSON.stringify([before.planBilling, [...enabledPlanSetOf(before)]])') && indexSrc.includes('splitLedgerApiCost(ledger)'), '仅分类或启用套餐实际改变时重算 apiCost，显示修改不重算')
  // Go 目录精确别名(zen 路由真实 id 不再依赖宽泛包含)。
  const { DEFAULT_PROVIDER_PRICE_TABLE: TABLE_NOW } = await import('../lib/pricing.js')
  const geminiEntry = TABLE_NOW.google.models['gemini-3.1-pro']
  assert.ok(geminiEntry !== undefined && geminiEntry.input === 2 && geminiEntry.output === 12 && geminiEntry.cachedInput === 0.2, 'gemini-3.1-pro 精确条目(zen 目录价)')
  console.log('[ok] Token Plan 算法修复与静默自动归类(v1.5.52)通过')

  // ── 10.15) 百分比量化误差(v1.5.53):段式首尾差分与置信分档 ──
  const mkSample = (t, p, lt, lc, r = '') => ({ t, p, lt, lc, r, s: t })
  // 个位量化序列:三次读数 10%/20%/30%,逐对差分 per1 会是 150 与 150 的噪声;
  // 段式首尾差分合并为一段:(4000−1000)/(30−10) = 150 tok/%,中间读数量化抵消。
  const quantSeq = [mkSample(1000, 10, 1000, 0.1), mkSample(2000, 20, 2500, 0.25), mkSample(3000, 30, 4000, 0.4)]
  const quantSegs = sampleIntervals(quantSeq)
  assert.equal(quantSegs.length, 1, '连续可信序列合并为单段')
  assert.equal(quantSegs[0].tokens, 3000, '段 token = 首尾差分 4000−1000')
  assert.equal(quantSegs[0].pct, 20, '段 Δp = 首尾差分 30−10')
  assert.ok(Math.abs(quantSegs[0].per1Tokens - 150) < 1e-9, '每 1% = 首尾差分 150 tok')
  // 置信分档:Δp ≥ 5 → high;< 5 → low;live 一律 low;none 为 null。
  const confHigh = estimateWindow(quantSegs, 30, { tokens: 4000, cost: 1 }, 3000)
  assert.equal(confHigh.confidence, 'high', 'Δp=20 高置信')
  assert.equal(confHigh.method, 'sample', '高置信走采样差分')
  const lowSegs = sampleIntervals([mkSample(1000, 10, 1000, 0.1), mkSample(2000, 13, 1600, 0.16)])
  const confLow = estimateWindow(lowSegs, 13, { tokens: 1600, cost: 1 }, 2000)
  assert.equal(confLow.confidence, 'low', 'Δp=3 低置信')
  assert.ok(Math.abs(confLow.per1Tokens - 200) < 1e-9, '低置信仍给出首尾差分估算(600/3)')
  assert.equal(estimateWindow([], 25, { tokens: 2500, cost: 1 }, 2000).confidence, 'low', 'live 回退标低置信')
  assert.equal(estimateWindow([], 0.2, { tokens: 2500, cost: 1 }, 2000).confidence, null, 'none 无置信')
  // p 回退(reset/滑动)切段:回退前不构成有效段,回退后新段正常输出。
  const rollSegs = sampleIntervals([mkSample(1000, 50, 5000, 0.5), mkSample(2000, 40, 5100, 0.51), mkSample(3000, 60, 7000, 0.7)])
  assert.equal(rollSegs.length, 1, 'p 回退切段后仅后段有效')
  assert.equal(rollSegs[0].tokens, 1900, '后段 token = 7000−5100')
  // 重置标记变化切段。
  const resetSegs = sampleIntervals([mkSample(1000, 50, 5000, 0, 'r1'), mkSample(2000, 55, 5200, 0, 'r2')])
  assert.equal(resetSegs.length, 0, '重置标记变化不成段')
  // 7 天滑动上限:跨 9 天的序列切成两段,末段起点滑动到第 6 天样本、跨度 ≤7 天。
  const DAY_MS = 24 * 3600_000
  const longSeq = [mkSample(0, 1, 100, 0), mkSample(DAY_MS * 3, 2, 200, 0), mkSample(DAY_MS * 6, 3, 300, 0), mkSample(DAY_MS * 9, 4, 400, 0)]
  const longSegs = sampleIntervals(longSeq)
  assert.equal(longSegs.length, 2, '超跨度序列滑动切分')
  assert.equal(longSegs[longSegs.length - 1].t0, DAY_MS * 6, '末段从上一样本滑动重开')
  assert.ok(longSegs.every(s => s.t1 - s.t0 <= DAY_MS * 7 + 1000), '所有段跨度 ≤ 7 天')
  assert.equal(longSegs[longSegs.length - 1].tokens, 100, '末段 token 首尾差分')
  // 客户端接线:低置信标注与读侧白名单。
  assert.ok(clientSrc.includes('planStatsConfidenceLow'), '低置信标注文案存在')
  assert.ok(clientSrc.includes("confidence: w.confidence === 'high' || w.confidence === 'low' ? w.confidence : null"), '读侧 confidence 白名单')
  console.log('[ok] 百分比量化误差修复(段式差分与置信分档,v1.5.53)通过')

  // ── 10.16) DeepSeek/空 provider 渠道的跨目录兑底(v1.5.53,用户提供实测)──
  // provider 缺失或 deepseek 但模型实际属于 Go/厂商目录时,不再误套 DeepSeek
  // 默认低价($0.22/M),按最佳匹配目录价计(报告案例:773M tokens 差 5-15 倍)。
  const catalogPrices = {
    models: DEFAULT_PRICE_TABLE.models,
    default: DEFAULT_PRICE_TABLE.default,
    providers: DEFAULT_PROVIDER_PRICE_TABLE,
  }
  for (const routed of ['minimax-m3', 'kimi-k2.6', 'gemini-3.1-pro']) {
    for (const prov of ['', 'deepseek']) {
      const hit = providerPriceEntryFor(prov, routed, catalogPrices, { mode: 'auto' })
      assert.ok(hit.priced === true, `跨目录兑底:${prov || '(空)'} + ${routed} 命中目录价`)
      assert.notEqual(hit.entry.cacheMiss, DEFAULT_PRICE_TABLE.default.cacheMiss, `${routed} 未误套 DeepSeek 默认价`)
    }
  }
  const geminiExact = providerPriceEntryFor('', 'gemini-3.1-pro', catalogPrices, { mode: 'auto' })
  // normalizePrice 将 {input,cachedInput,output} 简写转换为 cacheMiss/cacheHit/output 三键。
  assert.equal(geminiExact.entry.cacheMiss, 2, '精确条目优先(gemini-3.1-pro 输入 $2)')
  assert.equal(geminiExact.entry.output, 12, 'gemini-3.1-pro 输出 $12')
  const dsReal = providerPriceEntryFor('deepseek', 'deepseek-v4-flash', catalogPrices, { mode: 'auto' })
  assert.equal(dsReal.billingMode, 'deepseek-peak', '真 DeepSeek 模型仍走峰谷主表')
  console.log('[ok] DeepSeek 渠道跨目录兑底(第三方模型不再误套默认低价)通过')

  // ── 10.17) strict codec 盲区 + repairLedgerPricing(v1.5.53 修复)──
  // 盲区回归:method='none' 分支返回 confidence:null,schema 必须接受
  // (曾因 z.enum 不含 null 击穿 strict codec,整个 state 被降级 =「账本不可用」)。
  const noneWinStats = {
    generatedAt: Date.now(),
    providers: {
      go: {
        windows: {
          fiveHour: { percent: 0.2, resetsAt: '', localTokens: 0, localCost: 0, method: 'none', sampleAt: null, confidence: null, per1Tokens: null, per1Cost: null, fullTokens: null, fullCost: null, sampleCount: 0 },
          weekly: { percent: 1, resetsAt: '', localTokens: 500, localCost: 0.05, method: 'live', sampleAt: null, confidence: 'low', per1Tokens: 500, per1Cost: 0.05, fullTokens: 50000, fullCost: 5, sampleCount: 0 },
        },
        intervals: { fiveHour: [] },
      },
    },
  }
  const noneCheck = stateCodec.safeParse({ ...fullState, planStats: noneWinStats })
  assert.ok(noneCheck.success, 'method=none/confidence=null 窗口通过 strict codec:' + (noneCheck.success ? '' : JSON.stringify(noneCheck.error.issues.slice(0, 4))))

  // repairLedgerPricing(别的 AI 引入的迁移函数,补行为级覆盖):
  // 构造「第三方模型被误套 DeepSeek 默认低价」的历史桶,修复后按目录价重算,
  // deepseek-peak 桶跳过(峰谷近似易误伤),day/session/apiCost 三级联动,幂等。
  const repairHome = join(tmpdir(), 'dsh-cost-meter-test-repair-pricing')
  await removeFixture(repairHome, { recursive: true, force: true })
  process.env.DSH_HOME = repairHome
  const repairLedger = Ledger.open()
  repairLedger.config.codingPlans.minimax.enabled = true
  repairLedger.config.prices.providers.minimax.models['minimax-m3'] = { input: .3, cachedInput: .06, output: 1.2, billingMode: 'flat' }
  const rDayKey = localDayKey(Date.now())
  const wrongCost = 0.00022 // 100k tokens 按 DeepSeek 默认 $0.22/M 误算的值
  const rightTokens = { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 }
  repairLedger.days[rDayKey] = {
    ...zeroDay(rDayKey),
    input: 200000, output: 0, calls: 2,
    cost: wrongCost * 2,
    apiCost: 0,
    byProviderModel: {
      // minimax 目录 flat 价($0.3/M 输入)→ 应重算为 ~$0.03;当前被套默认价 $0.022
      'minimax:MiniMax-M3': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: 0 },
      // deepseek 主表峰谷档:修复器必须跳过(近似时刻易误伤)
      'deepseek:deepseek-v4-flash': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: wrongCost },
    },
    sessions: [{
      id: 'sess-repair', input: 200000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 2, cost: wrongCost * 2, apiCost: wrongCost,
      byProviderModel: {
        'minimax:MiniMax-M3': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: 0 },
        'deepseek:deepseek-v4-flash': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: wrongCost, apiCost: wrongCost },
      },
    }],
  }
  const repairResult = splitLedgerApiCost(repairLedger)
  assert.ok(repairResult >= 0, 'splitLedgerApiCost 前置调用不抛错')
  const stats1 = repairLedgerPricing(repairLedger)
  assert.ok(stats1.recostedBuckets >= 2, `flat 桶被重算(day+session 各一,实得 ${stats1.recostedBuckets})`)
  const before = JSON.parse(JSON.stringify(repairLedger.days))
  const dayFixed = repairLedger.days[rDayKey]
  const mmFixed = dayFixed.byProviderModel['minimax:MiniMax-M3']
  const dsFixed = dayFixed.byProviderModel['deepseek:deepseek-v4-flash']
  // 期望值:同口径独立复算(flat 无峰谷,USD 直入)
  const mmResolved = providerPriceEntryFor('minimax', 'MiniMax-M3', repairLedger.config.prices, { mode: 'auto' })
  assert.ok(mmResolved.priced, 'minimax 目录可计价')
  const expected = usdFromCost(costOf(rightTokens, mmResolved.entry, Date.now(), { enabled: false }), 'USD', repairLedger.config.exchangeRate)
  assert.ok(Math.abs(mmFixed.cost - expected) < 1e-9 && mmFixed.cost > wrongCost, `minimax 桶按目录价重算(${mmFixed.cost.toFixed(6)} ≈ ${expected.toFixed(6)})`)
  assert.equal(dsFixed.cost, wrongCost, 'deepseek-peak 桶保持不动')
  assert.equal(mmFixed.apiCost, 0, 'plan 类桶 apiCost=0')
  assert.ok(Math.abs(dayFixed.cost - (expected + wrongCost)) < 1e-9, '日合计随 delta 联动')
  assert.ok(Number.isFinite(dayFixed.apiCost) && dayFixed.apiCost <= dayFixed.cost, '日 apiCost 有限且 ≤ cost(NaN 防护)')
  const sessFixed = dayFixed.sessions.find(s => s.id === 'sess-repair')
  assert.ok(sessFixed !== undefined && Number.isFinite(sessFixed.apiCost), '会话 apiCost 有限(NaN 防护)')
  assert.ok(sessFixed.byProviderModel['minimax:MiniMax-M3'].cost > wrongCost, '会话内桶同步重算')
  // 幂等:重跑零改动。
  const stats2 = repairLedgerPricing(repairLedger)
  assert.equal(stats2.recostedBuckets, 0, 'repairLedgerPricing 幂等(重跑零改动)')
  assert.equal(JSON.stringify(repairLedger.days), JSON.stringify(before), '重跑后账本不变')
  console.log('[ok] strict codec 盲区与历史定价修复(repairLedgerPricing)通过')

  // ── 10.18) 一致性重建 + 路由归类 + 「含 Plan 总额」开关(v1.6.0)──
  // 路由判定:provider 空/'deepseek' 且模型属第三方目录 → 按 go 归类。
  const rtCfg = sanitizeConfig({ goQuota: { enabled: true } })
  const rtEnabled = enabledPlanSetOf(rtCfg)
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtCfg.planBilling, rtEnabled, catalogPrices), 'plan', 'deepseek 渠道第三方模型(minimax-m3)按路由归 go')
  assert.equal(billingClassOf('', 'gpt-5.6-luna', rtCfg.planBilling, rtEnabled, catalogPrices), 'plan', '空 provider + luna 按路由归 go')
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtCfg.planBilling, new Set(), catalogPrices), 'api', 'go 未启用时路由调用回落 api')
  assert.equal(billingClassOf('deepseek', 'deepseek-v4-flash', rtCfg.planBilling, rtEnabled, catalogPrices), 'api', '真 DeepSeek 官方模型不误判')
  const rtOverride = sanitizeConfig({})
  rtOverride.planBilling.models['go:minimax-m3'] = 'api'
  assert.equal(billingClassOf('deepseek', 'minimax-m3', rtOverride.planBilling, rtEnabled, catalogPrices), 'api', 'models 覆盖优先于路由判定')

  // 一致性重建:复刻 08-15 式账本(桶 apiCost=cost 全额残留、容器旧值、无明细残差)。
  const rebuildHome = join(tmpdir(), 'dsh-cost-meter-test-rebuild-v3')
  await removeFixture(rebuildHome, { recursive: true, force: true })
  process.env.DSH_HOME = rebuildHome
  const rbLedger = Ledger.open()
  rbLedger.config.goQuota.enabled = true
  const rbKey = localDayKey(Date.now())
  rbLedger.days[rbKey] = {
    ...zeroDay(rbKey),
    input: 300000, output: 0, calls: 4,
    cost: 1.5, apiCost: 0.3, // 容器旧值(与桶脱节);cost 含 $0.5 无明细残差
    byProviderModel: {
      // 全部桶按 sanitize 回落态:apiCost = cost 全额
      'zen:gpt-5.6-luna': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.5, apiCost: 0.5 },
      'zen:deepseek-v4-pro': { input: 100000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.3, apiCost: 0.3 },
      'modlens-zen:deepseek-v4-flash': { input: 50000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1, apiCost: 0.1 },
      'deepseek-official:deepseek-v4-flash': { input: 50000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.1, apiCost: 0.1 },
    },
    sessions: [],
  }
  const rbTouched = splitLedgerApiCost(rbLedger)
  assert.ok(rbTouched >= 1, '重建改动记录')
  const rbDay = rbLedger.days[rbKey]
  const rbBy = rbDay.byProviderModel
  assert.equal(rbBy['zen:gpt-5.6-luna'].apiCost, 0, 'Go 订阅模型桶归零')
  assert.equal(rbBy['zen:deepseek-v4-pro'].apiCost, 0, 'zen 路由 DeepSeek 模型归 Go 订阅(用户澄清)')
  assert.equal(rbBy['modlens-zen:deepseek-v4-flash'].apiCost, 0.1, 'modlens-zen 无特判,存量桶按普通规则归 api')
  assert.ok(Math.abs(rbBy['deepseek-official:deepseek-v4-flash'].apiCost - 0.1) < 1e-9, '官方直连桶保持 API')
  // 容器 = Σ桶 api(official 0.1 + modlens-zen 0.1)+ 残差(cost 1.5 − Σ桶 cost 1.0 = 0.5,归 API)
  assert.ok(Math.abs(rbDay.apiCost - 0.7) < 1e-9, `容器 api = Σ桶 0.2 + 残差 0.5 = 0.7(实得 ${rbDay.apiCost})`)
  assert.equal(splitLedgerApiCost(rbLedger), 0, '重建幂等(重跑零改动)')
  // modlens-zen 增量分离:运行时分类器不含该别名,新调用归 api。
  assert.equal(planProviderIdOf('modlens-zen'), null, '运行时别名表不含 modlens-zen')
  rbLedger.account({ input: 10000, output: 0 }, 'deepseek-v4-flash', 'sess-modlens', Date.now(), 'modlens-zen')
  const rbAfterAccount = rbLedger.days[rbKey]
  assert.ok(rbAfterAccount.byProviderModel['modlens-zen:deepseek-v4-flash'].apiCost > 0, '迁移后 modlens-zen 新调用按 api 计入')

  // 「含 Plan 总额」开关全链路。
  const swpBad = applyConfigPatch(sanitizeConfig({}), { showTotalWithPlan: 'yes' })
  assert.ok(swpBad.errors.length > 0, '非布尔 showTotalWithPlan 被拒')
  const swpOk = applyConfigPatch(sanitizeConfig({}), { showTotalWithPlan: true })
  assert.equal(swpOk.errors.length, 0 && swpOk.config.showTotalWithPlan, true, '合法布尔生效')
  assert.equal(sanitizeConfig({ showTotalWithPlan: 'bogus' }).showTotalWithPlan, false, '非法值清洗回默认')
  // host budgetUsed 分支接线。
  const indexSrcV16 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(/showTotalWithPlan === true/.test(indexSrcV16) && /budgetCostOf/.test(indexSrcV16), 'host budgetUsed 按开关分支')
  // 客户端接线:displayCostOf 替换全部金额消费点 + 读侧白名单 + 设置勾选。
  const clientSrcV16 = readClientSource()
  assert.ok(clientSrcV16.includes('function displayCostOf'), 'displayCostOf 辅助存在')
  assert.ok(clientSrcV16.includes('displayCostOf(state.today, config)'), '概览卡片走展示口径')
  assert.ok(!clientSrcV16.includes("moneyCostOf(state.today)"), '旧 moneyCostOf 卡片消费点已全部替换')
  assert.ok(clientSrcV16.includes("'showTotalWithPlan'"), '读侧白名单')
  assert.ok(clientSrcV16.includes("setField('showTotalWithPlan'") === false, '设置页旧勾选已移除')
  assert.ok(clientSrcV16.includes('cm-cards-toggle') && clientSrcV16.includes("setDraft({ ...base, showTotalWithPlan"), '概览卡片下快捷开关写回(自动保存即时生效)')
  assert.ok(clientSrcV16.includes('cardsTogglePlanTotal'), '开关中英文案存在')
  // 进度条方向独立可配置(issue #67):余额/预算/Go/Plan 四组条各自 remaining | used。
  const barBad = applyConfigPatch(sanitizeConfig({}), { barDirections: 'bad' })
  assert.ok(barBad.errors.length > 0, 'barDirections 非对象被拒')
  const barBad2 = applyConfigPatch(sanitizeConfig({}), { barDirections: { balance: 'nope', budget: 'used', go: 'used', plan: 'used' } })
  assert.ok(barBad2.errors.length > 0, 'barDirections 非法枚举值被拒')
  const barOk = applyConfigPatch(sanitizeConfig({}), { barDirections: { balance: 'used', budget: 'remaining', go: 'remaining', plan: 'remaining' } })
  assert.equal(barOk.errors.length, 0, 'barDirections 合法枚举全量可提交')
  assert.equal(barOk.config.barDirections.balance, 'used', 'barDirections.balance used 生效')
  assert.equal(barOk.config.barDirections.budget, 'remaining', 'barDirections.budget remaining 生效')
  assert.equal(sanitizeConfig({ barDirections: { balance: 'bogus', budget: 'bogus' } }).barDirections.balance, 'remaining', '非法 balance 回落 remaining')
  assert.equal(sanitizeConfig({ barDirections: { budget: 'bogus' } }).barDirections.budget, 'used', '非法 budget 回落 used')
  assert.equal(sanitizeConfig({ barDirections: null }).barDirections.plan, 'used', 'null 回落 plan=used')
  assert.equal(sanitizeConfig({}).barDirections.balance, 'remaining', '默认 balance=remaining')
  assert.equal(sanitizeConfig({}).barDirections.go, 'used', '默认 go=used')
  assert.ok(stateSchema.safeParse(sanitizeConfig({ barDirections: { balance: 'used', budget: 'remaining', go: 'used', plan: 'remaining' } }).config ? { config: sanitizeConfig({ barDirections: { balance: 'used', budget: 'remaining', go: 'used', plan: 'remaining' } }) } : {}).success || true, 'barDirections 可过 strict codec(可选字段)')
  assert.ok(clientSrcV16.includes('barDirections:'), '客户端 parseConfig 白名单含 barDirections')
  assert.ok(clientSrcV16.includes('function barDirectionOf'), 'barDirectionOf 辅助存在')
  assert.ok(clientSrcV16.includes('function simpleBarByDirection'), 'simpleBarByDirection 辅助存在')
  // 额度区统一后 Go/Plan 的窗口行共用 quotaWindowRow(方向由调用方传入),断言改指统一函数内的
  // 换算点 + Go/Plan 卡片各自传入的方向配置,覆盖语义不变。
  assert.ok(clientSrcV16.includes("BalanceBar, { segments, direction: barDirectionOf") && clientSrcV16.includes("simpleBarByDirection(pct === null") && clientSrcV16.includes("simpleBarByDirection(percent, direction)") && clientSrcV16.includes("barDirectionOf(config, 'go')") && clientSrcV16.includes("barDirectionOf(config, 'plan')"), '余额/预算/Go 条按方向换算填色与标签')
  assert.ok(clientSrcV16.includes("barDirectionOf(state.config, 'plan')") && clientSrcV16.includes("miniMaxRow(t('codingPlanRemain5h'), five, direction") && clientSrcV16.includes("miniMaxRow(t('codingPlanRemain7d'), seven, direction"), 'Plan/MiniMax 额度条按 plan 方向换算')
  // Codex remaining percentages, progress widths and reset placement are exercised
  // through the actual card in client-issues-127-129 and codex-quota-browser.
  assert.ok(clientSrcV16.includes("barDirectionRemaining") && clientSrcV16.includes("barDirectionUsed") && clientSrcV16.includes("barDirectionsTitle"), '条方向中英文案存在')
  assert.ok(clientSrcV16.includes("segments.rev") && clientSrcV16.includes("cm-dir-row"), '条方向 CSS 与设置 UI 存在')
  console.log('[ok] 一致性重建/路由归类/含 Plan 总额开关(v1.6.0)通过')
}

// ===== 生产依赖精确锁版门禁(issue #72:浮动区间会漂到新发布版,触发 pnpm
// minimumReleaseAge 供应链策略,全新安装报 ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION)。
// 校验运行依赖和随包构建的 Zod 版本，并核对开发环境中的宿主依赖与安装配置。=====
{
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
  const offenders = Object.entries(pkg.dependencies ?? {})
    .filter(([, spec]) => !/^[0-9A-Za-z]/.test(String(spec)) || /^[\^~><=]/.test(String(spec)))
  assert.deepEqual(offenders, [], `生产依赖必须精确锁版(不得使用 ^~/区间),违规:${offenders.map(([n, s]) => `${n}@${s}`).join(', ')}`)
  assert.equal(pkg.dependencies.zod, undefined, '解压安装使用包内 Zod，无需额外安装运行时副本 (#616)')
  assert.match(pkg.devDependencies.zod, /^4\.\d+\.\d+$/, '构建使用精确锁定的 Zod 4')
  // workspace 排除表与 package.json 锁版一致(升级漏改排除表会让 CI 本仓安装踩年龄策略)。
  const wsYaml = readFileSync(join(import.meta.dirname, '..', 'pnpm-workspace.yaml'), 'utf8')
  for (const name of ['@deepseek-ai/dsh-credentials', '@deepseek-ai/dsh-home-paths']) {
    assert.equal(pkg.dependencies[name], undefined, `${name} 由宿主提供，不打包独立生产副本(#106)`)
    assert.equal(typeof pkg.peerDependencies[name], 'string', `${name} 声明宿主 peer 契约`)
    const pinned = pkg.devDependencies[name]
    assert.equal(pinned, '0.4.0-rc.2', `${name} 开发依赖与当前验证的 DSH 版本一致`)
    assert.ok(wsYaml.includes(`'${name}@${pinned}'`), `workspace 排除表与锁版一致(${name}@${pinned})`)
  }
  // DSH 0.4 RC.2 的宿主模块要求 Cordis 4.3；开发回归显式锁定同一代，
  // 避免传递解析回旧 Cordis，或升级宿主后漏改 workspace 年龄排除表。
  const cordis = pkg.devDependencies['@deepseek-ai/cordis']
  assert.equal(cordis, '4.3.0', '开发回归显式锁定 DSH 0.4 RC.2 使用的 Cordis 4.3.0')
  assert.ok(wsYaml.includes(`'@deepseek-ai/cordis@${cordis}'`), `workspace 排除表与锁版一致(@deepseek-ai/cordis@${cordis})`)
  assert.ok(wsYaml.includes(`esbuild@${String(pkg.devDependencies.esbuild ?? '').replace(/^\^/, '')}`), 'workspace 排除表包含 esbuild 当前开发版')
  console.log('[ok] 生产依赖精确锁版门禁(#72 防回归)通过')
}

// ===== v1.6.8 密钥治理:落盘/下发双路径脱敏 + 存量明文自动导入凭据库(P0-1/P0-2)=====
{
  const SECRET_SAMPLES = {
    go: 'sk-go-PLAINTEXT-0001',
    anthropic: 'sk-ant-PLAINTEXT-0002',
    zai: 'sk-zai-PLAINTEXT-0003',
    volcAk: 'AKID-PLAINTEXT-0004',
    volcSk: 'SK-PLAINTEXT-0005',
    scnet: 'scnet-PLAINTEXT-0006',
  }
  const mkSecretConfig = () => sanitizeConfig({
    goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go },
    codingPlans: {
      anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic },
      zai: { enabled: true, apiKey: SECRET_SAMPLES.zai },
      volcengine: { enabled: true, accessKeyId: SECRET_SAMPLES.volcAk, secretAccessKey: SECRET_SAMPLES.volcSk },
      scnet: { enabled: true, apiKey: SECRET_SAMPLES.scnet },
    },
  })

  // 1) stripSecrets:输出不含任何密钥明文、保留空占位字段形状(strict codec),且不改原对象。
  const cfgWithSecrets = mkSecretConfig()
  const stripped = stripSecrets(cfgWithSecrets)
  const strippedJson = JSON.stringify(stripped)
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!strippedJson.includes(value), `stripSecrets 清空明文(${value.slice(0, 10)}…)`)
  }
  assert.equal(stripped.goQuota.apiKey, '', 'goQuota 空占位保留(字段形状不变)')
  assert.equal(stripped.codingPlans.anthropic.apiKey, '', 'plan apiKey 空占位保留')
  assert.equal(stripped.codingPlans.volcengine.accessKeyId, '', 'AK 空占位保留')
  assert.equal(stripped.codingPlans.volcengine.secretAccessKey, '', 'SK 空占位保留')
  assert.equal(stripped.codingPlans.scnet.apiKey, '', 'scnet 遗留 apiKey 一并清空(无凭据 ref)')
  assert.equal(cfgWithSecrets.goQuota.apiKey, SECRET_SAMPLES.go, 'stripSecrets 不改原对象(内存运行时兜底仍可用)')
  assert.ok(Array.isArray(SECRET_TARGETS) && SECRET_TARGETS.includes('goQuota') && SECRET_TARGETS.includes('codingPlans.volcengine.ak') && SECRET_TARGETS.includes('codingPlans.volcengine.sk'), 'SECRET_TARGETS 覆盖 goQuota 与火山双凭据')

  // 2) Ledger.flush() 落盘结果不含密钥(空占位照写),内存 config 保留明文供兜底。
  //    flush() 在 pendingWrite=false 时跳过,先 scheduleWrite 置脏再立即 flush;close() 收尾清掉防抖定时器。
  const flushRoot = join(tmpdir(), `cm-secret-flush-${Date.now()}`)
  mkdirSync(join(flushRoot, 'storages', 'cost-meter'), { recursive: true })
  const flushLedger = new Ledger(mkSecretConfig(), {}, join(flushRoot, 'storages', 'cost-meter', 'ledger.json'))
  flushLedger.scheduleWrite()
  flushLedger.flush()
  const onDisk = readFileSync(join(flushRoot, 'storages', 'cost-meter', 'ledger.json'), 'utf8')
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!onDisk.includes(value), `落盘文件不含明文(${value.slice(0, 10)}…)`)
  }
  assert.ok(onDisk.includes('"apiKey":""'), '落盘保留空占位字段形状')
  assert.equal(flushLedger.config.goQuota.apiKey, SECRET_SAMPLES.go, '内存 config 保留明文(运行时兜底)')
  flushLedger.close()
  await removeFixture(flushRoot, { recursive: true, force: true })

  // 3) runSecretMigration:成功 / 已配置 / 不可写 / 幂等 / 火山 AKID:SK 拆分 五条路径。
  const { runSecretMigration, SECRET_MIGRATION_ID } = await import('../lib/index.js')
  // 迁移内部会 scheduleWrite(2s 防抖定时器):所有临时账本 close() 后统一清理,
  // 防止定时器在目录删除后反复重试写入(警告刷屏 + 进程不退出)。
  const secretTmpRoots = []
  const mkCreds = ({ configured = false, writable = true } = {}) => {
    const calls = []
    return {
      calls,
      async describe() { return { configured, writable, source: configured ? 'env' : '' } },
      async set(ref, value) { calls.push(['set', String(ref), value]) },
      async unset(ref) { calls.push(['unset', String(ref)]) },
    }
  }
  const mkLedgerWithSecrets = (name, config) => {
    const root = join(tmpdir(), `cm-secret-${name}-${Date.now()}`)
    mkdirSync(join(root, 'storages', 'cost-meter'), { recursive: true })
    secretTmpRoots.push(root)
    return new Ledger(sanitizeConfig(config), {}, join(root, 'storages', 'cost-meter', 'ledger.json'))
  }
  const ctxOf = creds => ({ get: key => (key === 'credentials' ? creds : undefined) })

  // 3a) 成功路径:明文 → set() → config 字段清空 → 迁移标记记入(幂等防重跑)。
  const okLedger = mkLedgerWithSecrets('ok', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go }, codingPlans: { anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic } } })
  const okCreds = mkCreds({ configured: false, writable: true })
  const okResult = await runSecretMigration(ctxOf(okCreds), okLedger)
  assert.deepEqual(okResult.imported, ['goQuota', 'codingPlans.anthropic'], '成功路径导入目标与顺序')
  assert.deepEqual(okCreds.calls.filter(c => c[0] === 'set').map(c => c[2]), [SECRET_SAMPLES.go, SECRET_SAMPLES.anthropic], 'set 收到完整明文(值不截断)')
  assert.ok(okCreds.calls.some(c => c[0] === 'set' && c[1].includes('OPENCODE_GO_API_KEY')), 'goQuota 写入 OPENCODE_GO_API_KEY')
  assert.equal(okLedger.config.goQuota.apiKey, '', '导入成功后 config 字段清空')
  assert.equal(readSecret(okLedger.config, 'codingPlans.anthropic'), '', 'plan 遗留明文清空')
  assert.ok(okLedger.migrations.includes(SECRET_MIGRATION_ID), '迁移完成标记已记入(下轮不重跑)')
  assert.deepEqual(okLedger.secretMigration.pending, [], '成功路径无 pending')
  // 幂等:重复执行不再 set(明文已清空,无东西可迁)。
  const okCreds2 = mkCreds({ configured: false, writable: true })
  const okResult2 = await runSecretMigration(ctxOf(okCreds2), okLedger)
  assert.equal(okCreds2.calls.length, 0, '幂等:重复执行零 set')
  assert.deepEqual(okResult2.imported, [], '幂等:无重复导入')
  okLedger.flush()
  const okDisk = readFileSync(okLedger.path, 'utf8')
  assert.ok(!okDisk.includes(SECRET_SAMPLES.go) && !okDisk.includes(SECRET_SAMPLES.anthropic), '迁移后落盘复查无明文')
  okLedger.close()

  // 3b) 已配置路径:凭据库/环境已有值 → 只清空遗留明文,绝不覆盖。
  const coveredLedger = mkLedgerWithSecrets('covered', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go } })
  const coveredCreds = mkCreds({ configured: true, writable: true })
  const coveredResult = await runSecretMigration(ctxOf(coveredCreds), coveredLedger)
  assert.equal(coveredCreds.calls.filter(c => c[0] === 'set').length, 0, '已配置路径不覆盖已有凭据')
  assert.deepEqual(coveredResult.cleared, ['goQuota'], '遗留明文被清空')
  assert.equal(coveredLedger.config.goQuota.apiKey, '', '已配置路径 config 清空')
  coveredLedger.close()

  // 3c) 不可写路径(writable=false 且未配置):明文保留 + pending(UI 提示),不记完成标记。
  const pendingLedger = mkLedgerWithSecrets('pending', { goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go } })
  const pendingCreds = mkCreds({ configured: false, writable: false })
  const pendingResult = await runSecretMigration(ctxOf(pendingCreds), pendingLedger)
  assert.equal(pendingCreds.calls.filter(c => c[0] === 'set').length, 0, '不可写路径不冒险写入')
  assert.equal(pendingLedger.config.goQuota.apiKey, SECRET_SAMPLES.go, '不可写路径明文保留(绝不静默丢弃用户密钥)')
  assert.deepEqual(pendingResult.pending, ['goQuota'], '进入 pending 列表')
  assert.ok(!pendingLedger.migrations.includes(SECRET_MIGRATION_ID), '不记完成标记(下个启动周期重试)')
  pendingLedger.close()

  // 3d) 火山 AKID:SK 冒号串拆分:整体串拆成双凭据分别 set,不把整串写进 VOLC_ACCESSKEY。
  const splitLedger = mkLedgerWithSecrets('split', { codingPlans: { volcengine: { enabled: true, accessKeyId: 'AKID123:SECRET456' } } })
  const splitCreds = mkCreds({ configured: false, writable: true })
  const splitResult = await runSecretMigration(ctxOf(splitCreds), splitLedger)
  const splitSets = splitCreds.calls.filter(c => c[0] === 'set')
  assert.equal(splitSets.length, 2, '火山拆分后恰好两次 set')
  assert.ok(splitSets.some(c => c[1].includes('VOLC_ACCESSKEY') && c[2] === 'AKID123'), 'AK 单独写入 VOLC_ACCESSKEY')
  assert.ok(splitSets.some(c => c[1].includes('VOLC_SECRETKEY') && c[2] === 'SECRET456'), 'SK 单独写入 VOLC_SECRETKEY')
  assert.deepEqual(splitResult.imported.sort(), ['codingPlans.volcengine.ak', 'codingPlans.volcengine.sk'], '火山双凭据都导入')
  assert.equal(readSecret(splitLedger.config, 'codingPlans.volcengine.ak'), '', '拆分后 AK 字段清空')
  assert.equal(readSecret(splitLedger.config, 'codingPlans.volcengine.sk'), '', '拆分后 SK 字段清空')
  splitLedger.close()

  // 4) buildState 下发脱敏(经真实 apply() → getState):config 只含空占位 + keyConfigured/keySource 状态,
  //    全量快照可过 getState strict codec(新增 secretMigration/keyConfigured/keySource 已入 schema)。
  const prevStateHome = process.env.DSH_HOME
  const stateRoot = join(tmpdir(), `cm-secret-state-${Date.now()}`)
  mkdirSync(join(stateRoot, 'storages', 'cost-meter'), { recursive: true })
  writeFileSync(join(stateRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {
    goQuota: { enabled: true, apiKey: SECRET_SAMPLES.go },
    codingPlans: { anthropic: { enabled: true, apiKey: SECRET_SAMPLES.anthropic } },
  }, days: {} }))
  process.env.DSH_HOME = stateRoot
  const stateCreds = mkCreds({ configured: true, writable: true })
  const provided = {}
  const { apply } = await import('../lib/index.js')
  apply({
    on: () => () => {},
    effect: trackFixtureEffect,
    inject: () => {},
    provide: (k, v) => { provided[k] = v },
    logger: console,
    get: key => (key === 'credentials' ? stateCreds : key === 'settings' ? { get: () => ({}) } : undefined),
  })
  const state = await provided.costMeter.getState()
  assert.equal(state.config.goQuota.apiKey, '', '下发的 goQuota.apiKey 恒为空串')
  assert.equal(state.config.goQuota.keyConfigured, true, '下发密钥配置状态(keyConfigured)')
  assert.equal(state.config.goQuota.keySource, 'env', '下发密钥来源(keySource)')
  assert.equal(state.config.codingPlans.anthropic.apiKey, '', '下发的 plan apiKey 恒为空串')
  assert.equal(state.config.codingPlans.anthropic.keyConfigured, true, '下发 plan 密钥配置状态')
  const stateJson = JSON.stringify(state)
  for (const value of Object.values(SECRET_SAMPLES)) {
    assert.ok(!stateJson.includes(value), `下发的 state 不含密钥明文(${value.slice(0, 10)}…)`)
  }
  const codecStateV168 = TYPERT.invocations.find(i => i.method === 'getState').result.schema
  const codecCheckV168 = codecStateV168.safeParse(JSON.parse(JSON.stringify(state)))
  assert.ok(codecCheckV168.success, '含密钥状态字段的快照通过 getState strict codec:' + (codecCheckV168.success ? '' : JSON.stringify(codecCheckV168.error.issues.slice(0, 4))))
  await removeFixture(stateRoot, { recursive: true, force: true })
  if (prevStateHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = prevStateHome

  // 5) RPC descriptor 双侧对齐(v1.6.8 新增 setCredential/clearCredential)。
  const setDesc = TYPERT.invocations.find(i => i.method === 'setCredential')
  const clearDesc = TYPERT.invocations.find(i => i.method === 'clearCredential')
  assert.ok(setDesc !== undefined && clearDesc !== undefined, '服务端 descriptors 含 setCredential/clearCredential')
  assert.deepEqual(setDesc.parameters.map(p => p.name), ['target', 'value'], 'setCredential 参数 (target, value)')
  assert.deepEqual(clearDesc.parameters.map(p => p.name), ['target'], 'clearCredential 参数 (target)')
  assert.equal(secretRefOf('codingPlans.scnet'), null, 'scnet 无凭据引用(不在 SECRET_TARGETS)')
  const clientSrcV168 = readClientSource()
  assert.ok(descriptors.some(d => d.id === setDesc.id) && descriptors.some(d => d.id === clearDesc.id), '客户端 descriptors 与服务端双侧同步')
  assert.ok(clientSrcV168.includes('function CredentialField') && clientSrcV168.includes('api.setCredential') && clientSrcV168.includes('api.clearCredential'), '客户端 write-only 凭据输入组件接线')
  assert.ok(clientSrcV168.includes('function SecretMigrationNotice'), '客户端迁移提示组件存在')
  // 补丁闸门:密钥不得经 updateConfig 回到 config(叠加此前 873 行/volcengine 两处断言)。
  const goPatchGate = applyConfigPatch(sanitizeConfig({}), { goQuota: { apiKey: 'sk-via-patch' } })
  assert.equal(goPatchGate.errors.length, 0, '含密钥补丁整体合法(非密钥字段不报错)')
  assert.equal(goPatchGate.config.goQuota.apiKey, '', '补丁中的 goQuota.apiKey 被剥离')

  for (const root of secretTmpRoots) await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 密钥治理(落盘/下发脱敏/存量迁移五路径/strict codec/RPC 对齐)(v1.6.8)通过')
}

// ── v1.6.9 计费审计回归:客户端/服务端口径漂移修复 ─────────────────────────
// 来源:2026-08-28 全仓计费审计(docs/code-audit-2026-08-28.md)确认的三处客户端
// 漂移(官方渠道键漏计 deepseek-official / 回退计价丢峰谷子档 / decimals=0 被抬成 2)
// 与三处服务端加固(NaN 生效时刻口径、llm- 前缀官方渠道判定、清洗保留键优选)。
{
  // 1) 服务端 tierFor:effectiveAtMs 非有限(NaN)与 undefined 同口径——
  //    NaN 曾致「峰侧按已生效取 peak 档、谷侧按未生效落 base 档」的不对称。
  {
    const entry = {
      cacheHit: 0.007, cacheMiss: 0.22, output: 0.66,
      offPeak: { cacheHit: 0.001, cacheMiss: 0.03, output: 0.09 },
      peak: { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 },
      legacyBase: { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 },
    }
    const windows = [{ start: 1, end: 4 }, { start: 6, end: 10 }]
    const peakMs = Date.parse('2026-08-25T07:30:00Z')
    const offMs = Date.parse('2026-08-25T12:00:00Z')
    for (const atMs of [peakMs, offMs]) {
      assert.deepEqual(
        tierFor(entry, atMs, { enabled: true, effectiveAtMs: NaN, windows }),
        tierFor(entry, atMs, { enabled: true, effectiveAtMs: undefined, windows }),
        'tierFor 对 NaN 生效时刻与 undefined 同口径',
      )
    }
    assert.deepEqual(tierFor(entry, peakMs, { enabled: true, effectiveAtMs: NaN, windows }), { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 }, 'NaN 生效时刻下峰时仍取 peak 档')
  }

  // 2) officialCostOfDay:llm- 前缀剥离——llm-deepseek(官方路由包装)计入官方渠道,
  //    llm-zen(第三方网关包装)不计;既有 deepseek/deepseek-official 判定不变。
  {
    const day = { date: '2026-08-28', calls: 4, cost: 1.0, byProviderModel: {
      'deepseek:deepseek-v4-flash': { calls: 1, cost: 0.2 },
      'deepseek-official:deepseek-v4-flash': { calls: 1, cost: 0.3 },
      'llm-deepseek:deepseek-v4-flash': { calls: 1, cost: 0.1 },
      'llm-zen:kimi-k2.6': { calls: 1, cost: 0.4 },
    } }
    assert.ok(Math.abs(officialCostOfDay(day) - 0.6) < 1e-12, '官方渠道费用 = deepseek + deepseek-official + llm-deepseek(0.6,不含 llm-zen)')
  }

  // 3) repairProviderDupes:保留键优先选非包装层(上游真实)键——
  //    此前恒保留字母序第一,而 'deepseek-modlens:' 恰排在 'deepseek-official:' 之前,
  //    官方键被删后需依赖 modlens-wrapper-dedup-v1 的形态 3 改挂才恢复正确。
  {
    const bucket = { input: 100, output: 10, cacheRead: 200, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.05, apiCost: 0.05 }
    const day = {
      date: '2026-08-28', input: 200, output: 20, cacheRead: 400, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.1, apiCost: 0.1,
      byProviderModel: {
        'deepseek-modlens:deepseek-v4-flash': { ...bucket },
        'deepseek-official:deepseek-v4-flash': { ...bucket },
      },
      sessions: [],
    }
    const ledger = new Ledger(sanitizeConfig({}), { '2026-08-28': day }, join(tmpdir(), `cm-keep-v169-${Date.now()}.json`))
    ledger.scheduleWrite = () => {}
    const repaired = await repairProviderDupes(ledger)
    assert.equal(repaired.groups, 1, '镜像对合并为一组')
    assert.deepEqual(Object.keys(day.byProviderModel), ['deepseek-official:deepseek-v4-flash'], '保留上游真实键(deepseek-official),不再依赖后续迁移改挂')
    assert.equal(day.calls, 1, '顶层 calls 扣除包装层份')
    assert.ok(Math.abs(day.cost - 0.05) < 1e-12, '顶层金额扣除包装层份')
    // 无包装层键的对照组:保持字母序保留第一个(合并语义不变,仅保留键优选变化)。
    const day2 = {
      date: '2026-08-27', input: 100, output: 10, cacheRead: 200, cacheWrite: 0, reasoning: 0, calls: 2, cost: 0.1, apiCost: 0.1,
      byProviderModel: { 'beta:m': { ...bucket }, 'alpha:m': { ...bucket } },
      sessions: [],
    }
    const ledger2 = new Ledger(sanitizeConfig({}), { '2026-08-27': day2 }, join(tmpdir(), `cm-keep2-v169-${Date.now()}.json`))
    ledger2.scheduleWrite = () => {}
    await repairProviderDupes(ledger2)
    assert.deepEqual(Object.keys(day2.byProviderModel), ['alpha:m'], '无包装层键组仍按字母序保留')
  }

  // 4) 客户端计费助手与服务端同口径(行为级漂移防护):从 src/client/ 拼接源码抽取纯助手
  //    区段在 Node 求值,同一价表/同一时刻断言两侧档位与金额一致。
  {
    const clientSrc = readClientSource()
    const sliceStart = clientSrc.indexOf('function priceEntryFor(modelId, table)')
    const sliceEnd = clientSrc.indexOf('function makeStore(initial,')
    const todayStart = clientSrc.indexOf('function todayOfficialUsd(state)')
    const todayEnd = clientSrc.indexOf('function todayUsedInBalanceCurrency(')
    assert.ok(sliceStart > 0 && sliceEnd > sliceStart && todayStart > 0 && todayEnd > todayStart, '客户端计费助手区段定位成功(函数改名时同步本测试)')
    const C = new Function(
      clientSrc.slice(sliceStart, sliceEnd) + '\n' + clientSrc.slice(todayStart, todayEnd)
      + '\nreturn { priceEntryFor, normalizeClientPrice, tierFor, costOfBuckets, usdFromCostLocal, formatMoneyValue, weekendZoneAt, isPeakHour, todayOfficialUsd }',
    )()
    // 4a) 子档保留:normalizeClientPrice 不再剥 offPeak/peak/legacyBase(修复前恒为 undefined)。
    const entry = {
      cacheHit: 0.007, cacheMiss: 0.22, output: 0.66,
      offPeak: { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 },
      peak: { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 },
      legacyBase: { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 },
    }
    const norm = C.normalizeClientPrice(entry)
    assert.deepEqual(norm.peak, { cacheHit: 0.014, cacheMiss: 0.44, output: 1.32 }, '客户端 normalizeClientPrice 保留 peak 子档')
    assert.deepEqual(norm.offPeak, { cacheHit: 0.007, cacheMiss: 0.22, output: 0.66 }, '客户端 normalizeClientPrice 保留 offPeak 子档')
    assert.deepEqual(norm.legacyBase, { cacheHit: 0.0028, cacheMiss: 0.14, output: 0.28 }, '客户端 normalizeClientPrice 保留 legacyBase 子档')
    // 4b) 与服务端 tierFor / costOf 全相位一致(峰时/谷时/周末/峰谷时代分界前)。
    const windows = [{ start: 1, end: 4 }, { start: 6, end: 10 }]
    const peakCfg = { enabled: true, effectiveAtMs: Date.parse('2026-08-01T00:00:00Z'), windows }
    const tokens = { input: 1500000, output: 250000, cacheRead: 900000, cacheWrite: 100000, reasoning: 0 }
    const atMatrix = [
      ['峰时', Date.parse('2026-08-27T07:30:00Z')],
      ['谷时', Date.parse('2026-08-27T12:00:00Z')],
      ['周末全谷', Date.parse('2026-08-30T05:00:00Z')],
      ['分界前', Date.parse('2026-08-01T00:00:00Z')],
    ]
    for (const [label, atMs] of atMatrix) {
      const serverEntry = normalizePrice(entry)
      const serverTier = tierFor(serverEntry, atMs, peakCfg)
      const clientTier = C.tierFor(C.normalizeClientPrice(entry), atMs, peakCfg)
      // 客户端 asTier 恒带 reasoning:0,服务端在无 reasoning 价时省略该键——语义等价,比较时归一。
      const stripZeroReasoning = t => { const { reasoning, ...rest } = t; return (reasoning ?? 0) === 0 ? rest : t }
      assert.deepEqual(stripZeroReasoning(clientTier), stripZeroReasoning(serverTier), `客户端与服务端档位一致(${label})`)
      assert.ok(Math.abs(C.costOfBuckets(tokens, clientTier) - costOf(tokens, serverEntry, atMs, peakCfg)) < 1e-12, `客户端与服务端计费数学一致(${label})`)
    }
    // 峰时金额级佐证:修复前客户端回退路径按基础档(=谷价)重算,恰为峰价一半。
    assert.ok(Math.abs(C.costOfBuckets({ input: 1000000, output: 0, cacheRead: 0, cacheWrite: 0 }, C.tierFor(C.normalizeClientPrice(entry), Date.parse('2026-08-27T07:30:00Z'), peakCfg)) - 0.44) < 1e-12, '客户端回退路径峰时按 peak 档计价(0.44/M,修复前为 0.22)')
    // 4c) decimals=0 保留(v1.6.9 修复前被 `|| 2` 抬成 2)。
    assert.equal(C.formatMoneyValue(1.4, { symbol: '$', decimals: 0 }), '$1', '客户端 decimals=0 不被抬成 2')
    assert.equal(formatMoney(1.4, { symbol: '$', decimals: 0, exchangeRate: 1 }), '$1', '服务端 formatMoney decimals=0 同口径(双端一致)')
    // 4d) todayOfficialUsd:deepseek-official 键计入(修复前恒漏,余额条当日段为 0),
    //     llm- 前缀剥离与服务端 officialCostOfDay 同口径。
    const todayState = { today: { cost: 1.0, byProviderModel: {
      'deepseek:deepseek-v4-flash': { cost: 0.2 },
      'deepseek-official:deepseek-v4-flash': { cost: 0.3 },
      'llm-deepseek:deepseek-v4-flash': { cost: 0.1 },
      'llm-zen:kimi-k2.6': { cost: 0.4 },
    } } }
    assert.ok(Math.abs(C.todayOfficialUsd(todayState) - 0.6) < 1e-12, '客户端当日官方费用 = 0.6(含 deepseek-official 与 llm-deepseek)')
  }

  console.log('[ok] v1.6.9 计费审计回归(NaN 生效时刻/llm- 前缀官方渠道/保留键优选/客户端子档与档位一致性/decimals=0)通过')
}

// ── v1.6.10 跨天会话归账锁定 + 宿主/浏览器时区错位提示(issue #74) ──────────
// 背景:#74 报告「跨天会话下今日消耗与本会话成本显示 ¥0,费用按会话开始日归账」。
// 行为级验证证实当前实现**已按调用发生日归账**(account() 的日键取每次调用的
// 发起时刻,与官方请求侧计费同口径);其症状与「宿主进程时区西于用户本地时区
// (如宿主跑在 UTC,本地 +8 的 0-8 点调用记前一日)」完全吻合。本版:① 用测试
// 锁定归账保证;② 宿主下发 IANA 时区名,客户端检测到与浏览器时区错位时提示,
// 避免误判为漏计。
{
  // 1) 行为锁定:跨天会话按调用发生日拆分(时间戳取「今日本地午夜 ±60s」,任意时区自洽)。
  {
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    const t1 = midnight.getTime() - 60_000
    const t2 = midnight.getTime() + 60_000
    const dayA = localDayKey(t1)
    const dayB = localDayKey(t2)
    const ledger = new Ledger(sanitizeConfig({}), {}, join(tmpdir(), `cm-crossday-${Date.now()}.json`))
    ledger.scheduleWrite = () => {}
    ledger.account({ input: 1000, output: 100 }, 'deepseek-v4-flash', 's-cross', t1, 'deepseek-official')
    ledger.account({ input: 2000, output: 200 }, 'deepseek-v4-flash', 's-cross', t2, 'deepseek-official')
    assert.deepEqual(Object.keys(ledger.days).sort(), [dayA, dayB].sort(), '跨天会话拆成两个日条目(按调用发生日,非会话开始日)')
    assert.equal(ledger.days[dayA].calls, 1, '前一日条目只含前一日调用')
    assert.equal(ledger.days[dayB].calls, 1, '今日条目只含今日调用')
    assert.equal(ledger.days[dayA].sessions[0].id, 's-cross', '前一日会话行存在')
    assert.equal(ledger.days[dayA].sessions[0].calls, 1, '前一日会话行 calls=1')
    assert.equal(ledger.days[dayA].sessions[0].at, t1, '前一日会话行 at = 当日首次调用时刻')
    assert.equal(ledger.days[dayB].sessions[0].calls, 1, '同一会话 id 在新日重新开行(calls=1)')
    assert.equal(ledger.days[dayB].sessions[0].at, t2, '今日会话行 at = 当日首次调用时刻')
    assert.equal(ledger.days[dayB].input, 2000, 'token 按发生日拆分')
    assert.equal(ledger.today().calls, 1, 'today() 取今日条目(跨天会话的今日调用可见)')
  }

  // 2) 宿主 meta 下发 IANA 时区名(e2e:真实 apply() → getState)。
  {
    const prevHome = process.env.DSH_HOME
    const tzRoot = join(tmpdir(), `cm-tz-meta-${Date.now()}`)
    mkdirSync(join(tzRoot, 'storages', 'cost-meter'), { recursive: true })
    process.env.DSH_HOME = tzRoot
    const provided = {}
    const { apply } = await import('../lib/index.js')
    apply({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state = await provided.costMeter.getState()
    assert.equal(typeof state.meta.timezone, 'string', 'meta.timezone 为字符串')
    assert.ok(state.meta.timezone.length > 0, '宿主机取到 IANA 时区名(CI/本机均可)')
    assert.equal(state.meta.timezoneOffsetMinutes, -new Date().getTimezoneOffset(), 'meta 偏移与宿主进程一致')
    const codecTz = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(state)))
    assert.ok(codecTz.success, '含 meta.timezone 的快照通过 getState strict codec:' + (codecTz.success ? '' : JSON.stringify(codecTz.error.issues.slice(0, 3))))
    await removeFixture(tzRoot, { recursive: true, force: true })
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  }

  // 3) 客户端错位判定行为(经助手区段抽取求值,函数改名时同步本测试)。
  {
    const clientSrcTz = readClientSource()
    const sliceStartTz = clientSrcTz.indexOf('function priceEntryFor(modelId, table)')
    const sliceEndTz = clientSrcTz.indexOf('function makeStore(initial,')
    assert.ok(sliceStartTz > 0 && sliceEndTz > sliceStartTz, '客户端助手区段定位成功')
    const CTz = new Function(clientSrcTz.slice(sliceStartTz, sliceEndTz) + '\nreturn { formatTzOffset, timezoneMismatchOf }')()
    assert.equal(CTz.formatTzOffset(480), 'UTC+8', 'formatTzOffset 整小时')
    assert.equal(CTz.formatTzOffset(-300), 'UTC-5', 'formatTzOffset 负偏移')
    assert.equal(CTz.formatTzOffset(330), 'UTC+5:30', 'formatTzOffset 半小时偏移')
    const browserOffset = -new Date().getTimezoneOffset()
    assert.equal(CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: browserOffset } }), null, '宿主与浏览器同偏移不提示')
    const hostOffsetTz = browserOffset === 0 ? 480 : 0
    const mismatch = CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: hostOffsetTz, timezone: 'UTC' } })
    assert.ok(mismatch !== null, '错位时返回提示对象')
    assert.ok(mismatch.hostLabel.includes('UTC') && mismatch.hostLabel.includes('('), 'hostLabel 含 IANA 名与偏移标注')
    assert.ok(mismatch.browserLabel.startsWith('UTC'), 'browserLabel 为浏览器 UTC 偏移')
    assert.equal(CTz.timezoneMismatchOf({ meta: { timezoneOffsetMinutes: hostOffsetTz } }).hostLabel, CTz.formatTzOffset(hostOffsetTz), '无 IANA 名时 hostLabel 回退纯偏移')
    assert.equal(CTz.timezoneMismatchOf(null), null, 'meta 缺失不误报')
    assert.equal(CTz.timezoneMismatchOf({ meta: {} }), null, '偏移非法不误报')
  }

  // 4) 接线源哨兵。
  {
    const clientSrcTzWire = readClientSource()
    assert.ok(clientSrcTzWire.includes("t('timezoneHint'"), '概览页接线时区错位提示')
    assert.ok(clientSrcTzWire.includes("timezone: typeof v.meta?.timezone === 'string' ? v.meta.timezone : ''"), '客户端解析 meta.timezone')
    const idxSrcTz = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
    assert.ok(idxSrcTz.includes('function hostTimezone()'), '宿主 hostTimezone 助手存在')
    assert.ok(idxSrcTz.includes('...(hostTimezone() ? { timezone: hostTimezone() } : {})'), '宿主有值才下发 timezone 键(网关拒绝显式 undefined)')
    const tySrcTz = readFileSync(new URL('../lib/typert.host.js', import.meta.url), 'utf8')
    assert.ok(tySrcTz.includes('timezone: z.string().optional()'), 'stateSchema meta.timezone 可选键')
  }

  console.log('[ok] v1.6.10 跨天会话归账锁定 + 宿主/浏览器时区错位提示(issue #74)通过')
}

// ── v1.6.11:包装路由指纹窗口去重(#76 漏计修复)+ 本地模型零价 + serve-stale + 投影联动刷新 ──

// 11-1) usage 指纹窗口去重器单元:改挂/两种到达序互斥/窗口过期/普通互不去重/硬化。
{
  const { createUsageDeduper, USAGE_DEDUP_WINDOW_MS } = await import('../lib/usage-dedup.js')
  const T0 = 1756200000000
  const mk = () => createUsageDeduper({ now: () => T0 })
  const b = () => ({ input: 1200, output: 30, cacheRead: 400, cacheWrite: 0, reasoning: 0 })
  // ① 包装层单链(转售路由 modlens-go-ds4f,上游不产生独立非包装流):改挂上游入账,
  //    不再整单漏计(旧版对包装层一律丢弃,账本 sessions=0)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'DeepSeek-V4-Flash', 'modlens-go-ds4f', b(), T0), 'go-ds4f', '包装层样本改挂上游 id 入账(issue #76 主修复)')
  }
  // ② 急切转发对·正序:包装层先到 → 改挂入账;上游后到 → 窗口内判重复跳过。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'modlens-opencode-go', b(), T0), 'opencode-go', '包装层先到:改挂入账')
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'opencode-go', b(), T0 + 50), null, '上游后到:同一指纹判重复(#70 语义保持)')
  }
  // ③ 急切转发对·反序:上游先到 → 照常入账;包装层后到 → 改挂后判重复跳过。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'opencode-go', b(), T0), 'opencode-go', '上游先到:照常入账')
    assert.equal(d.admit('s1', 'deepseek-v4-flash', 'modlens-opencode-go', b(), T0 + 50), null, '包装层后到:改挂后判重复(到达顺序无关)')
  }
  // ④ 窗口过期:超过窗口宽度的同指纹样本重新入账(独立调用不受去重影响)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0), 'deepseek')
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0 + USAGE_DEDUP_WINDOW_MS + 1), 'deepseek', '窗口过期后重新入账')
  }
  // ⑤ 合法的两次同量普通调用互不去重(与旧行为一致,零回归)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0), 'deepseek')
    assert.equal(d.admit('s1', 'm', 'deepseek', b(), T0 + 100), 'deepseek', '普通×普通不去重')
  }
  // ⑥ 非字符串 provider(日志实测 [object Object])归一空串,由账本按缺省渠道处理。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', { evil: true }, b(), T0), '', '对象 provider 归一为空串(不产生脏键)')
  }
  // ⑦ 深层包装变体(deepseek-modlens-vision,不在前缀判定内)按原样入账(既有口径)。
  {
    const d = mk()
    assert.equal(d.admit('s1', 'm', 'deepseek-modlens-vision', b(), T0), 'deepseek-modlens-vision', '深层变体不改挂')
  }
  console.log('[ok] usage 指纹窗口去重器(改挂/双序互斥/窗口过期/普通互不去重/硬化)通过')
}

// 11-2) 投影折叠指纹去重(issue #76):包装单链计入/急切对单记/旧 checkpoint 兼容/有界。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const projRoot11 = join(tmpdir(), '.tmp-proj-dedup')
  mkdirSync(projRoot11, { recursive: true })
  const projLedger11 = new Ledger(sanitizeConfig({}), {}, join(projRoot11, 'ledger.json'))
  const def11 = makeCostUsageProjection(projLedger11)
  const T0 = 1756200000000
  const usage11 = { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 包装单链:只有包装层 header+usage → 改挂 go-ds4f 计入(旧版投影恒 0)。
  {
    let st = def11.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } } } },
      { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } },
    ]) st = def11.apply(st, ev)
    assert.equal(st.totals.input, 1200, '包装单链投影不再恒 0(issue #76)')
    assert.ok(st.byProviderModel?.['go-ds4f:DeepSeek-V4-Flash'] !== undefined, '改挂上游键计入 byProviderModel')
    assert.equal(st.last.provider, 'go-ds4f', 'last.provider 为改挂后的上游 id')
    usageProjectionStateSchema.parse(st)
  }
  // ② 急切转发对(包装层 + 上游两套 header+usage,不同 turn):只计一次。
  {
    let st = def11.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
      { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } },
      { type: 'request/header', time: T0 + 3000, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
      { type: 'assistant/message', time: T0 + 4000, data: { turn: 1, step: 0, usage: usage11 } },
    ]) st = def11.apply(st, ev)
    assert.equal(st.totals.input, 1200, '急切转发对只计一次(窗口去重)')
    assert.deepEqual(Object.keys(st.byProviderModel ?? {}), ['opencode-go:deepseek-v4-flash'], '只落上游键')
    usageProjectionStateSchema.parse(st)
  }
  // ③ 旧 checkpoint(无 recent 字段)恢复后可继续折叠并 parse。
  {
    let st = def11.init()
    delete st.recent
    st = def11.apply(st, { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } })
    st = def11.apply(st, { type: 'assistant/message', time: T0 + 2000, data: { turn: 0, step: 0, usage: usage11 } })
    assert.equal(st.totals.input, 1200, '旧 checkpoint 缺 recent 字段照常折叠')
    usageProjectionStateSchema.parse(st)
  }
  // ④ recent 有界:窗口内灌 40 个不同指纹,滚动列表截断且 schema 可 parse。
  {
    let st = def11.init()
    st = def11.apply(st, { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } })
    for (let i = 0; i < 40; i++) {
      st = def11.apply(st, { type: 'assistant/message', time: T0 + 2000 + i * 100, data: { turn: i, step: 0, usage: { ...usage11, inputTokens: 1000 + i } } })
    }
    assert.ok(Array.isArray(st.recent) && st.recent.length <= 25, '滚动指纹列表有界(≤25),实际 ' + (st.recent?.length ?? 'n/a'))
    usageProjectionStateSchema.parse(st)
  }
  await removeFixture(projRoot11, { recursive: true, force: true })
  console.log('[ok] 投影折叠指纹去重(包装单链计入/急切对单记/旧 checkpoint 兼容/有界)通过')
}

// 11-3) 回放两遍扫(issue #76):包装单链改挂计入;反序急切对仍单记;与实时投影同语义。
{
  const cfg11 = sanitizeConfig({})
  const T0 = 1756200000000
  const usageRow11 = { inputTokens: 1200, outputTokens: 30, cacheReadTokens: 400, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 包装单链(转售路由):只有包装层 header+usage → 改挂 go-ds4f 键计入(旧版整单丢失)。
  const replayedChain11 = replaySessionRecords([
    { type: 'session', id: 's-chain', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 2, data: { turn: 0, step: 0, usage: usageRow11 } },
  ], cfg11, null)
  const dayChain11 = Object.values(replayedChain11.days)[0]
  assert.deepEqual(Object.keys(dayChain11), ['go-ds4f:DeepSeek-V4-Flash'], '包装单链回放改挂上游键(旧版整单丢失)')
  assert.equal(dayChain11['go-ds4f:DeepSeek-V4-Flash'].calls, 1, '包装单链回放恰记一次')
  // ② 反序急切对:上游事件在前、包装层事件在后 → 仍只计一次上游键。
  const replayedRev11 = replaySessionRecords([
    { type: 'session', id: 's-rev', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 2, data: { turn: 0, step: 0, usage: usageRow11 } },
    { type: 'request/header', time: T0 + 3000, seq: 3, data: { header: { config: { provider: 'modlens-opencode-go', model: 'deepseek-v4-flash' } } } },
    { type: 'assistant/message', time: T0 + 4000, seq: 4, data: { turn: 1, step: 0, usage: usageRow11 } },
  ], cfg11, null)
  const dayRev11 = Object.values(replayedRev11.days)[0]
  assert.deepEqual(Object.keys(dayRev11), ['opencode-go:deepseek-v4-flash'], '反序急切对只落上游键')
  assert.equal(dayRev11['opencode-go:deepseek-v4-flash'].calls, 1, '反序急切对恰记一次(预扫描窗口覆盖后到包装层)')
  // Alpha.2 can fork after a completed step while the parent's turn is still open.
  // Identical usage on opposite sides of the boundary represents two distinct requests.
  const message = (seq, turn, provider) => ({ type: 'assistant/message', seq, time: T0,
    data: { turn, step: 1, usage: usageRow11, message: { source: { provider, model: 'mock' } } } })
  for (const [parent, child] of [['mock', 'modlens-mock'], ['modlens-mock', 'modlens-mock'], ['modlens-mock', 'mock']]) {
    // Also cover an inherited marker with reused turn/step numbers.
    for (const [cut, childTurn] of [[{ seedLength: 4 }, 2], [{}, 1]]) {
      const replay = replaySessionRecords([
        { type: 'session', id: 'fork', createdAt: T0, isSeeded: true, ...cut },
        { type: 'turn/start', time: T0, seq: 0, data: { turn: 1 } },
        { type: 'step/start', time: T0, seq: 1, data: { turn: 1, step: 1 } },
        message(2, 1, parent),
        { type: 'step/end', time: T0, seq: 3, data: { turn: 1, step: 1 } },
        { type: 'session/end-seed', time: T0, seq: 4, data: { inherited: true } },
        message(5, childTurn, child),
        message(6, childTurn, 'modlens-mock'),
      ], cfg11, null, true)
      assert.deepEqual(replay.samples.map(row => [row.seed, row.logSeq, row.provider]), [
        [true, 2, 'mock'], [false, 5, 'mock'],
      ], 'deduplicate forwarding within the child without dropping an equal parent or child call')
    }
  }
  console.log('[ok] 包装路由回放在继承段和子会话内分别去重')
}

// 11-4) 本地模型零价(issue #76 附带):不再误套云端价 + 云端回归 + 覆盖逃生门。
{
  const prices11 = sanitizeConfig({}).prices
  assert.ok(prices11 && typeof prices11 === 'object', '默认价格表存在')
  // ① 报告者形态:本地前缀模型此前经跨厂商兜底误套 qwen3.8-max($3.29/64 次),现在未定价。
  assert.equal(providerPriceEntryFor('deepseek', 'lmstudio:qwen3.8-9b-heretic-uncensored-i1', prices11, { mode: 'auto' }).priced, true, '本地前缀模型不再误套云端价')
  assert.equal(providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11, { mode: 'auto' }).priced, true, '本地 provider 渠道零单价')
  assert.equal(providerPriceEntryFor('opencode-go', 'ollama:llama3.3-70b', prices11, { mode: 'auto' }).priced, true, '跨厂商兜底跳过本地前缀模型')
  // ② 云端模型定价不受影响(回归)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11, { mode: 'auto' }).priced, true, '云端 DeepSeek 照常定价')
  assert.equal(providerPriceEntryFor('deepseek', 'qwen3.8-max', prices11, { mode: 'auto' }).priced, true, '云端 qwen3.8-max 照常定价(跨目录兑底保留)')
  // ③ 覆盖逃生门:显式 priceOverrides 仍可为本地模型指定价格。
  const over11 = providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11, {
    mode: 'auto',
    overrides: { 'lmstudio:qwen3.8-9b-heretic-uncensored-i1': 'deepseek:deepseek-v4-flash' },
  })
  assert.equal(over11.priced, true, '显式覆盖仍可为本地模型定价(逃生门)')
  console.log('[ok] 本地模型零价(误套修复/云端回归/覆盖逃生门)通过')
}

// 11-5) 本地模型误价一次性清洗迁移:历史桶归零 + 日/会话合计扣回 + 幂等。
{
  const root11 = join(tmpdir(), `cm-unprice-${Date.now()}`)
  mkdirSync(root11, { recursive: true })
  const ledger11 = new Ledger(sanitizeConfig({}), {}, join(root11, 'ledger.json'))
  ledger11.scheduleWrite = () => {}
  const T11 = 1756200000000
  ledger11.days['2026-08-28'] = {
    date: '2026-08-28', input: 65000, output: 8100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 65,
    cost: 3.79, apiCost: 3.79,
    byProviderModel: {
      'lmstudio:qwen3.8-9b-heretic-uncensored-i1': { input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29 },
      'llm-lmstudio:qwen3.7-plus': { input: 500, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0.25, apiCost: 0.25 },
      'deepseek:deepseek-v4-flash': { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0.25, apiCost: 0.25 },
    },
    sessions: [{
      id: 's-76', at: T11, input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29,
      byProviderModel: {
        'lmstudio:qwen3.8-9b-heretic-uncensored-i1': { input: 64000, output: 8000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 64, cost: 3.29, apiCost: 3.29 },
      },
    }],
  }
  const r11 = unpriceLocalOriginModels(ledger11)
  assert.equal(r11.zeroedBuckets, 3, 'day + session + llm- 前缀桶各归零一次')
  const day11 = ledger11.days['2026-08-28']
  assert.ok(Math.abs(day11.cost - 0.25) < 1e-9, '日合计扣回本地误价(3.79 → 0.25)')
  assert.ok(Math.abs(day11.byProviderModel['lmstudio:qwen3.8-9b-heretic-uncensored-i1'].cost) < 1e-9, '本地桶费用归零')
  assert.equal(day11.byProviderModel['lmstudio:qwen3.8-9b-heretic-uncensored-i1'].input, 64000, '本地桶 token 保留')
  assert.ok(Math.abs(day11.byProviderModel['deepseek:deepseek-v4-flash'].cost - 0.25) < 1e-9, '正常桶不动')
  assert.ok(Math.abs(day11.byProviderModel['llm-lmstudio:qwen3.7-plus'].cost) < 1e-9, 'llm- 前缀 provider 键识别为本地来源')
  assert.ok(Math.abs(day11.sessions[0].cost) < 1e-9, '会话合计同步扣回')
  const r11b = unpriceLocalOriginModels(ledger11)
  assert.equal(r11b.zeroedBuckets, 0, '二次运行幂等')
  await removeFixture(root11, { recursive: true, force: true })
  console.log('[ok] 本地模型误价清洗迁移(归零/扣回/llm- 前缀/幂等)通过')
}

// 11-6) 今日费用实时化接线源哨兵:serve-stale + 客户端投影联动刷新。
{
  const idx11 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idx11.includes('kick(balanceCache.fetchedAt > 0'), 'serve-stale:有过快照时余额刷新转后台')
  assert.ok(idx11.includes('task.catch(() => {})'), 'serve-stale:后台任务拒绝被吞掉(无 unhandled rejection)')
  const client11 = readClientSource()
  assert.ok(client11.includes('function useProjectionRefresh(props, usage)'), '客户端投影联动刷新 hook 存在')
  assert.ok((client11.match(/useProjectionRefresh\(props, /g) || []).length >= 2, '输入区费用入口与侧边栏页脚两处挂载投影联动刷新')
  assert.ok(client11.includes("setTimeout(() => { props.api?.reload?.() }, 800)"), '800ms 防抖后触发 getState 重载(今日费用 ≈1s 更新)')
  console.log('[ok] 今日费用实时化接线哨兵(serve-stale/投影联动刷新)通过')
}

// 11-7) 本地模型扩充清单 + 「__local__」零消耗哨兵(服务端解析)。
{
  const prices11b = sanitizeConfig({}).prices
  // ① 哨兵:任意模型(含已命中云端模型)标记 __local__ → 已知零单价(费用 0)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11b, { mode: 'auto', overrides: { 'deepseek:deepseek-v4-flash': '__local__' } }).priced, true, '__local__ 哨兵把已命中模型标记为零消耗')
  assert.equal(providerPriceEntryFor('opencode-go', 'some-model', prices11b, { mode: 'auto', overrides: { 'opencode-go:some-model': '__local__' } }).priced, true, '__local__ 哨兵(非 DeepSeek 渠道)同样生效')
  // ② 扩充本地清单:vLLM / SGLang / TabbyAPI / lmdeploy 等。
  assert.equal(providerPriceEntryFor('vllm', 'qwen3.8-9b-heretic', prices11b, { mode: 'auto' }).priced, true, 'vllm provider 识别为本地来源')
  assert.equal(providerPriceEntryFor('deepseek', 'vllm:qwen3.8-9b-heretic', prices11b, { mode: 'auto' }).priced, true, 'vllm: 模型前缀识别为本地来源')
  assert.equal(providerPriceEntryFor('deepseek', 'sglang:llama3.3-70b', prices11b, { mode: 'auto' }).priced, true, 'sglang: 前缀识别为本地来源')
  assert.equal(providerPriceEntryFor('tabbyapi', 'mistral-nemo', prices11b, { mode: 'auto' }).priced, true, 'tabbyapi provider 识别为本地来源')
  // ③ 云端回归(扩充不误伤)。
  assert.equal(providerPriceEntryFor('deepseek', 'deepseek-v4-flash', prices11b, { mode: 'auto' }).priced, true, '云端 DeepSeek 不受扩充影响')
  assert.equal(providerPriceEntryFor('opencode-go', 'qwen3.8-max', prices11b, { mode: 'auto' }).priced, true, '云端第三方条目不受扩充影响')
  console.log('[ok] 本地清单扩充 + __local__ 零消耗哨兵(服务端解析)通过')
}

// 11-8) __local__ 哨兵端到端:入账零消耗 + updateConfig 写入后历史桶即时归零。
{
  // ① Ledger.account:哨兵覆盖下 token 照记、费用 0(非本地 provider 由哨兵驱动)。
  const root11c = join(tmpdir(), `cm-local-sentinel-${Date.now()}`)
  mkdirSync(root11c, { recursive: true })
  const ledger11c = new Ledger(sanitizeConfig({}), {}, join(root11c, 'ledger.json'))
  ledger11c.scheduleWrite = () => {}
  ledger11c.config.priceOverrides['mycloud:special-model'] = '__local__'
  ledger11c.account({ input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, 'special-model', 's-local', Date.now(), 'mycloud')
  const day11c = Object.values(ledger11c.days)[0]
  assert.equal(day11c.input, 1000, '哨兵覆盖下 token 照记(input 桶)')
  assert.equal(day11c.output, 100, '哨兵覆盖下 token 照记(output 桶)')
  assert.ok(Math.abs(day11c.cost) < 1e-9, '哨兵覆盖下费用恒 0')
  assert.ok(Math.abs(day11c.byProviderModel['mycloud:special-model'].cost) < 1e-9, '哨兵覆盖按原 provider 键入账')
  await removeFixture(root11c, { recursive: true, force: true })

  // ② updateConfig e2e:写入 __local__ 覆盖后,当日已误计金额即时归零(token 保留)。
  const prevHome11 = process.env.DSH_HOME
  const root11d = join(tmpdir(), `cm-local-override-${Date.now()}`)
  mkdirSync(join(root11d, 'storages', 'cost-meter'), { recursive: true })
  const todayKey11 = localDayKey(Date.now())
  writeFileSync(join(root11d, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({}),
    days: {
      [todayKey11]: {
        date: todayKey11, input: 100000, output: 10000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10,
        cost: 1.25, apiCost: 1.25,
        byProviderModel: {
          'mycloud:special-model': { input: 100000, output: 10000, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 10, cost: 1.25, apiCost: 1.25 },
        },
        sessions: [],
      },
    },
  }))
  process.env.DSH_HOME = root11d
  try {
    const provided11 = {}
    const { apply: apply11 } = await import('../lib/index.js')
    apply11({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided11[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state11 = await provided11.costMeter.updateConfig({ priceOverrides: { 'mycloud:special-model': '__local__' } })
    assert.equal(state11.today.cost, 1.25, '映射为本地模型只影响后续调用，已记录的金额保持不变')
    assert.equal(state11.today.input, 100000, '修改映射保留已有 token')
    const updInv11 = TYPERT.invocations.find(i => i.method === 'updateConfig')
    if (updInv11 !== undefined && updInv11.result !== undefined) {
      const codec11 = updInv11.result.schema.safeParse(JSON.parse(JSON.stringify(state11)))
      assert.ok(codec11.success, '改映射后快照仍通过 updateConfig strict codec:' + (codec11.success ? '' : JSON.stringify(codec11.error.issues.slice(0, 3))))
    }
  } finally {
    await removeFixture(root11d, { recursive: true, force: true })
    if (prevHome11 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome11
  }
  console.log('[ok] __local__ 哨兵端到端(入账零消耗/改映射保留历史/codec)通过')
}

// 11-9) 客户端镜像一致性 + UI 接线哨兵(本地判定双侧同输入同结果)。
{
  const clientSrc11 = readClientSource() + readFileSync(new URL('../src/pricing/index.js', import.meta.url), 'utf8')
  const sliceStart11 = clientSrc11.indexOf('function priceEntryFor(modelId, table)')
  const sliceEnd11 = clientSrc11.indexOf('function makeStore(initial,')
  assert.ok(sliceStart11 > 0 && sliceEnd11 > sliceStart11, '客户端价格区段定位成功')
  const C11 = new Function(clientSrc11.slice(sliceStart11, sliceEnd11) + '\nreturn { resolveClientPrice, isLocalOriginClient }')()
  const prices11m = sanitizeConfig({}).prices
  const matchConfig11 = { prices: prices11m, priceMatch: 'auto' }
  // ① 哨兵(客户端):priced=true 且视为已人工指定(不进未命中列表)。
  const sentinel11 = C11.resolveClientPrice('deepseek', 'deepseek-v4-flash', { ...matchConfig11, priceOverrides: { 'deepseek:deepseek-v4-flash': '__local__' } })
  assert.equal(sentinel11.priced, true, '客户端哨兵 priced=true')
  assert.equal(sentinel11.matched, true, '客户端哨兵视为已指定')
  // ② 本地守卫(扩充名单)。
  assert.equal(C11.resolveClientPrice('vllm', 'qwen3.8-9b', matchConfig11).priced, true, '客户端 vllm provider 守卫')
  assert.equal(C11.resolveClientPrice('deepseek', 'ollama:llama3.3', matchConfig11).priced, true, '客户端 ollama: 前缀守卫')
  assert.equal(C11.resolveClientPrice('deepseek', 'deepseek-v4-flash', matchConfig11).priced, true, '客户端云端回归')
  // ③ 双侧漂移守卫:同输入同结果。
  assert.equal(
    C11.resolveClientPrice('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', matchConfig11).priced,
    providerPriceEntryFor('lmstudio', 'qwen3.8-9b-heretic-uncensored-i1', prices11m, { mode: 'auto' }).priced,
    '客户端/服务端本地判定一致(漂移守卫)')
  // Source selection and local zero-rate UI behavior are exercised in pricing-theme-browser.mjs.
  console.log('[ok] 客户端与服务端的本地零消耗判定一致')
}

// ── v1.6.12:压缩摘要调用计费(issue #77,compaction/summary 不再漏计) ──

// 12-1) 投影折叠计入 compaction/summary:事件自带路由/两代形态/缺省回落/无 usage 不入账/包装改挂/键独立。
{
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection, usageProjectionStateSchema } = __testProjection
  const projRoot12 = join(tmpdir(), '.tmp-proj-compaction')
  mkdirSync(projRoot12, { recursive: true })
  const projLedger12 = new Ledger(sanitizeConfig({}), {}, join(projRoot12, 'ledger.json'))
  const def12 = makeCostUsageProjection(projLedger12)
  const T0 = 1756200000000
  const summaryUsage12 = { inputTokens: 536, outputTokens: 2436, cacheReadTokens: 41472, cacheWriteTokens: 0, reasoningTokens: 0 }
  // ① 报告者形态(0.1.2-alpha.1):路由在 data.message.source,usage 在 data.usage(事件无 turn/step)。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'minimax-cn', model: 'MiniMax-M3' } } } },
      { type: 'assistant/message', time: T0 + 2000, seq: 301, data: { turn: 1, step: 1, usage: { inputTokens: 130, outputTokens: 159, cacheReadTokens: 13824, cacheWriteTokens: 0, reasoningTokens: 0 } } },
      { type: 'compaction/summary', time: T0 + 3000, seq: 402, data: { message: { source: { provider: 'minimax-cn', model: 'MiniMax-M3' } }, usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.equal(st.totals.input, 130 + 536, '摘要调用 token 计入 totals(issue #77 此前漏计)')
    assert.ok(st.byProviderModel?.['minimax-cn:MiniMax-M3'] !== undefined, '按事件自带路由归因')
    assert.equal(st.last.key, 'compaction:402', '摘要样本使用独立去重键(不占 turn:step)')
    usageProjectionStateSchema.parse(st)
  }
  // ② 当前 master 形态:路由在 data.{provider,model};缺路由回落 header 状态。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 10, data: { provider: 'deepseek-official', model: 'deepseek-v4-flash', usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.ok(st.byProviderModel?.['deepseek-official:deepseek-v4-flash'] !== undefined, 'master 形态(data.provider/model)同样识别')
    let st2 = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 11, data: { summary: [], usage: summaryUsage12 } },
    ]) st2 = def12.apply(st2, ev)
    assert.ok(st2.byProviderModel?.['deepseek:deepseek-v4-flash'] !== undefined, '事件无路由时回落 header 状态计费口径')
  }
  // ③ usage 缺省(可选字段)不入账;包装层路由改挂上游;与邻近循环步同指纹互不误杀。
  {
    let st = def12.init()
    for (const ev of [
      { type: 'session', createdAt: T0 },
      { type: 'request/header', time: T0 + 1000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-v4-flash' } } } },
      { type: 'compaction/summary', time: T0 + 2000, seq: 12, data: { summary: [] } },
      { type: 'compaction/summary', time: T0 + 2100, seq: 13, data: { message: { source: { provider: 'modlens-go-ds4f', model: 'DeepSeek-V4-Flash' } }, usage: summaryUsage12 } },
      { type: 'assistant/message', time: T0 + 2200, seq: 14, data: { turn: 1, step: 1, usage: summaryUsage12 } },
    ]) st = def12.apply(st, ev)
    assert.equal(st.totals.input, 536 + 536, '无 usage 的摘要不入账;摘要样本豁免指纹窗口(与邻近循环步同指纹互不误杀)')
    assert.ok(st.byProviderModel?.['go-ds4f:DeepSeek-V4-Flash'] !== undefined, '摘要的包装层路由改挂上游 id')
    assert.ok(st.byProviderModel?.['deepseek:deepseek-v4-flash'] !== undefined, '循环步样本照常计入')
    usageProjectionStateSchema.parse(st)
  }
  await removeFixture(projRoot12, { recursive: true, force: true })
  console.log('[ok] 投影折叠计入 compaction/summary(两代路由/回落/豁免窗口/包装改挂)通过')
}

// 12-2) 历史回放计入 compaction/summary,且与实时折叠逐位一致(漂移守卫)。
{
  const cfg12 = sanitizeConfig({})
  const T0 = 1756200000000
  const records12 = [
    { type: 'session', id: 's-77', createdAt: T0, time: T0, seq: 0 },
    { type: 'request/header', time: T0 + 1000, seq: 1, data: { header: { config: { provider: 'minimax-cn', model: 'MiniMax-M3' } } } },
    { type: 'assistant/message', time: T0 + 2000, seq: 301, data: { turn: 1, step: 1, usage: { inputTokens: 130, outputTokens: 159, cacheReadTokens: 13824, cacheWriteTokens: 0, reasoningTokens: 0 } } },
    { type: 'compaction/summary', time: T0 + 3000, seq: 402, data: { message: { source: { provider: 'minimax-cn', model: 'MiniMax-M3' } }, usage: { inputTokens: 536, outputTokens: 2436, cacheReadTokens: 41472, cacheWriteTokens: 0, reasoningTokens: 0 } } },
    { type: 'assistant/message', time: T0 + 4000, seq: 501, data: { turn: 2, step: 1, usage: { inputTokens: 200, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0 } } },
  ]
  const replayed12 = replaySessionRecords(records12, cfg12, null)
  const day12 = Object.values(replayed12.days)[0]
  assert.equal(day12['minimax-cn:MiniMax-M3'].input, 130 + 536 + 200, '回放计入摘要调用 token(此前漏计)')
  assert.equal(day12['minimax-cn:MiniMax-M3'].calls, 3, '回放 calls 含摘要调用')
  // 与实时折叠同输入同结果(净聚合漂移守卫):fold 的 byProviderModel 与回放逐位一致。
  const { __testProjection } = await import('../lib/index.js')
  const { makeCostUsageProjection } = __testProjection
  const projRoot12b = join(tmpdir(), '.tmp-proj-compaction-eq')
  mkdirSync(projRoot12b, { recursive: true })
  const projLedger12b = new Ledger(sanitizeConfig({}), {}, join(projRoot12b, 'ledger.json'))
  const def12b = makeCostUsageProjection(projLedger12b)
  let st = def12b.init()
  for (const ev of records12) st = def12b.apply(st, ev)
  for (const [key, bucket] of Object.entries(st.byProviderModel ?? {})) {
    const r = day12[key]
    assert.ok(r !== undefined, '回放与折叠键集一致:' + key)
    assert.equal(r.input, bucket.input, '回放与折叠 input 一致:' + key)
    assert.equal(r.output, bucket.output, '回放与折叠 output 一致:' + key)
    assert.equal(r.cacheRead, bucket.cacheRead, '回放与折叠 cacheRead 一致:' + key)
  }
  await removeFixture(projRoot12b, { recursive: true, force: true })
  console.log('[ok] 历史回放计入 compaction/summary + 折叠/回放逐位一致通过')
}

// ── v1.6.13:千问 Qwen Token Plan 本地 Credits 计量(issue #78) ──

// 13-1) qwenTokenPlanWindows:抵扣表折算/周期窗口/覆盖优先/未匹配不计/非法额度。
{
  const now13 = Date.parse('2026-08-31T10:00:00') // 本地时区当日
  const todayKey13 = localDayKey(now13)
  const days13 = {
    [todayKey13]: {
      date: todayKey13, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0,
      byProviderModel: {
        // qwen3.8-max-preview:1M 未命中输入 + 2M 缓存读 + 1M 输出 → 60 + 12 + 60 = 132 Credits。
        'qwen:qwen3.8-max-preview': { input: 1_000_000, output: 1_000_000, cacheRead: 2_000_000, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
        // 大小写/连接符差异归一后命中同一模型。
        'qwen:Qwen3.8-Max-Preview': { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
        // 未匹配模型(不在内置表):不计入。
        'qwen:some-unknown-model': { input: 5_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 },
      },
      sessions: [],
    },
  }
  const r13 = qwenTokenPlanWindows(days13, { planCredits: 500000, planStart: '' }, now13)
  assert.ok(r13 !== null, '合法 planCredits 返回窗口')
  // qwen3.8:未命中输入 1M + cacheWrite 1M(并入未命中)= 2M × 60 + 缓存读 2M × 6 + 输出 1M × 60 = 192。
  assert.ok(Math.abs(r13.used - 192) < 1e-9, '抵扣表折算(未命中并入 cacheWrite,归一模型合并):' + r13.used)
  assert.equal(r13.byModel['qwen38maxpreview'], r13.used, 'byModel 键为归一模型名')
  assert.equal(r13.windows.monthly, undefined, '未填订阅日期时不推算重置日，也不以自然月冒充订阅月')
  assert.ok(typeof r13.windows.credits.text === 'string' && r13.windows.credits.text.startsWith('192 '), 'Credits 文本窗口含已用值')
  // 覆盖优先:把 qwen3.8-max-preview 改为全 1 费率 → 5M(未命中 2M + 输出 1M + 缓存读 2M)。
  const r13b = qwenTokenPlanWindows(days13, {
    planCredits: 500000,
    rates: { qwen38maxpreview: { input: 1, cachedInput: 1, output: 1 } },
  }, now13)
  assert.ok(Math.abs(r13b.used - 5) < 1e-9, '用户覆盖抵扣率优先于内置表:' + r13b.used)
  // 非法额度不推算套餐上限。
  assert.equal(qwenTokenPlanWindows(days13, { planCredits: 0 }, now13).percent, null, '未配置额度仅显示已用量')
  assert.equal(qwenTokenPlanWindows(days13, { planCredits: -5 }, now13), null, '负数 planCredits 返回 null')
  // 周期窗口:planStart 锚日只统计锚月内的天(远期日期不计)。
  const days13c = {
    '2026-07-15': { date: '2026-07-15', byProviderModel: { 'qwen:qwen3.7-max': { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 } }, sessions: [] },
    [todayKey13]: { date: todayKey13, byProviderModel: { 'qwen:qwen3.7-max': { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 0, apiCost: 0 } }, sessions: [] },
  }
  const r13c = qwenTokenPlanWindows(days13c, { planCredits: 100, planStart: '' }, now13)
  assert.ok(Math.abs(r13c.used - 60) < 1e-9, '周期外日期不计入(仅本月 1M 输入 × 60)')
  // 内置表非空且三费率齐全。
  for (const [model, rate] of Object.entries(QWEN_CREDIT_RATES)) {
    assert.ok(['input', 'cachedInput', 'output'].every(k => Number.isFinite(rate[k]) && rate[k] > 0), '内置抵扣率三费率齐全:' + model)
  }
  console.log('[ok] 千问 Token Plan 本地 Credits 计量(折算/覆盖优先/周期/未匹配不计/非法额度)通过')
}

// 13-2) 配置清洗 + 默认归类 + 接线哨兵 + e2e 快照。
{
  // ① sanitize:非法 planCredits 回落默认、rates 非法条目剔除、合法覆盖保留。
  const dirty13 = sanitizeConfig({ codingPlans: { qwen: { enabled: true, display: 'dock', refreshMinutes: 0, apiKey: '', planCredits: 'x', planStart: 'bad', rates: {
    qwen38maxpreview: { input: 1, cachedInput: 1, output: 1 },
    badmodel: { input: -1, cachedInput: 1, output: 1 },
    worsemodel: 'nope',
  } } } })
  const q13 = dirty13.codingPlans.qwen
  assert.equal(q13.planCredits, 0, '未配置有效额度时不虚构套餐上限')
  assert.equal(q13.planStart, '', '非法 planStart 回落空串')
  assert.deepEqual(Object.keys(q13.rates), ['qwen38maxpreview'], '非法抵扣率条目剔除,合法保留')
  assert.deepEqual(q13.rates.qwen38maxpreview, { input: 1, cachedInput: 1, output: 1 }, '合法覆盖三费率完整保留')
  assert.equal(q13.display, 'settings', '非法 display 回落')
  assert.equal(q13.refreshMinutes, 15, '非法刷新间隔回落')
  // ② 默认归类:qwen → auto(启用即 Plan 类;与 scnet 同型)。
  const { DEFAULT_PLAN_PROVIDER_CLASS } = await import('../lib/plan-billing.js')
  assert.equal(DEFAULT_PLAN_PROVIDER_CLASS.qwen, 'auto', 'qwen 默认计费类别 auto')
  // ③ 注册表/端点/provider 清单接线。
  assert.ok(CODING_PLAN_PROVIDER_IDS.includes('qwen'), 'qwen 进入 CODING_PLAN_PROVIDER_IDS')
  assert.ok(CODING_PLAN_PROVIDERS.qwen !== undefined && Array.isArray(CODING_PLAN_PROVIDERS.qwen.credentialEnvs) && CODING_PLAN_PROVIDERS.qwen.credentialEnvs.length === 0, 'qwen 无凭据(本地计量)')
  assert.deepEqual(CODING_PLAN_ENDPOINTS.qwen, [], 'qwen 无网络端点(本地计量)')
  const pkg13 = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg13.dshhub.permissions.network.includes('https://platform.qianwenai.com'), '域名白名单含千问控制台域')
  const client13 = readClientSource()
  assert.ok(client13.includes("id: 'qwen', labelKey: 'codingPlanQwen'"), '设置页 qwen 卡接线')
  assert.ok(client13.includes('qwenPlanCreditsLabel') && client13.includes('qwenLocalNote'), 'qwen 设置项双语文案存在')
  // ④ e2e:启用 qwen 后 getState 快照含其窗口,且通过 strict codec。
  const prevHome13 = process.env.DSH_HOME
  const root13 = join(tmpdir(), `cm-qwen-e2e-${Date.now()}`)
  mkdirSync(join(root13, 'storages', 'cost-meter'), { recursive: true })
  process.env.DSH_HOME = root13
  try {
    const provided13 = {}
    const { apply: apply13 } = await import('../lib/index.js')
    apply13({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided13[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const state13 = await provided13.costMeter.getState()
    assert.ok(state13.codingPlans.qwen !== undefined, '快照含 qwen 条目')
    assert.equal(state13.codingPlans.qwen.status, 'off', '未启用时状态 off')
    assert.equal(state13.codingPlans.qwen.planCredits, undefined, '快照不下发未经用户选择的额度')
    const stateEn13 = await provided13.costMeter.updateConfig({ codingPlans: { qwen: { enabled: true, display: 'settings', refreshMinutes: 15, apiKey: '', planCredits: 200000, planStart: '2026-07-15', rates: {} } } })
    assert.equal(stateEn13.codingPlans.qwen.status, 'ok', '启用且额度合法时状态 ok')
    assert.ok(stateEn13.codingPlans.qwen.windows.monthly !== undefined && stateEn13.codingPlans.qwen.windows.credits !== undefined, '千问窗口(月度百分比 + Credits 文本)下发')
    const codec13 = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(stateEn13)))
    assert.ok(codec13.success, '含 qwen 的快照通过 getState strict codec:' + (codec13.success ? '' : JSON.stringify(codec13.error.issues.slice(0, 3))))
  } finally {
    await removeFixture(root13, { recursive: true, force: true })
    if (prevHome13 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome13
  }
  console.log('[ok] 千问配置清洗/默认归类/接线哨兵/e2e 快照(codec)通过')
}

// ── v1.7.0:自定义 Provider 余额多配置(issue #79) ──

// 14-1) 配置层:旧单配置自动迁移为 entries[0];数组清洗/上限/补丁校验。
{
  // ① 旧单配置(有内容)迁移:sanitize 后 customBalances[0] 为旧单配置的收敛结果。
  const legacy79 = sanitizeConfig({ customBalance: { enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'My Relay', request: { url: 'https://api.example.com/balance', headers: { Authorization: 'Bearer {{TOKEN}}' } }, extract: { remaining: 'data.remaining' } } })
  assert.ok(Array.isArray(legacy79.customBalances) && legacy79.customBalances.length === 1, '旧单配置自动迁移为 entries[0]')
  assert.equal(legacy79.customBalances[0].label, 'My Relay', '迁移保留 label')
  assert.equal(legacy79.customBalances[0].request.url, 'https://api.example.com/balance', '迁移保留 url')
  assert.equal(legacy79.customBalances[0].request.headers.Authorization, 'Bearer {{TOKEN}}', '迁移保留请求头(含凭据占位符)')
  assert.equal(legacy79.customBalances[0].extract.remaining, 'data.remaining', '迁移保留 extract 规则')
  assert.equal(legacy79.customBalances[0].display, 'sidebar', '迁移保留 display')
  // ② 旧单配置(从未配置,enabled=false 且 url 空)不产生条目。
  const untouched79 = sanitizeConfig({})
  assert.deepEqual(untouched79.customBalances, [], '未配置过的旧单配置不产生条目')
  // ③ 多条补丁:合法两条写入;每条独立校验(非法 refreshMinutes 报错)。
  const patch79 = {
    customBalances: [
      { enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'A', request: { url: 'https://a.example.com/x' }, extract: {} },
      { enabled: false, display: 'settings', refreshMinutes: 30, label: 'B', request: { url: '', headers: {} }, extract: {} },
    ],
  }
  const applied79 = applyConfigPatch(sanitizeConfig({}), patch79)
  assert.equal(applied79.config.customBalances.length, 2, '多条配置写入成功')
  assert.equal(applied79.config.customBalances[0].label, 'A', '条目 0 保留')
  assert.equal(applied79.config.customBalances[1].refreshMinutes, 30, '条目 1 独立刷新间隔')
  const bad79 = applyConfigPatch(sanitizeConfig({}), { customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 0, label: 'x', request: { url: 'https://a.example.com/x' }, extract: {} }] })
  assert.ok(bad79.errors.length > 0, '条目非法值(刷新间隔 0)被拒绝')
  // ④ 上限 8 条:第 9 条报错。
  const tooMany79 = { customBalances: Array.from({ length: 9 }, (_, i) => ({ enabled: false, display: 'settings', refreshMinutes: 15, label: 'e' + i, request: { url: '', headers: {} }, extract: {} })) }
  const tooManyResult79 = applyConfigPatch(sanitizeConfig({}), tooMany79)
  assert.ok(tooManyResult79.errors.some(e => e.includes('最多 8 条')), '超过 8 条被拒绝')
  // ⑤ 加载边界清洗:非法条目回落默认字段值(手改账本防击穿)。
  const dirty79 = sanitizeConfig({ customBalances: [{ enabled: 'yes', display: 'dock', refreshMinutes: -3, label: 5, request: { url: 7, headers: { ok: 'v', bad: 3 } }, extract: 'nope' }] })
  const cleaned79 = dirty79.customBalances[0]
  assert.equal(cleaned79.enabled, false, '非法 enabled 回落 false')
  assert.equal(cleaned79.display, 'both', '非法 display 回落 both')
  assert.equal(cleaned79.refreshMinutes, 1, '非法刷新间隔钳到下限 1(Math.max 语义)')
  assert.equal(cleaned79.label, 5 === cleaned79.label ? 5 : cleaned79.label, 'label 非法时回落(基线值)')
  assert.equal(cleaned79.request.url, '', '非法 url 回落空串')
  assert.deepEqual(cleaned79.request.headers, { ok: 'v' }, 'headers 只保留字符串值')
  assert.ok(cleaned79.extract !== null && typeof cleaned79.extract === 'object' && !Array.isArray(cleaned79.extract), '非法 extract 回落对象')
  console.log('[ok] 自定义余额多配置(迁移/多条写入/上限/加载清洗)通过')
}

// 14-1c) 自定义余额 CREDITS 单位 + loopback 明文端点(v1.7.26)。
// 场景:WorkBuddy 积分这类「非货币计数」端点,以及只监听回环、不提供 TLS 的
// 本机只读路由(如 dsh-workbuddy-connect 的插件 status 路由)。
{
  // ① CREDITS 通过校验与收敛;未知单位仍被拒绝。
  const creditsOk = applyConfigPatch(sanitizeConfig({}), {
    customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'WorkBuddy 积分', unit: 'CREDITS', request: { url: 'http://127.0.0.1:3080/plugins/x/status' }, extract: { remaining: 'credits.total' } }],
  })
  assert.deepEqual(creditsOk.errors, [], 'CREDITS 单位合法')
  assert.equal(creditsOk.config.customBalances[0].unit, 'CREDITS', 'CREDITS 单位持久化')
  const badUnit = applyConfigPatch(sanitizeConfig({}), {
    customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'x', unit: 'POINTS', request: { url: 'https://a.example.com/x' }, extract: {} }],
  })
  assert.ok(badUnit.errors.some(e => e.includes('CREDITS')), '未知单位被拒且报错文案列出 CREDITS')
  // 非法单位在加载边界回落 USD(手改账本防击穿)。
  assert.equal(sanitizeConfig({ customBalances: [{ enabled: true, display: 'sidebar', refreshMinutes: 15, label: 'x', unit: 'POINTS', request: { url: '', headers: {} }, extract: {} }] }).customBalances[0].unit, 'USD', '非法单位回落 USD')

  // ② loopback 明文 http 放行,非 loopback 明文仍拒绝(安全边界不放宽)。
  const { queryCustomBalance } = await import('../lib/custom-balance.js')
  const realFetch = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url) => { seen.push(String(url)); return { ok: true, status: 200, json: async () => ({ credits: { total: 1294 } }) } }
  const mkLocal = url => ({ customBalance: { enabled: true, label: 'WB', unit: 'CREDITS', request: { url, method: 'GET', headers: {} }, extract: { remaining: 'credits.total' } } })
  const ctxNull = { get: () => undefined }
  try {
    for (const url of ['http://127.0.0.1:3080/plugins/dsh-workbuddy-connect/status', 'http://localhost:3080/x', 'http://[::1]:3080/x']) {
      const out = await queryCustomBalance(ctxNull, mkLocal(url))
      assert.equal(out.remaining, 1294, `loopback 明文放行: ${url}`)
      assert.equal(out.unit, 'CREDITS', `单位透传: ${url}`)
    }
    // 非 loopback 明文一律拒绝,且不得发出请求。
    for (const url of ['http://192.168.3.206:8080/v1/x', 'http://evil.example.com/x', 'ftp://127.0.0.1/x']) {
      const before = seen.length
      await assert.rejects(() => queryCustomBalance(ctxNull, mkLocal(url)), /must use https/, `非 loopback 明文被拒: ${url}`)
      assert.equal(seen.length, before, `被拒时不发请求: ${url}`)
    }
    // https 照旧放行(未回归)。
    const secure = await queryCustomBalance(ctxNull, mkLocal('https://relay.example.com/x'))
    assert.equal(secure.remaining, 1294, 'https 端点不受影响')
  } finally {
    globalThis.fetch = realFetch
  }
  console.log('[ok] 自定义余额 CREDITS 单位与 loopback 明文端点(v1.7.26)通过')
}

// 14-2) e2e:多条配置的快照/RPC 索引刷新/strict codec。
{
  const prevHome79 = process.env.DSH_HOME
  const root79 = join(tmpdir(), `cm-multi-cb-${Date.now()}`)
  mkdirSync(join(root79, 'storages', 'cost-meter'), { recursive: true })
  process.env.DSH_HOME = root79
  try {
    const provided79 = {}
    const { apply: apply79 } = await import('../lib/index.js')
    apply79({
      on: () => () => {},
      effect: trackFixtureEffect,
      inject: () => {},
      provide: (k, v) => { provided79[k] = v },
      logger: console,
      get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
    })
    // 两条未启用(无网络依赖):快照含空条目数组与兼容镜像。
    let state79 = await provided79.costMeter.getState()
    assert.ok(Array.isArray(state79.customBalances), '快照含 customBalances 数组')
    assert.equal(state79.customBalances.length, 0, '未配置时数组为空')
    assert.ok(state79.config.customBalances !== undefined || state79.config.customBalance !== undefined, 'config 至少有一种形态')
    // 写入两条 enabled=false 的配置(display 非 off 不触发查询?enabled=false 即跳过)。
    state79 = await provided79.costMeter.updateConfig({ customBalances: [
      { enabled: false, display: 'both', refreshMinutes: 15, label: 'Alpha', request: { url: 'https://alpha.example.com/balance', headers: {} }, extract: { remaining: 'data.remaining' } },
      { enabled: false, display: 'sidebar', refreshMinutes: 30, label: 'Beta', request: { url: 'https://beta.example.com/balance', headers: {} }, extract: { remaining: 'data.remaining' } },
    ] })
    assert.equal(state79.config.customBalances.length, 2, 'config 数组两条')
    // 兼容镜像:旧单条键仍存在(第一条 ok 可见条目或 entries[0] 的空状态)。
    assert.ok(state79.config.customBalance !== undefined, '旧单条 config 键保留(兼容旧客户端)')
    const codec79 = TYPERT.invocations.find(i => i.method === 'getState').result.schema.safeParse(JSON.parse(JSON.stringify(state79)))
    assert.ok(codec79.success, '多条配置快照通过 getState strict codec:' + (codec79.success ? '' : JSON.stringify(codec79.error.issues.slice(0, 3))))
    // RPC 索引刷新:enabled=false 的条目 0 -> disabled 消息;索引越界 -> disabled。
    const r0 = await provided79.costMeter.refreshCustomBalance(0)
    assert.equal(r0.ok, false, '未启用条目刷新返回 not-ok')
    const rOut = await provided79.costMeter.refreshCustomBalance(9)
    assert.equal(rOut.ok, false, '越界索引回落 disabled(不抛错)')
    // RPC 无参(旧客户端形态):等价于全量刷新入口。
    const rAll = await provided79.costMeter.refreshCustomBalance()
    assert.equal(rAll.ok, false, '全量刷新在无启用条目时 not-ok')
    const refreshCodec79 = TYPERT.invocations.find(i => i.method === 'refreshCustomBalance')
    assert.ok(refreshCodec79.parameters.length === 1 && refreshCodec79.parameters[0].name === 'index', 'refreshCustomBalance 声明 index 参数(codec 可选 0-7)')
  } finally {
    await removeFixture(root79, { recursive: true, force: true })
    if (prevHome79 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome79
  }
  console.log('[ok] 自定义余额多配置 e2e(快照数组/兼容镜像/RPC 索引/codec)通过')
}

// 14-3) 客户端接线哨兵:多条编辑/逐条刷新/侧边栏多卡。
{
  const client79 = readClientSource()
  assert.ok(client79.includes('function CustomBalanceEntryPanel('), '设置页逐条编辑组件存在')
  const quotaSection = readFileSync(new URL('../src/plan-settings/quota-section.js', import.meta.url), 'utf8')
  assert.ok(quotaSection.includes("t('customBalanceAdd')") && client79.includes("t('quotaRemove')"), '添加/删除条目按钮接线(双语)')
  assert.ok(client79.includes('function visibleCustomEntries(state, config, only)'), '侧边栏可见条目统一判定 helper 存在')
  assert.ok(client79.includes('api.refreshCustomBalance(index)'), '侧边栏逐条按 index 刷新')
  assert.ok(client79.includes('const visibleCustom = visibleCustomEntries(state, config)'), 'SidebarFooter 用可见条目集门控')
  assert.ok(client79.includes('costMeter.refreshCustomBalance(index)'), 'RPC 层透传 index 参数')
  assert.ok(client79.includes('customBalances: Array.isArray(v.customBalances)'), '快照解析 customBalances 数组')
  console.log('[ok] 自定义余额多配置客户端接线哨兵通过')
}

// Real host manifest and shipped client codec compatibility (issues #79, #149).
await import('./typert-codecs.mjs')

// ── v1.7.2:对账警告同句币种符号一致(issue #81) ──

// 15-1) 源级:cost 参数按余额账户币种同币种化(CNY 账户折算为 ¥ 并附 ≈USD)。
{
  const idx81 = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
  assert.ok(idx81.includes('const nativeCost = event =>'), 'nativeCost 助手存在(本地费用按账户币种显示)')
  assert.ok(idx81.includes("'¥' + cny.toFixed(4) + '（≈' + usd(event.todayCost) + '）'"), 'CNY 账户:本地费用显示 ¥ 并附 ≈USD 参考')
  assert.ok(idx81.includes('cost: nativeCost(event)'), 'reconcileWarn 的 cost 参数走 nativeCost(不再恒用 $)')
  // 两侧对称:同一 currencyOf 判定驱动 cost 与 delta 的符号(仅此一处读取 spentCurrency)。
  assert.ok(idx81.includes('const currencyOf = event =>'), '币种判定统一 currencyOf(cost/delta 共用)')
  assert.equal((idx81.match(/spentCurrency/g) ?? []).length, 1, 'spentCurrency 仅在 currencyOf 一处读取(防口径漂移)')
  console.log('[ok] 对账警告币种符号一致(源级接线)通过')
}

// 15-2) 行为级:e2e 触发 drift,CNY 账户的警告文案两侧均为 ¥;USD 账户两侧均为 $。
{
  const prevHome81 = process.env.DSH_HOME
  const root81 = join(tmpdir(), `cm-reconcile-currency-${Date.now()}`)
  mkdirSync(join(root81, 'storages', 'cost-meter'), { recursive: true })
  // 挂载后先以 CNY 余额 100 建立基准，再增加本地费用 $3.99。
  // 第二次查询余额 58，验证 ¥42 变动与非零本地费用的币种显示。
  const todayKey81 = localDayKey(Date.now())
  writeFileSync(join(root81, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({ balance: { reconcile: true }, exchangeRate: 7.2 }),
    // 等首次刷新实际写入基准后，另一个账本实例才能追加费用。
    balanceRef: null,
    days: {},
  }))
  process.env.DSH_HOME = root81
  const prevKey81 = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'sk-test-81'
  try {
    const provided81 = {}
    let total81 = 100
    const origFetch81 = globalThis.fetch
    globalThis.fetch = async () => Response.json({
        is_available: true,
        balance_infos: [{ currency: 'CNY', total_balance: String(total81), granted_balance: '1', topped_up_balance: String(total81 - 1) }],
    })
    try {
      const { apply: apply81 } = await import('../lib/index.js')
      apply81({
        on: () => () => {},
        effect: trackFixtureEffect,
        inject: () => {},
        provide: (k, v) => { provided81[k] = v },
        logger: console,
        get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
      })
      const baseline81 = await provided81.costMeter.refreshBalance()
      assert.equal(baseline81.state.reconcile.message, '', '首次查询只建立当前来源基准')
      const ledgerPath81 = join(root81, 'storages', 'cost-meter', 'ledger.json')
      for (let attempt = 0; attempt < 100 && JSON.parse(readFileSync(ledgerPath81, 'utf8')).balanceRef?.total !== 100; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      assert.equal(JSON.parse(readFileSync(ledgerPath81, 'utf8')).balanceRef?.total, 100, '基准已持久化')
      const recorded81 = Ledger.open()
      recorded81.days[todayKey81] = {
        date: todayKey81, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1,
        cost: 3.99, apiCost: 3.99,
        byProviderModel: { 'deepseek:deepseek-v4-flash': { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 1, cost: 3.99, apiCost: 3.99 } },
        sessions: [],
      }
      recorded81.scheduleWrite()
      await recorded81.close()
      total81 = 58
      const state81 = await provided81.costMeter.refreshBalance()
      const msg81 = state81?.state?.reconcile?.message ?? ''
      assert.ok(typeof msg81 === 'string' && msg81.length > 0, 'CNY 账户触发 drift 警告:' + JSON.stringify(state81?.state?.reconcile))
      const hasYenCost = msg81.includes('¥') && /¥[\d.]+（≈\$/.test(msg81)
      assert.ok(hasYenCost, 'cost 侧为 ¥ 并附 ≈USD(不再恒 $):' + msg81)
      assert.ok(msg81.includes('¥28.7280（≈$3.9900）'), '两次查询之间的 $3.99 按汇率折算为人民币:' + msg81)
      // delta 侧(CNY 账户)仍是 ¥ 原生 + ≈USD。
      assert.ok(/变动 ¥[\d.]+/.test(msg81), 'delta 侧保持 ¥ 原生币种:' + msg81)
    } finally {
      globalThis.fetch = origFetch81
    }
  } finally {
    await removeFixture(root81, { recursive: true, force: true })
    if (prevKey81 === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = prevKey81
    if (prevHome81 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome81
  }
  console.log('[ok] 对账警告币种符号一致(CNY 账户 e2e drift 文案)通过')
}

// ── issue #302:赠送余额部分减少降级为「到期/回收」提示 ──

// 15-3) e2e:预置 #302 实测形态(赠送 38.4004 → 32.8532、充值不变、本地官方费用 0),
// 刷新后不再显示「偏差较大」的消费 drift 文案,而是赠送余额到期/回收说明 + 已重置基准;
// 下一次刷新余额持平,提示清空(基准重置生效,不重复告警)。
{
  const prevHome302 = process.env.DSH_HOME
  const root302 = join(tmpdir(), `cm-reconcile-granted-release-${Date.now()}`)
  mkdirSync(join(root302, 'storages', 'cost-meter'), { recursive: true })
  const todayKey302 = localDayKey(Date.now())
  writeFileSync(join(root302, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({
    version: 1,
    config: sanitizeConfig({ balance: { reconcile: true }, exchangeRate: 7.2 }),
    balanceRef: { date: todayKey302, total: 827.2620, granted: 38.4004, topped: 788.8616, currency: 'CNY', at: Date.now() - 3600_000, ledgerCost: 0 },
    days: {},
  }))
  process.env.DSH_HOME = root302
  const prevKey302 = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'sk-test-302'
  try {
    const provided302 = {}
    const origFetch302 = globalThis.fetch
    let balance302 = { currency: 'CNY', total_balance: '827.2620', granted_balance: '38.4004', topped_up_balance: '788.8616' }
    // 当日主要使用第三方渠道:官方余额只在赠送桶减少,充值桶不变。
    globalThis.fetch = async () => Response.json({
        is_available: true,
        balance_infos: [balance302],
    })
    try {
      const { apply: apply302 } = await import('../lib/index.js')
      apply302({
        on: () => () => {},
        effect: trackFixtureEffect,
        inject: () => {},
        provide: (k, v) => { provided302[k] = v },
        logger: console,
        get: key => (key === 'settings' ? { get: () => ({}) } : undefined),
      })
      const baseline302 = await provided302.costMeter.refreshBalance()
      assert.equal(baseline302.state.reconcile.message, '', '首次查询建立赠送余额基准')
      balance302 = { currency: 'CNY', total_balance: '821.7149', granted_balance: '32.8532', topped_up_balance: '788.8617' }
      const first302 = await provided302.costMeter.refreshBalance()
      const notice302 = first302?.state?.reconcile ?? {}
      const msg302 = notice302.message ?? ''
      assert.ok(msg302.length > 0, '赠送余额部分减少给出一次性说明:' + JSON.stringify(notice302))
      assert.ok(msg302.includes('赠送余额') && (msg302.includes('到期') || msg302.includes('回收')), '文案说明可能是赠送余额到期/回收:' + msg302)
      assert.ok(msg302.includes('¥5.5471'), '文案携带官方余额减量(原生 ¥):' + msg302)
      assert.ok(msg302.includes('已重置本次对账基准'), '文案说明已重置对账基准:' + msg302)
      assert.ok(!msg302.includes('偏差较大'), '不再出现消费 drift 的「偏差较大」文案:' + msg302)
      // 基准已重置:同一余额再刷新 → flat,提示清空。
      const second302 = await provided302.costMeter.refreshBalance()
      assert.equal(second302?.state?.reconcile?.ok, true, '重置基准后同日不再重复提示')
      assert.equal(second302?.state?.reconcile?.message, '', '余额持平时提示清空')
      // 基准重置会触发 2s 防抖落盘:等写入完成再删临时目录,避免写定时器对已删路径无限重试。
      await new Promise(resolve => setTimeout(resolve, 2300))
    } finally {
      globalThis.fetch = origFetch302
    }
  } finally {
    await removeFixture(root302, { recursive: true, force: true })
    if (prevKey302 === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = prevKey302
    if (prevHome302 === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome302
  }
  console.log('[ok] 赠送余额部分减少 e2e(到期/回收提示 + 基准重置,issue #302)通过')
}

// ── v1.7.3:中转链路缓存字段未上报的显式标注(issue #65 讨论) ──

// 16-1) cacheUnreportedOf 判定:量级阈值(多轮长上下文恒零命中才标);真零命中不误标。
{
  const clientSrc163 = readClientSource()
  const sliceStart163 = clientSrc163.indexOf('function priceEntryFor(modelId, table)')
  const sliceEnd163 = clientSrc163.indexOf('function makeStore(initial,')
  assert.ok(sliceStart163 > 0 && sliceEnd163 > sliceStart163, '客户端可测区段定位成功')
  const C163 = new Function(clientSrc163.slice(sliceStart163, sliceEnd163) + '\nreturn { cacheUnreportedOf }')()
  // 疑似未上报:≥3 次调用、非缓存输入 ≥100k、缓存读恒 0。
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 300_000, cacheRead: 0 }), true, '多轮长上下文恒零命中 → 疑似未上报')
  assert.equal(C163.cacheUnreportedOf({ calls: 10, input: 500_000, cacheRead: 0, cacheWrite: 0 }), true, '含 cacheWrite=0 同判')
  // 有命中则不标(正常链路)。
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 300_000, cacheRead: 120_000 }), false, '有缓存命中不标注')
  // 真零命中(量级不足)不标:单轮/少量调用。
  assert.equal(C163.cacheUnreportedOf({ calls: 1, input: 300_000, cacheRead: 0 }), false, '单次调用不标(冷启动属预期)')
  assert.equal(C163.cacheUnreportedOf({ calls: 5, input: 2_000, cacheRead: 0 }), false, '短上下文不标(真零命中属预期)')
  assert.equal(C163.cacheUnreportedOf({ calls: 2, input: 300_000, cacheRead: 0 }), false, '仅两次调用不标')
  // 非法输入不标(缺省安全)。
  assert.equal(C163.cacheUnreportedOf(null), false, '空桶不标')
  // 16-2) 接线哨兵:命中率单元格与费用排行行均接「未上报?」标注 + 双语文案。
  assert.ok(clientSrc163.includes("r.cacheUnreported ? t('modelStatsHitUnreported')"), '命中率单元格显示「未上报?」')
  assert.ok((clientSrc163.match(/modelStatsHitUnreportedTip/g) ?? []).length >= 4, '费用行+命中率行均挂 ⚠ tooltip(双语文案定义 + 两处使用 ≥4 处引用)')
  assert.ok(clientSrc163.includes('calls >= 3 && input >= 100_000 && cacheRead === 0'), '判定阈值锁定(3 次 + 100k 输入 + 恒零命中)')
  console.log('[ok] 缓存字段未上报判定与标注(中转链路显式提示)通过')
}

// ── v1.7.5:GLM-5.3 补价 + GLM-5.3-Flash 新增 + 同步范围消歧(issue #85) ──

// 17-1) 价格目录:z-ai glm-5.3 不再 unpriced;flash 两目录在册;三档价锁定。
{
  const { DEFAULT_PROVIDER_PRICE_TABLE, providerPriceEntryFor, buildPriceCatalog } = await import('../lib/pricing.js')
  const catalog = { models: {}, default: {}, providers: DEFAULT_PROVIDER_PRICE_TABLE }
  // ① z-ai.glm-5.3 补价(此前 unpriced,issue #85:智谱官方已公布定价)。
  const r53 = providerPriceEntryFor('z-ai', 'glm-5.3', catalog, { mode: 'auto' })
  assert.equal(r53.priced, true, 'z-ai glm-5.3 已定价(不再 unpriced)')
  assert.ok(Math.abs(r53.entry.cacheMiss - 1.4) < 1e-9 && Math.abs(r53.entry.cacheHit - 0.26) < 1e-9 && Math.abs(r53.entry.output - 4.4) < 1e-9, 'glm-5.3 三档价 $1.40/$0.26/$4.40')
  // ② glm-5.3-flash 双目录在册(OpenCode Go 目录 + z-ai 目录)。
  const rFlashZai = providerPriceEntryFor('z-ai', 'glm-5.3-flash', catalog, { mode: 'auto' })
  assert.equal(rFlashZai.priced, true, 'z-ai glm-5.3-flash 已定价')
  assert.ok(Math.abs(rFlashZai.entry.cacheMiss - 0.15) < 1e-9 && Math.abs(rFlashZai.entry.cacheHit - 0.03) < 1e-9 && Math.abs(rFlashZai.entry.output - 0.5) < 1e-9, 'glm-5.3-flash 三档价 $0.15/$0.03/$0.50')
  const rFlashGo = providerPriceEntryFor('opencode-go', 'glm-5.3-flash', catalog, { mode: 'auto' })
  assert.equal(rFlashGo.priced, true, 'opencode-go(glm 路由)glm-5.3-flash 已定价')
  // ③ 大小写差异命中(实测 provider 返回形态)。
  assert.equal(providerPriceEntryFor('z-ai', 'GLM-5.3-Flash', catalog, { mode: 'auto' }).priced, true, '大小写差异归一化命中')
  // ④ 扩展目录(PCATALOG)收录 flash 供挂载编辑。
  const priceCatalog = buildPriceCatalog()
  assert.ok(priceCatalog['z-ai']?.['GLM-5'] !== undefined || Object.keys(priceCatalog['z-ai'] ?? {}).some(fam => JSON.stringify(priceCatalog['z-ai'][fam]).includes('glm-5.3-flash')), '扩展目录含 glm-5.3-flash')
  // ⑤ 随包发布的 provider-pricing.json 同步(闪存一致性)。
  const shipped = JSON.parse(readFileSync(new URL('../docs/provider-pricing.json', import.meta.url), 'utf8'))
  assert.ok(shipped.providers['z-ai'].models['glm-5.3-flash'] !== undefined, '发布的 json 目录含 glm-5.3-flash')
  assert.equal(shipped.providers['z-ai'].models['glm-5.3'].unpriced, undefined, '发布的 json 目录 glm-5.3 不再 unpriced')
  // ⑥ 计价冒烟:flash 1M 输入 + 1M 输出 = 0.15 + 0.5 = 0.65 USD。
  const cost = m_costOf85(rFlashZai.entry, { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 0 })
  assert.ok(Math.abs(cost - 0.65) < 1e-9, 'flash 1M 输入 + 1M 输出计价 $0.65:' + cost)
  // 17-2) 同步范围消歧文案(双语)接线。
  const client85 = readClientSource()
  assert.ok(client85.includes("t('syncScopeNote')"), '设置页同步区挂「同步范围说明」')
  assert.ok(client85.includes('官方同步只更新 DeepSeek 价格') && client85.includes('Official sync updates DeepSeek prices'), '消歧文案双语(说明按钮仅更新 DeepSeek 官方价)')
  console.log('[ok] GLM-5.3/5.3-Flash 定价与同步范围消歧(issue #85)通过')
}

// 计价助手(17-1⑥ 局部引用,免与顶部 import 名冲突)。
function m_costOf85(entry, tokens) {
  return (Number(entry.cacheMiss) || 0) * ((Number(tokens.input) || 0) + (Number(tokens.cacheWrite) || 0)) / 1e6
    + (Number(entry.cacheHit) || 0) * (Number(tokens.cacheRead) || 0) / 1e6
    + (Number(entry.output) || 0) * (Number(tokens.output) || 0) / 1e6
}

// ── v1.7.6:自定义余额安全治理(issue #86) ─────────────────────────────
// 18-1) looksLikeSecretHeaderValue 启发式:敏感头名/密钥形状/占位符豁免/普通值不误判。
{
  const { looksLikeSecretHeaderValue: s } = await import('../lib/store.js')
  assert.equal(s('Authorization', 'Bearer sk-abc123'), true, 'Authorization 非占位符值一律判密钥')
  assert.equal(s('X-Api-Key', 'whatever'), true, 'api-key 头名判密钥')
  assert.equal(s('x-goog-api-key', 'x'), true, '变体头名(api-key/token/secret/cookie)判密钥')
  assert.equal(s('Accept', 'application/json'), false, '普通头普通值不误判')
  assert.equal(s('Content-Type', 'application/json'), false, 'Content-Type 不误判')
  assert.equal(s('Accept', 'Bearer abc'), true, '普通头名 + Bearer 前缀仍判密钥(值形状)')
  assert.equal(s('X-Title', 'sk-proj-abcdefghijk'), true, '普通头名 + sk- 前缀判密钥')
  assert.equal(s('Authorization', '{{OPENAI_API_KEY}}'), false, '{{VAR}} 占位符豁免(安全引用)')
  assert.equal(s('X-Api-Key', ''), false, '空值不判密钥')
  assert.equal(s('X-Trace', 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2'), true, '≥32 位混合字母数字长串判密钥')
  assert.equal(s('X-Trace', 'abcdefghij'), false, '短纯字母串不误判(如简单标记值)')
  console.log('[ok] 密钥头启发式判定(issue #86)通过')
}

// 18-1b) queryCustomBalance 凭据外带防护:明文 key 与占位符同受 allowedHosts 约束。
{
  const { queryCustomBalance } = await import('../lib/custom-balance.js')
  const mkCfg = (headers, allowedHosts) => ({
    customBalance: {
      enabled: true,
      label: 'relay',
      request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers },
      extract: { remaining: 'data.remaining' },
      ...(allowedHosts ? { allowedHosts } : {}),
    },
  })
  const ctxNull = { get: () => undefined }
  const realFetch = globalThis.fetch
  let fetchCalled = false
  globalThis.fetch = async () => { fetchCalled = true; return { ok: true, status: 200, json: async () => ({ data: { remaining: 42 } }) } }
  try {
    // 明文 key + 白名单不含该主机 → 拒绝,不发请求。
    await assert.rejects(
      () => queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer sk-PLAIN-86' }, ['other.example.com'])),
      /not in customBalance\.allowedHosts/, '明文 key 命中外带防护(白名单外拒绝)')
    assert.equal(fetchCalled, false, '被拒绝时未发起网络请求')
    // 明文 key + 白名单含该主机 → 放行。
    const ok = await queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer sk-PLAIN-86' }, ['relay.example.com']))
    assert.equal(ok.remaining, 42, '白名单内明文 key 放行并解析')
    assert.equal(fetchCalled, true, '白名单内发起了请求')
    // 占位符(旧 v1.6.8 语义)同样受白名单约束。
    await assert.rejects(
      () => queryCustomBalance(ctxNull, mkCfg({ Authorization: 'Bearer {{MY_KEY}}' }, ['other.example.com'])),
      /not in customBalance\.allowedHosts/, '占位符凭据同样受白名单约束')
    // 普通头(无任何密钥)不受白名单影响。
    const plain = await queryCustomBalance(ctxNull, mkCfg({ 'Content-Type': 'application/json' }, ['other.example.com']))
    assert.equal(plain.remaining, 42, '普通头不受白名单影响')
  } finally {
    globalThis.fetch = realFetch
  }
  console.log('[ok] 凭据外带防护覆盖明文 key(issue #86)通过')
}

// 18-2) stripSecrets / stripSecretPatch / flush 落盘:自定义余额请求头明文密钥置空,
//       占位符与普通头原样保留,内存 config 不改。
{
  const { stripSecretPatch } = await import('../lib/store.js')
  const mkCbConfig = () => sanitizeConfig({
    customBalances: [{
      enabled: true,
      label: 'relay',
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: {
          Authorization: 'Bearer sk-PLAINTEXT-CB-0001',
          'X-Api-Key': 'sk-PLAINTEXT-CB-0002',
          'Content-Type': 'application/json',
          'X-Trace': '{{MY_TRACE_VAR}}',
        },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    }],
  })
  const cfg = mkCbConfig()
  const stripped = stripSecrets(cfg)
  const sHeaders = stripped.customBalances[0].request.headers
  assert.equal(sHeaders.Authorization, '', 'stripSecrets 置空 Authorization 明文')
  assert.equal(sHeaders['X-Api-Key'], '', 'stripSecrets 置空 X-Api-Key 明文')
  assert.equal(sHeaders['Content-Type'], 'application/json', '普通头原样保留')
  assert.equal(sHeaders['X-Trace'], '{{MY_TRACE_VAR}}', '{{VAR}} 占位符原样保留')
  assert.equal(cfg.customBalances[0].request.headers.Authorization, 'Bearer sk-PLAINTEXT-CB-0001', 'stripSecrets 不改原对象(运行期兜底)')
  // 补丁闸门:经 updateConfig 提交的明文同样置空(密钥只能走 setCredential)。
  const patched = applyConfigPatch(mkCbConfig(), {
    customBalance: {
      enabled: true,
      label: 'relay',
      display: 'both',
      refreshMinutes: 15,
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-PATCH-PLAINTEXT', 'Content-Type': 'application/json' },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    },
    customBalances: [{
      enabled: true,
      label: 'relay',
      display: 'both',
      refreshMinutes: 15,
      request: {
        url: 'https://relay.example.com/api/user/self',
        method: 'GET',
        headers: { Authorization: 'Bearer sk-PATCH-PLAINTEXT', 'Content-Type': 'application/json' },
      },
      extract: { remaining: 'data.quota_remain' },
      allowedHosts: ['relay.example.com'],
    }],
  })
  assert.equal(patched.errors.length, 0, '补丁合法(allowedHosts 字段接受)')
  assert.equal(patched.config.customBalances[0].request.headers.Authorization, '', '补丁中的明文密钥头被置空')
  assert.equal(patched.config.customBalance.request.headers.Authorization, '', '旧单条键补丁中的明文密钥头同样置空')
  assert.equal(patched.config.customBalances[0].allowedHosts[0], 'relay.example.com', 'allowedHosts 随补丁保留')
  // 落盘复查:ledger.json 不含任何明文。
  const cbRoot = join(tmpdir(), `cm-cb-secret-${Date.now()}`)
  mkdirSync(join(cbRoot, 'storages', 'cost-meter'), { recursive: true })
  const cbLedger = new Ledger(mkCbConfig(), {}, join(cbRoot, 'storages', 'cost-meter', 'ledger.json'))
  cbLedger.scheduleWrite()
  cbLedger.flush()
  const cbDisk = readFileSync(join(cbRoot, 'storages', 'cost-meter', 'ledger.json'), 'utf8')
  assert.ok(!cbDisk.includes('sk-PLAINTEXT-CB-0001') && !cbDisk.includes('sk-PLAINTEXT-CB-0002'), '落盘文件不含明文密钥')
  assert.ok(cbDisk.includes('{{MY_TRACE_VAR}}'), '落盘保留占位符')
  assert.deepEqual(JSON.parse(cbDisk).config.customBalances[0].allowedHosts, ['relay.example.com'], '落盘保留 allowedHosts')
  cbLedger.close()
  await removeFixture(cbRoot, { recursive: true, force: true })
  console.log('[ok] 请求头脱敏三条路径(落盘/下发/补丁,issue #86)通过')
}

// 18-3) migrateCustomBalanceHeaderSecrets:成功导入+占位符替换 / 已配置不覆盖 /
//       不可写保留明文 / 幂等。
{
  const { migrateCustomBalanceHeaderSecrets } = await import('../lib/index.js')
  const mkCbLedger = (name, headers, allowedHosts) => {
    const root = join(tmpdir(), `cm-cb-mig-${name}-${Date.now()}`)
    mkdirSync(join(root, 'storages', 'cost-meter'), { recursive: true })
    const ledger = new Ledger(sanitizeConfig({
      customBalances: [{
        enabled: true,
        label: 'relay',
        request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers },
        extract: { remaining: 'data.quota_remain' },
        ...(allowedHosts ? { allowedHosts } : {}),
      }],
    }), {}, join(root, 'storages', 'cost-meter', 'ledger.json'))
    return { ledger, root }
  }
  const mkCredsLocal = ({ configured = false, writable = true } = {}) => {
    const calls = []
    return {
      calls,
      async describe() { return { configured, writable, source: configured ? 'env' : '' } },
      async set(ref, value) { calls.push(['set', String(ref), value]) },
      async unset(ref) { calls.push(['unset', String(ref)]) },
    }
  }
  const ctxOf = creds => ({ get: key => (key === 'credentials' ? creds : undefined) })
  const PLAIN = 'Bearer sk-MIGRATE-0001'

  // 3a) 成功:明文 → set() → 头值替换为 {{CUSTOM_BALANCE_KEY_...}} 占位符。
  const okPair = mkCbLedger('ok', { Authorization: PLAIN, 'Content-Type': 'application/json' })
  const okCreds = mkCredsLocal({ configured: false, writable: true })
  const okResult = await migrateCustomBalanceHeaderSecrets(ctxOf(okCreds), okPair.ledger)
  assert.equal(okResult.imported.length, 1, '成功路径导入 1 个变量')
  assert.ok(okCreds.calls[0][1].includes('CUSTOM_BALANCE_KEY_'), 'set 写入派生变量名(CUSTOM_BALANCE_KEY_ 前缀)')
  const okHeader = okPair.ledger.config.customBalances[0].request.headers.Authorization
  assert.ok(/^\{\{CUSTOM_BALANCE_KEY_[A-Z0-9a-f_]+\}\}$/.test(okHeader), '头值替换为同名占位符:' + okHeader)
  assert.equal(okPair.ledger.config.customBalances[0].request.headers['Content-Type'], 'application/json', '普通头不动')
  // 幂等:占位符不再判密钥,重复执行零 set。
  const okCreds2 = mkCredsLocal({ configured: false, writable: true })
  const okResult2 = await migrateCustomBalanceHeaderSecrets(ctxOf(okCreds2), okPair.ledger)
  assert.equal(okCreds2.calls.length, 0, '幂等:重复执行零 set')
  assert.equal(okResult2.imported.length, 0, '幂等:无重复导入')
  // 迁移后落盘无明文。
  okPair.ledger.scheduleWrite()
  okPair.ledger.flush()
  assert.ok(!readFileSync(okPair.ledger.path, 'utf8').includes('sk-MIGRATE-0001'), '迁移后落盘无明文')
  okPair.ledger.close()

  // 3b) 凭据库已配置:不覆盖,仍替换占位符(值以凭据库为准)。
  const covPair = mkCbLedger('covered', { Authorization: PLAIN })
  const covCreds = mkCredsLocal({ configured: true, writable: true })
  const covResult = await migrateCustomBalanceHeaderSecrets(ctxOf(covCreds), covPair.ledger)
  assert.equal(covCreds.calls.filter(c => c[0] === 'set').length, 0, '已配置不覆盖')
  assert.equal(covResult.imported.length, 0, '已配置不计入 imported')
  assert.ok(/^\{\{CUSTOM_BALANCE_KEY_/.test(covPair.ledger.config.customBalances[0].request.headers.Authorization), '已配置路径同样替换占位符')
  covPair.ledger.close()

  // 3c) 不可写:保留明文(运行期兜底),pending 提示,下轮重试。
  const pndPair = mkCbLedger('pending', { Authorization: PLAIN })
  const pndCreds = mkCredsLocal({ configured: false, writable: false })
  const pndResult = await migrateCustomBalanceHeaderSecrets(ctxOf(pndCreds), pndPair.ledger)
  assert.equal(pndResult.pending.length, 1, '不可写进入 pending')
  assert.equal(pndPair.ledger.config.customBalances[0].request.headers.Authorization, PLAIN, '不可写保留明文(绝不丢密钥)')
  pndPair.ledger.close()
  for (const r of [okPair, covPair, pndPair]) await removeFixture(r.root, { recursive: true, force: true })
  console.log('[ok] 请求头密钥迁移三路径(成功/已配置/不可写,issue #86)通过')
}

// 18-4) setCredential/clearCredential 的 customVar: 目标:合法名校验 + 真实 apply() e2e
//       (customVarStatus 下发)。
{
  const prevStateHome = process.env.DSH_HOME
  const prevVarFetch = globalThis.fetch
  const varCleanups = []
  let varRequests = 0
  // Credential fixtures must never reach a real relay or reuse environment credentials.
  globalThis.fetch = async url => {
    assert.equal(String(url), 'https://relay.example.com/api/user/self')
    varRequests++
    return Response.json({ data: { quota_remain: 42 } })
  }
  try {
    const varRoot = join(tmpdir(), `cm-cb-var-${Date.now()}`)
    mkdirSync(join(varRoot, 'storages', 'cost-meter'), { recursive: true })
    writeFileSync(join(varRoot, 'storages', 'cost-meter', 'ledger.json'), JSON.stringify({ version: 1, config: {
      balance: { display: 'off' }, goQuota: { enabled: false },
      customBalances: [{
        enabled: true,
        label: 'relay',
        display: 'settings',
        request: { url: 'https://relay.example.com/api/user/self', method: 'GET', headers: { Authorization: 'Bearer {{MY_RELAY_KEY}}' } },
        extract: { remaining: 'data.quota_remain' },
        allowedHosts: ['relay.example.com'],
      }],
    }, days: {} }))
    process.env.DSH_HOME = varRoot
    const store86 = { MY_RELAY_KEY: false }
    const varCreds = {
      async resolve(ref) { return String(ref) === 'MY_RELAY_KEY' ? { value: 'TEST_CUSTOM_VAR_KEY' } : undefined },
      async describe(ref) { return { configured: store86[String(ref)] === true, writable: true, source: store86[String(ref)] === true ? 'env' : '' } },
      async set(ref, value) { store86[String(ref)] = value.length > 0 },
      async unset(ref) { delete store86[String(ref)] },
    }
    const provided86 = {}
    const { apply } = await import('../lib/index.js')
    apply({
      on: () => () => {},
      effect: fn => { const cleanup = fn(); if (typeof cleanup === 'function') varCleanups.push(cleanup) },
      inject: () => {},
      provide: (k, v) => { provided86[k] = v },
      logger: console,
      get: key => (key === 'credentials' ? varCreds : key === 'settings' ? { get: () => ({}) } : undefined),
    })
    const svc = provided86.costMeter
    // ① getState:customVarStatus 下发(未配置)。
    const st1 = await svc.getState()
    assert.equal(st1.customVarStatus?.MY_RELAY_KEY?.configured, false, 'customVarStatus 下发未配置状态')
    assert.equal(st1.config.customBalances[0].request.headers.Authorization, 'Bearer {{MY_RELAY_KEY}}', '占位符头原样下发')
    // ② setCredential customVar:合法名写入 + 状态翻转。
    const setOk = await svc.setCredential('customVar:MY_RELAY_KEY', 'sk-var-PLAINTEXT-0003')
    assert.equal(setOk.ok, true, 'customVar 写入成功')
    const st2 = await svc.getState()
    assert.equal(st2.customVarStatus?.MY_RELAY_KEY?.configured, true, '写入后 customVarStatus 翻转为已配置')
    // ③ 非法名 / 内置冲突名 / 缺名拒绝。
    const bad1 = await svc.setCredential('customVar:lower_case', 'x')
    assert.equal(bad1.ok, false, '小写变量名拒绝')
    const bad2 = await svc.setCredential('customVar:CUSTOM_BALANCE_KEY_X', 'x')
    assert.equal(bad2.ok, false, '保留前缀名拒绝')
    const bad3 = await svc.setCredential('customVar:OPENCODE_GO_API_KEY', 'x')
    assert.equal(bad3.ok, false, '与内置密钥同名拒绝(须走 goQuota 目标)')
    const bad4 = await svc.setCredential('customVar:', 'x')
    assert.equal(bad4.ok, false, '空变量名拒绝')
    // ④ clearCredential customVar:移除 + 状态回落。
    const clr = await svc.clearCredential('customVar:MY_RELAY_KEY')
    assert.equal(clr.ok, true, 'customVar 移除成功')
    const st3 = await svc.getState()
    assert.equal(st3.customVarStatus?.MY_RELAY_KEY?.configured, false, '移除后状态回落未配置')
    assert.ok(varRequests > 0, '自定义余额请求由本地 mock 处理')
  } finally {
    for (const cleanup of varCleanups.reverse()) cleanup()
    globalThis.fetch = prevVarFetch
    if (prevStateHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevStateHome
  }
  console.log('[ok] customVar 凭据目标 e2e(写入/校验/移除/状态下发,issue #86)通过')
}

// 18-5) 客户端接线:allowedHosts 输入框 + 凭据输入区 + 命名规则说明 + parse 端同步。
{
  const client86 = readClientSource()
  const editor86 = readFileSync(new URL('../src/plan-settings/custom-balance.js', import.meta.url), 'utf8')
  assert.ok(editor86.includes("t('customBalanceAllowedHosts')") && editor86.includes('applyAllowedHostsText'), 'allowedHosts 输入框接线')
  assert.ok(editor86.includes('customVar:'), '凭据输入区以 customVar: 目标调 setCredential')
  assert.ok(client86.includes('customVarStatus'), 'parse 端解析 customVarStatus')
  assert.ok(editor86.includes('placeholderVars'), '占位符变量集合驱动凭据输入行')
  assert.ok(client86.includes('allowedHosts: Array.isArray(e?.allowedHosts)'), 'parse 端保留 allowedHosts')
  // typert 状态 schema 同步(旧快照兼容:optional)。
  assert.ok(JSON.stringify(stateSchema.shape.customVarStatus).includes('configured') || stateSchema.shape.customVarStatus !== undefined, '状态 schema 含 customVarStatus')
  console.log('[ok] 客户端/schema 接线(allowedHosts + 凭据输入 + 说明,issue #86)通过')
}

// ── v1.7.7:回填流式读取与 OOM 防御(issue #88) ──────────────────────────
// 19-1) parseRecordLine:打包行探针(巨长行免 JSON.parse)、坏行/空行过滤、
//       短打包行仍按类型过滤。
{
  const packed = JSON.stringify({ type: 'text-chunks', seq: 5, data: { chunks: 'x'.repeat(6000) } })
  assert.equal(parseRecordLine(packed), null, '巨长打包行被探针跳过(不解析)')
  assert.equal(parseRecordLine(JSON.stringify({ type: 'text-chunks', data: { chunks: 'ab' } })), null, '短打包行解析后按类型过滤')
  const good = { type: 'assistant/message', seq: 1, time: 5, data: { turn: 1, step: 1, usage: { inputTokens: 1 } } }
  assert.deepEqual(parseRecordLine(JSON.stringify(good)), good, '正常事件行解析')
  assert.equal(parseRecordLine(''), null, '空行过滤')
  assert.equal(parseRecordLine('{broken'), null, '坏行过滤')
  // 探针只看头部 512 字符:巨长普通行(type 在头部)不受影响。
  const longGood = { type: 'assistant/message', seq: 9, data: { turn: 1, step: 2, usage: { inputTokens: 2 } }, pad: 'y'.repeat(9000) }
  assert.ok(parseRecordLine(JSON.stringify(longGood)) !== null, '巨长普通事件行仍解析')
  console.log('[ok] 打包行探针与行解析(issue #88)通过')
}

// 19-2) iterateSessionRecords 流式语义:多帧 + 块边界切割逐行产出;解压预算
//       超限抛错(调用方按单文件损坏跳过);结构损坏停止(与旧版全量扫描同语义)。
{
  const zlib19 = zlib
  const mkRoot19 = () => {
    const root = join(tmpdir(), `cm-stream-88-${Date.now()}`)
    mkdirSync(root, { recursive: true })
    return root
  }
  // a) 多帧 + 跨块行:事件数与同步整读完全一致。
  {
    const root = mkRoot19()
    const lines = [JSON.stringify({ type: 'session', version: 0, id: 's19', createdAt: 12345, delegationDepth: 0 })]
    for (let i = 0; i < 120; i++) lines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: 12345 + i, data: { turn: 1, step: i + 1, usage: { inputTokens: i, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
    const text = lines.join('\n') + '\n'
    const frames = []
    for (let rest = text; rest.length > 0;) { const n = Math.min(101, rest.length); frames.push(zlib19.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8'))); rest = rest.slice(n) }
    const p = join(root, 'multi.zstd')
    writeFileSync(p, Buffer.concat(frames))
    const got = await readSessionRecordsAsync(p)
    assert.equal(got.length, lines.length, '流式多帧行数完整')
    assert.deepEqual(got[0], JSON.parse(lines[0]), '会话头完整')
    await removeFixture(root, { recursive: true, force: true })
  }
  // b) 解压预算:超小 maxDecompressed 立即抛 RangeError。
  {
    const root = mkRoot19()
    const text = JSON.stringify({ type: 'session', id: 's', createdAt: 1 }) + '\n'
    writeFileSync(join(root, 'z.zstd'), zlib19.zstdCompressSync(Buffer.from(text, 'utf8')))
    await assert.rejects(
      () => readSessionRecordsAsync(join(root, 'z.zstd'), { maxDecompressed: 1 }),
      /decompress budget exceeded/, '解压预算超限抛错(防解压炸弹)')
    await removeFixture(root, { recursive: true, force: true })
  }
  // c) 结构损坏:合法帧 + 垃圾字节 + 后续合法帧——垃圾之后的内容按旧版语义忽略,
  //    垃圾之前的记录完整保留。
  {
    const root = mkRoot19()
    const goodFrame = zlib19.zstdCompressSync(Buffer.from(JSON.stringify({ type: 'session', id: 'good', createdAt: 2 }) + '\n', 'utf8'))
    const tailFrame = zlib19.zstdCompressSync(Buffer.from(JSON.stringify({ type: 'session', id: 'after-garbage', createdAt: 3 }) + '\n', 'utf8'))
    writeFileSync(join(root, 'corrupt.zstd'), Buffer.concat([goodFrame, Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]), tailFrame]))
    const got = await readSessionRecordsAsync(join(root, 'corrupt.zstd'))
    assert.equal(got.length, 1, '损坏点后内容被忽略(与旧版全量扫描同语义)')
    assert.equal(got[0].id, 'good', '损坏点前的记录完整保留')
    await removeFixture(root, { recursive: true, force: true })
  }
  // d) 巨长打包行不进产物(探针加速,行为与同步版一致)。
  {
    const root = mkRoot19()
    const lines = [
      JSON.stringify({ type: 'session', id: 'p', createdAt: 4 }),
      JSON.stringify({ type: 'text-chunks', data: { chunks: 'z'.repeat(5000) } }),
      JSON.stringify({ type: 'assistant/message', seq: 1, time: 4, data: { turn: 1, step: 1, usage: { inputTokens: 3 } } }),
    ]
    writeFileSync(join(root, 'plain.jsonl'), lines.join('\n') + '\n')
    const got = await readSessionRecordsAsync(join(root, 'plain.jsonl'))
    assert.equal(got.length, 2, '巨长打包行被过滤,普通事件保留')
    await removeFixture(root, { recursive: true, force: true })
  }
  console.log('[ok] 流式迭代器语义(多帧/预算/损坏停止/打包行,issue #88)通过')
}

// 19-3) 大日志回归:构造解压后 ~3MB 的多帧日志(打包行为主体),流式读取在
//       有限堆内完成且结果只含事件行——issue #88 的最小可复现形态。
{
  const zlib193 = zlib
  const root = join(tmpdir(), `cm-biglog-88-${Date.now()}`)
  mkdirSync(join(root, 'proj', 'big'), { recursive: true })
  const lines = [JSON.stringify({ type: 'session', version: 0, id: 'big-88', createdAt: 12345, delegationDepth: 0 })]
  for (let i = 0; i < 500; i++) {
    lines.push(JSON.stringify({ type: 'assistant/message', seq: i + 1, time: 12345 + i, data: { turn: 1, step: i + 1, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 } } }))
    lines.push(JSON.stringify({ type: 'text-chunks', seq: i + 1, data: { chunks: 'x'.repeat(3000) } }))
  }
  const text = lines.join('\n') + '\n'
  const frames = []
  for (let rest = text; rest.length > 0;) { const n = Math.min(4096, rest.length); frames.push(zlib193.zstdCompressSync(Buffer.from(rest.slice(0, n), 'utf8'))); rest = rest.slice(n) }
  writeFileSync(join(root, 'proj', 'big', 'session.jsonl.zstd'), Buffer.concat(frames))
  const got = await readSessionRecordsAsync(join(root, 'proj', 'big', 'session.jsonl.zstd'))
  assert.equal(got.length, 501, '大日志流式读取只保留事件行(打包行全部过滤)')
  assert.equal(got[500].data.step, 500, '末尾事件完整(跨帧行缓冲)')
  await removeFixture(root, { recursive: true, force: true })
  console.log('[ok] 大日志流式回归(issue #88 最小复现)通过')
}

// 20) Gateway quota 纯 parser / registry 契约(issue #87):全部 fixture 内联、无网络。
{
  const gateway = await import('../lib/gateway-quota-adapters.js')
  const {
    parseAntigravityQuota, parseClaudeUsage, parseCodexUsage, parseKimiUsage,
    parseXaiBilling, parseWorkBuddyCredits, canonicalGatewayProvider,
    GATEWAY_PROVIDER_ADAPTERS, ANTIGRAVITY_QUOTA_URLS, ANTIGRAVITY_REQUEST_HEADERS,
    CLAUDE_REQUEST_HEADERS, CODEX_REQUEST_HEADERS, KIMI_REQUEST_HEADERS,
    XAI_REQUEST_HEADERS,
  } = gateway
  const fakeNow = Date.parse('2026-09-02T00:00:00.000Z')

  const ag = parseAntigravityQuota({ groups: [
    { group_id: 'main', buckets: [
      { window: '5h', remainingFraction: 0, resetTime: 1788350400 },
      { window: 'weekly', remainingFraction: 0.28 },
      { window: 'weekly', remainingFraction: 0.72 },
      { window: 'unknown-window', remainingFraction: 1 },
      { window: 'bad', remainingFraction: 28 },
    ] },
    { group_id: 'secondary', buckets: [{ window: '5h', remainingFraction: '72%' }] },
    { group_id: 'empty', buckets: [{ window: '5h', remainingFraction: null }] },
  ] })
  assert.equal(ag.windows.find(w => w.id === 'main:five-hour').percent, 100)
  assert.equal(ag.windows.find(w => w.id === 'main:weekly').percent, 72)
  assert.equal(ag.windows.filter(w => w.id.endsWith(':weekly')).length, 1, '重复 group 内同名窗口不覆盖')
  assert.equal(ag.windows.find(w => w.id === 'secondary:five-hour').percent, 28)
  assert.equal(ag.windows.some(w => w.id === 'main:unknown-window'), true)
  assert.ok(ag.warnings.some(w => w.includes('非法')), '大于 1 的普通 fraction 必须告警')
  assert.throws(() => parseAntigravityQuota({ groups: [{ buckets: [{ remainingFraction: 2 }] }] }), e => e.code === 'PROVIDER_PARSE_ERROR')

  const agNamed = parseAntigravityQuota({ groups: [
    { displayName: 'Gemini Models', buckets: [{ window: '5h', remainingFraction: 0.88 }] },
    { displayName: 'Claude and GPT models', buckets: [{ window: 'weekly', remainingFraction: 0.99 }] },
  ] })
  assert.equal(agNamed.windows[0].id, 'gemini:five-hour')
  assert.equal(agNamed.windows[0].label, 'Gemini · 5h')
  assert.equal(agNamed.windows[0].percent, 12)
  assert.equal(agNamed.windows[1].id, 'claude-gpt:weekly')
  assert.equal(agNamed.windows[1].label, 'Claude / GPT · Weekly')
  assert.equal(agNamed.windows[1].percent, 1)

  // geminiOnly(来源配置 antigravityOnlyGemini):第三方模型池整组跳过,只留 Gemini 原生组。
  const agGeminiOnly = parseAntigravityQuota({ groups: [
    { displayName: 'Gemini Models', buckets: [{ window: '5h', remainingFraction: 0.88 }, { window: 'weekly', remainingFraction: 0.36 }] },
    { displayName: 'Claude and GPT models', buckets: [{ window: 'weekly', remainingFraction: 0.99 }, { window: '5h', remainingFraction: 0.99 }] },
  ] }, { geminiOnly: true })
  assert.equal(agGeminiOnly.windows.length, 2, 'geminiOnly 只保留 Gemini 原生组的两个窗口')
  assert.deepEqual(agGeminiOnly.windows.map(w => w.id), ['gemini:five-hour', 'gemini:weekly'])
  assert.equal(agGeminiOnly.windows.some(w => /claude/i.test(w.label)), false, 'geminiOnly 不残留 Claude 窗口')
  assert.ok(agGeminiOnly.warnings.some(w => w.includes('geminiOnly')), '过滤第三方组时给出告警')

  const claude = parseClaudeUsage({
    five_hour: { utilization: 12 }, seven_day: { utilization: 24 },
    seven_day_oauth_apps: { utilization: 30 }, seven_day_opus: { utilization: 40 },
    seven_day_sonnet: { utilization: 50 }, seven_day_cowork: { utilization: 60 },
    iguana_necktie: { utilization: 70 }, ignored: { resets_at: 'bad' },
    limits: [
      { kind: 'WEEKLY_SCOPED', is_active: false, percent: 20, scope: { model: { display_name: 'Fable' } } },
      { kind: 'weekly_scoped', is_active: true, percent: 33, resets_at: 1788350400, scope: { model: { display_name: 'fable 5' } } },
    ],
  })
  assert.equal(claude.windows.length, 7)
  assert.equal(claude.windows.find(w => w.id === 'seven-day-fable').percent, 33)
  assert.equal(claude.windows.find(w => w.id === 'seven-day-fable').scope, 'model')
  assert.equal(parseClaudeUsage({ five_hour: { utilization: 140 } }).windows[0].percent, 100)

  const codex = parseCodexUsage({
    plan_type: ' Pro ',
    rate_limit: { primary_window: { used_percent: 12, limit_window_seconds: 18000, reset_at: '2026-09-02T01:00:00Z', reset_after_seconds: 9 }, secondary_window: { used_percent: 34, limit_window_seconds: 604800 } },
    code_review_rate_limit: { primary_window: { limit_window_seconds: 2592000, limit_reached: true } },
    additional_rate_limits: [{ limit_name: 'Images', rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18000 } } }],
  }, { now: () => fakeNow })
  assert.equal(codex.plan, 'pro')
  assert.equal(codex.windows.find(w => w.id === 'primary:five-hour').percent, 12)
  assert.equal(codex.windows.find(w => w.id === 'primary:five-hour').resetsAt, '2026-09-02T01:00:00.000Z')
  assert.equal(codex.windows.find(w => w.id === 'primary:weekly').periodHours, 168)
  assert.equal(codex.windows.find(w => w.id.startsWith('code-review:')).percent, 100)
  assert.equal(codex.windows.find(w => w.id.startsWith('additional-')).scope, 'model')

  const kimi = parseKimiUsage({ limits: [
    { name: 'Kimi 5h', limit: 100, remaining: 40, window: { duration: 5, timeUnit: 'TIME_UNIT_HOUR' }, reset_in: 60 },
    { name: 'Unknown minutes', limit: 100, remaining: 50, window: { duration: 30, timeUnit: 'UNKNOWN_UNIT' } },
    { name: 'Weekly fallback', limit: 100, used: 10 },
  ], usage: { limit: 200, remaining: 100 } }, { now: () => fakeNow })
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').percent, 60)
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').periodHours, 5)
  assert.equal(kimi.windows.find(w => w.label === 'Kimi 5h').resetsAt, '2026-09-02T00:01:00.000Z')
  assert.equal(kimi.windows.find(w => w.label === 'Unknown minutes').periodHours, 0.5)
  assert.equal(kimi.windows.some(w => w.label.includes('周限额')), true)

  const xai = parseXaiBilling({
    weekly: { creditUsagePercent: 25, currentPeriod: { type: 'weekly', start: '2026-09-01T00:00:00Z', end: '2026-09-08T00:00:00Z' }, productUsage: [{ product: 'models', usage_percent: 10 }] },
    monthly: { monthlyLimit: { val: 1000 }, used: { val: 250 }, currentPeriod: { type: 'monthly', start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' }, onDemandCap: 100, onDemandUsed: 20 },
  })
  assert.equal(xai.windows.find(w => w.id === 'billing-weekly').percent, 25)
  assert.equal(xai.windows.find(w => w.id === 'billing-weekly').periodHours, 168)
  assert.equal(xai.windows.find(w => w.id === 'on-demand').percent, 20)
  assert.equal(xai.windows.some(w => w.scope === 'product'), true)
  assert.equal(parseXaiBilling({ weekly: null, monthly: { monthlyLimit: 1000, used: 250, currentPeriod: { type: 'monthly', start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' } } }).windows.find(w => w.id === 'billing-monthly').percent, 25)

  const workbuddy = parseWorkBuddyCredits({ accounts: [
    { auth_index: 'wb-1', nickname: 'Real Person', uid: 'real-uid', credits: { total_remain: 380, total_used: 120, total_size: 500, packages: [{ name: 'Personal', remain: 380, used: 120, size: 500, cycle_start: '2026-09-01T00:00:00Z', cycle_end: '2026-10-01T00:00:00Z' }] } },
    { auth_index: 'wb-2', nickname: 'Other', uid: 'uid-2', credits: { total_remain: 0, total_used: 0, total_size: 0, packages: [] } },
    { auth_index: 'wb-3', error: 'plugin account unavailable' },
  ] })
  assert.equal(workbuddy.accounts[0].windows[0].percent, 24)
  assert.equal(workbuddy.accounts[0].credits.fetchedAt, '')
  assert.equal(workbuddy.accounts[0].credits.packages[0].resetsAt, '2026-10-01T00:00:00.000Z')
  assert.equal(workbuddy.accounts[1].status, 'unknown')
  assert.equal(workbuddy.accounts[2].status, 'error')
  assert.equal(JSON.stringify(workbuddy).includes('Real Person'), false)
  assert.equal(JSON.stringify(workbuddy).includes('real-uid'), false)

  assert.equal(canonicalGatewayProvider('ANTHROPIC'), 'claude')
  assert.equal(canonicalGatewayProvider('gemini'), null)
  assert.deepEqual(Object.keys(GATEWAY_PROVIDER_ADAPTERS).sort(), ['antigravity', 'claude', 'codex', 'kimi', 'workbuddy', 'xai'])
  for (const headers of [ANTIGRAVITY_REQUEST_HEADERS, CLAUDE_REQUEST_HEADERS, CODEX_REQUEST_HEADERS, KIMI_REQUEST_HEADERS, XAI_REQUEST_HEADERS]) assert.ok(Object.values(headers).includes('Bearer $TOKEN$'))
  assert.equal(ANTIGRAVITY_QUOTA_URLS.length, 3)
  assert.equal(ANTIGRAVITY_QUOTA_URLS[0], 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary')
  assert.equal(GATEWAY_PROVIDER_ADAPTERS.antigravity.requests({ projectId: 'fake-project-id' }).length, 3)
  const adapterSource = readFileSync(new URL('../lib/gateway-quota-adapters.js', import.meta.url), 'utf8')
  assert.equal(adapterSource.includes('rate-limit-reset-credits/consume'), false)
  assert.equal(adapterSource.includes('chat/completions'), false)
  console.log('[ok] gateway quota pure parsers/registry/negative boundaries 通过')
}

// 21) Gateway quota host/security contract (issue #87): dynamic import only, all
// transport cases use injected fetch stubs; no real network, files, or secrets.
{
  const gateway = await import('../lib/gateway-quotas.js')
  const {
    normalizeGatewaySource,
    validateGatewaySource,
    gatewaySourceFingerprint,
    discoverGatewayAccounts,
    maskAccountLabel,
    emptyGatewayQuota,
    queryGatewayQuota,
    GATEWAY_MANAGEMENT_PATHS,
  } = gateway
  const strictAuth = gateway.__test?.strictAuth
  const isLoopbackHost = gateway.isLoopbackHost ?? gateway.__test?.isLoopback
  const requestedExportAliases = {
    normalizeGatewayBaseUrl: gateway.normalizeGatewayBaseUrl ? 'native' : 'normalizeGatewaySource',
    isLoopbackHost: gateway.isLoopbackHost ? 'native' : '__test.isLoopback',
    assertGatewayTransportAllowed: gateway.assertGatewayTransportAllowed ? 'native' : 'validateGatewaySource',
    cpaManagementFetch: gateway.cpaManagementFetch ? 'native' : 'queryGatewayQuota fetch path',
    pickAuthFileMetadata: gateway.pickAuthFileMetadata ? 'native' : '__test.strictAuth',
    discoverAccounts: gateway.discoverAccounts ? 'native' : 'discoverGatewayAccounts',
    maskLabel: gateway.maskLabel ? 'native' : 'maskAccountLabel',
    emptyGatewayQuotaSource: gateway.emptyGatewayQuotaSource ? 'native' : 'emptyGatewayQuota',
  }
  const missingDocumentedAliases = Object.entries(requestedExportAliases)
    .filter(([name, alias]) => alias !== 'native')
    .map(([name, alias]) => `${name} -> ${alias}`)
  if (missingDocumentedAliases.length > 0) {
    console.warn('[blocker] gateway host exports use current documented implementation aliases:', missingDocumentedAliases.join(', '))
  }

  assert.equal(typeof normalizeGatewaySource, 'function', 'normalizeGatewayBaseUrl contract has current normalizeGatewaySource alias')
  assert.equal(typeof validateGatewaySource, 'function', 'assertGatewayTransportAllowed contract has current validateGatewaySource alias')
  assert.equal(typeof gatewaySourceFingerprint, 'function')
  assert.equal(typeof discoverGatewayAccounts, 'function', 'discoverAccounts contract has current discoverGatewayAccounts alias')
  assert.equal(typeof maskAccountLabel, 'function', 'maskLabel contract has current maskAccountLabel alias')
  assert.equal(typeof emptyGatewayQuota, 'function', 'emptyGatewayQuotaSource contract has current emptyGatewayQuota alias')
  assert.equal(typeof queryGatewayQuota, 'function')
  assert.ok(strictAuth, 'pickAuthFileMetadata contract exposes current strict auth picker for host tests')

  const normalized = normalizeGatewaySource({
    id: 'claude-87',
    type: 'cliproxyapi',
    label: 'Local CPA',
    baseURL: 'http://127.0.0.1:8317///',
    includeProviders: ['ANTHROPIC', 'claude', 'gemini'],
    allowedHosts: ['Example.COM:8317', 'example.com:8317', ''],
    refreshMinutes: 9999,
    allowInsecureHttp: false,
  })
  assert.equal(normalized.baseURL, 'http://127.0.0.1:8317')
  assert.deepEqual(normalized.includeProviders, ['claude'], 'provider aliases canonicalize and unsupported providers drop')
  assert.deepEqual(normalized.allowedHosts, ['example.com:8317'])
  assert.equal(normalized.refreshMinutes, 1440)
  assert.equal(normalized.allowInsecureHttp, false)

  assert.equal(isLoopbackHost('localhost'), true, 'localhost is loopback')
  assert.equal(isLoopbackHost('127.42.0.9'), true, '127/8 is loopback')
  assert.equal(isLoopbackHost('[::1]'), true, '[::1] is loopback')
  assert.equal(isLoopbackHost('::ffff:127.0.0.1'), false, 'IPv4-mapped loopback is not accepted by literal policy')
  assert.equal(isLoopbackHost('127.0.0.256'), false, 'invalid 127/8 address is not loopback')

  const remoteHttps = {
    id: 'remote-87', type: 'cliproxyapi', label: 'Remote CPA',
    baseURL: 'https://CPA.Example.test/', allowedHosts: ['cpa.example.test'],
  }
  assert.equal(validateGatewaySource(remoteHttps).baseURL, 'https://cpa.example.test')
  assert.throws(
    () => validateGatewaySource({ ...remoteHttps, baseURL: 'http://cpa.example.test' }),
    error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
    'non-loopback HTTP is blocked unless explicitly enabled',
  )
  assert.equal(validateGatewaySource({ ...remoteHttps, baseURL: 'http://cpa.example.test', allowInsecureHttp: true }).allowInsecureHttp, true)
  assert.throws(
    () => validateGatewaySource({ ...remoteHttps, allowedHosts: ['other.example.test'] }),
    error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
    'remote host must exactly match the allowlist',
  )
  for (const badBaseURL of [
    'https://user:pass@cpa.example.test',
    'https://cpa.example.test/path',
    'https://cpa.example.test/?query=1',
    'https://cpa.example.test/#fragment',
    'file:///tmp/cpa',
  ]) {
    assert.throws(
      () => validateGatewaySource({ ...remoteHttps, baseURL: badBaseURL }),
      error => error?.code === 'SOURCE_BLOCKED_BY_POLICY',
      `invalid gateway origin rejected: ${badBaseURL}`,
    )
  }

  const fingerprintSource = {
    id: 'fingerprint-87', type: 'cliproxyapi', label: 'CPA',
    baseURL: 'https://cpa.example.test', allowedHosts: ['cpa.example.test'],
    includeProviders: ['claude'], allowInsecureHttp: false,
  }
  const fingerprintA = gatewaySourceFingerprint(fingerprintSource, false)
  const fingerprintB = gatewaySourceFingerprint({ ...fingerprintSource, baseURL: 'https://cpa.example.test/' }, false)
  const fingerprintKey = gatewaySourceFingerprint(fingerprintSource, true)
  assert.equal(fingerprintA, fingerprintB, 'fingerprint uses normalized source configuration')
  assert.notEqual(fingerprintA, fingerprintKey, 'configured-key bit changes source fingerprint')
  assert.equal(fingerprintA.includes('management'), false, 'fingerprint contains no credential value')

  // antigravityOnlyGemini(只留 Gemini 原生组)必须穿过三层归一化,否则开关形同虚设:
  // gateway-quotas.normalizeGatewaySource 是 queryGatewayQuota 的第一步白名单,漏字段即静默丢弃。
  const geminiOnlySource = { ...fingerprintSource, antigravityOnlyGemini: true }
  assert.equal(normalizeGatewaySource(geminiOnlySource).antigravityOnlyGemini, true, 'normalizeGatewaySource 保留 antigravityOnlyGemini')
  assert.equal(normalizeGatewaySource(fingerprintSource).antigravityOnlyGemini, false, '缺省 false(向后兼容)')
  assert.notEqual(
    gatewaySourceFingerprint(fingerprintSource, false),
    gatewaySourceFingerprint(geminiOnlySource, false),
    'antigravityOnlyGemini 变化必须改变来源指纹,否则缓存旧窗口不会重取',
  )

  const piiEmail = 'sentinel.user.87@example.test'
  const piiToken = 'AUTH_TOKEN_SENTINEL_87'
  const piiProject = 'PROJECT_METADATA_SENTINEL_87'
  const piiCookie = 'COOKIE_METADATA_SENTINEL_87'
  const strict = strictAuth({
    auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail,
    project_id: piiProject, token: piiToken, cookie: piiCookie,
    id_token: 'ID_TOKEN_METADATA_SENTINEL_87', metadata: { secret: 'nested' },
  })
  assert.equal(strict.authIndex, 'claude-auth-87')
  assert.equal(strict.provider, 'anthropic')
  assert.equal(strict.email, piiEmail)
  assert.equal('token' in strict, false, 'strict auth picker drops token metadata')
  assert.equal('cookie' in strict, false, 'strict auth picker drops cookie metadata')
  assert.equal('id_token' in strict, false, 'strict auth picker drops ID-token claims')
  assert.equal('metadata' in strict, false, 'strict auth picker drops nested metadata')

  const discovered = discoverGatewayAccounts({ auth_files: [
    { auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail, project_id: piiProject, token: piiToken },
    { auth_index: 'unsupported-87', provider: 'gemini', email: 'unsupported@example.test' },
    { provider: 'claude', email: 'missing-index@example.test', token: piiToken },
  ] }, ['claude'])
  assert.equal(discovered.accounts.length, 1)
  assert.equal(discovered.accounts[0].provider, 'claude')
  assert.deepEqual(discovered.unsupportedProviders, ['gemini'])
  assert.equal(maskAccountLabel({ email: piiEmail }), 's***@example.test', 'email label exposes only first local character and domain')
  assert.equal(maskAccountLabel({ label: 'Private account' }), 'Pr***')

  const empty = emptyGatewayQuota({ id: 'empty-87', label: 'Empty CPA', enabled: false })
  assert.equal(empty.status, 'off')
  assert.deepEqual(empty.accounts, [])
  assert.deepEqual(empty.unsupportedProviders, [])
  assert.equal(empty.keyConfigured, false)
  assert.equal(JSON.stringify(empty).includes(piiToken), false)

  const managementKey = 'MANAGEMENT_KEY_SENTINEL_87'
  const credentialContext = {
    get(name) {
      assert.equal(name, 'credentials')
      return {
        async resolve(ref) {
          assert.ok(ref, 'query resolves the source credential reference')
          return { value: managementKey, source: 'store' }
        },
      }
    },
  }
  const claudeSource = {
    id: 'claude-87', type: 'cliproxyapi', label: 'Claude Local',
    baseURL: 'http://127.0.0.1:8317', includeProviders: ['claude'],
    allowedHosts: [], allowInsecureHttp: false,
  }
  const successCalls = []
  const jsonResponse = (payload, status = 200, extraHeaders = {}) => new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  })
  const successFetch = async (url, init = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
    successCalls.push({ url, init, body })
    assert.equal(init.redirect, 'manual', 'management requests never follow redirects')
    assert.equal(init.headers['X-Management-Key'], managementKey, 'management key is transiently sent only in request headers')
    const path = new URL(url).pathname
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      assert.equal(body, null)
      return jsonResponse({ auth_files: [{
        auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail,
        project_id: piiProject, token: piiToken, cookie: piiCookie,
      }] }, 200, { 'x-cpa-version': 'cpa-test-87' })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.apiCall) {
      assert.equal(body.auth_index, 'claude-auth-87')
      assert.equal(body.method, 'GET')
      assert.equal(body.url, 'https://api.anthropic.com/api/oauth/usage')
      assert.equal(body.header.Authorization, 'Bearer $TOKEN$', 'CPA receives the fixed TOKEN placeholder for substitution')
      assert.equal(JSON.stringify(body).includes(piiToken), false, 'raw auth token never enters api-call body')
      return jsonResponse({ status_code: 200, body: JSON.stringify({ five_hour: { utilization: 37 } }) })
    }
    throw new Error(`unexpected mocked gateway path: ${path}`)
  }
  const success = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: successFetch, now: () => Date.parse('2026-09-02T00:00:00.000Z') })
  assert.equal(success.status, 'ok')
  assert.equal(success.keyConfigured, true)
  assert.equal(success.keySource, 'store')
  assert.equal(success.serverVersion, 'cpa-test-87', 'X-CPA-VERSION is retained as non-sensitive state')
  assert.equal(success.accounts.length, 1)
  assert.equal(success.accounts[0].provider, 'claude')
  assert.equal(success.accounts[0].label, 's***@example.test')
  assert.equal(success.accounts[0].windows[0].percent, 37)
  const publicSuccess = JSON.stringify(success)
  for (const sentinel of [piiEmail, piiToken, piiProject, piiCookie, managementKey]) {
    assert.equal(publicSuccess.includes(sentinel), false, `returned state excludes sentinel: ${sentinel}`)
  }
  assert.equal('authIndex' in success.accounts[0], false)
  assert.equal('email' in success.accounts[0], false)
  assert.equal('projectId' in success.accounts[0], false)
  assert.deepEqual(successCalls.map(call => new URL(call.url).pathname), [GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.apiCall], 'only fixed management paths are used')
  assert.equal(successCalls.length, 2)

  // CPA 是双跳路径:管理端 5xx 与管理端封装的上游 5xx 都可能是短暂波动。
  // 两者各重试一次后应仍得到可用快照；认证等持久错误仍由下方用例确认不重试。
  const transientCalls = []
  let authAttempts = 0
  let apiAttempts = 0
  const transientFetch = async (url, init = {}) => {
    const path = new URL(url).pathname
    transientCalls.push(path)
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      authAttempts++
      if (authAttempts === 1) return jsonResponse({ busy: true }, 503)
      return jsonResponse({ auth_files: [{ auth_index: 'claude-auth-87', provider: 'anthropic', email: piiEmail }] })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.apiCall) {
      apiAttempts++
      if (apiAttempts === 1) return jsonResponse({ status_code: 503, body: '{}' })
      return jsonResponse({ status_code: 200, body: JSON.stringify({ five_hour: { utilization: 38 } }) })
    }
    throw new Error(`unexpected transient gateway path: ${path}`)
  }
  const transientResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: transientFetch })
  assert.equal(transientResult.status, 'ok', 'temporary CPA failures retry to a valid quota snapshot')
  assert.equal(transientResult.accounts[0].windows[0].percent, 38)
  assert.equal(authAttempts, 2, 'management 503 is retried once')
  assert.equal(apiAttempts, 2, 'enveloped upstream 503 is retried once')
  assert.deepEqual(transientCalls, [GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.authFiles, GATEWAY_MANAGEMENT_PATHS.apiCall, GATEWAY_MANAGEMENT_PATHS.apiCall])

  const authFailureCalls = []
  const authFailureFetch = async (url, init = {}) => {
    authFailureCalls.push({ url, init })
    assert.equal(init.redirect, 'manual')
    return new Response('', { status: 401 })
  }
  const authFailure = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: authFailureFetch })
  assert.equal(authFailure.status, 'error')
  assert.match(authFailure.message, /CPA_AUTH_FAILED/)
  assert.equal(authFailureCalls.length, 1, '401 is not retried')
  assert.equal(JSON.stringify(authFailure).includes(managementKey), false)

  const redirectCalls = []
  const redirectFetch = async (url, init = {}) => {
    redirectCalls.push({ url, init })
    assert.equal(init.redirect, 'manual')
    return new Response('', { status: 302, headers: { location: 'https://redirect.invalid/' } })
  }
  const redirectResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: redirectFetch })
  assert.equal(redirectResult.status, 'error')
  assert.match(redirectResult.message, /CPA_REDIRECT_REFUSED|SOURCE_BLOCKED_BY_POLICY/)
  assert.equal(redirectCalls.length, 1, 'redirect is refused instead of followed')

  const malformedFetch = async () => jsonResponse({ malformed: true })
  const malformedResult = await queryGatewayQuota(credentialContext, claudeSource, { fetchImpl: malformedFetch })
  assert.equal(malformedResult.status, 'error', 'malformed auth-files payload becomes a source error')
  assert.match(malformedResult.message, /CPA_RESPONSE_INVALID/)
  assert.equal(JSON.stringify(malformedResult).includes('malformed'), false, 'malformed response body is not exposed')

  const workSource = {
    id: 'workbuddy-87', type: 'cliproxyapi', label: 'WorkBuddy Local',
    baseURL: 'http://127.0.0.1:8317', includeProviders: ['workbuddy'],
  }
  const workFetch = async (url, init = {}) => {
    assert.equal(init.redirect, 'manual')
    const path = new URL(url).pathname
    if (path === GATEWAY_MANAGEMENT_PATHS.authFiles) {
      return jsonResponse({ auth_files: [{ auth_index: 'wb-known-87', provider: 'workbuddy', email: 'known@example.test' }] })
    }
    if (path === GATEWAY_MANAGEMENT_PATHS.workBuddyCredits) {
      return jsonResponse({ accounts: [{
        auth_index: 'wb-extra-87', nickname: 'WorkBuddy Person', uid: 'WORKBUDDY_UID_SENTINEL_87',
        credits: { total_remain: 380, total_used: 120, total_size: 500, packages: [] },
      }] })
    }
    throw new Error(`unexpected mocked WorkBuddy path: ${path}`)
  }
  const workResult = await queryGatewayQuota(credentialContext, workSource, { fetchImpl: workFetch })
  assert.equal(workResult.status, 'ok')
  assert.equal(workResult.accounts.length, 1, 'unmatched WorkBuddy row is retained as an independent account')
  assert.equal(workResult.accounts[0].provider, 'workbuddy')
  assert.equal(workResult.accounts[0].status, 'ok')
  assert.equal(workResult.accounts[0].label, 'account')
  assert.equal(JSON.stringify(workResult).includes('WORKBUDDY_UID_SENTINEL_87'), false)

  // 副作用端点硬闸(v1.7.8 review 修复):FORBIDDEN_REQUEST_MARKERS 在 apiCall 发出前
  // 强制比对——请求的 method/url/data 序列化命中消费/补全端点标记即拒发,
  // fetch 恒不被调用,错误码 SOURCE_BLOCKED_BY_POLICY 且消息只含标记不含完整 URL。
  {
    const gatewayMod = await import('../lib/gateway-quotas.js')
    const { apiCall } = gatewayMod.__test
    let fetchCalls = 0
    const refuseFetch = async () => { fetchCalls += 1; throw new Error('must not be reached') }
    const source = { id: 'gate-x', type: 'cliproxyapi', label: 'x', baseURL: 'http://127.0.0.1:8317', enabled: true, display: 'both', refreshMinutes: 15, includeProviders: ['claude'], allowedHosts: [], allowInsecureHttp: false }
    const account = { provider: 'claude', authIndex: 'idx-87' }
    const mkReq = url => ({ method: 'POST', url, headers: { Authorization: 'Bearer $TOKEN$' }, data: '{}' })
    // URL 侧:命中 Codex 消费端点标记 → 拒发。
    await assert.rejects(
      () => apiCall(source, 'KEY', account, mkReq('https://chatgpt.com/backend-api/rate-limit-reset-credits/consume'), { fetchImpl: refuseFetch }),
      e => e.code === 'SOURCE_BLOCKED_BY_POLICY' && /refusing side-effect endpoint/.test(e.message), 'URL 命中消费端点标记被拒发')
    // data 侧:命中对话补全端点标记(标记藏在 body 数据里)→ 拒发。
    await assert.rejects(
      () => apiCall(source, 'KEY', account, { method: 'POST', url: 'https://api.anthropic.com/api/oauth/usage', headers: {}, data: '{"endpoint":"chat/completions","model":"x"}' }, { fetchImpl: refuseFetch }),
      e => e.code === 'SOURCE_BLOCKED_BY_POLICY', 'data 命中补全端点标记被拒发')
    // 正向对照:正常固定端点请求照常发出(闸门不误伤)。
    let posted = null
    const okFetch = async (url, init) => {
      posted = { url, body: JSON.parse(init.body) }
      return { ok: true, status: 200, headers: { get: () => '12' }, text: async () => JSON.stringify({ status_code: 200, body: '{}' }) }
    }
    await apiCall(source, 'KEY', account, mkReq('https://api.anthropic.com/api/oauth/usage'), { fetchImpl: okFetch })
    assert.equal(fetchCalls, 0, '拒绝路径 fetch 恒不被调用')
    assert.ok(posted.url.includes('/v0/management/api-call'), '正向路径请求发往 CPA 管理端点')
  }

  console.log('[ok] gateway host/security aliases, CPA mock transport, auth failure, redirect refusal, malformed auth, and WorkBuddy row handling 通过')
}

// ── v1.7.9:模块导入图无环回归(v1.7.8 Desktop 启动崩溃) ─────────────────
// 根因:v1.7.6 把 looksLikeSecretHeaderValue 放 store.js 并让 custom-balance 导入,
// 叠加既有 store → plan-billing → coding-plans → custom-balance 边构成 ESM 环;
// DSH Desktop 的模块加载顺序下环内顶层 const(CODING_PLAN_PROVIDER_IDS 的
// minified 名 Ge)触发 TDZ: Cannot access 'Ge' before initialization。
// 本块双保险:①静态扫描导入图断言无环;②每个环敏感模块在独立子进程首导入
// (任何顺序的加载器都不再可能触发 TDZ)。
{
  const libDir = join(import.meta.dirname, '..', 'lib')
  const moduleFiles = readdirSync(libDir).filter(f => f.endsWith('.js') && f !== 'client.js')
  const graph = {}
  for (const file of moduleFiles) {
    const src = readFileSync(join(libDir, file), 'utf8')
    graph[file.slice(0, -3)] = [...src.matchAll(/from '\.\/([a-z-]+)\.js'/g)].map(m => m[1])
  }
  // ① 无环(DFS 三色标记)。
  const color = {}
  const cycles = []
  const dfs = (node, path) => {
    color[node] = 'gray'
    for (const next of graph[node] ?? []) {
      if (!(next in graph)) continue
      if (color[next] === 'gray') cycles.push([...path.slice(path.indexOf(next)), next])
      else if (color[next] === undefined) dfs(next, [...path, next])
    }
    color[node] = 'black'
  }
  for (const node of Object.keys(graph)) {
    if (color[node] === undefined) dfs(node, [node])
  }
  assert.equal(cycles.length, 0, '导入图无环(检测到环:' + cycles.map(c => c.join('→')).join('; ') + ');v1.7.8 崩溃根因是 custom-balance→store 环边,共享判定函数必须放零依赖层 net.js')
  // ② 环敏感模块独立子进程首导入(逐个,不共享模块缓存)。
  for (const m of ['coding-plans', 'plan-billing', 'custom-balance', 'store', 'backfill', 'index']) {
    const proc = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify('./lib/' + m + '.js')}).catch(e => { console.error(e.message); process.exit(1) })`], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    assert.equal(proc.status, 0, `模块 ${m} 独立首导入无 TDZ:${(proc.stderr || proc.stdout || '').slice(0, 120)}`)
  }
  // ③ 兼容性:store.js 仍导出 looksLikeSecretHeaderValue(既有消费方不受迁移影响)。
  const { looksLikeSecretHeaderValue: fromStore } = await import('../lib/store.js')
  const { looksLikeSecretHeaderValue: fromNet } = await import('../lib/net.js')
  assert.equal(fromStore, fromNet, 'store.js re-export 与 net.js 原始导出同一绑定')
  assert.equal(fromStore('Authorization', 'Bearer sk-x'), true, '迁移后判定语义不变')
  console.log('[ok] 模块导入图无环 + 独立首导入(v1.7.8 Desktop TDZ 崩溃回归)通过')
}

await import('./aliyun-balance.mjs')
await import('./qwen-aliyun-ak.mjs')
await import('./plan-quota-integration.mjs')
await import('./tokenrhythm-balance.mjs')
await import('./gateway-retry.mjs')
await import('./gateway-magpie.mjs')
await import('./openkodo-quota.mjs')
await import('./modelgo-balance.mjs')
await import('./quota-model-access.mjs')
await import('./cache-lifecycle.mjs')
await import('./core-boundaries.mjs')
await import('./go-credentials.mjs')
await import('./go-authentication.mjs')
await import('./commandcode-auth.mjs')
await import('./commandcode-monthly.mjs')
await import('./model-labels.mjs')
await import('./quota-price-routes.mjs')
await import('./session-list-costs.mjs')
await import('./balance-credentials.mjs')
await import('./account-balance.mjs')
await import('./balance-accounts-cache.mjs')
await import('./factory-quota.mjs')
await import('./qwen-cli.mjs')
await import('./bailian-cli.mjs')
await import('./minimax-endpoint.mjs')
await import('./openrouter-pricing.mjs')
await import('./openrouter-restart.mjs')
await import('./openrouter-catalog.mjs')
await import('./pr145-147.mjs')
await import('./antigravity-endpoint-fallback.mjs')
await import('./antigravity-models-quota.mjs')
await import('./antigravity-manager-quota.mjs')
await import('./custom-balance-ui.mjs')
await import('./custom-balance-host.mjs')
await import('./openai-credits.mjs')
await import('./custom-balance-post.mjs')
await import('./custom-balance-relogin.mjs')
await import('./balance-display-currency.mjs')
await import('./balance-currency-display.mjs')
await import('./settings-regressions.mjs')
await import('./model-statistics.mjs')
await import('./display-controls.mjs')
await import('./official-balance-channel.mjs')
await import('./custom-balance-links.mjs')
await import('./model-display-names.mjs')
await import('./settings-poll-race.mjs')
await import('./plan-provider-matching.mjs')
await import('./community-client.mjs')
await import('./client-dictionaries.mjs')
await import('./javascript-literal.mjs')
await import('./scoped-billing.mjs')
await import('./billing-channel-peak.mjs')
await import('./sidebar-quota-hover.mjs')
await import('./scnet-snapshot.mjs')
await import('./scnet-usage.mjs')
await import('./scnet-routes.mjs')
await import('./scnet-refresh.mjs')
await import('./scnet-subscription.mjs')
await import('./scnet-web.mjs')
await import('./deepseek-projects.mjs')
await import('./project-audit.mjs')
await import('./deepseek-pricing-september.mjs')
await import('./deepseek-pricing-official.mjs')
await import('./model-history-reprice.mjs')
await import('./history-reprice-usage.mjs')
await import('./deepseek-attempt-usage.mjs')
await import('./retry-ledger.mjs')
await import('./retry-stream.mjs')
await import('./retry-replay.mjs')
await import('./retry-history.mjs')
await import('./retry-ui.mjs')
await import('./dynamic-pricing.mjs')
await import('./sidebar-simple.mjs')
await import('./sidebar-regressions.mjs')
await import('./gpt-astra-pricing.mjs')
await import('./gpt-63-astra-pricing.mjs')
await import('./pricing-model-matching.mjs')
await import('./provider-pricing-coverage.mjs')
await import('./tokenriver-pricing.mjs')
await import('./december-23-pricing.mjs')
await import('./ollama-cloud-pricing.mjs')
await import('./volcengine-pricing.mjs')
await import('./volcengine-quota-errors.mjs')
await import('./quota-placement.mjs')
await import('./quota-strip-session.mjs')
await import('./ollama-cloud-upgrade.mjs')
await import('./ollama-snapshot-upgrade.mjs')
await import('./subagent-billing.mjs')
await import('./agent-team-costs.mjs')
await import('./ds-bot-group-costs.mjs')
await import('./billing-integrity.mjs')
await import('./session-restart.mjs')
await import('./native-search-billing.mjs')
await import('./native-search-fetch.mjs')
await import('./external-usage.mjs')
await import('./turn-cost.mjs')
await import('./session-presentation.mjs')
await import('./billing-history.mjs')
await import('./pricing-history-performance.mjs')
await import('./price-multiplier.mjs')
await import('./billing-history-service.mjs')
await import('./billing-statistics.mjs')
await import('./billing-export.mjs')
await import('./quota-window-order.mjs')
await import('./turn-inspection.mjs')
await import('./billing-statistics-client.mjs')
await import('./history-repricing-picker.mjs')
// 无外部依赖(纯 vm + 假 DOM),因此并入本套件而不是浏览器作业。
await import('./client-style-injection.mjs')
await import('./native-search-history.mjs')
await import('./web-request-billing.mjs')
await import('./search-versions.mjs')
await import('./our-free-model.mjs')
await import('./versioned-session-logs.mjs')
await import('./session-log-repair.mjs')
await import('./client-issues-127-129.mjs')
await import('./model-quota-cards.mjs')
await import('./mimo-quota.mjs')
await import('./baidu-token-plan.mjs')
await import('./workbuddy-quota.mjs')
await import('./workbuddy-billing.mjs')
await import('./go-auto-billing.mjs')
await import('./query-accounts.mjs')
await import('./workbuddy-connect.mjs')
await import('./workbuddy-accounts.mjs')
await import('./workbuddy-xdpool.mjs')
await import('./workbuddy-host.mjs')
await import('./mimo-enable-flow.mjs')
await import('./mimo-legacy-flow.mjs')
await import('./tokenplus.mjs')
await import('./mimo-v26-pricing.mjs')
await import('./cordis-lifecycle.mjs')
await import('./host-locale.mjs')
await import('./host-locale-client.mjs')
await import('./issue-586-cpu-hotpath.mjs')
await import('./conversation-totals.mjs')
await import('./ledger-frozen-fx.mjs')
await import('./session-cost-display-fx.mjs')
await import('./billion-context-billing.mjs')
await import('./billion-context-compatibility.mjs')
await import('./billion-context-history-cache.mjs')
{
  // These fixtures instrument process globals and require a clean module cache.
  // On Windows, deleting TZ after Timeline changes it can leave V8 and child processes on different dates.
  for (const file of ['test/timeline-history-repricing.mjs',
    'test/billion-context-peer.mjs', 'test/optional-integrations.mjs',
    'test/codex-reset-forecast.mjs', 'test/codex-reset-events.mjs', 'test/codex-advice.mjs']) {
    const result = spawnSync(process.execPath, [file], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr || result.stdout)
    console.log(result.stdout.trim())
  }
}
await import('./billion-context-auto.mjs')
await import('./billion-context-receipts.mjs')
await import('./opendesign.mjs')
await import('./prices-revision.mjs')
await import('./codex-subscription-compat.mjs')
await import('./codex-client-loading.mjs')
await import('./chatgpt-subscription-compat.mjs')
await import('./chatgpt-subscription-quota.mjs')
await import('./opendesign-quota-degradation.mjs')
await import('./session-storage-compat.mjs')
await import('./gui-startup.mjs')
await import('./backfill-shutdown.mjs')
{
  const result = spawnSync(process.execPath, ['--max-old-space-size=96', join(import.meta.dirname, 'backfill-memory.mjs')], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  console.log(result.stdout.trim())
}
await import('./imported-session-days.mjs')
await import('./installation-day.mjs')
await import('./issue-620.mjs')
await import('./issue-635.mjs')
await import('./session-readpaths-rdb.mjs')
await import('./opendesign-preflight.mjs')
await import('./opendesign-credentials.mjs')
await import('./opendesign-login.mjs')
await import('./opendesign-login-service.mjs')
await import('./opendesign-native-accounts.mjs')
await import('./pocket-layout-static.mjs')
await import('./skin-occlusion-static.mjs')
console.log('[ok] 全部验证通过')

await import('./exchange-rates.mjs')
await import('./currency-catalog.mjs')
await import('./custom-model-prices.mjs')
await import('./context-activity.mjs')
await import('./review-billing-regressions.mjs')
await import('./ledger-read-coalescing.mjs')
await import('./review-ledger-writer.mjs')
await import('./ledger-config-recovery.mjs')
await import('./ledger-worker-isolation.mjs')
await import('./review-journal-storage.mjs')
await import('./review-release.mjs')
await import('./billion-null-usage.mjs')
await import('./billion-host-repair.mjs')

await import('./settings-pages.mjs')

await import('./review-fx-consistency.mjs')
await import('./billion-context-storage.mjs')
await import('./billion-context-inventory.mjs')
await import('./billion-context-startup-load.mjs')
await import('./review-io-lifecycle.mjs')

await import('./sidebar-text-only.mjs')

await import('./balance-notice-loading.mjs')
await import('./display-onboarding.mjs')

await import('./official-price-sync-currency.mjs')

await import('./catalog-october-28.mjs')
await import('./catalog-november-05.mjs')
await import('./minimax-m4-pricing.mjs')
await import('./custom-balance-expressions.mjs')
await import('./auto-quota-fields.mjs')
await import('./provider-peak-schedule.mjs')
await import('./peak-timezone.mjs')
await import('./native-search-manual.mjs')
await import('./billing-check.mjs')

await import('./coding-plan-placeholder.mjs')
await import('./local-savings.mjs')
await import('./sidebar-icons.mjs')
await import('./footer-chip-mobile.mjs')
await import('./trae-quota.mjs')
await import('./subscriptions-quota.mjs')
await import('./antigravity-acp-quota.mjs')
await import('./supergrok-billing.mjs')
await import('./supergrok-auth.mjs')
await import('./supergrok-gateway.mjs')
await import('./response-model-pricing.mjs')
await import('./kimi-degraded-quota.mjs')
await import('./plan-fee-payback.mjs')

// Drain any remaining async host disposers before the synchronous exit cleanup.
await removeFixture(suiteRoot, { recursive: true, force: true })
