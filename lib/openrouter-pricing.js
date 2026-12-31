import { DEFAULT_PROVIDER_PRICE_TABLE, OPENROUTER_MODELS_URL, normalizePrice, parseOpenRouterModels, providerPriceFingerprint as fingerprint } from './pricing.js'
import { applyConfigPatch, repairLedgerPricing } from './store.js'
import { fetchWithRetry, readJsonBounded } from './net.js'
import { createOpenRouterRefreshState } from './openrouter-refresh-state.js'

const MIGRATION = 'pricing-openrouter-v1'
const baseline = (ledger, id) => ledger.openrouterPriceHashes?.[id]
  ?? fingerprint(DEFAULT_PROVIDER_PRICE_TABLE.openrouter.models[id])
const managed = (ledger, id, entry) => baseline(ledger, id) === fingerprint(entry)

/** OpenRouter 模型 id 中,价格已偏离同步基线(即用户手改过)的集合。
 *  与刷新时跳过覆盖的判定同源(managed),只读不改写任何价格或哈希。
 *  刷新逻辑只对 managed 条目写回,故未列入者下次同步仍会被官方价覆盖。 */
export function lockedOpenRouterIds(ledger) {
  const models = ledger.config?.prices?.providers?.openrouter?.models ?? {}
  const ids = []
  for (const [id, entry] of Object.entries(models)) {
    if (!managed(ledger, id, entry)) ids.push(id)
  }
  return ids
}

/** 把某条 OpenRouter 价格交回自动同步:将该条基线记为「当前值」,
 *  使 managed() 重新为真,下一次刷新即用官方价覆盖并刷新基线。
 *  不删条目、不发网络请求,故交回期间该模型仍按现值计费,不会被误判为未定价。 */
export function releaseOpenRouterLock(ledger, id) {
  const entry = ledger.config?.prices?.providers?.openrouter?.models?.[id]
  if (entry === undefined) return false
  const hash = fingerprint(entry)
  if (hash === null) return false
  ledger.openrouterPriceHashes = { ...ledger.openrouterPriceHashes, [id]: hash }
  return true
}

/** 只估算 OpenRouter 零费用桶；已记金额、其他厂商和显式映射保持原样。 */
export function repairOpenRouterLedger(ledger) {
  if (ledger.pricingHistory) return { recostedBuckets: 0 }
  if (ledger.migrations.includes(MIGRATION)) return { recostedBuckets: 0 }
  return repairLedgerPricing(ledger, (key, bucket) => {
    const sep = key.indexOf(':')
    if (!['openrouter', 'llm-openrouter'].includes(key.slice(0, sep)) || Number(bucket.cost) !== 0) return false
    const id = key.slice(sep + 1), entry = ledger.config.prices?.providers?.openrouter?.models?.[id]
    if (Object.hasOwn(ledger.config.priceOverrides ?? {}, 'openrouter:' + id)) return false
    return !!entry && managed(ledger, id, entry)
  })
}

/** 每个账本共享一次在途请求；总超时覆盖响应体，卸载取消并阻止迟到写入。 */
export function createOpenRouterPriceRefresh(ledger, { fetchImpl, timeoutMs = 20000, now = Date.now } = {}) {
  const refreshState = createOpenRouterRefreshState(ledger.path, now)
  let active = true, pending = null, controller = null
  const refresh = ({ automatic = false } = {}) => {
    if (!active || ledger.closed) return Promise.reject(new Error('OpenRouter price refresh disposed'))
    if (pending) return pending
    controller = new AbortController()
    const signal = controller.signal
    const timer = setTimeout(() => controller?.abort(new Error('OpenRouter price refresh timed out')), timeoutMs)
    timer.unref?.()
    pending = (async () => {
      if (automatic && !refreshState.claim()) return { count: 0, skipped: true, retryAfterMs: refreshState.retryAfterMs() }
      const response = await fetchWithRetry(OPENROUTER_MODELS_URL, {
        headers: { 'user-agent': 'dsh-cost-meter (DeepSeek Harness plugin)' }, redirect: 'error', signal,
      }, { attempts: 2, fetchImpl })
      if (!response.ok) {
        try { await response.body?.cancel?.() } catch {}
        throw new Error(`HTTP ${response.status}`)
      }
      const { models } = parseOpenRouterModels(await readJsonBounded(response, 4 * 1024 * 1024))
      if (ledger.backgroundWrite) await ledger.backgroundWrite.promise
      signal.throwIfAborted()
      if (!active || ledger.closed) throw new Error('OpenRouter price refresh disposed')
      // 网络等待后读取当前配置，保留期间的其他设置改动；手改价格不被覆盖。
      const previous = ledger.config.prices?.providers?.openrouter?.models ?? {}
      const merged = { ...previous }, hashes = { ...ledger.openrouterPriceHashes }
      let count = 0
      for (const [id, raw] of Object.entries(models)) {
        const entry = normalizePrice(raw)
        if (!entry) continue
        if (Object.hasOwn(previous, id) ? !managed(ledger, id, previous[id]) : hashes[id] !== undefined) continue
        merged[id] = { ...entry, ...(previous[id]?.notes ? { notes: previous[id].notes } : {}) }
        const history = previous[id]?.rateHistory ?? DEFAULT_PROVIDER_PRICE_TABLE.openrouter.models[id]?.rateHistory
        if (history) merged[id].rateHistory = structuredClone(history)
        hashes[id] = fingerprint(merged[id])
        count++
      }
      const { config, errors } = applyConfigPatch(ledger.config, { prices: {
        ...ledger.config.prices,
        providers: { ...ledger.config.prices?.providers, openrouter: { models: merged } },
      } })
      if (errors.length) throw new Error(errors.join(';'))
      ledger.config = config
      ledger.openrouterPriceHashes = hashes
      // 离线启动只做快照范围的修复；首次目录成功后再完成迁移，避免永久漏掉其余模型。
      const repaired = repairOpenRouterLedger(ledger)
      if (!ledger.migrations.includes(MIGRATION)) ledger.migrations.push(MIGRATION)
      ledger.scheduleWrite()
      // Persist the new snapshot before marking it fresh across host restarts.
      ledger.flush()
      if (!ledger.pendingWrite) refreshState.success()
      return { count, ...repaired }
    })().finally(() => { clearTimeout(timer); pending = null; controller = null })
    return pending
  }
  return { refresh, dispose() { active = false; controller?.abort(new Error('OpenRouter price refresh disposed')) } }
}
