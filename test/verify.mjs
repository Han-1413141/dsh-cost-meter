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
  assert.ok(/function GatewayQuotaBox[\s\S]*gatewayCredits\(account, source, state\.config, t\)[\s\S]*account\.windows\.length === 0 \|\| c\.money/.test(src96), 'issue #96:仅 credits 无窗口的账号(如 WorkBuddy)退化为文本行')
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
  const messages = readFileSync(new URL('../lib/server-messages.js', import.meta.url), 'utf8')
  assert.ok(indexSource.includes("const url = pricingCurrency === 'CNY' ? OFFICIAL_PRICING_URL_ZH : OFFICIAL_PRICING_URL"), 'fetchPricingHtml 按币种选官方页')
  assert.ok(indexSource.includes("parsePricingHtml(await fetchPricingHtml(locale, wanted === 'CNY' ? 'USD' : 'CNY'))"), '目标币种页失败回退另一语言页')
  const syncSource = readFileSync(new URL('../lib/official-price-sync.js', import.meta.url), 'utf8')
  assert.ok(indexSource.includes('prices: officialPriceSyncTable(ledger.config.prices, parsed, locale)') && syncSource.includes("const currency = parsed.currency === 'CNY' ? 'CNY' : 'USD'"), '同步通过原子币种保护构建价表')
  assert.ok(syncSource.includes('default: { ...fallback, ...priceMultiplierSettings(current?.default), ...peakScheduleSettings(current?.default) }'), 'default 随页面替换，保留用户倍率与时段，不残留旧币种单价')
  assert.ok(messages.includes('pricesSyncedFallback'), '回退提示文案存在(zh/en)')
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
assert.equal(zaiMonitor.fiveHour.percent, 15.96, 'GLM 监控形态 5h 档保留原始 percentage')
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
assert.equal(zaiLite.fiveHour.creditUsed, 267, 'credit count takes precedence over rounded ratios and remaining')
assert.equal(zaiLite.weekly.creditUsed, 634)
const creditWindow = row => parseZaiUsage({ data: { limits: [{ type: 'CREDIT_LIMIT', unit: 3, number: 5, ...row }] } }).fiveHour
assert.equal(creditWindow({ usage: 2000, remaining: 1732 }).creditUsed, 268)
const unscopedCredit = creditWindow({ unit: undefined, usage: 1000, currentValue: 250 })
assert.equal(unscopedCredit.creditUsed, 250)
assert.equal(unscopedCredit.creditPeriodUnknown, true)
assert.equal(creditWindow({ number: 1, usage: 1000, currentValue: 250 }).creditPeriodUnknown, true)
const duplicateWindows = parseZaiUsage({ data: { limits: [10, 50].map(currentValue =>
  ({ type: 'CREDIT_LIMIT', unit: 6, number: 1, usage: 100, currentValue })) } })
assert.equal(duplicateWindows.weekly.percent, 10)
assert.equal(duplicateWindows.weekly.creditPeriodUnknown, true)
assert.equal(creditWindow({ percentage: 50, usage: 2000 }).creditUsed, undefined)
assert.equal(creditWindow({ type: 'TOKENS_LIMIT', usage: 2000, currentValue: 12 }).creditUsed, undefined)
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
  'modelgo-cn': ['modelgo-web-api.modelgo.com'],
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
  assert.equal(complete.windows.monthly.percent, Math.min(100, Number((expectedUsed / 240000 * 100).toFixed(6))), '费率齐全时显示已用百分比')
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
  assert.equal(base.sidebarTodayMetric, 'both', '新增配置默认显示费用和 Token')
  assert.deepEqual(base.sidebarTodayFields, [], '未自定义时按原有显示方式展开各项')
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
  assert.ok(clientSource.includes("sidebarTodayMetric: ['tokens', 'cost'].includes") && clientSource.includes('sidebarTodayFields: v.sidebarTodayFields')
    && clientSource.includes('sidebarTokenUnit: v.sidebarTokenUnit')
    && displaySource.includes('todayFieldOptions('), '今日指标兼容旧版并支持逐项选择')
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
  assert.equal(parsed['5h'].percent, 43.21, 'Kimi 订阅滚动窗口按 duration+timeUnit 命名(5h)')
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

const { verifyLedger } = await import('./verify-ledger.mjs')
await verifyLedger({ trackFixtureEffect, removeFixture, tmpdir, readClientSource, BOUNDARY_MS, pro, augustPro, stateCodec, fullPrices })

const { verifyCompatibility } = await import('./verify-compatibility.mjs')
await verifyCompatibility({ trackFixtureEffect, removeFixture, tmpdir, readClientSource, descriptors })

await import('./aliyun-balance.mjs')
await import('./qwen-aliyun-ak.mjs')
await import('./plan-quota-integration.mjs')
await import('./tokenrhythm-balance.mjs')
await import('./gateway-retry.mjs')
await import('./account-cache-switch.mjs')
await import('./gateway-magpie.mjs')
await import('./openkodo-quota.mjs')
await import('./modelgo-balance.mjs')
await import('./provider-quota-numbers.mjs')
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
await import('./minimax-credentials.mjs')
await import('./openrouter-pricing.mjs')
await import('./openrouter-restart.mjs')
await import('./openrouter-catalog.mjs')
await import('./pr145-147.mjs')
await import('./antigravity-endpoint-fallback.mjs')
await import('./antigravity-models-quota.mjs')
await import('./antigravity-manager-quota.mjs')
await import('./qoder-gateway-quota.mjs')
await import('./custom-balance-ui.mjs')
await import('./custom-balance-host.mjs')
await import('./openai-credits.mjs')
await import('./custom-balance-post.mjs')
await import('./custom-balance-relogin.mjs')
await import('./balance-display-currency.mjs')
await import('./balance-currency-display.mjs')
await import('./settings-regressions.mjs')
await import('./legacy-dedup-amounts.mjs')
await import('./peak-price-currency.mjs')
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
await import('./native-search-coverage-flush.mjs')
await import('./native-search-fetch.mjs')
await import('./external-usage.mjs')
await import('./turn-cost.mjs')
await import('./session-presentation.mjs')
await import('./session-list-scaling.mjs')
await import('./billing-history.mjs')
await import('./pricing-history-performance.mjs')
await import('./price-multiplier.mjs')
await import('./billing-history-service.mjs')
await import('./billing-statistics.mjs')
await import('./statistics-loading.mjs')
await import('./statistics-trend-values.mjs')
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
await import('./state-loading.mjs')
await import('./codex-subscription-compat.mjs')
await import('./codex-client-loading.mjs')
await import('./chatgpt-subscription-compat.mjs')
await import('./chatgpt-subscription-quota.mjs')
await import('./client-response-body-lifecycle.mjs')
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
await import('./currency-view-performance.mjs')
await import('./currency-catalog.mjs')
await import('./custom-model-prices.mjs')
await import('./context-activity.mjs')
await import('./review-billing-regressions.mjs')
await import('./ledger-read-coalescing.mjs')
await import('./review-ledger-writer.mjs')
await import('./ledger-config-recovery.mjs')
await import('./ledger-worker-isolation.mjs')
await import('./ledger-process-crash.mjs')
await import('./ledger-temp-cleanup.mjs')
await import('./ledger-large-history.mjs')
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
