import { attemptUsage, failedFinish } from './session-billing-events.js'
import * as z from './host-zod.js'
import { localDayKey } from './store.js'
import { fxRatesOf } from './exchange-rates.js'
import { isNativeSearchUsageEvent } from './native-search-billing.js'
import { requestFeeCostCny } from './web-request-pricing.js'
import { costOf, providerPriceEntryFor, usdFromCost, isWrapperProviderId, wrapperUpstreamProvider, responseModelOfEvent, resolveResponseModelFallback } from './pricing.js'
import { USAGE_DEDUP_WINDOW_MS, usageFingerprint } from './usage-dedup.js'
import { findRecordedQuote } from './dynamic-pricing.js'
import { pricingConfigAt } from './billing-history.js'

// ── costUsage 会话投影 ─────────────────────────────────────────────────────

const magpieRouteSchema = z.object({ requestedModel: z.string(), provider: z.string() })
const usageProjectionSchema = z.object({
  magpieRoute: magpieRouteSchema.optional(),
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
  byModel: z.record(z.string(), z.object({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
    reasoning: z.number().optional(),
    cost: z.number(),
  })),
  byProviderModel: z.record(z.string(), z.object({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
    reasoning: z.number(),
    cost: z.number(),
  })).optional(),
})

/** 投影内部 state 的持久化校验 schema(dsh 0.1.1-rc.1 起的 stateSchema 契约)。 */
const usageProjectionBuckets = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
})
const usageProjectionByModel = z.record(z.string(), z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number().optional(),
  cost: z.number(),
}))
const usageProjectionByProviderModel = z.record(z.string(), z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  reasoning: z.number(),
  cost: z.number(),
}))
const usageProjectionStateSchema = z.object({
  magpieRoute: magpieRouteSchema.nullable().optional(),
  sessionId: z.string().optional(),
  stepStart: z.object({ key: z.string(), at: z.number() }).optional(),
  provider: z.string(),
  model: z.string(),
  totals: usageProjectionBuckets,
  byModel: usageProjectionByModel,
  byProviderModel: usageProjectionByProviderModel.optional(),
  last: z.object({
    key: z.string(),
    failed: z.boolean().optional(),
    provider: z.string(),
    model: z.string(),
    buckets: z.object({
      input: z.number(),
      output: z.number(),
      cacheRead: z.number(),
      cacheWrite: z.number(),
      reasoning: z.number(),
    }),
    cost: z.number(),
  }).nullable(),
  createdAt: z.number(),
  // fork 种子边界(session/end-seed 事件的 seq;-1 = 未见过边界/非 fork 会话)。
  seedEndSeq: z.number(),
  // 影子累计(仅 totals/byModel/byProviderModel,与主聚合同链推进):fork 边界
  // 到达前无法区分种子事件,先照常入主聚合并同步记入影子;边界到达时整段扣回。
  shadow: z.object({
    totals: usageProjectionBuckets,
    byModel: usageProjectionByModel,
    byProviderModel: usageProjectionByProviderModel,
  }),
  // v6(issue #61):seedLength 来自 fork header 的 parentSession/seedLength(若提供),
  // seedDeducted 标记影子是否已扣回(多 end-seed 场景的延迟扣除)。
  seedLength: z.number().optional(),
  seedDeducted: z.boolean().optional(),
  // 指纹窗口去重的滚动状态(issue #76):近期 (model, 五桶指纹) 列表,10s 窗,
  // w=1 表示包装层改挂样本。有界(fold 内截断 ≤25),旧 checkpoint 缺省视为空。
  recent: z.array(z.object({
    fp: z.string(),
    at: z.number(),
    w: z.number().optional(),
  })).max(32).optional(),
  nativeSearchIds: z.array(z.string()).max(128).optional(),
})

const projectionViews = new WeakMap()
/** DSH compares views by identity. A step start or request header only changes internal state. */
function projectionView(state) {
  const previous = projectionViews.get(state.totals)
  if (previous && previous.byModel === state.byModel && previous.byProviderModel === state.byProviderModel
    && previous.magpieRoute === state.magpieRoute) return previous
  const view = {
    ...(state.magpieRoute ? { magpieRoute: state.magpieRoute } : {}),
    input: state.totals.input,
    output: state.totals.output,
    cacheRead: state.totals.cacheRead,
    cacheWrite: state.totals.cacheWrite,
    reasoning: state.totals.reasoning,
    cost: state.totals.cost,
    byModel: state.byModel,
    byProviderModel: state.byProviderModel,
  }
  projectionViews.set(state.totals, view)
  return view
}

/**
 * 按 sign(+1/-1)把 source 的聚合(totals/byModel/byProviderModel)并入 target,
 * 返回新对象(不改入参)。fork 边界扣回影子累计时以 sign = -1 调用。
 */
function mergeBuckets(target, source, sign) {
  const totals = { ...target.totals }
  const byModel = { ...target.byModel }
  const byProviderModel = { ...(target.byProviderModel ?? {}) }
  for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'cost']) {
    totals[field] = (totals[field] ?? 0) + sign * (source.totals?.[field] ?? 0)
  }
  for (const [model, bucket] of Object.entries(source.byModel ?? {})) {
    const current = byModel[model] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 }
    byModel[model] = {
      input: current.input + sign * (bucket.input ?? 0),
      output: current.output + sign * (bucket.output ?? 0),
      cacheRead: current.cacheRead + sign * (bucket.cacheRead ?? 0),
      cacheWrite: current.cacheWrite + sign * (bucket.cacheWrite ?? 0),
      reasoning: (current.reasoning ?? 0) + sign * (bucket.reasoning ?? 0),
      cost: current.cost + sign * (bucket.cost ?? 0),
    }
  }
  for (const [providerKey, bucket] of Object.entries(source.byProviderModel ?? {})) {
    const current = byProviderModel[providerKey] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 }
    byProviderModel[providerKey] = {
      input: current.input + sign * (bucket.input ?? 0),
      output: current.output + sign * (bucket.output ?? 0),
      cacheRead: current.cacheRead + sign * (bucket.cacheRead ?? 0),
      cacheWrite: current.cacheWrite + sign * (bucket.cacheWrite ?? 0),
      reasoning: current.reasoning + sign * (bucket.reasoning ?? 0),
      cost: current.cost + sign * (bucket.cost ?? 0),
    }
  }
  return { totals, byModel, byProviderModel }
}

/**
 * costUsage 会话投影工厂:闭包账本,按事件时刻(event.time)用当时的价格档位
 * 逐次计费(峰谷时代前按 legacyBase,之后按峰谷两档),保证会话徽章历史正确。
 */
export function makeCostUsageProjection(ledger) {
  // A durable settlement can still replace the final usage of a failed stream.
  // A new stream or step can also start before such a settlement arrives.
  const resumeFailedStep = (state, key) => state.last?.failed && state.last.key === key
    ? { ...state, last: null, recent: [] } : state
  const zeroBuckets = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0 })
  const emptyShadow = () => ({ totals: zeroBuckets(), byModel: {}, byProviderModel: {} })
  // 扣回影子累计(种子量)并清理空桶/last,标记已扣除。
  const deductShadow = (state) => {
    const shadow = state.shadow ?? emptyShadow()
    const hasShadow = shadow.totals.input !== 0 || shadow.totals.output !== 0 || shadow.totals.cacheRead !== 0 || shadow.totals.cacheWrite !== 0 || shadow.totals.reasoning !== 0 || shadow.totals.cost !== 0
      || Object.keys(shadow.byModel ?? {}).length > 0 || Object.keys(shadow.byProviderModel ?? {}).length > 0
    if (!hasShadow) return { ...state, shadow: emptyShadow(), seedDeducted: true, last: null }
    const source = { totals: shadow.totals, byModel: shadow.byModel, byProviderModel: shadow.byProviderModel }
    const merged = mergeBuckets({ totals: state.totals, byModel: state.byModel, byProviderModel: state.byProviderModel }, source, -1)
    for (const [model, bucket] of Object.entries(merged.byModel)) {
      if ((bucket.input ?? 0) === 0 && (bucket.output ?? 0) === 0 && (bucket.cacheRead ?? 0) === 0
        && (bucket.cacheWrite ?? 0) === 0 && (bucket.reasoning ?? 0) === 0 && (bucket.cost ?? 0) === 0) delete merged.byModel[model]
    }
    for (const [providerKey, bucket] of Object.entries(merged.byProviderModel)) {
      if ((bucket.input ?? 0) === 0 && (bucket.output ?? 0) === 0 && (bucket.cacheRead ?? 0) === 0
        && (bucket.cacheWrite ?? 0) === 0 && (bucket.reasoning ?? 0) === 0 && (bucket.cost ?? 0) === 0) delete merged.byProviderModel[providerKey]
    }
    return { ...state, ...merged, shadow: emptyShadow(), seedDeducted: true, last: null }
  }
  return {
    key: 'costUsage',
    // 新旧宿主双兼容:dsh 0.1.1-rc.1 起契约为 stateSchema + wire(见下),
    // 0.1.0 及更早版本读取 schema + view——两套字段并存,各自宿主各取所需。
    schema: usageProjectionSchema,
    stateSchema: usageProjectionStateSchema,
    // v4→v5(issue #55):新增 seedEndSeq/shadow 字段并改用 session/end-seed
    // 边界过滤种子段;版本不匹配的旧 checkpoint 被宿主拒绝后全量重放自愈。
    // v5→v6(issue #61):seedLength/seedDeducted 延迟扣除,修复“种子段含父会话自己的 end-seed”
    // 导致的首个边界过小、中间种子漏扣的问题;取种子段内最大 end-seed,延迟至首个 own 事件再整段扣回。
    // v6→v7(issue #63):seedLength 仅显式取值,普通会话的 length 不再误作种子边界,避免非 fork 会话代币漏计。
    // v7→v8(issue #77):折叠计入 compaction/summary(压缩摘要调用,此前漏计);
    // 升版本触发宿主对旧 checkpoint 全量重放,历史摘要调用量随之补齐。
    // v8→v9(issue #109):默认回退补齐峰谷档位，旧金额 checkpoint 需按事件重放。
    // v10 (#130):新版宿主 init(header, inheritedEventCount) 区分恢复和继承。
    // 普通重启也追加 end-seed，不能把恢复前已付费的调用当作 fork 种子扣掉。
    // v13 (#558):配置模型无法识别计价时回落到 assistant/message.source.replayState.response.responseModel。
    // v14: when the host supplies an exact prefix, event sequence decides ownership.
    // v15: each failed attempt is a separate paid request, even on the same step.
    // v16: use the returned model for unpriced routes in assistant/attempt.
    stateVersion: 16,
    init: (header, inheritedEventCount) => {
      const known = Number.isInteger(inheritedEventCount) && inheritedEventCount >= 0
      const boundary = known ? inheritedEventCount : -1
      return { sessionId: header?.id ?? '', provider: 'deepseek', model: 'default', totals: zeroBuckets(), byModel: {}, byProviderModel: {}, last: null,
        createdAt: Number(header?.createdAt) || 0, seedEndSeq: boundary, shadow: emptyShadow(),
        seedLength: boundary, seedDeducted: known, recent: [] }
    },
    apply(state, event) {
      if (event.type === 'llm/retry' || event.type === 'llm/retry-started') {
        const next = { ...state, last: null, recent: [] }
        if (event.type === 'llm/retry-started' && event.time > 0) next.stepStart = { key: `${event.data?.turn ?? 0}:${event.data?.step ?? 0}`, at: event.time }
        return next
      }
      if (event.type === 'step/start' && Number.isFinite(event.time)) {
        const key = `${event.data?.turn ?? 0}:${event.data?.step ?? 0}`
        return { ...resumeFailedStep(state, key), stepStart: { key, at: event.time } }
      }
      // 兼容旧 checkpoint 的缺字段(版本升级前持久化的 v5 状态):缺省回落。
      if (state.seedDeducted === undefined) state.seedDeducted = false
      if (state.seedLength === undefined) state.seedLength = -1
      if (state.shadow === undefined) state.shadow = emptyShadow()
      if (state.recent === undefined) state.recent = []
      // fork 种子过滤(issue #38 / #55 / #61):DSH 的 fork 把父会话事件流整段拷贝进
      // 子会话日志。判定层级:
      // ① 新宿主(dsh 0.1.1-rc.1+,issue #55 主修复):日志含 session/end-seed 边界事件;
      //    v6 起延迟至首个 own 事件再整段扣回,解决种子段内父会话自身的 end-seed 被拷
      //    贝、首个边界过小而中间种子漏扣的问题(issue #61)。
      // ② 增强:若 header 携带 seedLength/parentSession(0.1.1-rc.2 起的 fork header),
      //    直接以 seedLength 为边界,无需依赖 end-seed 事件。
      // ③ 旧宿主兼容:仍按 time < createdAt 过滤(v1.5.34 起的旧规则)。
      if (event.type === 'session') {
        const created = Number(event.createdAt ?? event.data?.createdAt ?? event.header?.createdAt)
        // seedLength 仅取显式字段;旧版 fork 头曾用 length 表示种子长度,仅当 header 携带
        // parentSession(即确认为 fork 会话)时才回退 length,避免普通会话的 length(日志总长度)被误作种子边界(issue #63)。
        let rawSeedLen = event.seedLength ?? event.data?.seedLength ?? event.header?.seedLength ?? -1
        if (!(Number.isFinite(Number(rawSeedLen)) && Number(rawSeedLen) > 0)) {
          const isFork = event.parentSession != null || event.data?.parentSession != null || event.header?.parentSession != null
          if (isFork) rawSeedLen = event.length ?? event.data?.length ?? event.header?.length ?? -1
        }
        const seedLen = Number(rawSeedLen)
        let next = state
        let changed = false
        if (Number.isFinite(created) && created > 0 && created !== state.createdAt) {
          next = { ...next, createdAt: created }
          changed = true
        }
        if (Number.isFinite(seedLen) && seedLen > 0 && seedLen !== state.seedLength) {
          next = { ...next, seedLength: seedLen }
          // seedLength 即边界(seq < seedLength 为种子)
          if (seedLen > (next.seedEndSeq ?? -1)) next = { ...next, seedEndSeq: seedLen }
          changed = true
        }
        if (changed) return next
        return state
      }
      if (event.type === 'session/end-seed') {
        if (state.seedDeducted === true) return state
        const seq = Number(event.seq)
        if (!Number.isFinite(seq) || seq < 0) return state
        const eventMs = Number(event.time)
        // 父会话拷来的 end-seed 与子会话自己重启的 end-seed 区分:
        // 种子段的 end-seed 满足 time < createdAt(若有)或 seq < seedLength(若有);否则按全部计入 max(旧行为)。
        if (Number.isFinite(state.seedLength) && state.seedLength > 0 && seq >= state.seedLength) return state
        if (state.createdAt > 0 && Number.isFinite(eventMs) && eventMs > 0 && eventMs >= state.createdAt) return state
        if (seq <= (state.seedEndSeq ?? -1)) return state
        // 延迟扣除:仅更新边界,影子继续累计,首个 own 事件时整段扣回(issue #61)。
        return { ...state, seedEndSeq: seq }
      }
      const eventMs = Number(event.time)
      const eventSeq = Number(event.seq)
      const hasExactBoundary = state.seedLength >= 0 && Number.isSafeInteger(event.seq) && event.seq >= 0
      const isSeedBySeq = state.seedEndSeq >= 0 && Number.isFinite(eventSeq) && eventSeq < state.seedEndSeq
      const isSeedByTime = state.createdAt > 0 && Number.isFinite(eventMs) && eventMs > 0 && eventMs < state.createdAt
      const isSeed = hasExactBoundary ? eventSeq < state.seedLength : isSeedBySeq || isSeedByTime
      if (event.type === 'request/header') {
        // header 一律更新计费口径(与回放器/旧版状态机一致):种子 header
        // 只推进 provider/model 状态;fork 后自己首轮若未带新 header,
        // 沿用父会话最后的模型比回退 default 更接近真实计费。
        const model = event.data?.header?.config?.model
        const provider = event.data?.header?.config?.provider
        const nextModel = typeof model === 'string' && model.length > 0 ? model : 'default'
        const nextProvider = typeof provider === 'string' && provider.length > 0 ? provider : 'deepseek'
        return nextModel === state.model && nextProvider === state.provider ? state : { ...state, model: nextModel, provider: nextProvider }
      }
      // 延迟扣除(issue #61):首个 own 事件到达时,若存在未扣除的影子且 fork 边界已知,则整段扣回。
      // 解决种子段含多个 end-seed(父会话自身重启标记被拷贝)时,首个边界过小导致中间种子漏扣的问题。
      if (!isSeed && state.seedDeducted !== true && (state.seedEndSeq >= 0 || (Number.isFinite(state.seedLength) && state.seedLength > 0))) {
        const shadow = state.shadow ?? emptyShadow()
        const hasShadow = shadow.totals.input !== 0 || shadow.totals.output !== 0 || shadow.totals.cacheRead !== 0 || shadow.totals.cacheWrite !== 0 || shadow.totals.reasoning !== 0 || shadow.totals.cost !== 0
          || Object.keys(shadow.byModel ?? {}).length > 0 || Object.keys(shadow.byProviderModel ?? {}).length > 0
        // 只要 fork 边界已知,即便影子为空也标记已扣除,避免后续重复判断与对子会话自身 end-seed 的误处理
        if (hasShadow) {
          state = deductShadow(state)
        } else {
          state = { ...state, seedDeducted: true, shadow: emptyShadow(), last: null }
        }
      }
      if (isSeed) return state
      const finish = failedFinish(event)
      const sameStep = (finish || event.type === 'assistant/message')
        && state.last?.key === `${event.data?.turn ?? 0}:${event.data?.step ?? 0}`
      if (finish && sameStep) {
        state = { ...state, last: { ...state.last, failed: true } }
      }
      // Match createAttemptTracker: the terminal receipt replaces its own chunks,
      // then a failed attempt is final even if the next send has no start event.
      const closed = event.type === 'assistant/attempt' || (event.type === 'assistant/message'
        && (event.data?.interrupted === true || (sameStep && state.last?.failed === true)))
      if (event.type === 'assistant/message') {
        const source = event.data?.message?.source
        const response = source?.replayState?.response
        const requestedModel = source?.model
        const provider = response?.magpieProvider
        // Use only the successful main message's per-response attribution. Never infer an owner from the vendor model.
        const magpieRoute = source?.provider === 'dsh-magpie-connector-routing' &&
          response?.kind === 'dsh-magpie-connector-pi' && response.version === 1 &&
          typeof requestedModel === 'string' && /^(?:group|auto)\/.+/.test(requestedModel) &&
          typeof provider === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(provider)
          ? { requestedModel, provider: provider.toLowerCase() } : null
        if (magpieRoute || state.magpieRoute) state = { ...state, magpieRoute }
      }
      let usage = null
      let turn = 0
      let step = 0
      // compaction/summary(issue #77):压缩摘要调用是真实的一次 provider 计费
      // (走 ctx.llm.stream,实时账本钩子本就覆盖),但事件为 log-only、不是循环步
      // ——不占 (turn, step),自带路由(provider/model,两代宿主形态:
      // data.message.source.{provider,model} 与 data.{provider,model} 都兼容)。
      // 折叠按事件自带路由归因,缺省回落 header 状态;去重键独立于循环步。
      let eventProvider = null
      let eventModel = null
      let eventResponseModel = ''
      let keyOverride = null
      const nativeSearch = isNativeSearchUsageEvent(event)
      let nativeSearchIds = state.nativeSearchIds ?? []
      if (event.type === 'assistant/chunk' && event.data?.chunk?.type === 'usage') {
        usage = attemptUsage(event.data.chunk)
        if (!usage) return state
        turn = event.data.turn ?? 0
        step = event.data.step ?? 0
        state = resumeFailedStep(state, `${turn}:${step}`)
      } else if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
        usage = attemptUsage(event.data)
        if (!usage) return closed ? { ...state, last: null, recent: [] } : state
        turn = event.data.turn ?? 0
        step = event.data.step ?? 0
        eventProvider = event.data.message?.source?.provider
        eventModel = event.data.message?.source?.model
        eventResponseModel = responseModelOfEvent(event)
      } else if (nativeSearch && event.data?.usage != null && typeof event.data.requestId === 'string') {
        if (nativeSearchIds.includes(event.data.requestId)) return state
        nativeSearchIds = [...nativeSearchIds.slice(-127), event.data.requestId]
        usage = event.data.usage
        eventProvider = event.data.provider
        eventModel = event.data.model
        keyOverride = `search:${event.data.requestId}`
      } else if (event.type === 'compaction/summary' && event.data?.usage != null) {
        usage = event.data.usage
        const source = event.data.message?.source ?? {}
        eventProvider = typeof source.provider === 'string' && source.provider.length > 0 ? source.provider
          : (typeof event.data.provider === 'string' && event.data.provider.length > 0 ? event.data.provider : null)
        eventModel = typeof source.model === 'string' && source.model.length > 0 ? source.model
          : (typeof event.data.model === 'string' && event.data.model.length > 0 ? event.data.model : null)
        eventResponseModel = responseModelOfEvent(event)
        const seqNum = Number(event.seq)
        keyOverride = `compaction:${Number.isFinite(seqNum) && seqNum >= 0 ? seqNum : 't' + String(event.time ?? '')}`
      } else {
        return state
      }
      // modlens 视觉包装层(modlens-<upstream> / deepseek-modlens)把同一份 usage
      // 经上游 llm.stream 再转发一次:日志里同一调用出现两套 header+usage 事件
      // (issue #70)。v1.6.10 及之前对包装层 provider 状态一律跳过——整条链路均
      // 为包装型 id 的转售路由(如 modlens-go-ds4f)因此整单漏计,投影恒 0
      // (issue #76)。v1.6.11 起与账本入账钩子同语义:包装层样本先改挂上游 id,
      // 再按 (model, 五桶指纹) 10s 窗与已计入样本互斥——上游真实流先到或后到
      // 都只计一次;包装层单链照常计入,不再整单漏计。
      const rawProvider = typeof (eventProvider ?? state.provider) === 'string' ? (eventProvider ?? state.provider) : ''
      const wrapped = isWrapperProviderId(rawProvider)
      const effectiveProvider = wrapped ? (wrapperUpstreamProvider(rawProvider) ?? rawProvider) : rawProvider
      let model = typeof eventModel === 'string' && eventModel.length > 0 ? eventModel : state.model
      const buckets = {
        input: usage.inputTokens ?? 0,
        output: usage.outputTokens ?? 0,
        cacheRead: usage.cacheReadTokens ?? 0,
        cacheWrite: usage.cacheWriteTokens ?? 0,
        reasoning: usage.reasoningTokens ?? 0,
      }
      const key = keyOverride ?? `${turn}:${step}`
      // 按事件时刻计费(历史正确):峰谷时代前用 legacyBase,之后按峰谷两档。
      const billingTime = nativeSearch ? event.data.startedAtMs : event.time
      const atMs = Number.isFinite(Number(billingTime)) && Number(billingTime) > 0 ? Number(billingTime) : Date.now()
      const pricedAtMs = state.stepStart?.key === key && !nativeSearch ? state.stepStart.at : atMs
      const requestFee = nativeSearch ? event.data.requestFee : undefined
      let pricing = pricingConfigAt(ledger.config, pricedAtMs, state.sessionId, `${effectiveProvider}:${model}`)
      let resolved = requestFee ? { priced: true, entry: {}, currency: 'CNY', billingMode: 'flat' } : providerPriceEntryFor(effectiveProvider, model, pricing?.prices, {
        mode: pricing?.priceMatch === 'exact' ? 'exact' : 'auto',
        overrides: pricing?.priceOverrides,
      })
      let quote = !nativeSearch && findRecordedQuote(ledger.config, localDayKey(pricedAtMs), state.sessionId, effectiveProvider + ':' + model, buckets, pricedAtMs, atMs)
      if (!nativeSearch && !requestFee && eventResponseModel) {
        const fallback = resolveResponseModelFallback({
          configuredModel: model,
          responseModel: eventResponseModel,
          primaryResolved: resolved,
          hasConfiguredQuote: Boolean(quote),
          resolveFallback: candidate => {
            const nextPricing = pricingConfigAt(ledger.config, pricedAtMs, state.sessionId, `${effectiveProvider}:${candidate}`)
            const nextResolved = providerPriceEntryFor(effectiveProvider, candidate, nextPricing?.prices, {
              mode: nextPricing?.priceMatch === 'exact' ? 'exact' : 'auto',
              overrides: nextPricing?.priceOverrides,
            })
            const nextQuote = findRecordedQuote(ledger.config, localDayKey(pricedAtMs), state.sessionId, effectiveProvider + ':' + candidate, buckets, pricedAtMs, atMs)
            return { pricing: nextPricing, resolved: nextResolved, quote: nextQuote || null }
          },
        })
        if (fallback !== null) {
          model = fallback.model
          pricing = fallback.pricing
          resolved = fallback.resolved
          quote = fallback.quote || false
        }
      }
      const prev = state.last !== null && state.last.key === key ? state.last : null
      if (prev !== null && prev.provider === effectiveProvider && prev.model === model
        && prev.buckets.input === buckets.input && prev.buckets.output === buckets.output
        && prev.buckets.cacheRead === buckets.cacheRead && prev.buckets.cacheWrite === buckets.cacheWrite
        && prev.buckets.reasoning === buckets.reasoning) {
        return closed ? { ...state, last: null, recent: [] } : state
      }
      // 指纹窗口去重(与 lib/usage-dedup.js 同语义的序列化形态):先按窗口清扫
      // 滚动列表,重复转发跳过(清扫结果仍落回 state,保持窗口推进)。有界:
      // 超过 24 条先截断再判定,checkpoint 体积恒定。compaction/summary 不参与:
      // 它是单源事件(摘要结果只写一条日志,没有包装转发对),豁免既消除与
      // 邻近循环步同指纹的极小误杀面,也避免它影响其它样本的窗口判定。
      const fp = usageFingerprint(model, buckets, effectiveProvider)
      let recent = (Array.isArray(state.recent) ? state.recent : [])
        .filter(entry => entry !== null && typeof entry === 'object' && Number.isFinite(entry.at))
      if (recent.length > 24) recent = recent.slice(-24)
      const hitPlain = recent.some(entry => entry.w !== 1 && entry.fp === fp && Math.abs(atMs - entry.at) <= USAGE_DEDUP_WINDOW_MS)
      const hitRemapped = recent.some(entry => entry.w === 1 && entry.fp === fp && Math.abs(atMs - entry.at) <= USAGE_DEDUP_WINDOW_MS)
      if (keyOverride === null && (wrapped ? (hitPlain || hitRemapped) : hitRemapped)) {
        return closed ? { ...state, last: null, recent: [] } : { ...state, recent }
      }
      if (keyOverride === null) recent.push({ fp, at: atMs, ...(wrapped ? { w: 1 } : {}) })
      const peak = { enabled: pricing?.peakEnabled === true, effectiveAtMs: Date.parse(pricing?.peakEffectiveAt ?? ''), windows: pricing?.peakWindows, holidays: pricing?.peakHolidays }
      peak.enabled = ['deepseek-peak', 'utc-peak'].includes(resolved.billingMode) && peak.enabled
      const priced = requestFee ? requestFeeCostCny(requestFee, atMs) : resolved.priced ? costOf(buckets, resolved.entry, pricedAtMs, peak) : 0
      const billed = quote ? quote.total / quote.fx[quote.currency] : usdFromCost(priced, resolved.currency, fxRatesOf(pricing).CNY)
      // 同一 (turn, step) 的最终样本替换流式样本,先减后加,避免重复计数。
      const totals = { ...state.totals, reasoning: state.totals.reasoning ?? 0 }
      const byModel = { ...state.byModel }
      const byProviderModel = { ...(state.byProviderModel ?? {}) }
      // 影子累计与主聚合同链推进(共享 prev/last 去重基准,净增量恒一致):
      // fork 边界未到达且未扣除期间每个计入主聚合的样本同步记入影子;首个 own 事件时整段扣回;
      // 已扣除或非 fork 会话不镜像,节省状态体积。非 fork 会话影子随行增长但永不扣回——单遍折叠无法预知会话是否 fork。
      const mainAgg = { totals, byModel, byProviderModel }
      const mirrorSeed = state.seedDeducted !== true
      const shadowAgg = !mirrorSeed ? state.shadow ?? emptyShadow() : {
        totals: { ...(state.shadow?.totals ?? zeroBuckets()) },
        byModel: { ...(state.shadow?.byModel ?? {}) },
        byProviderModel: { ...(state.shadow?.byProviderModel ?? {}) },
      }
      const shiftInto = (agg, provider, model, bucket, cost, sign) => {
        agg.totals.input += sign * bucket.input
        agg.totals.output += sign * bucket.output
        agg.totals.cacheRead += sign * bucket.cacheRead
        agg.totals.cacheWrite += sign * bucket.cacheWrite
        agg.totals.reasoning += sign * bucket.reasoning
        agg.totals.cost += sign * cost
        const current = agg.byModel[model] ?? zeroBuckets()
        const nextModel = {
          input: current.input + sign * bucket.input,
          output: current.output + sign * bucket.output,
          cacheRead: current.cacheRead + sign * bucket.cacheRead,
          cacheWrite: current.cacheWrite + sign * bucket.cacheWrite,
          reasoning: (current.reasoning ?? 0) + sign * bucket.reasoning,
          cost: current.cost + sign * cost,
        }
        if (sign < 0 && nextModel.input === 0 && nextModel.output === 0 && nextModel.cacheRead === 0
          && nextModel.cacheWrite === 0 && nextModel.reasoning === 0 && nextModel.cost === 0) delete agg.byModel[model]
        else agg.byModel[model] = nextModel
        const providerKey = `${provider}:${model}`
        const providerCurrent = agg.byProviderModel[providerKey] ?? zeroBuckets()
        const nextProvider = {
          input: providerCurrent.input + sign * bucket.input,
          output: providerCurrent.output + sign * bucket.output,
          cacheRead: providerCurrent.cacheRead + sign * bucket.cacheRead,
          cacheWrite: providerCurrent.cacheWrite + sign * bucket.cacheWrite,
          reasoning: providerCurrent.reasoning + sign * bucket.reasoning,
          cost: providerCurrent.cost + sign * cost,
        }
        if (sign < 0 && nextProvider.input === 0 && nextProvider.output === 0 && nextProvider.cacheRead === 0
          && nextProvider.cacheWrite === 0 && nextProvider.reasoning === 0 && nextProvider.cost === 0) delete agg.byProviderModel[providerKey]
        else agg.byProviderModel[providerKey] = nextProvider
      }
      if (prev !== null) shiftInto(mainAgg, prev.provider, prev.model, prev.buckets, prev.cost, -1)
      shiftInto(mainAgg, effectiveProvider, model, buckets, billed, 1)
      if (mirrorSeed) {
        if (prev !== null) shiftInto(shadowAgg, prev.provider, prev.model, prev.buckets, prev.cost, -1)
        shiftInto(shadowAgg, effectiveProvider, model, buckets, billed, 1)
      }
      // createdAt/seedLength/seedDeducted 必须随状态携带:usage 样本更新不能丢掉 fork 过滤基准。
      // recent 随行:包装层转发对去重的滚动窗口状态(有界 ≤25 条)。
      const last = closed ? null : nativeSearch ? state.last
        : { key, provider: effectiveProvider, model, buckets, cost: billed }
      return { sessionId: state.sessionId, stepStart: state.stepStart, provider: state.provider, model: state.model, totals, byModel, byProviderModel, createdAt: state.createdAt, seedEndSeq: state.seedEndSeq, seedLength: state.seedLength, seedDeducted: state.seedDeducted, shadow: shadowAgg, recent: closed ? [] : recent, nativeSearchIds, ...(state.magpieRoute ? { magpieRoute: state.magpieRoute } : {}), last }
    },
    view: projectionView,
    // DSH 0.1.1-rc.1 起会话投影需声明 wire 才会向客户端推送(PR #39 by
    // @aaronlei):无 wire 的投影在 snapshot/onChanged/refold 中被跳过,
    // 客户端 useProjection('costUsage') 恒为空,输入区下方的会话费用随之
    // 隐藏。stateSchema 同为新契约必填——持久化恢复路径 restore() 会调用
    // stateSchema.parse(row.val) 且无 try-catch,缺省会在 checkpoint 恢复
    // 时 TypeError。wire.view 与外层 view 复用同一实现,避免两份取值漂移。
    wire: {
      // The open conversation receives the full projection. Session list amounts use getSessionListCosts.
      summary: false,
      viewSchema: usageProjectionSchema,
      view: projectionView,
    },
  }
}

/**
 * 测试导出(verify.mjs 行为级断言用;不参与宿主加载路径)。
 * issue #43 教训:宿主 restore() 对版本匹配的 checkpoint 行调用
 * stateSchema.parse(row.val) 且无 try-catch——schema 与真实 state 的
 * 匹配性必须行为级验证,源码字符串断言不能发现字段漂移。
 */
export const __testProjection = { usageProjectionSchema, usageProjectionStateSchema, projectionView, makeCostUsageProjection }
