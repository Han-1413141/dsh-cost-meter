import { validCommandCodeSettings } from './commandcode-settings.js'
import { modelActions, modelCredentials, modelResults, validModelId, validModelRequest } from './quota-model-wire.js'
import { validPeakTimeZone } from './peak-timezone.js'
import { multiplierPath } from './price-multiplier.js'
import { isCurrencyCode } from './currency-catalog.js'
import { UI_LOCALES } from './ui-locales.js'
/**
 * dsh-cost-meter 的 Host 面 Typert 清单(由 typert-loader 自动扫描注册)。
 * 手写清单,结构与 @deepseek-ai/dsh-typert-generator 产物一致:
 * `./typert` 导出 TYPERT;strict codec 同时提供旧宿主的 schema 和新宿主的 create()。
 */

import * as z from './host-zod.js'

// DSH registers every RPC while opening the host. Build each object's fields
// on its first validation or shape inspection, and reuse the actual Zod schema.
function objectSchema(fields) {
  let shape
  return new z.ZodObject({ type: 'object', get shape() { return shape ??= fields() } })
}

const num = z.number()
// 展示币种参数:大写 ISO 代码(目录外代码由 currencyLedger 按美元视图处理)。
// 形状与 currency-catalog 的 isCurrencyCode 同源,避免两处各写一份正则。
const displayCurrencySchema = z.string().refine(isCurrencyCode).optional()
const frozenMoney = Object.fromEntries(['costCny', 'apiCostCny', 'costEur', 'apiCostEur'].map(key => [key, num.optional()]))

const attemptGroup = z.object({ calls: num, cost: num, apiCost: num, unpriced: num.optional(), ...frozenMoney })
const attemptFields = { attempts: z.object({
  failed: attemptGroup.optional(), retried: attemptGroup.optional(), unknown: num.optional(),
}).optional() }

const sessionPresentation = {
  agent: z.boolean().optional(), unclassified: z.boolean().optional(),
  runs: z.array(z.object({
    id: z.string(), at: num, workspace: z.string(), calls: num, cost: num, apiCost: num, ...frozenMoney, ...attemptFields,
  })).optional(),
}
const sessionSchema = objectSchema(() => ({
  ...sessionPresentation,
  id: z.string(),
  title: z.string().optional(),
  at: num.optional(),
  input: num,
  output: num,
  cacheRead: num,
  cacheWrite: num,
  reasoning: num.optional(),
  calls: num,
  cost: num,
  // API 渠道金额(issue #64):真金白银部分;缺席 = 旧快照按 cost 全额 API。
  apiCost: num.optional(),
  ...frozenMoney, ...attemptFields,
  byProviderModel: z.record(z.string(), z.object({ input: num, output: num, cacheRead: num, cacheWrite: num, reasoning: num.optional(), calls: num, cost: num, apiCost: num.optional(), ...frozenMoney, ...attemptFields })).optional(),
}))

const daySchema = objectSchema(() => ({
  date: z.string(),
  input: num,
  output: num,
  cacheRead: num,
  cacheWrite: num,
  reasoning: num.optional(),
  calls: num,
  cost: num,
  apiCost: num.optional(),
  ...frozenMoney, ...attemptFields,
  byProviderModel: z.record(z.string(), z.object({ input: num, output: num, cacheRead: num, cacheWrite: num, reasoning: num.optional(), calls: num, cost: num, apiCost: num.optional(), ...frozenMoney, ...attemptFields })).optional(),
  sessions: z.array(sessionSchema),
}))

const externalSummarySchema = z.object({ today: daySchema, month: daySchema, total: daySchema, history: z.array(daySchema) })
const externalUsageSchema = z.object({
  fetchedAt: num,
  stale: z.boolean(),
  sources: z.array(externalSummarySchema.extend({ source: z.string() })),
  combined: externalSummarySchema,
})

const projectPeriod = z.object({ CNY: num, USD: num, calls: num, input: num, cache: num, output: num })
const projectOverview = z.union([
  z.object({ status: z.enum(['local', 'unavailable']) }),
  z.object({
    status: z.literal('ready'), since: z.string(), fetchedAt: num, validUntil: num, complete: z.boolean(),
    currencies: z.array(z.enum(['CNY', 'USD'])),
    rows: z.array(z.object({ id: z.string(), name: z.string(), today: projectPeriod, month: projectPeriod, total: projectPeriod })),
  }),
])

// 带所属日期的会话条目(issue #22 按会话排行:不分日期视角)。
const datedSessionSchema = sessionSchema.extend({ date: z.string() })

const topSessionsSchema = z.object({
  sessions: z.array(datedSessionSchema),
})

export const sessionCostSchema = z.object({
  own: sessionSchema,
  subagents: sessionSchema,
  subagentCount: num,
  found: z.boolean(),
})
const turnCostRowSchema = z.object({ provider: z.string(), model: z.string(), bucket: z.string(), tokens: num, requests: num.optional(), rate: num, cost: num, priced: z.boolean(), plan: z.boolean() })
const meteringSchema = z.object({ source: z.literal('billion-context'), requestId: z.string(), attempt: num, complete: z.boolean(), status: z.string(), upstream: z.string() }).optional()
const additionalUsage = z.object({
  cost: num, apiCost: num, count: num, calls: num, rows: z.array(turnCostRowSchema),
  types: z.array(z.object({ label: z.string(), count: num })).optional(),
})
export const turnCostSchema = objectSchema(() => ({
  extras: z.object({
    unavailable: z.boolean().optional(), incomplete: z.boolean().optional(), until: num.optional(), live: z.boolean().optional(),
    agents: additionalUsage.optional(), background: additionalUsage.optional(),
  }).optional(),
  found: z.boolean(), cost: num, apiCost: num, ...frozenMoney, ...attemptFields,
  inherited: z.boolean().optional(),
  rows: z.array(turnCostRowSchema),
  calls: z.array(z.object({ kind: z.string(), provider: z.string(), model: z.string(), atMs: num, cost: num, apiCost: num, plan: z.boolean(), priced: z.boolean(), longContext: z.boolean(), failed: z.boolean().optional(), retry: z.boolean().optional(), rows: z.array(turnCostRowSchema), metering: meteringSchema, webSource: z.enum(['messages', 'search-api', 'fetch-api']).optional(), webSelection: z.enum(['deepseek-official', 'deepseek-search-api', 'deepseek-fetch-api', 'http']).optional() })),
}))

export const statisticsQuerySchema = objectSchema(() => ({
  displayCurrency: displayCurrencySchema, basisOnly: z.boolean().optional(), includeTrend: z.boolean().optional(),
  includePreviousWeek: z.boolean().optional(),
  knownTrend: z.string().max(64).optional(),
  from: z.string().max(10).optional(), to: z.string().max(10).optional(),
  provider: z.string().max(512).optional(), model: z.string().max(512).optional(), sessionId: z.string().max(512).optional(),
  basis: z.enum(['api', 'plan', 'total']).optional(), offset: z.number().int().min(0).max(1e7).optional(),
  turnOffset: z.number().int().min(0).max(1e7).optional(), background: z.boolean().optional(), generation: z.string().max(96).optional(),
}))
const statisticsBuckets = z.object(Object.fromEntries(['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost'].map(key => [key, num]))).extend(attemptFields)
export const billingExportQuerySchema = statisticsQuerySchema.extend({ id: z.string().min(1).max(64).optional(), cancel: z.boolean().optional(),
  offset: z.number().int().min(0).max(64 * 1024 * 1024).optional(), format: z.enum(['csv-summary', 'csv-calls', 'json']).optional(), locale: z.enum(Object.keys(UI_LOCALES)).optional() })
export const billingExportSchema = objectSchema(() => ({ id: z.string(), status: z.enum(['preparing', 'ready', 'error', 'cancelled']), filename: z.string(), mime: z.string(), totalBytes: num,
  offset: num, nextOffset: num, data: z.string().max(65536), completedSessions: num, totalSessions: num, rows: num, message: z.string() }))
export const billingStatisticsSchema = objectSchema(() => ({
  from: z.string(), to: z.string(), retainedFrom: z.string(), retainedTo: z.string(), totals: statisticsBuckets,
  days: z.array(statisticsBuckets.extend({ date: z.string() })),
  previousDays: z.array(statisticsBuckets.extend({ date: z.string() })).max(7).optional(),
  models: z.array(statisticsBuckets.extend({ key: z.string(), provider: z.string(), model: z.string(), priced: z.boolean() })),
  providers: z.array(z.string()), modelOptions: z.array(z.string()),
  sessions: z.array(statisticsBuckets.extend({ id: z.string(), title: z.string(), at: num.optional(), ...sessionPresentation })),
  sessionCount: num, offset: num, unassignedCost: num, unmodeledCost: num,
}))
const sessionBillingCallSchema = turnCostSchema.shape.calls.element.extend({ sessionId: z.string().default(''), turn: num.nullable(), step: num.nullable(), logSeq: num.nullable().default(null), logAtMs: num.optional() })
export const sessionBillingSchema = turnCostSchema.extend({
  preferredBasis: z.enum(['api', 'plan']).optional(),
  refreshing: z.boolean().default(false), generatedAt: num.default(0), refreshFailed: z.boolean().default(false), totalCalls: num, offset: num, recorded: statisticsBuckets,
  calls: z.array(sessionBillingCallSchema),
  snapshotId: z.string().max(64).optional(),
  trend: z.object({ cost: z.array(num.nullable()), tokens: z.array(num), cache: z.array(num.nullable()) }).optional(),
  agents: z.array(statisticsBuckets.extend({ id: z.string(), title: z.string() })).default([]),
  kinds: z.array(statisticsBuckets.extend({ kind: z.string(), unpriced: z.boolean() })),
  turns: z.array(statisticsBuckets.extend({ sessionId: z.string().default(''), turn: num.nullable(), unpriced: z.boolean() })),
  totalTurns: num, turnOffset: num,
  callShares: z.array(z.object({ index: num, cost: num, apiCost: num, tokens: num, calls: num, other: z.boolean(), unpriced: z.boolean(), call: sessionBillingCallSchema.nullable().default(null) })).default([]),
  stepShares: z.object(Object.fromEntries(['cost', 'calls'].map(key => [key, z.array(statisticsBuckets.extend({ sessionId: z.string().default(''), turn: num.nullable(), step: num.nullable(), other: z.boolean(), unpriced: z.boolean() }))]))),
})
export const turnInspectionQuerySchema = z.object({ sessionId: z.string().min(1).max(512), turn: z.number().int().min(0), offset: z.number().int().min(0).max(1e7).optional() })
export const turnInspectionSchema = objectSchema(() => ({ found: z.boolean(), turn: num, input: z.string(), inputTruncated: z.boolean(), totalTools: num, offset: num,
  tools: z.array(z.object({ seq: num, step: num.nullable(), name: z.string(), callId: z.string(), atMs: num, arguments: z.string(), result: z.string(), truncated: z.boolean(), status: z.enum(['pending', 'complete', 'error', 'background']) })) }))

export const contextCostsQuerySchema = z.object({ sessionId: z.string().min(1).max(512) })
const trajectoryPartsSchema = z.array(z.object({ bucket: z.string(), cost: num, apiCost: num, tokens: num, unpriced: z.boolean() })).default([])
const trajectoryGroupSchema = objectSchema(() => ({ key: z.string(), kind: z.string(), sessionId: z.string().default(''), title: z.string().default(''), tools: z.array(z.string()), steps: num, calls: num.default(0), cost: num, apiCost: num, unpriced: z.boolean(), parts: trajectoryPartsSchema }))
export const trajectoryQuerySchema = contextCostsQuerySchema.extend({ displayCurrency: displayCurrencySchema, basis: z.enum(['api', 'plan', 'total']).default('total'), offset: z.number().int().min(0).max(1e7).default(0),
  operation: z.string().max(80).default(''), operationGroup: z.string().max(4096).default(''), stepKey: z.string().max(2048).default(''), detail: z.enum(['full', 'map']).default('full'), ownOnly: z.boolean().default(false),
  background: z.boolean().default(false), generation: z.string().max(96).default(''), order: z.enum(['cost', 'time']).default('time'), group: z.string().max(1024).default(''), agent: z.string().max(512).default('') })
export const trajectorySchema = objectSchema(() => ({ refreshing: z.boolean().default(false), generatedAt: num.default(0), refreshFailed: z.boolean().default(false), cost: num, apiCost: num, totalSteps: num, totalCalls: num.default(0), matchingSteps: num.default(0), order: z.enum(['cost', 'time']).default('time'), offset: num,
  shares: z.array(z.object({ key: z.string(), sessionId: z.string(), turn: num.nullable(), step: num.nullable(), kind: z.string(), tools: z.array(z.string()), cost: num, apiCost: num, unpriced: z.boolean(), other: z.boolean(), count: num })),
  tiles: z.array(z.object({ key: z.string(), groupKey: z.string(), sessionId: z.string(), turn: num.nullable(), step: num.nullable(), kind: z.string(), tools: z.array(z.string()), cost: num, apiCost: num, unpriced: z.boolean(), other: z.boolean(), count: num })).default([]),
  groups: z.array(trajectoryGroupSchema), operations: z.array(trajectoryGroupSchema).default([]),
  operationGroups: z.array(trajectoryGroupSchema.extend({ operationKey: z.string(), activities: z.array(z.string()).optional() })).default([]),
  distribution: z.array(z.object({ key: z.string(), steps: num, calls: num, cost: num, apiCost: num, unpriced: z.boolean() })).default([]),
  hierarchy: z.array(z.object({ id: z.string(), parentId: z.string(), title: z.string(), cost: num, apiCost: num, ownCost: num, ownApiCost: num, steps: num, calls: num, ownSteps: num, ownCalls: num, unpriced: z.boolean().default(false),
    groups: z.array(trajectoryGroupSchema), operations: z.array(trajectoryGroupSchema).default([]) })).default([]),
  steps: z.array(z.object({ key: z.string(), groupKey: z.string().default(''), typeKey: z.string().default(''), operationKey: z.string().default(''), operationGroupKey: z.string().default(''), sessionId: z.string(), turn: num.nullable(), step: num.nullable(), kind: z.string(), tools: z.array(z.string()), atMs: num, calls: num, cost: num, apiCost: num, unpriced: z.boolean(), rows: turnCostSchema.shape.rows, callRefs: sessionBillingSchema.shape.calls.default([]) })) }))
export const callInspectionQuerySchema = z.object({ sessionId: z.string().min(1).max(512), seq: z.number().int().min(0), atMs: z.number().finite().positive(), offset: z.number().int().min(0).max(1e7).optional() })
export const callInspectionSchema = objectSchema(() => ({ found: z.boolean(), kind: z.string(), input: z.string(), injected: z.string(), skills: z.string(), precedingTools: z.string(), output: z.string(), reasoning: z.string(), truncated: z.boolean(),
  tools: z.array(turnInspectionSchema.shape.tools.element.extend({ durationMs: num.nullable().default(null) })), totalTools: num, offset: num }))
const contextRateSchema = z.object(Object.fromEntries(['input', 'cacheRead', 'cacheWrite', 'output', 'reasoning'].map(key => [key, z.number().finite().nonnegative()])))
export const contextCostsSchema = objectSchema(() => ({
  status: z.enum(['ready', 'busy', 'unavailable', 'session-unavailable', 'meter-unavailable', 'route-unavailable']),
  sessionId: z.string(), generatedAt: num, revision: num, provider: z.string(), model: z.string(), basis: z.enum(['api', 'plan']), priced: z.boolean(),
  source: z.enum(['none', 'usage', 'estimate']), linked: z.boolean(), contextTokens: z.number().finite().nonnegative(),
  components: z.array(z.object({ key: z.enum(['system', 'tools', 'user', 'inject', 'skill', 'assistant', 'tool', 'other']), tokens: z.number().finite().nonnegative() })),
  rates: contextRateSchema.nullable(), longContext: contextRateSchema.extend({ aboveInputTokens: z.number().positive() }).nullable(),
  lastCall: turnCostSchema.shape.calls.element.extend({ sessionId: z.string().default(''), turn: num.nullable().default(null), step: num.nullable().default(null) }).nullable(),
}))

const longContextSchema = objectSchema(() => ({
  aboveInputTokens: z.number().positive(),
  cacheHit: z.number().nonnegative(),
  cacheMiss: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative().optional(),
  output: z.number().nonnegative(),
  reasoning: z.number().nonnegative().optional(),
}))

const priceTierSchema = z.object({
  cacheHit: num,
  cacheMiss: num,
  cacheWrite: z.number().nonnegative().optional(),
  output: num,
  reasoning: num.optional(),
})

const rateHistorySchema = priceTierSchema.extend({
  before: z.string(),
  longContext: longContextSchema.optional(),
  offPeak: priceTierSchema.optional(),
  peak: priceTierSchema.optional(),
})

const multiplierShape = {
  multiplier: z.number().finite().nonnegative().optional(),
  separateMultipliers: z.boolean().optional(),
  multipliers: z.record(z.string().regex(multiplierPath), z.number().finite().nonnegative()).optional(),
}
const peakScheduleShape = {
  peakWindows: z.array(z.object({ start: z.number().finite().min(0).lt(24), end: z.number().finite().min(0).max(24) })).max(24).optional(),
  peakHolidays: z.array(z.string()).max(366).nullable().optional(),
  peakSchedule: z.enum(['deepseek', 'volcengine', 'ollama', 'daily', 'utc-weekdays']).optional(),
}
const providerPriceSchema = objectSchema(() => ({
  currency: z.enum(['USD', 'CNY']).optional(),
  rateHistory: z.array(rateHistorySchema).max(16).optional(),
  ...peakScheduleShape,
  ...multiplierShape,
  cacheHit: num.optional(),
  cacheMiss: num.optional(),
  input: num.optional(),
  cachedInput: num.optional(),
  cacheRead: num.optional(),
  cacheWrite: z.number().nonnegative().optional(),
  cny: priceTierSchema.extend({
    peak: priceTierSchema.optional(),
    offPeak: priceTierSchema.optional(),
    longContext: longContextSchema.optional(),
    rateHistory: z.array(rateHistorySchema).max(16).optional(),
  }).optional(),
  longContext: longContextSchema.optional(),
  offPeak: priceTierSchema.optional(),
  peak: priceTierSchema.optional(),
  cacheCreation5m: num.optional(),
  cacheCreation1h: num.optional(),
  output: num.optional(),
  reasoning: num.optional(),
  unpriced: z.boolean().optional(),
  providerOnly: z.boolean().optional(),
  billingMode: z.enum(['flat', 'deepseek-peak', 'utc-peak', 'batch']).optional(),
  sourceUrl: z.string().optional(),
  checkedAt: z.string().optional(),
  notes: z.string().optional(),
}))

const catalogEntrySchema = providerPriceSchema.extend({
  cacheHit: num.optional(), cacheMiss: num.optional(), legacy: z.boolean().optional(),
  offPeak: priceTierSchema.optional(), peak: priceTierSchema.optional(), legacyBase: priceTierSchema.optional(),
  rateHistory: z.array(rateHistorySchema).max(16).optional(),
})
const priceCatalogSchema = z.record(z.string(), z.record(z.string(), z.record(z.string(), catalogEntrySchema)))

const priceSchema = objectSchema(() => ({
  ...peakScheduleShape,
  ...multiplierShape,
  cacheHit: num,
  cacheMiss: num,
  cacheWrite: z.number().nonnegative().optional(),
  longContext: longContextSchema.optional(),
  output: num,
  reasoning: num.optional(),
  billingMode: z.enum(['flat', 'deepseek-peak', 'utc-peak', 'batch']).optional(),
  offPeak: priceTierSchema.optional(),
  peak: priceTierSchema.optional(),
  legacy: z.boolean().optional(),
  legacyBase: priceTierSchema.optional(),
  rateHistory: z.array(rateHistorySchema).max(16).optional(),
  sourceUrl: z.string().optional(),
  checkedAt: z.string().optional(),
  notes: z.string().optional(),
}))

const configSchema = objectSchema(() => ({
  commandCodeProvider: z.record(z.string(), z.unknown()).refine(validCommandCodeSettings).optional(),
  queryAccounts: z.record(z.string(), z.object({ selected: z.string(), displayed: z.array(z.string()).max(11).optional(), accounts: z.array(z.object({ id: z.string(), label: z.string() })) })).optional(),
  locale: z.enum(['auto', ...Object.keys(UI_LOCALES)]),
  peakTimeZone: z.string().refine(validPeakTimeZone).optional(),
  position: z.enum(['dock', 'header', 'off']),
  sidebar: z.boolean(),
  currency: z.string(),
  symbol: z.string(),
  decimals: num,
  exchangeRate: num,
  exchangeRateAuto: z.boolean().optional(),
  fxRates: z.record(z.string(), num).optional(),
  exchangeRateCheckedAt: num.optional(), exchangeRateDate: z.string().optional(),
  // 官方价格币种(issue #47):USD(美元官方价) | CNY(人民币官方价,按汇率折算入账)。
  pricingCurrency: z.enum(['USD', 'CNY']).optional(),
  peakEnabled: z.boolean(),
  peakEffectiveAt: z.string(),
  peakWindows: z.array(z.object({ start: num, end: num })),
  peakHolidays: z.array(z.string()),
  peakNotice: z.boolean().optional(),
  // 峰/谷切换前弹窗提醒:开关(默认开)/提前分钟数(1-30)/类型(峰|谷|两者)。
  peakAlertEnabled: z.boolean().optional(),
  peakAlertAhead: num.optional(),
  peakAlertTarget: z.enum(['peak', 'offpeak', 'both']).optional(),
  peakAlertPosition: z.enum(['corner', 'center']).optional(),
  peakAlertWebNotify: z.boolean().optional(),
  showSessionId: z.boolean().optional(),
  sessionListCosts: z.boolean().optional(),
  sessionListCostPeriod: z.enum(['total', 'today']).optional(),
  // UI 隐藏开关(issues #45/#46):开启后官方余额/今日消耗金额的对应 UI 区块整体不渲染。
  hideOfficialBalance: z.boolean().optional(),
  hideCustomBalance: z.boolean().optional(),
  hideBudget: z.boolean().optional(),
  hideTodayCost: z.boolean().optional(),
  modelStatistics: z.record(z.string(), z.object({ today: z.boolean().optional(), summary: z.boolean().optional(), budget: z.boolean().optional() }).strict()).optional(),
  localSavings: z.object({ enabled: z.boolean(), providerPrefix: z.string().trim().min(1).max(512), referenceModel: z.string().trim().min(1).max(512), priceTier: z.enum(['base', 'offPeak', 'peak']) }).strict().optional(),
  hideSessionCostHeader: z.boolean().optional(),
  hideSessionCostDock: z.boolean().optional(),
  hideTurnCost: z.boolean().optional(),
  turnCostPlacement: z.enum(['turnTail', 'actions']).optional(),
  sessionCostUnit: z.enum(['money', 'credits']).optional(),
  sessionMoneyPrecision: z.enum(['configured', 'two']).optional(),
  qwenQuotaUnit: z.enum(['percent', 'credits', 'both']).optional(),
  sessionCostCompact: z.boolean().optional(),
  followSkinTransparency: z.boolean().optional(),
  contextCostsEnabled: z.boolean().optional(),
  contextCostsPromptSeen: z.boolean().optional(),
  sidebarTodayBalanceInline: z.boolean().optional(),
  sidebarTextOnly: z.boolean().optional(),
  sidebarHideBorders: z.boolean().optional(),
  sidebarFocusProvider: z.boolean().optional(),
  sidebarMagpieOverview: z.boolean().optional(),
  sidebarTodayMetric: z.enum(['cost', 'tokens', 'both']).optional(),
  sidebarTodayFields: z.array(z.enum(['api', 'plan', 'tokens', 'rate'])).max(4).refine(keys => new Set(keys).size === keys.length).optional(),
  sidebarTokenUnit: z.enum(['compact', 'chinese']).optional(),
  sidebarOrder: z.array(z.string().regex(/^(balance|customBalance(?::\d{1,2})?|today|peak|models|localSavings|go|budget|codex|(plan|gateway):[A-Za-z0-9_-]{1,100})$/)).max(64).optional(),
  // 「含 Plan 总额」全局开关(v1.6.0):开启后全部金额展示按总等值(cost)计。
  statisticsBasis: z.enum(['auto', 'api', 'plan', 'total']).optional(),
  showTotalWithPlan: z.boolean().optional(),
  backgroundTaskRules: z.string().max(4096).optional(),
  includeSubagentCost: z.boolean().optional(),
  codexResetAlerts: z.boolean().optional(),
  codexResetExpiryAlerts: z.boolean().optional(),
  codexResetForecast: z.boolean().optional(),
  codexQuotaEnabled: z.boolean().optional(),
  codexQuotaSidebar: z.boolean().optional(),
  codexQuotaStrip: z.boolean().optional(),
  codexQuotaSource: z.enum(['auto', 'connect', 'subscription', 'chatgpt', 'pi-ai', 'chatgpt-sub', 'subscriptions']).optional(),
  // dsh-codex-subscription 兼容:一次性历史归类提示是否永久关闭 / 历史归类完成时刻 ms(0 = 未应用)。
  codexCompatPromptDismissed: z.boolean().optional(),
  codexCompatHistoryAppliedAt: num.optional(),
  sidebarSimple: z.boolean().optional(),
  sidebarSimplePromptSeen: z.boolean().optional(),
  sidebarModels: z.object({ enabled: z.boolean(), period: z.enum(['today', 'history']), topN: z.number().int().min(1).max(10), summary: z.enum(['total', 'top']), position: z.enum(['first', 'afterBalance', 'last']), defaultOpen: z.boolean(), remember: z.boolean(), tokens: z.boolean(), shares: z.boolean(), refreshSeconds: z.number().int().min(10).max(60), dock: z.boolean() }).strict().optional(),
  sidebarSummaryPromptSeen: z.boolean().optional(),
  chesoDismissed: z.boolean().optional(),
  billionContextNoticeEnabled: z.boolean().optional(),
  billionContextEnabled: z.boolean().optional(),
  billionContextNoticesSeen: z.array(z.string()).optional(),
  billingStorageRetentionDays: z.union([z.literal(0), z.literal(7), z.literal(30)]).optional(),
  sidebarStyle: z.enum(['standard', 'compact', 'summary', 'icons', 'entry']).optional(),
  planQuotaStyle: z.enum(['bars', 'gauge']).optional(),
  planBalanceCurrency: z.string().optional(),
  planBalanceDecimals: z.union([num.int().min(0).max(10), z.literal('configured')]).optional(),
  priceMatchDismissed: z.array(z.string()).optional(),
  // 安装前历史自动导入完成时刻(issue #27,内部标记;0/缺席 = 尚未跑过)。
  legacyAutoImportedAt: num.optional(),
  peakStyle: z.enum(['compact', 'classic', 'progress']).optional(),
  peakTimeDisplay: z.enum(['both', 'countdown', 'switch']).optional(),
  peakProgressPromptSeen: z.boolean().optional(),
  priceMatch: z.enum(['auto', 'exact']).optional(),
  priceOverrides: z.record(z.string(), z.string()).optional(),
  priceTableDisplay: z.record(z.string(), z.boolean()).optional(),
  // prices 可缺席:轮询路径在客户端已持有同一版本时会省略整张价格表(占载荷
  // 56%,实测 157.4/281.5 KB),客户端按 pricesRev 沿用它自己的上一份。
  // 显式 RPC 与首次加载一律携带完整 prices,故旧客户端不受影响。
  prices: z.object({
    custom: z.record(z.string(), priceSchema.extend({ currency: z.enum(['USD', 'CNY']) })).optional(),
    // 价表币种标记(issue #47,fetchPrices 写入;zod 默认 strip 未知键,须显式声明才能下发)。
    currency: z.enum(['USD', 'CNY']).optional(),
    models: z.record(z.string(), priceSchema),
    default: priceSchema,
    providers: z.record(z.string(), z.object({ ...peakScheduleShape, models: z.record(z.string(), providerPriceSchema) })).optional(),
  }).optional(),
  budget: z.object({
    enabled: z.boolean(),
    amount: num,
    period: z.enum(['day', 'month', 'all', 'custom']),
    customStart: z.union([z.string(), z.null()]),
    customEnd: z.union([z.string(), z.null()]),
    detail: z.boolean(),
  }),
  codingPlans: z.record(z.string(), z.object({
    sidebarAfterSuccess: z.boolean().optional(),
    enabled: z.boolean().optional(),
    settingsHidden: z.boolean().optional(),
    showInComposer: z.boolean().optional(),
    display: z.enum(['sidebar', 'settings', 'both', 'off']).optional(),
    refreshMinutes: num.optional(),
    apiKey: z.string().optional(),
    baseUrl: z.string().optional(),
    orgId: z.string().optional(),
    workspaceId: z.string().optional(),
    tenantId: z.string().optional(),
    factoryPool: z.enum(['standard', 'core', 'both']).optional(),
    localAccounts: z.array(z.object({ id: z.string(), label: z.string(), provider: z.string(), enabled: z.boolean(), planStart: z.string().optional(), planCredits: num })).max(10).optional(),
    showAccountQuotas: z.boolean().optional(),
    accountScope: z.enum(['current', 'all', 'selected']).optional(),
    accountSource: z.enum(['auto', 'connect', 'xdpool']).optional(),
    accountIds: z.array(z.string().max(263)).max(400).optional(),
    editionScope: z.enum(['auto', 'cn', 'enterprise', 'ai']).optional(),
    localProvider: z.string().max(128).optional(),
    useScnetPlan: z.boolean().optional(),
    // SCNet / Qwen 本地计量专用：月度 Credits 额度与订阅起始日。
    planCredits: num.optional(),
    planStart: z.string().optional(),
    quotaSource: z.enum(['local', 'cli', 'bailian', 'aliyun-ak']).optional(),
    // 千问 Token Plan 抵扣率覆盖(issue #78):归一模型名 → 三费率;仅千问有此键。
    rates: z.record(z.string(), z.object({
      input: num,
      cachedInput: num,
      output: num,
    })).optional(),
    // 火山方舟双凭据(issue #60):AccessKeyID + SecretAccessKey
    accessKeyId: z.string().optional(),
    secretAccessKey: z.string().optional(),
    // 密钥配置状态(v1.6.8):密钥改由 DSH 凭据库托管后,apiKey/accessKeyId/secretAccessKey
    // 恒为空串,前端靠这两个描述性字段渲染 write-only 输入框(永不拿到密钥值本身)。
    keyConfigured: z.boolean().optional(),
    keySource: z.string().optional(),
    // 月费与币种(issue #662):可选;填写后套餐卡显示已用/满额回本倍数。
    monthlyFee: num.positive().optional(),
    feeCurrency: z.enum(['CNY', 'USD']).optional(),
  })).optional(),
  balance: z.object({
    source: z.enum(['auto', 'account']).optional(),
    display: z.enum(['sidebar', 'settings', 'both', 'off']),
    refreshMinutes: num,
    showProgressBar: z.boolean().optional(),
    showSource: z.boolean().optional(),
    officialChannelOnly: z.boolean().optional(),
    quickHide: z.boolean().optional(),
    budgetCap: z.union([num, z.null()]).optional(),
    decimals: z.union([num.int().min(0).max(10), z.literal('configured')]).optional(),
    // 余额显示币种:auto | native | display | 展示币种代码(形状由 validateConfig 收紧)。
    currency: z.string().optional(),
    reconcile: z.boolean().optional(),
    // 更新后提醒:余额图框点击刷新引导是否已处理(issue #37,内部标记)。
    clickHintSeen: z.boolean().optional(),
  }),
  goQuota: z.object({
    enabled: z.boolean(),
    useCliLogin: z.boolean().optional(),
    settingsHidden: z.boolean().optional(),
    showInComposer: z.boolean().optional(),
    display: z.enum(['sidebar', 'settings', 'both', 'off']),
    refreshMinutes: num,
    // v1.6.8 起恒为空串:密钥由 DSH 凭据库托管,不再落盘也不再下发。
    apiKey: z.string(),
    main: z.enum(['rolling', 'weekly', 'monthly']),
    detail: z.boolean(),
    textLayout: z.enum(['horizontal', 'vertical']).optional(),
    // 密钥配置状态(v1.6.8):见 codingPlans 同名字段的说明。
    keyConfigured: z.boolean().optional(),
    keySource: z.string().optional(),
  }),
  customBalance: z.object({
    adapter: z.enum(['custom', 'aliyun', 'tokenrhythm', 'openai-credits', 'fireworks', 'manual-quota']).optional(),
    quotaReading: z.object({ remaining: num.min(0), total: num.positive().nullable().optional(), observedAt: num.positive() }).optional(),
    grantAmount: num.optional(),
    grantStart: z.string().optional(),
    grantExpiry: z.string().optional(),
    enabled: z.boolean(),
    label: z.string(),
    labelEn: z.string().optional(),
    dashboardUrl: z.string().optional(),
    display: z.enum(['sidebar', 'settings', 'both', 'off']),
    unit: z.enum(['USD', 'CNY', 'EUR', 'CREDITS']).optional(),
    convertToDisplayCurrency: z.boolean().optional(),
    settingsHidden: z.boolean().optional(),
    allowInsecureHttp: z.boolean().optional(),
    refreshMinutes: num,
    request: z.object({
      url: z.string(),
      method: z.string().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      body: z.unknown().optional(),
    }),
    extract: z.record(z.string(), z.unknown()),
    channels: z.array(z.string()).optional(),
    allowedHosts: z.array(z.string()).optional(),
    relogin: z.object({
      // 缺省表示「用内置站点模板」:登录地址与会话来源由代码提供,
      // 账本里只留一个空对象当开关。
      url: z.string().optional(),
      method: z.string().optional(),
      body: z.unknown().optional(),
      sessionCookie: z.string().optional(),
      sessionPath: z.string().optional(),
      applyVar: z.string().optional(),
      applyPrefix: z.string().optional(),
    }).optional(),
  }).optional(),
  // 多配置形态(v1.7.0,issue #79):自定义 Provider 余额多条并行,数组为运行期
  // 真源;customBalance 单配置键仅为旧客户端兼容保留(= entries[0] 的镜像)。
  customBalances: z.array(z.object({
    adapter: z.enum(['custom', 'aliyun', 'tokenrhythm', 'openai-credits', 'fireworks', 'manual-quota']).optional(),
    quotaReading: z.object({ remaining: num.min(0), total: num.positive().nullable().optional(), observedAt: num.positive() }).optional(),
    grantAmount: num.optional(),
    grantStart: z.string().optional(),
    grantExpiry: z.string().optional(),
    enabled: z.boolean(),
    label: z.string(),
    labelEn: z.string().optional(),
    dashboardUrl: z.string().optional(),
    display: z.enum(['sidebar', 'settings', 'both', 'off']),
    unit: z.enum(['USD', 'CNY', 'EUR', 'CREDITS']).optional(),
    convertToDisplayCurrency: z.boolean().optional(),
    settingsHidden: z.boolean().optional(),
    allowInsecureHttp: z.boolean().optional(),
    refreshMinutes: num,
    request: z.object({
      url: z.string(),
      method: z.string().optional(),
      headers: z.record(z.string(), z.string()).optional(),
      body: z.unknown().optional(),
    }),
    extract: z.record(z.string(), z.unknown()),
    channels: z.array(z.string()).optional(),
    allowedHosts: z.array(z.string()).optional(),
    relogin: z.object({
      // 缺省表示「用内置站点模板」:登录地址与会话来源由代码提供,
      // 账本里只留一个空对象当开关。
      url: z.string().optional(),
      method: z.string().optional(),
      body: z.unknown().optional(),
      sessionCookie: z.string().optional(),
      sessionPath: z.string().optional(),
      applyVar: z.string().optional(),
      applyPrefix: z.string().optional(),
    }).optional(),
  })).optional(),
  translateGatewayQuotaLabels: z.boolean().optional(),
  gatewayQuotas: z.object({
    sources: z.array(z.object({
      id: z.string(),
      type: z.enum(['cliproxyapi', 'agy-link', 'antigravity-acp', 'subscriptions', 'antigravity-manager', 'magpie', 'supergrok']),
      label: z.string(),
      baseURL: z.string(),
      enabled: z.boolean(),
      display: z.enum(['sidebar', 'settings', 'both', 'off']),
      refreshMinutes: num,
      includeProviders: z.array(z.string()),
      allowedHosts: z.array(z.string()),
      allowInsecureHttp: z.boolean(),
      // 只显示 Antigravity 的 Gemini 原生组(过滤 Claude/GPT 第三方模型池);缺省不开启。
      settingsHidden: z.boolean().optional(),
      antigravityOnlyGemini: z.boolean().optional(),
      hiddenAccountIds: z.array(z.string().regex(/^[a-f0-9]{16}$/)).max(256).optional(),
      windowOrder: z.array(z.string().max(160)).max(256).optional(),
      hiddenWindows: z.array(z.string().max(160)).max(256).optional(),
      accountOrder: z.array(z.string().max(160)).max(256).optional(),
      countDisplay: z.enum(['auto', 'remaining', 'used', 'percent', 'totalRemaining']).optional(),
      mergeProviderAccounts: z.boolean().optional(),
      mergeWorkBuddyAccounts: z.boolean().optional(),
      // 派生凭据变量名(issue #87):客户端据此定位 write-only 目标,非敏感。
      keyVar: z.string().optional(),
    })),
  }).optional(),
  corner: z.object({
    enabled: z.boolean(),
    goRolling: z.boolean(),
    goWeekly: z.boolean(),
    goMonthly: z.boolean(),
    budget: z.boolean(),
  }),
  // 输入框上方额度横条(v1.5.27):预算/Go/Coding Plan 用量横条 + 首次引导标记。
  quotaStrip: z.object({
    enabled: z.boolean(),
    budget: z.boolean(),
    go: z.boolean(),
    plans: z.boolean(),
    planAmounts: z.boolean().optional(),
    // 横条只显示当前会话所用套餐(issue #661);旧账本没有该字段。
    followSession: z.boolean().optional(),
    promptSeen: z.boolean(),
  }),
  // 进度条方向(issue #67):balance/budget/go/plan 各自 remaining | used。
  barDirections: z.object({
    balance: z.enum(['remaining', 'used']),
    budget: z.enum(['remaining', 'used']),
    go: z.enum(['remaining', 'used']),
    plan: z.enum(['remaining', 'used']),
  }).optional(),
  // Token 用量统计显示位置(当前固定 cost;键保留供读侧白名单)。
  usage: z.object({ position: z.enum(['cost', 'general', 'section']) }).optional(),
  // Plan/API 双轨计费分类(issue #64):providers 值 auto/plan/api;models 为 provider:model 显式覆盖。
  planBilling: z.object({
    autoProviders: z.array(z.string()).max(64).optional(),
    providers: z.record(z.string(), z.enum(['auto', 'plan', 'api'])),
    models: z.record(z.string(), z.enum(['plan', 'api'])),
    modelPlans: z.record(z.string(), z.enum(['opendesign', 'anthropic', 'zai', 'minimax', 'kimi', 'openrouter', 'siliconflow', 'commandcode', 'ollama-cloud', 'openkodo', 'clinepass', 'scnet', 'volcengine', 'qwen', 'mimo', 'tokenplus', 'factory', 'workbuddy', 'trae', 'go', 'codex', 'volcengine-agent', 'tencent-coding', 'tencent-token', 'baidu-coding', 'supergrok'])).optional(),
  }).optional(),
  historyDays: num,
  fetchedAt: z.union([z.string(), z.null()]),
  priceSource: z.string(),
}))

const balanceSchema = objectSchema(() => ({
  keyConfigured: z.boolean().optional(),
  keySource: z.string().optional(),
  status: z.enum(['off', 'ok', 'error']),
  message: z.string(),
  fetchedAt: num,
  currency: z.string(),
  totalBalance: num,
  grantedBalance: num,
  toppedUpBalance: num,
}))

const goWindowStatus = z.enum(['ok', 'rate-limited'])
const goWindowSchema = z.union([
  z.object({ status: goWindowStatus.optional(), percent: num, resetsAt: z.string() }),
  z.null(),
])

const planAccountWindows = z.record(z.string(), z.object({
  creditUsed: num.nonnegative().optional(), creditPeriodUnknown: z.boolean().optional(),
  status: goWindowStatus.optional(), percent: num.optional(), resetsAt: z.string(), text: z.string().optional(),
  amounts: z.array(num).min(1).max(2).optional(), unlimited: z.boolean().optional(),
}))
const planAccountQuotas = z.array(z.object({ accountId: z.string(), accountLabel: z.string(), status: z.enum(['ok', 'error', 'off', 'loading']), message: z.string(), fetchedAt: num, windows: planAccountWindows })).max(800).optional()
const goQuotaSchema = objectSchema(() => ({
  keyConfigured: z.boolean().optional(),
  keySource: z.string().optional(),
  keyRef: z.string().optional(),
  routeConfigured: z.boolean().optional(),
  lastSuccessAt: num.optional(),
  accountLabel: z.string().optional(),
  accountQuotas: planAccountQuotas,
  status: z.enum(['off', 'ok', 'error']),
  message: z.string(),
  fetchedAt: num,
  rolling: goWindowSchema,
  weekly: goWindowSchema,
  monthly: goWindowSchema,
}))

const customBalanceSchema = objectSchema(() => ({
  status: z.enum(['off', 'ok', 'error']),
  message: z.string(),
  fetchedAt: num,
  label: z.string(),
  unit: z.string(),
  remaining: num,
  maxBudget: z.union([num, z.null()]),
  spend: z.union([num, z.null()]),
  cashRemaining: num.optional(), couponBalance: num.optional(),
  // 条目索引(v1.7.0,issue #79):多配置形态下每条快照自带其在
  // config.customBalances 中的下标,客户端据此定位刷新按钮对应的条目。
  index: num.optional(),
}))

const gatewayWindowSchema = objectSchema(() => ({
  unit: z.string().max(32).optional(),
  reading: z.string().max(80).optional(),
  creditUsed: num.nonnegative().optional(), creditLimit: num.nonnegative().optional(), creditRemaining: num.nonnegative().optional(),
  id: z.string().max(96),
  label: z.string().max(160),
  percent: num.min(0).max(100).optional(),
  resetsAt: z.union([z.string(), z.null()]),
  periodHours: z.union([num, z.null()]),
  scope: z.string().max(32),
}))
const gatewayCreditsSchema = objectSchema(() => ({
  unit: z.string().max(32),
  used: z.union([num, z.null()]),
  remaining: z.union([num, z.null()]),
  limit: z.union([num, z.null()]),
  fetchedAt: z.union([z.string(), z.null()]),
  packages: z.array(z.object({
    id: z.string().max(96), label: z.string().max(160), used: z.union([num, z.null()]),
    remaining: z.union([num, z.null()]), limit: z.union([num, z.null()]),
    startsAt: z.union([z.string(), z.null()]), resetsAt: z.union([z.string(), z.null()]),
  })).max(32),
}))
const gatewayAccountSchema = objectSchema(() => ({
  id: z.string().max(64), provider: z.string().min(1).max(64), label: z.string().max(160),
  status: z.enum(['ok', 'partial', 'unknown', 'error', 'stale', 'unsupported', 'capability_missing']),
  message: z.string(), windows: z.array(gatewayWindowSchema),
  plan: z.string().optional(), credits: gatewayCreditsSchema.optional(),
}))
const gatewayQuotaSchema = objectSchema(() => ({
  magpieWindows: z.array(z.object({ id: z.string().max(160), label: z.string().max(160) })).max(256).optional(),
  magpieAccounts: z.array(z.object({ id: z.string().max(64), provider: z.string().max(64), label: z.string().max(160) })).max(256).optional(),
  browserAccessDenied: z.boolean().optional(),
  id: z.string().max(48), type: z.enum(['cliproxyapi', 'agy-link', 'antigravity-acp', 'subscriptions', 'antigravity-manager', 'magpie', 'supergrok']), label: z.string().max(80),
  status: z.enum(['off', 'loading', 'ok', 'partial', 'stale', 'error']),
  message: z.string(),
  // Host-side reason key (native SuperGrok); the client renders it in the UI language.
  code: z.string().max(32).optional(),
  fetchedAt: num, attemptedAt: num,
  serverVersion: z.string(), keyConfigured: z.boolean(), keySource: z.string(),
  accounts: z.array(gatewayAccountSchema), unsupportedProviders: z.array(z.string()),
}))

// Coding plan 额度状态条目(运行时合并配置与查询结果;windows 为各用量窗口)。
const commandCodeRuntimeSchema = objectSchema(() => ({
  available: z.boolean(), status: z.string(), catalogAccountId: z.string().nullable().optional(), servingAccountId: z.string().nullable(),
  searchProviders: z.array(z.string()), health: z.record(z.string(), z.object({ status: z.string(), resetAt: num.optional() })),
  models: z.array(z.object({
    id: z.string(), name: z.string(), tier: z.string().optional(), deal: z.string().optional(),
    image: z.boolean(), contextWindow: num.optional(), reasoningEfforts: z.array(z.string()),
    peak: z.string().optional(), available: z.boolean().optional(),
  })),
  quota: z.object({ accountId: z.string(), status: z.string(), plan: z.string().optional(), credits: num.optional(), fetchedAt: num, message: z.string(), windows: planAccountWindows }).optional(),
}))
const codingPlanSchema = objectSchema(() => ({
  scnetWeb: z.enum(['idle', 'pending', 'connected', 'refreshing', 'expired', 'failed']).optional(),
  scnetRoutes: z.object({
    plans: z.array(z.string()), unknown: z.array(z.string()), payg: z.array(z.string()),
  }).optional(),
  retryAt: num.optional(),
  accountLabel: z.string().optional(),
  accountQuotas: planAccountQuotas,
  browserFallback: z.boolean().optional(),
  workbuddy: z.object({
    scope: z.enum(['current', 'all', 'selected']),
    accounts: z.array(z.object({ id: z.string().max(263), name: z.string().max(160), region: z.enum(['cn', 'global']),
      current: z.boolean(), remaining: num.nullable(), observedTotal: num.optional(), observedToday: num.optional(), observedWeek: num.optional(), since: num.optional() })).max(800),
    selectedIds: z.array(z.string()).optional(), knownRemaining: num.optional(), unknownCount: num.optional(),
    incomplete: z.boolean(), fetchedAt: num.optional(), historyUnavailable: z.boolean().optional(),
  }).optional(),
  editionScope: z.enum(['auto', 'cn', 'enterprise', 'ai']).optional(),
  trae: z.object({
    editionScope: z.enum(['auto', 'cn', 'enterprise', 'ai']),
    fetchedAt: num,
    incomplete: z.boolean(),
    unsupportedRegion: z.object({ region: z.string().max(24), count: num }).optional(),
    editions: z.array(z.object({
      panel: z.enum(['cn', 'enterprise', 'ai']),
      accountName: z.string().max(120),
      accountCount: num,
      credits: z.object({
        total: num, consumed: num, available: num, workAvailable: num, generalAvailable: num,
        usedPercent: num.optional(), nearestExpiryMs: num.optional(),
        expiry: z.record(z.string(), z.object({ total: num, packs: num, earliestExpiresAtMs: num.optional() })).optional(),
      }).optional(),
      creditsFailed: z.boolean().optional(),
      creditsUnavailable: z.boolean().optional(),
      checkin: z.object({ enabled: z.boolean(), checkedIn: z.boolean(), didCheckedIn: z.boolean(), credits: num, extraCredits: num.optional() }).optional(),
      checkinFailed: z.boolean().optional(),
      payStatus: z.object({
        payIdentityStr: z.string().max(48).optional(), paid: z.boolean(), hasPackage: z.boolean(),
        inTrial: z.boolean(), trialEndTimeMs: num.optional(), isDollarUsageBilling: z.boolean(),
      }).optional(),
      payStatusFailed: z.boolean().optional(),
      accounts: z.array(z.object({ id: z.string().max(128), name: z.string().max(120), selected: z.boolean(), generalAvailable: num.nullable() })).max(200).optional(),
    })).max(3),
  }).optional(),
  enabled: z.boolean(),
  display: z.enum(['sidebar', 'settings', 'both', 'off']),
  refreshMinutes: num,
  // v1.6.8 起恒为空串(密钥已改由 DSH 凭据库托管):仅保留字段以兼容旧客户端。
  apiKey: z.string(),
  baseUrl: z.string().optional(),
  orgId: z.string().optional(),
  workspaceId: z.string().optional(),
  tenantId: z.string().optional(),
  factoryPool: z.enum(['standard', 'core', 'both']).optional(),
  // 密钥配置状态(v1.6.8):是否已在凭据库中配置,以及来自哪一层(env / file / legacy)。
  keyConfigured: z.boolean().optional(),
  keySource: z.string().optional(),
  // 仅在使用 DSH 国内路由凭据时，另传可编辑的 MiniMax 通用凭据状态。
  miniMaxGenericKey: z.object({ keyConfigured: z.boolean(), keySource: z.string() }).optional(),
  status: z.enum(['off', 'loading', 'ok', 'error']),
  message: z.string(),
  fetchedAt: num,
  windows: planAccountWindows,
  // 百炼 CLI 缺少额度查询所需的控制台凭据时显示登录按钮。
  loginRequired: z.boolean().optional(),
  // 本地计量配置透传(仅 scnet / qwen 有;settings 页编辑入口需要看到当前值)。
  planCredits: num.optional(),
  planStart: z.string().optional(),
  quotaSource: z.enum(['local', 'cli', 'bailian', 'aliyun-ak']).optional(),
  rates: z.record(z.string(), z.object({
    input: num,
    cachedInput: num,
    output: num,
  })).optional(),
}))

// Token Plan 统计(issue #64):每 provider×window 的本地聚合、每 1%/满窗估算与采样区间序列。
const planWindowStatSchema = objectSchema(() => ({
  percent: num,
  resetsAt: z.string(),
  localTokens: num,
  localCost: num,
  matchedCredits: num.positive().optional(),
  method: z.enum(['sample', 'live', 'none']),
  // 采样差分估算的基准时刻(最近有效区间终点;live/none 为 null)
  sampleAt: z.union([num, z.null()]).optional(),
  // 置信分档(v1.5.53):high = 差分跨度 Δp ≥ 5(个位量化误差 ≤ ±10%);
  // low = 跨度不足或 live 回退,结果波动大;none 方法为 null。缺席 = 旧快照。
  confidence: z.union([z.enum(['high', 'low']), z.null()]).optional(),
  per1Tokens: z.union([num, z.null()]),
  per1Cost: z.union([num, z.null()]),
  fullTokens: z.union([num, z.null()]),
  fullCost: z.union([num, z.null()]),
  sampleCount: num,
}))
const planIntervalSchema = z.object({
  t0: num,
  t1: num,
  tokens: num,
  cost: num,
  pct: num,
  per1Tokens: num,
  per1Cost: num,
})
const planProviderStatSchema = z.object({
  windows: z.record(z.string(), planWindowStatSchema),
  intervals: z.record(z.string(), z.array(planIntervalSchema)),
  // 月费回本(issue #662):仅填写了月费且有窗口估算的套餐附带。
  feePayback: z.object({
    window: z.string(),
    currency: z.enum(['CNY', 'USD']),
    fee: num,
    usedCost: num,
    usedMultiplier: num,
    fullCost: num,
    fullMultiplier: num,
  }).optional(),
})
const planStatsSchema = z.object({
  generatedAt: num,
  providers: z.record(z.string(), planProviderStatSchema),
})

export const stateSchema = objectSchema(() => ({
  commandCodeSettingsNs: z.string().optional(),
  commandCodeKeyConfigured: z.boolean().optional(),
  modelLabels: z.record(z.string(), z.string()).optional(),
  modelDirectory: z.object({
    providers: z.array(z.string()).optional(), missingModels: z.array(z.string()).optional(),
    routes: z.record(z.string(), z.array(z.string())).optional(),
    priceModels: z.array(z.string()).optional(),
    selection: z.object({ provider: z.string(), model: z.string() }).optional(),
  }).optional(),
  today: daySchema,
  month: daySchema,
  total: daySchema,
  localSavings: z.object({
    status: z.enum(['ok', 'unpriced']), providerPrefix: z.string(), referenceModel: z.string(), priceTier: z.enum(['base', 'offPeak', 'peak']), currency: z.literal('USD'),
    today: num.finite().nonnegative(), week: num.finite().nonnegative(), month: num.finite().nonnegative(), total: num.finite().nonnegative(),
    models: z.array(z.object({ key: z.string(), tokens: num.finite().nonnegative(), cost: num.finite().nonnegative() })).max(100),
    matchedModels: num.int().nonnegative(), retainedFrom: z.string(),
  }).optional(),
  budgetUsed: num,
  balance: balanceSchema,
  balanceAccounts: z.array(balanceSchema.extend({ id: z.string(), label: z.string() })).max(11).optional(),
  goQuota: goQuotaSchema,
  // optional:兼容旧快照/降级路径(与 codingPlans/priceCatalog 同策略,避免 strict codec 击穿)。
  customBalance: customBalanceSchema.optional(),
  // 多配置形态(v1.7.0,issue #79):每条独立快照;customBalance 单条键为
  // 旧客户端兼容镜像(= 第一条 sidebar 可见条目或 entries[0])。
  customBalances: z.array(customBalanceSchema).optional(),
  gatewayQuotas: z.array(gatewayQuotaSchema).optional(),
  // 自定义余额 {{VAR}} 占位符的凭据状态(v1.7.6,issue #86):变量名 → 是否已配置/来源。
  // 只含 describe 摘要,不含密钥值;旧快照缺席时视为空表。
  customVarStatus: z.record(z.string(), z.object({
    configured: z.boolean(),
    source: z.string(),
  })).optional(),
  // 余额差交叉校验提示(issue #18):旧快照无此字段,optional 防击穿。
  reconcile: z.object({ ok: z.boolean(), message: z.string(), balanceMessage: z.string().optional(), searchMessage: z.string().optional() }).optional(),
  codingPlans: z.record(z.string(), codingPlanSchema),
  // Token Plan 统计(issue #64);缺席 = 旧快照/降级路径。
  planStats: planStatsSchema.optional(),
  history: z.array(daySchema),
  externalUsage: externalUsageSchema.optional(),
  billionContext: z.object({ protocol: num, connected: z.boolean(), failed: z.boolean(), requests: num, unreported: num, partial: num, uncovered: num, unresolved: num.optional(),
    detected: z.boolean().optional(), version: z.string().optional(), compatibility: z.enum(['unknown', 'ready', 'needs_update', 'changed', 'bridge_missing']).optional(), noticeId: z.string().optional() }).optional(),
  // dsh-codex-subscription 兼容(契约 C):仅在该插件安装时下发;键缺席 = 旧宿主 / 未安装,
  // strict codec 会丢弃未声明字段,故必须显式声明整棵状态树。
  ourFreeModel: z.object({ enabled: z.boolean(), version: z.string() }).optional(),
  codexCompat: z.object({
    installed: z.boolean(),
    enabled: z.boolean().optional(),
    version: z.string(),
    detection: z.enum(['package', 'profile', 'none']),
    planClass: z.enum(['auto', 'plan', 'api']),
    usage: z.object({ calls: num, cost: num, tokens: num, days: num, providers: z.array(z.string()) }),
    historyAppliedAt: num,
    promptDismissed: z.boolean(),
    promptDue: z.boolean(),
  }).optional(),
  config: configSchema,
  // 价格表版本号(宿主进程内唯一前缀 + 递增计数):客户端回传该值,一致时宿主
  // 省略 config.prices(占轮询载荷 56%)。缺席 = 旧宿主,客户端照常收全量。
  pricesRev: z.string().optional(),
  balancePricing: z.enum(['CNY', 'USD']).optional(),
  // 手改过价格的 OpenRouter 模型 id:前端标注「已自定义 · 不会被自动同步覆盖」。
  // 与刷新跳过覆盖的判定同源;无锁定时不下发本字段(旧快照兼容)。
  priceLockIds: z.array(z.string()).optional(),
  // 存量密钥迁移提示(v1.6.8):仅在有密钥未能自动导入凭据库时出现,值为环境变量名。
  secretMigration: z.object({ pending: z.array(z.string()) }).optional(),
  meta: z.object({
    locale: z.enum(Object.keys(UI_LOCALES)).optional(),
    now: num,
    timezoneOffsetMinutes: num,
    // 宿主机 IANA 时区名(issue #74):与浏览器时区错位时前端显示提示;缺席 = 宿主取不到时区名。
    timezone: z.string().optional(),
    defaultProvider: z.string().optional(),
    dayKey: z.string(),
    monthKey: z.string(),
  }),
}))

const patchSchema = z.record(z.string(), z.unknown())
export const billingStorageOptionsSchema = z.object({
  retentionDays: z.union([z.literal(0), z.literal(7), z.literal(30)]), apply: z.boolean().default(false),
  streams: z.boolean().default(true), groups: z.boolean().default(true),
}).strict()
const storageMetricSchema = z.object({ files: num, bytes: num, oldestAt: num.nullable(), newestAt: num.nullable(), eligibleFiles: num, eligibleBytes: num })
export const billingStorageSchema = objectSchema(() => ({ retentionDays: num, applied: z.boolean(), scannedAt: num,
  streams: storageMetricSchema, groups: storageMetricSchema, archives: storageMetricSchema, sessions: num,
  reclaimableBytes: num, archivedStreams: num, removedFiles: num, releasedBytes: num, archiveBytes: num, skipped: num, limited: z.boolean() }))

const openRouterCatalogSchema = objectSchema(() => ({
  fetchedAt: z.string(), stale: z.boolean(), error: z.string(),
  models: z.array(z.object({
    id: z.string(), name: z.string(), contextLength: z.number().int().nonnegative().nullable(),
    input: z.number().nonnegative(), output: z.number().nonnegative(),
    cachedInput: z.number().nonnegative().nullable(), cacheWrite: z.number().nonnegative().nullable(),
  })),
}))

const fetchPricesSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  state: stateSchema.optional(),
})

const piAiCodexWindowSchema = z.object({ percent: num.min(0).max(100), resetsAt: z.string() })
export const piAiCodexQuotaSchema = z.object({
  status: z.enum(['off', 'ok', 'error']), message: z.string(),
  resetCredits: z.object({
    availableCount: num.int().nonnegative(),
    expiresAt: z.array(num.int().positive().max(8640000000000000)).optional().catch(undefined),
  }).optional().catch(undefined),
  windows: z.object({ five: piAiCodexWindowSchema.optional(), weekly: piAiCodexWindowSchema.optional() }),
})

const strictCodec = (name, schema) => ({ mode: 'strict', typeSymbol: 'dsh-cost-meter#' + name, schema, create: () => schema })
const _state$codec = strictCodec('CostState', stateSchema)
const _patch$codec = strictCodec('ConfigPatch', patchSchema)
const _fetch$codec = strictCodec('FetchPricesResult', fetchPricesSchema)
const _repricingDetail = objectSchema(() => ({ sessionId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), model: z.string(),
  reason: z.enum(['usage', 'auxiliaryUsage', 'dynamicQuote', 'ledgerModelMissing', 'logModelMissing', 'dayModelMissing', 'logMissing']),
  fields: z.array(z.object({ field: z.enum(['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls']), ledger: z.number().finite().nonnegative(), log: z.number().finite().nonnegative() })) }))
const _repricingHistory$codec = strictCodec('RepricingHistory', z.array(z.object({ ...Object.fromEntries(['at', 'before', 'after', 'days', 'sessions', 'skipped'].map(key => [key, z.number().finite().nonnegative()])), ...Object.fromEntries(['beforeCny', 'afterCny', 'beforeEur', 'afterEur'].map(key => [key, z.number().finite().nonnegative().optional()])), model: z.string().optional(), skippedDetails: z.array(_repricingDetail).optional() })))
const _repricingConfirmation$codec = strictCodec('RepricingConfirmation', z.boolean())
const _repricingModel$codec = strictCodec('RepricingModel', z.string().min(3).max(2048).refine(value => value.indexOf(':') > 0 && !value.endsWith(':') && !/[\r\n]/.test(value)))
const _provider$codec = strictCodec('CodingPlanProvider', z.string())
const _gatewaySourceId$codec = strictCodec('GatewayQuotaSourceId', z.string().optional())
// 密钥目标(v1.6.8):'goQuota' | 'codingPlans.<id>' | 'codingPlans.volcengine.ak' | '...sk'
const _credTarget$codec = strictCodec('CredentialTarget', z.string())
// 密钥明文(v1.6.8):仅经 setCredential 单向写入凭据库,永不回传前端。
const modelIds = z.array(z.string().refine(validModelId)).max(1000)
const quotaModelQuery = z.object({
  action: z.enum(modelActions), preset: z.string(), accountId: z.string(),
  models: modelIds.optional(), apiKey: z.string().max(4096).optional(),
}).strict().refine(validModelRequest)
const quotaModelResult = z.object({
  status: z.enum(modelResults), provider: z.string().optional(), credential: z.enum(modelCredentials).optional(),
  configured: z.boolean().optional(), stored: z.boolean().optional(), added: num.int().min(0).max(100).optional(),
  installed: modelIds.optional(), models: modelIds.optional(),
}).strict()
const commandCodeAuthQuery = z.object({
  action: z.enum(['status', 'login', 'cancel', 'validate']),
  accountId: z.string().regex(/^(?:default|[a-z0-9][a-z0-9-]{7,63})$/),
}).strict()
const commandCodeAuthState = objectSchema(() => ({
  accountId: z.string(), validatedAt: z.number().nullable(), authUrl: z.string().optional(),
  credentialSource: z.enum(['store', 'env', 'legacy', 'none']),
  status: z.enum(['idle', 'waiting', 'validating', 'ok', 'denied', 'timeout', 'invalid-key', 'network', 'unavailable', 'missing', 'cancelled', 'busy', 'server-error']),
}))
const superGrokAuthQuery = z.object({
  action: z.enum(['status', 'login', 'manual', 'cancel', 'logout']),
  input: z.string().max(16384).optional(),
}).strict()
const superGrokAuthState = objectSchema(() => ({
  available: z.boolean(), connected: z.boolean(), busy: z.boolean(),
  phase: z.enum(['idle', 'discovery', 'waiting', 'finalizing']),
  account: z.string(), expiresAt: num, authorizeUrl: z.string(), code: z.string(), message: z.string(),
}))
const _credValue$codec = strictCodec('CredentialValue', z.string())
const _day$codec = strictCodec('DayRecord', daySchema)
const _date$codec = strictCodec('DayKey', z.string())
const _topSessions$codec = strictCodec('TopSessions', topSessionsSchema)
const _limit$codec = strictCodec('SessionLimit', num)
const _sort$codec = strictCodec('SessionSort', z.string())
const _dir$codec = strictCodec('SessionSortDir', z.string())
const _sessionId$codec = strictCodec('SessionId', z.string().min(1).max(512))
const _sessionCost$codec = strictCodec('SessionCost', sessionCostSchema)
const _turnCost$codec = strictCodec('TurnCost', turnCostSchema)
const _turnSeq$codec = strictCodec('TurnSeq', z.number().int().nonnegative())

export const TYPERT = {
  package: 'dsh-cost-meter',
  face: 'host',
  schemas: [],
  invocations: [
    { id: 'dsh-cost-meter#costMeter/commandCodeRuntime', service: 'costMeter', namespace: 'costMeter', method: 'commandCodeRuntime', invocation: { kind: 'direct' },
      parameters: [{ name: 'options', wire: 'options', source: 'json', codec: strictCodec('CommandCodeRuntimeRequest', z.object({
        refresh: z.boolean().optional(), modelAccountId: z.string().min(1).max(64).optional(), quotaAccountId: z.string().min(1).max(64).optional(),
      })) }], result: strictCodec('CommandCodeRuntimeResult', commandCodeRuntimeSchema) },
    { id: 'dsh-cost-meter#costMeter/getQuotaSourceRecovery', service: 'costMeter', namespace: 'costMeter', method: 'getQuotaSourceRecovery', invocation: { kind: 'direct' }, parameters: [],
      result: strictCodec('QuotaSourceRecovery', configSchema.pick({ gatewayQuotas: true, customBalances: true })) },
    { id: 'dsh-cost-meter#costMeter/billingStorage', service: 'costMeter', namespace: 'costMeter', method: 'billingStorage', invocation: { kind: 'direct' },
      parameters: [{ name: 'options', wire: 'options', source: 'json', codec: strictCodec('BillingStorageOptions', billingStorageOptionsSchema) }], result: strictCodec('BillingStorage', billingStorageSchema) },
    { id: 'dsh-cost-meter#costMeter/getContextIntegration', service: 'costMeter', namespace: 'costMeter', method: 'getContextIntegration', invocation: { kind: 'direct' }, parameters: [],
      result: strictCodec('ContextIntegration', z.object({ version: z.string(), compatible: z.boolean(), reason: z.enum(['ready', 'missing', 'unsupported', 'unavailable']) })) },
    {
      id: 'dsh-cost-meter#costMeter/getOpenRouterCatalog', service: 'costMeter', namespace: 'costMeter', method: 'getOpenRouterCatalog',
      invocation: { kind: 'direct' }, parameters: [], result: strictCodec('OpenRouterCatalog', openRouterCatalogSchema),
    },
    {
      id: 'dsh-cost-meter#costMeter/getState',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'getState',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _state$codec,
    },
    { id: 'dsh-cost-meter#costMeter/getStateSince', service: 'costMeter', namespace: 'costMeter', method: 'getStateSince', invocation: { kind: 'direct' },
      parameters: [{ name: 'pricesRev', wire: 'pricesRev', source: 'json', codec: strictCodec('PricesRev', z.string()) }], result: _state$codec },
    { id: 'dsh-cost-meter#costMeter/getLocalState', service: 'costMeter', namespace: 'costMeter', method: 'getLocalState', invocation: { kind: 'direct' }, parameters: [], result: _state$codec },
    { id: 'dsh-cost-meter#costMeter/getOpenDesignState', service: 'costMeter', namespace: 'costMeter', method: 'getOpenDesignState', invocation: { kind: 'direct' }, parameters: [], result: _state$codec },
    { id: 'dsh-cost-meter#costMeter/getRepricingHistory', service: 'costMeter', namespace: 'costMeter', method: 'getRepricingHistory', invocation: { kind: 'direct' }, parameters: [], result: _repricingHistory$codec },
    { id: 'dsh-cost-meter#costMeter/getPriceCatalog', service: 'costMeter', namespace: 'costMeter', method: 'getPriceCatalog', invocation: { kind: 'direct' }, parameters: [], result: strictCodec('PriceCatalog', priceCatalogSchema) },
    { id: 'dsh-cost-meter#costMeter/repriceHistory', service: 'costMeter', namespace: 'costMeter', method: 'repriceHistory', invocation: { kind: 'direct' }, parameters: [{ name: 'confirmed', wire: 'confirmed', source: 'json', codec: _repricingConfirmation$codec }], result: _fetch$codec },
    { id: 'dsh-cost-meter#costMeter/repriceModelHistory', service: 'costMeter', namespace: 'costMeter', method: 'repriceModelHistory', invocation: { kind: 'direct' }, parameters: [{ name: 'confirmed', wire: 'confirmed', source: 'json', codec: _repricingConfirmation$codec }, { name: 'model', wire: 'model', source: 'json', codec: _repricingModel$codec }], result: _fetch$codec },
    {
      id: 'dsh-cost-meter#costMeter/updateConfig',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'updateConfig',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'patch', wire: 'patch', source: 'json', codec: _patch$codec },
      ],
      result: _state$codec,
    },
    {
      // dsh-codex-subscription 兼容(契约 D):把历史 codex 类计费统一归类为 Plan,
      // 影响 Plan 配额基线,返回完整 state。
      id: 'dsh-cost-meter#costMeter/applyCodexCompatHistory',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'applyCodexCompatHistory',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _state$codec,
    },
    {
      // 永久关闭一次性兼容提示(×/保持现状/ESC),返回完整 state。
      id: 'dsh-cost-meter#costMeter/dismissCodexCompat',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'dismissCodexCompat',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _state$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/resolveBalancePricing',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'resolveBalancePricing',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'choice', wire: 'choice', source: 'json', codec: strictCodec('BalancePricingChoice', z.object({
        currency: z.enum(['CNY', 'USD']), preference: z.enum(['CNY', 'USD']), pricesRev: z.string().min(1).max(128), sync: z.boolean(),
      }).strict()) }],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/fetchPrices',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'fetchPrices',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/releasePriceLock',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'releasePriceLock',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'id', wire: 'id', source: 'json', codec: strictCodec('PriceLockId', z.string().min(1)) },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/refreshBalance',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'refreshBalance',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/refreshGoQuota',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'refreshGoQuota',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/refreshCustomBalance',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'refreshCustomBalance',
      invocation: { kind: 'direct' },
      // index(v1.7.0,issue #79):多配置形态下指定刷新的条目下标;缺省 = 全部刷新。
      // acceptsUndefined(v1.7.1):网关按「期望 wire 字段是否在 args 中」判缺失——
      // 无此标志的 json 参数缺省会以 arguments-invalid 拒绝调用;标志允许旧客户端
      // 的无参调用(等价全量刷新)继续走通。codec 必须是 strict 对象(裸 zod schema
      // 会被 typert-loader 以「parameter codec must use a strict codec」拒绝注册,
      // v1.7.0 因此无法启动宿主——本版回归)。
      parameters: [
        {
          name: 'index', wire: 'index', source: 'json', acceptsUndefined: true,
          codec: strictCodec('CustomBalanceIndex', z.number().int().min(0).max(7).optional()),
        },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/loginCustomBalance',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'loginCustomBalance',
      invocation: { kind: 'direct' },
      // 参数形态与 refreshCustomBalance 一致(index 0-7),但语义是「用已保存的
      // 账号密码登录一次」:跳过自动重登的 30 秒冷却,拿到新会话后写回凭据库
      // 并立即刷新该条目余额。只有配置了 relogin(或命中内置站点模板)的条目可用。
      parameters: [
        {
          name: 'index', wire: 'index', source: 'json', acceptsUndefined: true,
          codec: strictCodec('CustomBalanceIndex', z.number().int().min(0).max(7).optional()),
        },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/getCodexResetForecast',
      service: 'costMeter', namespace: 'costMeter', method: 'getCodexResetForecast',
      invocation: { kind: 'direct' }, parameters: [],
      result: strictCodec('CodexResetForecast', z.object({
        updatedAt: num, expiresAt: num, deadline: num.nullable(),
        probability: z.object({ p24: num.min(0).max(100), p48: num.min(0).max(100), combined: z.boolean() }).nullable(),
        global: z.object({ p24: num.min(0).max(100), p48: num.min(0).max(100) }).nullable().optional(),
        announcement: z.object({
          kind: z.enum(['global', 'banked', 'unknown']), at: num, deadline: num,
          score: num.min(0).max(100).nullable(), strong: z.boolean(),
        }).nullable(),
        events: z.array(z.object({ kind: z.enum(['global', 'banked']), at: num, announced: z.boolean().optional() })).max(2),
      }).nullable()),
    },
    {
      id: 'dsh-cost-meter#costMeter/getPiAiCodexQuota',
      service: 'costMeter', namespace: 'costMeter', method: 'getPiAiCodexQuota',
      invocation: { kind: 'direct' }, parameters: [],
      result: strictCodec('PiAiCodexQuota', piAiCodexQuotaSchema),
    },
    {
      id: 'dsh-cost-meter#costMeter/getChatgptSubQuota',
      service: 'costMeter', namespace: 'costMeter', method: 'getChatgptSubQuota',
      invocation: { kind: 'direct' }, parameters: [],
      result: strictCodec('PiAiCodexQuota', piAiCodexQuotaSchema),
    },
    {
      id: 'dsh-cost-meter#costMeter/refreshCodingPlan',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'refreshCodingPlan',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'provider', wire: 'provider', source: 'json', codec: _provider$codec },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/deepseekProjects',
      service: 'costMeter', namespace: 'costMeter', method: 'deepseekProjects', invocation: { kind: 'direct' },
      parameters: [], result: strictCodec('ProjectOverview', projectOverview),
    },
    {
      id: 'dsh-cost-meter#costMeter/scnetConsole',
      service: 'costMeter', namespace: 'costMeter', method: 'scnetConsole', invocation: { kind: 'direct' },
      parameters: [{ name: 'action', wire: 'action', source: 'json',
        codec: strictCodec('ScnetConsoleAction', z.enum(['login', 'status', 'cancel', 'disconnect'])) }],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/loginCodingPlan',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'loginCodingPlan',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'provider', wire: 'provider', source: 'json', codec: _provider$codec },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/loginOpenDesign',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'loginOpenDesign',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/refreshGatewayQuota',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'refreshGatewayQuota',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'sourceId', wire: 'sourceId', source: 'json', acceptsUndefined: true, codec: _gatewaySourceId$codec },
      ],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/superGrokAuth', service: 'costMeter', namespace: 'costMeter', method: 'superGrokAuth', invocation: { kind: 'direct' },
      parameters: [{ name: 'request', wire: 'request', source: 'json', codec: strictCodec('SuperGrokAuthQuery', superGrokAuthQuery) }],
      result: strictCodec('SuperGrokAuthState', superGrokAuthState),
    },
    {
      id: 'dsh-cost-meter#costMeter/resetHistory',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'resetHistory',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _state$codec,
    },
    {
      // 导入安装前历史(issue #27):回放全部会话日志,只补账本缺失的日期/会话。
      id: 'dsh-cost-meter#costMeter/importLegacyHistory',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'importLegacyHistory',
      invocation: { kind: 'direct' },
      parameters: [],
      result: _fetch$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/getDaySessions',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'getDaySessions',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'date', wire: 'date', source: 'json', codec: _date$codec },
      ],
      result: _day$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/getTopSessions',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'getTopSessions',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'limit', wire: 'limit', source: 'json', codec: _limit$codec },
        // sort/dir 与服务端函数默认值(sort='cost', dir='desc')对应,声明可缺省:
        // 网关对 args 字段做精确匹配,不声明 acceptsUndefined 时旧客户端单参数调用
        // 会因 missing "sort"/"dir" 被拒,会话排行面板直接加载失败。
        { name: 'sort', wire: 'sort', source: 'json', codec: _sort$codec, acceptsUndefined: true },
        { name: 'dir', wire: 'dir', source: 'json', codec: _dir$codec, acceptsUndefined: true },
      ],
      result: _topSessions$codec,
    },
    {
      id: 'dsh-cost-meter#costMeter/getSessionCost',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'getSessionCost',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'sessionId', wire: 'sessionId', source: 'json', codec: _sessionId$codec }],
      result: _sessionCost$codec,
    },
    ...['getTurnCost', 'getTurnCostDetails'].map(method => ({
      id: 'dsh-cost-meter#costMeter/' + method, service: 'costMeter', namespace: 'costMeter', method,
      invocation: { kind: 'direct' },
      parameters: [{ name: 'sessionId', wire: 'sessionId', source: 'json', codec: _sessionId$codec }, { name: 'startSeq', wire: 'startSeq', source: 'json', codec: _turnSeq$codec }, { name: 'endSeq', wire: 'endSeq', source: 'json', codec: _turnSeq$codec }, { name: 'displayCurrency', wire: 'displayCurrency', source: 'json', acceptsUndefined: true, codec: strictCodec('DisplayCurrency', displayCurrencySchema) }],
      result: _turnCost$codec,
    })),
    { id: 'dsh-cost-meter#costMeter/getSessionListCosts', service: 'costMeter', namespace: 'costMeter', method: 'getSessionListCosts', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('SessionListQuery', z.object({ sessionIds: z.array(z.string().min(1).max(512)).max(100), period: z.enum(['total', 'today']) })) }],
      result: strictCodec('SessionListCosts', z.array(sessionSchema.extend({ found: z.boolean() }))) },
    { id: 'dsh-cost-meter#costMeter/getBillingExport', service: 'costMeter', namespace: 'costMeter', method: 'getBillingExport', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('BillingExportQuery', billingExportQuerySchema) }], result: strictCodec('BillingExport', billingExportSchema) },
    ...[['getBillingStatistics', 'BillingStatistics', billingStatisticsSchema], ['getSessionBilling', 'SessionBilling', sessionBillingSchema]].map(([method, name, schema]) => ({
      id: 'dsh-cost-meter#costMeter/' + method, service: 'costMeter', namespace: 'costMeter', method, invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('StatisticsQuery', statisticsQuerySchema) }],
      result: strictCodec(name, schema),
    })),
    { id: 'dsh-cost-meter#costMeter/getTurnInspection', service: 'costMeter', namespace: 'costMeter', method: 'getTurnInspection', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('TurnInspectionQuery', turnInspectionQuerySchema) }], result: strictCodec('TurnInspection', turnInspectionSchema) },
    { id: 'dsh-cost-meter#costMeter/getCallInspection', service: 'costMeter', namespace: 'costMeter', method: 'getCallInspection', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('CallInspectionQuery', callInspectionQuerySchema) }], result: strictCodec('CallInspection', callInspectionSchema) },
    ...[['getSessionTrajectory', 'Trajectory', trajectoryQuerySchema, trajectorySchema]].map(([method, name, query, schema]) => ({
      id: 'dsh-cost-meter#costMeter/' + method, service: 'costMeter', namespace: 'costMeter', method, invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec(name + 'Query', query) }], result: strictCodec(name, schema) })),
    { id: 'dsh-cost-meter#costMeter/getContextCosts', service: 'costMeter', namespace: 'costMeter', method: 'getContextCosts', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: strictCodec('ContextCostsQuery', contextCostsQuerySchema) }], result: strictCodec('ContextCosts', contextCostsSchema) },
    {
      id: 'dsh-cost-meter#costMeter/quotaModelAccess', service: 'costMeter', namespace: 'costMeter', method: 'quotaModelAccess', invocation: { kind: 'direct' },
      parameters: [{ name: 'request', wire: 'request', source: 'json', codec: strictCodec('QuotaModelQuery', quotaModelQuery) }],
      result: strictCodec('QuotaModelResult', quotaModelResult),
    },
    {
      id: 'dsh-cost-meter#costMeter/commandCodeAuth', service: 'costMeter', namespace: 'costMeter', method: 'commandCodeAuth', invocation: { kind: 'direct' },
      parameters: [{ name: 'request', wire: 'request', source: 'json', codec: strictCodec('CommandCodeAuthQuery', commandCodeAuthQuery) }],
      result: strictCodec('CommandCodeAuthState', commandCodeAuthState),
    },
    {
      // 写入一枚密钥到 DSH 凭据库(v1.6.8):密钥不再经 updateConfig 传递,值只进凭据库。
      id: 'dsh-cost-meter#costMeter/setCredential',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'setCredential',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'target', wire: 'target', source: 'json', codec: _credTarget$codec },
        { name: 'value', wire: 'value', source: 'json', codec: _credValue$codec },
      ],
      result: _fetch$codec,
    },
    {
      // 从 DSH 凭据库移除一枚密钥(v1.6.8)。
      id: 'dsh-cost-meter#costMeter/clearCredential',
      service: 'costMeter',
      namespace: 'costMeter',
      method: 'clearCredential',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'target', wire: 'target', source: 'json', codec: _credTarget$codec },
      ],
      result: _fetch$codec,
    },
  ],
  model: {
    services: [
      {
        description: 'dsh-cost-meter 账本与配置服务(ctx.costMeter),聚合每日模型用量与费用。Ledger and config service (ctx.costMeter) aggregating daily model usage and cost.',
        summary: 'dsh-cost-meter 账本与配置服务 (dsh-cost-meter ledger & config service)。',
        tags: [],
        jsDoc: '/** dsh-cost-meter 账本与配置服务(ctx.costMeter)。dsh-cost-meter ledger & config service (ctx.costMeter). */',
        key: 'costMeter',
        exportName: 'CostMeterService',
        members: [
          { kind: 'method', name: 'commandCodeRuntime', signature: 'commandCodeRuntime(options: CommandCodeRuntimeRequest): Promise<CommandCodeRuntimeResult>', summary: 'Read the native CommandCode provider status, models and serving-account quota.' },
          { kind: 'method', name: 'getQuotaSourceRecovery', signature: 'getQuotaSourceRecovery(): QuotaSourceRecovery', summary: '读取最近移除的额度来源配置。Read recently removed quota source settings.' },
          { kind: 'method', name: 'billingStorage', signature: 'billingStorage(options: BillingStorageOptions): Promise<BillingStorage>', summary: '预览或确认清理计费辅助文件，保留费用明细。Preview or confirm auxiliary-file cleanup, retaining billing history.' },
          { kind: 'method', name: 'getStateSince', signature: 'getStateSince(pricesRev: string): Promise<CostState>', summary: '按已知价格版本读取状态。Read state with a known price revision.' },
          { kind: 'method', name: 'getOpenDesignState', signature: 'getOpenDesignState(): Promise<CostState>', summary: '读取当前 OpenDesign 工作区额度及本地快照。Read the current OpenDesign quota and local state.' },
          {
            kind: 'method',
            name: 'getState',
            signature: 'getState(): CostState',
            summary: '读取今日/本月/累计聚合、历史记录与当前配置。Read today/month/total aggregates, history, and current config.',
            jsDoc: '/**\n * 读取今日/本月/累计聚合、历史记录与当前配置。\n * @returns 完整账本快照。\n * Read today/month/total aggregates, history, and current config.\n * @returns The full ledger snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'updateConfig',
            signature: 'updateConfig(patch: ConfigPatch): CostState',
            summary: '深合并一份配置补丁并持久化。Deep-merge a config patch and persist it.',
            jsDoc: '/**\n * 深合并一份配置补丁并持久化。\n * @param patch - 配置补丁。\n * @returns 更新后的完整快照。\n * Deep-merge a config patch and persist it.\n * @param patch - The config patch.\n * @returns The updated full snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'fetchPrices',
            signature: 'fetchPrices(): Promise<FetchPricesResult>',
            summary: '抓取官方定价页并应用解析出的价格。Fetch the official pricing page and apply the parsed prices.',
            jsDoc: '/**\n * 抓取官方定价页并应用解析出的价格。\n * @returns 抓取与应用结果。\n * Fetch the official pricing page and apply the parsed prices.\n * @returns The fetch-and-apply result.\n */',
          },
          { kind: 'method', name: 'resolveBalancePricing', signature: 'resolveBalancePricing(choice: BalancePricingChoice): Promise<FetchPricesResult>', summary: '保留价表或按余额币种同步。Keep rates or sync in the wallet currency.' },
          { kind: 'method', name: 'getRepricingHistory', signature: 'getRepricingHistory(): Promise<RepricingHistory>', summary: '读取历史重算前后的金额。Read original and recalculated amounts.' },
          { kind: 'method', name: 'getPriceCatalog', signature: 'getPriceCatalog(): Promise<PriceCatalog>', summary: '按需读取可恢复的内置价格。Read bundled prices on demand.' },
          { kind: 'method', name: 'repriceHistory', signature: 'repriceHistory(confirmed: boolean): Promise<FetchPricesResult>', summary: '确认并备份后按当前价格重算历史。Recalculate history after explicit confirmation and backup.' },
          { kind: 'method', name: 'repriceModelHistory', signature: 'repriceModelHistory(confirmed: boolean, model: string): Promise<FetchPricesResult>', summary: '确认并备份后只重算指定渠道模型，保留同期汇率。Recalculate one channel/model with original exchange rates.' },
          {
            kind: 'method', name: 'getOpenRouterCatalog', signature: 'getOpenRouterCatalog(): Promise<OpenRouterCatalog>',
            summary: '只读查询公开模型价格，无需密钥。Read public model prices without credentials or config changes.',
          },
          {
            kind: 'method',
            name: 'releasePriceLock',
            signature: 'releasePriceLock(id: string): Promise<FetchPricesResult>',
            summary: '把手改过的 OpenRouter 价格交回自动同步。Hand a manually edited OpenRouter price back to auto-sync.',
            jsDoc: '/**\n * 把手改过的 OpenRouter 价格交回自动同步。\n * @param id - OpenRouter 模型 id。\n * @returns 结果与最新快照。\n * Hand a manually edited OpenRouter price back to auto-sync.\n * @param id - The OpenRouter model id.\n * @returns The result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'refreshBalance',
            signature: 'refreshBalance(): Promise<FetchPricesResult>',
            summary: '立即查询官方开放平台账户余额。Query the official open-platform account balance immediately.',
            jsDoc: '/**\n * 立即查询官方开放平台账户余额。\n * @returns 查询结果与最新快照。\n * Query the official open-platform account balance immediately.\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'refreshGoQuota',
            signature: 'refreshGoQuota(): Promise<FetchPricesResult>',
            summary: '立即查询 OpenCode Go 订阅额度。Query the OpenCode Go subscription quota immediately.',
            jsDoc: '/**\n * 立即查询 OpenCode Go 订阅额度(滚动5小时/本周/本月用量百分比)。\n * @returns 查询结果与最新快照。\n * Query the OpenCode Go subscription quota immediately (rolling-5h/weekly/monthly usage percent).\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'refreshGatewayQuota',
            signature: 'refreshGatewayQuota(sourceId?: string): Promise<FetchPricesResult>',
            summary: '立即刷新网关额度来源。Refresh gateway quota sources immediately.',
            jsDoc: '/**\n * 立即刷新网关额度来源。\n * @param sourceId - 可选来源 ID;缺省刷新全部启用来源。\n * @returns 查询结果与最新快照。\n */',
          },
          {
            kind: 'method',
            name: 'getCodexResetForecast',
            signature: 'getCodexResetForecast(): Promise<CodexResetForecast | null>',
            summary: '按需读取第三方重置预告。Read the optional third-party reset forecast.',
          },
          {
            kind: 'method',
            name: 'refreshCustomBalance',
            signature: 'refreshCustomBalance(index?: number): Promise<FetchPricesResult>',
            summary: '立即查询自定义 Provider 余额(可指定条目)。Query custom provider balances immediately (optionally one entry).',
            jsDoc: '/**\n * 立即查询自定义 Provider 余额(可配置 HTTP 请求 + extract 规则)。\n * @param index - 可选:多配置形态下要刷新的条目下标(0-7);缺省刷新全部条目。\n * @returns 查询结果与最新快照。\n * Query custom provider balances immediately (configurable HTTP request + extract rules).\n * @param index - Optional: entry index (0-7) to refresh in the multi-entry form; omit to refresh all.\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'loginCustomBalance',
            signature: 'loginCustomBalance(index?: number): Promise<FetchPricesResult>',
            summary: '用已保存的账号密码登录自定义余额站点并立即刷新。Sign in to a custom balance site with the saved account and refresh it.',
            jsDoc: '/**\n * 用已保存的账号密码登录一次自定义余额站点,把新会话写回凭据库后立即刷新该条目。\n * 跳过自动重登的 30 秒冷却(用户显式点击),但仍只允许一次并发登录。\n * @param index - 条目下标(0-7);缺省取第一个启用条目。\n * @returns 查询结果与最新快照。\n * Sign in once with the saved account and password, persist the new session, then refresh.\n * @param index - Entry index (0-7); defaults to the first enabled entry.\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'getPiAiCodexQuota',
            signature: 'getPiAiCodexQuota(): Promise<PiAiCodexQuota>',
            summary: '读取 DSH pi-ai 登录的 Codex 额度。Read Codex quota using the DSH pi-ai login.',
          },
          {
            kind: 'method', name: 'getChatgptSubQuota',
            signature: 'getChatgptSubQuota(): Promise<PiAiCodexQuota>',
            summary: '读取 dsh-chatgpt-sub 当前绑定账号的额度。Read quota using the dsh-chatgpt-sub credential.',
          },
          {
            kind: 'method',
            name: 'refreshCodingPlan',
            signature: 'refreshCodingPlan(provider: string): Promise<FetchPricesResult>',
            summary: '立即查询指定厂商的 coding plan 额度。Query a vendor coding plan quota immediately.',
            jsDoc: '/**\n * 立即查询指定厂商(anthropic | zai | minimax | kimi | openrouter | siliconflow)的 coding plan 额度。\n * @param provider - 提供商标识。\n * @returns 查询结果与最新快照。\n * Query a vendor (anthropic | zai | minimax | kimi | openrouter | siliconflow) coding plan quota immediately.\n * @param provider - The provider id.\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'deepseekProjects',
            signature: 'deepseekProjects(): Promise<ProjectOverview>',
            summary: '读取当前 DSH 账号的项目费用。Read usage by project for the signed-in account.',
          },
          {
            kind: 'method',
            name: 'scnetConsole',
            signature: 'scnetConsole(action: ScnetConsoleAction): Promise<FetchPricesResult>',
            summary: '在独立的浏览器窗口中连接或断开 SCNet 控制台。Manage the dedicated SCNet browser session.',
          },
          {
            kind: 'method',
            name: 'loginOpenDesign',
            signature: 'loginOpenDesign(): Promise<FetchPricesResult>',
            summary: '设备码授权获取 OpenDesign 额度凭据并立即刷新。Get OpenDesign quota credentials through device authorization, then refresh immediately.',
            jsDoc: '/**\n * 设备码授权获取 OpenDesign 额度凭据并立即刷新。\n * 授权链接与验证码只写入宿主日志;批准后控制面密钥存入凭据库,工作区 ID 回填配置。\n * @returns 查询结果与最新快照。\n * Get OpenDesign quota credentials through device authorization, then refresh immediately.\n * The approval link and code are only written to the host log; after approval the control key is stored in the credential store and the workspace ID is filled in.\n * @returns The query result and the latest snapshot.\n */',
          },
          {
            kind: 'method',
            name: 'resetHistory',
            signature: 'resetHistory(): CostState',
            summary: '清空全部历史记录。Clear all history records.',
            jsDoc: '/**\n * 清空全部历史记录。\n * @returns 清空后的完整快照。\n * Clear all history records.\n * @returns The full snapshot after clearing.\n */',
          },
          {
            kind: 'method',
            name: 'getDaySessions',
            signature: 'getDaySessions(date: string): DayRecord',
            summary: '按需读取某一天的完整记录(含会话明细)。Read a day\'s full record on demand (with session details).',
            jsDoc: '/**\n * 按需读取某一天的完整记录(含会话明细;历史记录列表为轻量副本不含会话)。\n * @param date - 本地日期键 YYYY-MM-DD。\n * @returns 该日完整记录;不存在时返回零值记录。\n * Read a day\'s full record on demand (with session details; the history list is a light copy without sessions).\n * @param date - Local day key YYYY-MM-DD.\n * @returns The full day record; a zero record when absent.\n */',
          },
          {
            kind: 'method',
            name: 'getTopSessions',
            signature: 'getTopSessions(limit: number, sort?: string, dir?: string): TopSessions',
            summary: '跨全部日期按指定排序返回前 N 个会话(不分日期视角)。Return the top N sessions across all days with the given sort.',
            jsDoc: '/**\n * 跨全部日期返回前 N 个会话(每条带所属日期/标题/创建时刻)。\n * @param limit - 返回条数上限(服务端限制 1-500)。\n * @param sort - cost(费用) | time(创建时间) | recent(实时顺序)。\n * @param dir - asc | desc(默认 desc)。\n * @returns 会话列表(含 date/title/at 字段)。\n * Return the top N sessions across all days (each tagged with date/title/createdAt).\n * @param limit - Max rows to return (server clamps to 1-500).\n * @param sort - cost | time | recent (ledger/sidebar order).\n * @param dir - asc | desc (defaults to desc).\n * @returns Session list with date/title/at fields.\n */',
          },
          {
            kind: 'method',
            name: 'getSessionListCosts',
            signature: 'getSessionListCosts(query: { sessionIds: string[]; period: "total" | "today" }): unknown',
            summary: '批量读取可见会话的账本金额与 Token 汇总。Read recorded amounts for visible sessions in one batch.',
          },
          {
            kind: 'method',
            name: 'getTurnCost',
            signature: 'getTurnCost(sessionId: string, startSeq: number, endSeq: number, displayCurrency?: DisplayCurrency): TurnCost',
            summary: '读取已完成轮次的分项用量与估算费用。Read recorded usage and estimated costs for a completed turn.',
          },
          {
            kind: 'method',
            name: 'getTurnCostDetails',
            signature: 'getTurnCostDetails(sessionId: string, startSeq: number, endSeq: number, displayCurrency?: DisplayCurrency): TurnCost',
            summary: '读取含子代理和后台任务分项的本轮明细。Read turn details with separate subagent and background charges.',
          },
          {
            kind: 'method',
            name: 'getSessionCost',
            signature: 'getSessionCost(sessionId: string): SessionCost',
            summary: '读取本会话跨日期账本及可选的子代理费用汇总。Read a session ledger and optional descendant costs.',
            jsDoc: '/** 只读会话费用;后代合计不改变每日账本。Read-only cost summary; descendant costs never rewrite daily totals. */',
          },
          {
            kind: 'method', name: 'quotaModelAccess',
            signature: 'quotaModelAccess(request: QuotaModelQuery): Promise<QuotaModelResult>',
            summary: '在额度页保存模型凭据、查找模型或将所选模型添加到 DSH。Manage model access from Quotas.',
          },
          {
            kind: 'method', name: 'commandCodeAuth',
            signature: 'commandCodeAuth(request: CommandCodeAuthQuery): Promise<CommandCodeAuthState>',
            summary: '管理 CommandCode 浏览器登录和凭据验证。Manage CommandCode sign-in and validation.',
          },
          {
            kind: 'method', name: 'superGrokAuth',
            signature: 'superGrokAuth(request: SuperGrokAuthQuery): Promise<SuperGrokAuthState>',
            summary: '管理单账号 SuperGrok OAuth 登录、回调、取消和退出。Manage native single-account SuperGrok OAuth.',
          },
          {
            kind: 'method',
            name: 'setCredential',
            signature: 'setCredential(target: CredentialTarget, value: CredentialValue): Promise<FetchPricesResult>',
            summary: '把一枚密钥写入 DSH 凭据库。Store a credential in the DSH credential store.',
            jsDoc: '/**\n * 把一枚密钥写入 DSH 凭据库(v1.6.8)。密钥不再经 updateConfig 传递:\n * config 中的密钥字段只留空占位(且不落盘),值一律存进宿主凭据库。\n * v1.7.6 新增 customVar:<NAME> 目标:自定义余额请求头 {{VAR}} 占位符的同名密钥\n * 也走这一入口写入,与模型页共享变量名即共用同一把密钥。\n * @param target - balance | goQuota | codingPlans.<id> | codingPlans.volcengine.ak | codingPlans.volcengine.sk | customVar:VAR_NAME\n * @param value - 密钥明文(非空)\n * @returns 写入结果与最新快照\n * Store a credential in the DSH credential store (v1.6.8). Credentials no longer travel\n * through updateConfig: config keeps blank placeholders only (and never persists them).\n * v1.7.6 adds the customVar:<NAME> target: keys for custom-balance header {{VAR}}\n * placeholders are stored through this same entry; sharing a variable name with the\n * Models page shares the same key.\n * @param target - balance | goQuota | codingPlans.<id> | codingPlans.volcengine.ak | codingPlans.volcengine.sk | customVar:VAR_NAME\n * @param value - The plaintext credential (non-empty)\n * @returns The write result and the latest snapshot\n */',
          },
          {
            kind: 'method',
            name: 'clearCredential',
            signature: 'clearCredential(target: CredentialTarget): Promise<FetchPricesResult>',
            summary: '从 DSH 凭据库移除一枚密钥。Remove a credential from the DSH credential store.',
            jsDoc: '/**\n * 从 DSH 凭据库移除一枚密钥(v1.6.8),并清掉 config 中可能残留的旧明文。\n * @param target - 同 setCredential\n * @returns 移除结果与最新快照\n * Remove a credential from the DSH credential store (v1.6.8), also clearing any\n * leftover plaintext in config.\n * @param target - Same as setCredential\n * @returns The removal result and the latest snapshot\n */',
          },
        ],
        types: [],
      },
    ],
    events: [],
    objects: [],
  },
}

export default TYPERT
