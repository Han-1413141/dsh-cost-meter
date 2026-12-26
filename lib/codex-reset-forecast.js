// Generated from src/codex-reset-forecast.js by scripts/build.mjs.
// Host only. Never forward account fields or display third-party markup.
const FORECAST_URL = 'https://codex-reset.com/api/forecast'
const MINUTE = 60_000
function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return NaN
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN
}
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100

export function parseForecast(raw, now = Date.now()) {
  const updatedAt = timestamp(raw?.updated_at)
  const expiresAt = updatedAt + 30 * MINUTE
  if (!(updatedAt <= now + 2 * MINUTE && expiresAt > now)) return null

  // The homepage's combined model (global OR a new banked grant) is experimental.
  // Only fall back as a complete pair to the documented top-level forecast.
  const outlook = raw.reset_outlook
  const model = outlook?.probabilities
  const combined = outlook?.scope === 'global_or_new_banked'
    && (outlook.updated_at == null || timestamp(outlook.updated_at) === updatedAt)
    && percent(model?.model_24h) && percent(model?.model_48h) && model.model_24h <= model.model_48h
  const p24 = combined ? model.model_24h : raw.probabilities?.rounded_24h
  const p48 = combined ? model.model_48h : raw.probabilities?.rounded_48h
  const probability = percent(p24) && percent(p48) && p24 <= p48 ? { p24, p48, combined } : null

  // latest_alert survives a closed window. Require the active watch as well.
  const alert = raw.latest_alert, signal = raw.official_signal
  const target = timestamp(alert?.window?.target_at)
  const deadline = alert?.kind === 'watch' && alert.state === 'active' && alert.corrected === false
    && signal && typeof signal === 'object' && !Array.isArray(signal) && (signal.active === undefined || signal.active === true)
    && !signal.withdrawn && !signal.corrected && !alert.withdrawn
    && typeof alert.id === 'string' && alert.id.trim() && signal.tweet_id === alert.id
    && alert.window?.target_kind === 'deadline' && target > now ? target : null
  return deadline || probability ? { updatedAt, expiresAt, deadline, probability } : null
}

export function createForecast({ enabled, version, fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 8000 }) {
  let cached = null, pending, next = 0, closed = false
  const allowed = () => !closed && enabled() === true
  function cancel() {
    pending?.controller.abort()
    pending = undefined
    // Keep already published, still-fresh public data across quick off/on toggles.
    if (closed) cached = null
  }
  async function request(controller) {
    try {
      const response = await fetchImpl(FORECAST_URL, {
        method: 'GET', redirect: 'error', credentials: 'omit', signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'dsh-cost-meter/' + version + ' (+https://github.com/Han-1413141/dsh-cost-meter)' },
      })
      if (controller.signal.aborted) return null
      if (response.status !== 200) {
        const retry = response.headers.get('retry-after')
        if (retry) {
          const until = /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry)
          if (Number.isFinite(until)) next = Math.max(next, until)
        }
        await response.body?.cancel()
        return null
      }
      const parts = []
      let size = 0
      for await (const chunk of response.body) {
        if ((size += chunk.length) > 256 * 1024) return null
        parts.push(chunk)
      }
      return parseForecast(JSON.parse(Buffer.concat(parts).toString('utf8')), now())
    } catch { return null }
  }
  async function read() {
    if (!allowed()) { cancel(); return null }
    if (pending) return pending.promise
    if (now() < next) return cached?.expiresAt > now() ? cached : null
    next = now() + 10 * MINUTE
    const controller = new AbortController()
    // Settle even when the transport ignores the abort signal.
    const aborted = new Promise(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }))
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const promise = Promise.race([aborted, request(controller)]).then(value => {
      clearTimeout(timer)
      if (pending?.controller !== controller) return null
      pending = undefined
      cached = !controller.signal.aborted && allowed() ? value : null
      return cached
    })
    pending = { controller, promise }
    return promise
  }
  return { read, cancel, dispose() { closed = true; cancel() } }
}
