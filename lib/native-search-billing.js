import { watchNativeSearch } from './native-search-hooks.js'
/**
 * DeepSeek 原生搜索不经过 llm/stream，且宿主会丢弃 Messages 响应的 usage。
 * 在搜索作用域内观察官方 Messages 响应诊断及 fetch 的已解析 JSON。
 * 不读取请求 headers/body，也不改变搜索返回值、取消或错误语义。
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { channel } from 'node:diagnostics_channel'
import { randomUUID } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { gunzipSync, inflateSync, brotliDecompressSync } from 'node:zlib'
import { recordNativeSearchUsage } from './native-search-history.js'
import { observeSearchFetch } from './native-search-fetch.js'
import { WEB_REQUEST_PATHS, webRequestUsage, nativeServerSearchFees } from './web-request-pricing.js'
export { NATIVE_SEARCH_USAGE_EVENT, isNativeSearchUsageEvent } from './native-search-events.js'

const MAX_BODY_BYTES = 4 * 1024 * 1024
const monitors = new WeakMap()

const dayKey = (at) => {
  const date = new Date(at)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const count = (value) => Number.isSafeInteger(value) && value >= 0

/** Anthropic 的 input_tokens 不含两类 cache token；五桶不能重复加总。 */
export function nativeSearchUsage(response) {
  const source = response?.usage
  if (!source || !count(source.input_tokens) || !count(source.output_tokens)) return null
  for (const key of ['cache_read_input_tokens', 'cache_creation_input_tokens']) {
    if (source[key] !== undefined && !count(source[key])) return null
  }
  if (typeof response.model !== 'string' || !/^deepseek-[a-z\d._:-]{1,120}$/i.test(response.model)) return null
  return {
    model: response.model, webSource: 'messages',
    usage: {
      inputTokens: source.input_tokens,
      outputTokens: source.output_tokens,
      cacheReadTokens: source.cache_read_input_tokens ?? 0,
      cacheWriteTokens: source.cache_creation_input_tokens ?? 0,
      reasoningTokens: 0,
    },
  }
}

function officialRequest(request) {
  return request?.method === 'POST' && String(request.origin) === 'https://api.deepseek.com'
    && (request.path === '/anthropic/v1/messages' || Object.hasOwn(WEB_REQUEST_PATHS, request.path))
}

function responseEncoding(headers) {
  if (Array.isArray(headers)) {
    for (let i = 0; i + 1 < headers.length; i += 2) {
      if (String(headers[i]).toLowerCase() === 'content-encoding') return String(headers[i + 1]).trim().toLowerCase()
    }
    return ''
  }
  return String(headers?.['content-encoding'] ?? '').trim().toLowerCase()
}

function parseBody(request) {
  let bytes = Buffer.concat(request.chunks, request.bytes)
  const options = { maxOutputLength: MAX_BODY_BYTES }
  if (request.encoding === 'gzip') bytes = gunzipSync(bytes, options)
  else if (request.encoding === 'deflate') bytes = inflateSync(bytes, options)
  else if (request.encoding === 'br') bytes = brotliDecompressSync(bytes, options)
  else if (request.encoding !== '' && request.encoding !== 'identity') return null
  const value = JSON.parse(bytes.toString('utf8'))
  return WEB_REQUEST_PATHS[request.path] ? webRequestUsage(value, request.path) : withServerFees(value, request.startedAtMs)
}

function withServerFees(value, atMs) {
  const usage = nativeSearchUsage(value)
  return usage ? { ...usage, serverFees: nativeServerSearchFees(value, atMs) } : null
}

/**
 * 可注入诊断通道/目标判定仅用于不付费的本地回归；生产固定使用官方端点。
 * 每个 HTTP request 独立计数，相同 token 的并发/重复搜索不会相互去重。
 */
export function createNativeSearchBilling({ account, record = () => {}, uncovered = () => {}, diagnose = () => {}, now = Date.now, targetRequest = officialRequest, diagnostics = channel, fetchTarget = globalThis, selection = () => ({}) }) {
  const scope = new AsyncLocalStorage()
  const searchSignal = new AsyncLocalStorage()
  const fetchScope = new AsyncLocalStorage()
  const requests = new WeakMap()
  const pending = new Set()
  const signals = new Set()
  const subscriptions = []
  let active = true
  const readSelection = () => { try { const value = selection(); return { searchProvider: value?.searchProvider, fetchProvider: value?.fetchProvider } } catch { return {} } }
  const seen = name => { try { diagnose(name) } catch {} }
  const subscribe = (name, listener) => {
    const source = diagnostics(`undici:request:${name}`)
    // diagnostics_channel 的监听器不得抛错，否则 Node 会作为 uncaughtException 处理。
    const safe = (event) => { try { if (active) listener(event) } catch {} }
    source.subscribe(safe)
    subscriptions.push(() => source.unsubscribe(safe))
  }
  const miss = (item, reason) => {
    item = item.attempt?.item ?? item
    if (item.coverageReported) return
    item.coverageReported = true
    try { uncovered({ startedAtMs: item.startedAtMs, reason }) } catch {}
  }
  const finishSignal = (signal, report = false) => {
    clearTimeout(signal.timer)
    signals.delete(signal)
    if (report && signal.pending) miss(signal, 'request-unobserved')
    signal.pending = false
  }
  const capture = (item, chunk, source) => {
    if (!active || item.done || item.status < 200 || item.status >= 300 || item.tooLarge) return
    // 兼容层与诊断通道可能同时出现，只选先到达的一条，不重复累计响应字节。
    if (item.captureSource && item.captureSource !== source) return
    item.captureSource = source
    item.bytes += chunk.byteLength
    if (item.bytes > MAX_BODY_BYTES) { item.tooLarge = true; item.chunks = []; return }
    item.chunks.push(Buffer.from(chunk))
  }
  const release = (request, item) => {
    clearTimeout(item.timer)
    item.chunks = []
    try { item.restore?.() } catch {}
    item.restore = undefined
    item.release = undefined
    pending.delete(item)
    requests.delete(request)
  }
  const commit = (item, parsed) => {
    if (!active) return
    // Each HTTP request is independent. The marker only suppresses a
    // duplicate observation of the transport's returned JSON.
    if (item.attempt) item.attempt.observedResponseId = item.requestId
    if (parsed.skipped) return
    const { serverFees = [], ...usage } = parsed
    const selected = item.selection?.[parsed.webSource === 'fetch-api' ? 'fetchProvider' : 'searchProvider']
    const event = { ...usage, ...(['deepseek-official', 'deepseek-search-api', 'deepseek-fetch-api', 'http'].includes(selected) ? { webSelection: selected } : {}), provider: 'deepseek-official', startedAtMs: item.startedAtMs, requestId: item.requestId }
    try { account(event, item.session) } catch { miss(item, 'account-failed'); return }
    seen('accounted')
    if (item.session) {
      try { record(item.session, event) } catch { miss(item, 'history-unavailable') }
    } else miss(item, 'history-unavailable')
    for (const fee of serverFees) {
      const extra = { ...event, ...fee, requestId: randomUUID() }
      try { account(extra, item.session); if (item.session) record(item.session, extra) } catch { miss(item, 'account-failed') }
    }
  }
  const currentSearch = (path = '/anthropic/v1/messages') => {
    const signal = searchSignal.getStore()
    const current = scope.getStore()
    return current && !current.closed && (path !== '/anthropic/v1/messages' || !current.directOnly) ? current
      : path === '/anthropic/v1/messages' && signal?.pending && !signal.owner?.closed && now() - signal.at < 60_000 ? signal : null
  }
  const restoreFetch = observeSearchFetch({ target: fetchTarget, seen,
    context: path => active && !fetchScope.getStore() ? currentSearch(path) : null,
    run(attempt, operation) {
      const signal = searchSignal.getStore()
      if (signal) finishSignal(signal)
      const item = { session: attempt.current.session, selection: attempt.current.selection, path: attempt.path, startedAtMs: now(), requestId: randomUUID(), attempt, done: false }
      item.release = () => { clearTimeout(item.timer); pending.delete(item) }
      // Only event-only observations lack a run() finally block. A slow Web
      // call can legitimately take over a minute and still return a result.
      if (attempt.current !== scope.getStore()) {
        item.timer = setTimeout(() => { item.done = true; if (!attempt.observedResponseId) miss(item, 'response-incomplete'); item.release() }, 60_000)
        item.timer.unref?.()
        pending.add(item)
      }
      attempt.item = item
      attempt.current.requests.push(item)
      try { return fetchScope.run(attempt, operation) } catch (error) { item.done = true; item.release(); miss(item, 'response-incomplete'); throw error }
    },
    complete(attempt, response) {
      if (attempt.item.done) return
      attempt.item.done = true
      attempt.item.release()
      if (!active || attempt.observedResponseId) return
      seen('fetchResponse')
      const parsed = WEB_REQUEST_PATHS[attempt.path] ? webRequestUsage(response, attempt.path) : withServerFees(response, attempt.item.startedAtMs)
      if (parsed) commit(attempt.item, parsed)
      else miss(attempt.item, 'usage-unavailable')
    },
    ignored(attempt) { attempt.item.done = true; attempt.item.release() },
    failed(attempt) { if (attempt.item.done) return; attempt.item.done = true; attempt.item.release(); if (active && !attempt.observedResponseId) miss(attempt.item, 'response-incomplete') },
  })
  subscribe('create', ({ request }) => {
    seen('requestCreateAny')
    if (request?.method !== 'POST') seen('requestMethodMismatch')
    else if (String(request.origin) !== 'https://api.deepseek.com') seen('requestOriginMismatch')
    else if (request.path !== '/anthropic/v1/messages' && !Object.hasOwn(WEB_REQUEST_PATHS, request.path)) seen('requestPathMismatch')
    if (!targetRequest(request)) return
    seen('officialRequest')
    const signal = searchSignal.getStore()
    const scoped = scope.getStore()
    // A transport can make other requests while handling this fetch. Never
    // attribute a different endpoint's diagnostics to the outer attempt.
    const outer = fetchScope.getStore()
    const attempt = outer?.path === request.path ? outer : undefined
    if (outer && !attempt && scoped === outer.current && request.path === '/anthropic/v1/messages' && !signal?.pending) return
    const current = currentSearch(request.path) ?? attempt?.current
    if (current?.closed) return
    if (!current) { seen('unscopedRequest'); return }
    seen('matchedRequest')
    if (signal) finishSignal(signal)
    const item = { session: current.session, selection: current.selection, path: request.path, startedAtMs: now(), requestId: randomUUID(), bytes: 0, chunks: [], encoding: '', status: 0, done: false }
    item.attempt = attempt
    item.previousResponseId = attempt?.observedResponseId
    requests.set(request, item)
    current.requests.push(item)
    pending.add(item)
    item.release = () => release(request, item)
    if (current !== scoped) {
      item.timer = setTimeout(() => {
        item.done = true; miss(item, 'response-incomplete'); release(request, item)
      }, 60_000)
      item.timer.unref?.()
    }
    // Node 20/22 的 undici 6 尚无响应 body 诊断通道。只观察这一请求的
    // onData，不更换 dispatcher/fetch；保留 this/返回值，并在结束/卸载时恢复。
    // 这是有能力检测的旧运行时兼容层；宿主更换网络实现后退回缺口提示。
    const own = Object.getOwnPropertyDescriptor(request, 'onData')
    const original = request.onData
    if (typeof original === 'function' && own?.configurable !== false && Object.isExtensible(request)) {
      const wrapped = function (...args) {
        try { capture(item, args[0], 'onData') } catch {}
        return Reflect.apply(original, this, args)
      }
      Object.defineProperty(request, 'onData', { configurable: true, writable: true, value: wrapped })
      item.restore = () => {
        if (Object.getOwnPropertyDescriptor(request, 'onData')?.value !== wrapped) return
        if (own) Object.defineProperty(request, 'onData', own)
        else delete request.onData
      }
    }
  })
  subscribe('headers', ({ request, response }) => {
    const item = requests.get(request)
    if (!item) return
    seen('responseHeaders')
    item.status = response.statusCode
    item.encoding = responseEncoding(response.headers)
  })
  subscribe('bodyChunkReceived', ({ request, chunk }) => {
    const item = requests.get(request)
    if (item) capture(item, chunk, 'diagnostic')
  })
  subscribe('trailers', ({ request }) => {
    const item = requests.get(request)
    if (!item || item.done) return
    seen('responseComplete')
    item.done = true
    try {
      if (item.status < 200 || item.status >= 300) return
      if (WEB_REQUEST_PATHS[item.path] && item.status !== 200) return
      // JSON may already have supplied this response without diagnostics.
      // A different HTTP request completing before JSON does not cover it.
      if (item.attempt && item.attempt.observedResponseId === item.attempt.item.requestId) return
      // A successful retry with unreadable diagnostic bytes may need JSON
      // fallback. Never clear a concurrent sibling's successful observation.
      if (item.previousResponseId && item.previousResponseId === item.attempt.observedResponseId) item.attempt.observedResponseId = null
      const parsed = item.tooLarge || item.bytes === 0 ? null : parseBody(item)
      if (!parsed) { if (!item.attempt) miss(item, 'usage-unavailable'); return }
      commit(item, parsed)
    } catch {
      if (!item.attempt) miss(item, 'usage-unavailable')
    } finally {
      release(request, item)
    }
  })
  subscribe('error', ({ request }) => {
    const item = requests.get(request)
    if (!item || item.done) return
    item.done = true
    // 请求已派发后的中断可能发生费用，但没有完整 usage 时不能猜测金额。
    miss(item, 'response-incomplete')
    release(request, item)
  })
  return {
    // The host publishes this exact event immediately before native search
    // dispatch. It gives the request its own session boundary even when another
    // plugin replaces web.search or the tool invokes a previously saved method.
    signal(session, event) {
      if (!active) return
      if (event?.type === 'web/deepseek-search-llm-request') {
        restoreFetch.refresh()
        seen('searchEvent')
        if (event.data?.endpoint !== 'https://api.deepseek.com/anthropic/v1/messages') { seen('otherEndpoint'); return }
        const at = now()
        const signal = { session, selection: readSelection(), at, startedAtMs: at, pending: true, requests: [], owner: scope.getStore() }
        signals.add(signal)
        signal.timer = setTimeout(() => finishSignal(signal, true), 60_000)
        signal.timer.unref?.()
        searchSignal.enterWith(signal)
      } else if (['tool/result', 'turn/end', 'step/end'].includes(event?.type)) {
        for (const signal of signals) if (signal.session?.id === session?.id) finishSignal(signal, true)
      }
    },
    async run(operation, session, directOnly = false) {
      if (!active) return operation()
      restoreFetch.refresh()
      // A tool can reject before its parallel Web calls settle (#827).
      // Inherit the session, never the parent's pending-request lifetime.
      const parent = scope.getStore()
      if (!parent?.closed) session ??= parent?.session
      seen('searchScope')
      const current = { session, selection: readSelection(), requests: [], directOnly }
      try { return await scope.run(current, operation) }
      finally {
        current.closed = true
        // A host event without any matching request used to leave no evidence.
        // Only official search events imply a gap; other providers also use web.search.
        for (const signal of signals) if (signal.owner === current) {
          if (signal.pending && current.requests.length === 0) miss(signal, 'request-unobserved')
          finishSignal(signal)
        }
        for (const item of current.requests) {
          if (!item.done) {
            item.done = true
            if (active && !item.attempt?.observedResponseId) miss(item, 'response-incomplete')
            item.release()
          }
        }
      }
    },
    dispose() {
      active = false
      for (const signal of signals) finishSignal(signal)
      for (const unsubscribe of subscriptions) unsubscribe()
      for (const item of pending) { item.done = true; item.release() }
      pending.clear()
      scope.disable()
      searchSignal.disable()
      fetchScope.disable()
      restoreFetch()
    },
  }
}

// 同一宿主热重载时旧实例可能仍在提交。按文件共享计数和写入队列，
// 最后一个实例卸载且提交完毕后即释放，避免新实例从尚未替换的旧文件起算。
const coverageWriters = globalThis[Symbol.for('dsh-cost-meter.searchCoverageWriters')] ??= new Map()
function createCoverageWriter(path) {
  const writer = { days: {}, refs: 0, active: 0 }
  try {
    const raw = statSync(path).size < 64 * 1024 ? readFileSync(path, 'utf8') : ''
    if (raw.length < 64 * 1024) {
      const parsed = JSON.parse(raw)
      for (const [day, total] of Object.entries(parsed.days ?? {})) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && count(total)) writer.days[day] = total
      }
    }
  } catch {}
  let timer, pending = Promise.resolve(), queued = false, dirty = false
  writer.flush = () => {
    clearTimeout(timer)
    timer = undefined
    if (queued) return pending
    // 最多一个写入和一个待提交批次。轮到本批时再取快照，慢盘期间的
    // 新计数会合入下一批，不在计数回调里等待 I/O，也不并发覆盖目标文件。
    queued = true
    pending = pending.then(async () => {
      queued = false
      if (!dirty) return
      dirty = false
      const temp = `${path}.${randomUUID()}.tmp`
      try {
        const data = JSON.stringify({ days: writer.days, runtime: writer.runtime })
        await mkdir(dirname(path), { recursive: true })
        await writeFile(temp, data, { flag: 'wx' })
        await rename(temp, path)
      } catch (error) {
        dirty = true
        if (error?.code !== 'EEXIST') await unlink(temp).catch(() => {})
        console.warn('[dsh-cost-meter] 原生搜索覆盖提示未能持久化')
      }
    })
    return pending
  }
  writer.schedule = () => {
    dirty = true
    if (timer || queued) return
    timer = setTimeout(writer.flush, 1000)
    timer.unref?.()
  }
  return writer
}

/** 仅保存计数和日期，重启仍能解释未覆盖调用；不写查询、响应正文或凭据。 */
export function createSearchCoverage(path, now = Date.now) {
  const file = resolve(path)
  const key = process.platform === 'win32' ? file.toLowerCase() : file
  const writer = coverageWriters.get(key) ?? createCoverageWriter(file)
  coverageWriters.set(key, writer)
  writer.refs++
  let closing
  // 同时挂载的观察者共用本轮诊断，卸载后重新挂载则只延续每日缺口。
  if (writer.active++ === 0) {
    writer.runtime = { startedAtMs: now(), pid: process.pid, node: process.version, undici: process.versions.undici ?? '', counters: {}, reasons: {} }
    try { writer.runtime.pluginVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version } catch {}
  }
  const runtime = writer.runtime
  const increment = (map, key) => { map[key] = Math.min(Number.MAX_SAFE_INTEGER, (map[key] ?? 0) + 1) }
  // An empty runtime proves the observer was installed even if no request or
  // Session event ever reaches this process. Never persist arbitrary payloads.
  writer.schedule()
  return {
    observe(name) {
      if (closing) return
      if (!['searchScope', 'searchEvent', 'otherEndpoint', 'officialRequest', 'unscopedRequest', 'matchedRequest', 'responseHeaders', 'responseComplete', 'accounted', 'webObserved', 'fetchRequest', 'fetchResponse', 'requestCreateAny', 'requestMethodMismatch', 'requestOriginMismatch', 'requestPathMismatch'].includes(name)) return
      increment(runtime.counters, name); writer.schedule()
    },
    add({ startedAtMs, reason }) {
      if (closing) return
      const day = dayKey(startedAtMs)
      increment(writer.days, day)
      writer.days = Object.fromEntries(Object.entries(writer.days).sort(([a], [b]) => a.localeCompare(b)).slice(-90))
      if (['request-unobserved', 'response-incomplete', 'usage-unavailable', 'account-failed', 'history-unavailable'].includes(reason)) increment(runtime.reasons, reason)
      writer.schedule()
    },
    today() { return writer.days[dayKey(now())] ?? 0 },
    close() {
      if (closing) return closing
      writer.active--
      closing = writer.flush().then(() => {
        if (--writer.refs === 0) coverageWriters.delete(key)
      })
      return closing
    },
  }
}

/** 保留已有对账偏差信息，将真实发生的搜索覆盖缺口追加到同一个提示。 */
export function nativeSearchReconcile(ledger, locale, reconcile) {
  const missed = monitors.get(ledger)?.coverage.today() ?? 0
  if (!missed) return reconcile
  const message = locale === 'en'
    ? `${missed} search request(s) today could not be fully recorded.`
    : `今日 ${missed} 次搜索未完整计入统计。`
  const balanceMessage = reconcile?.ok === false ? reconcile.message : ''
  return { ok: false, message: [balanceMessage, message].filter(Boolean).join('\n'), balanceMessage, searchMessage: message }
}

/** 可选 web 服务：未安装搜索能力时不影响插件启动。 */
export function installNativeSearchBilling(ctx, ledger, hooksInstalled = false) {
  if (monitors.has(ledger)) return hooksInstalled ? monitors.get(ledger) : undefined
  const coverage = createSearchCoverage(`${ledger.path}.native-search-coverage.json`)
  const monitor = createNativeSearchBilling({
    selection: () => ctx.get?.('settings')?.get?.('web'),
    account(event, session) {
      const usage = event.usage
      ledger.account({ input: usage.inputTokens, output: usage.outputTokens, cacheRead: usage.cacheReadTokens, cacheWrite: usage.cacheWriteTokens, reasoning: usage.reasoningTokens }, event.model, session?.id, event.startedAtMs, event.provider, undefined, event.requestFee)
    },
    // Never infer an append contract from function source. Host logs remain read-only;
    // the plugin journal retains exact usage for imports and currency repricing.
    record(session, event) { recordNativeSearchUsage(ledger.path, session.id, event) },
    uncovered: (event) => coverage.add(event),
    diagnose: (name) => coverage.observe(name),
  })
  const tracker = { monitor, coverage }
  monitors.set(ledger, tracker)
  ctx.effect(() => () => {
    monitor.dispose()
    if (monitors.get(ledger) === tracker) monitors.delete(ledger)
    return coverage.close()
  }, 'cost-meter: native search billing')
  if (hooksInstalled) return tracker
  // Direct Cordis plugins return only a disposer or nothing.
  watchNativeSearch(ctx, () => tracker)(tracker)
}
