// Generated from src/codex-reset-forecast.js by scripts/build.mjs.
// Host only. Never forward account fields or display third-party markup.
import { readJsonBounded } from '../lib/net.js'

const FORECAST_URL = 'https://codex-reset.com/api/forecast'
const FEED_URL = 'https://codex-reset.com/api/feed'
const MINUTE = 60_000
const RECENT = 120 * MINUTE

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return NaN
  const ms = Date.parse(value)
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19) ? ms : NaN
}
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100
const pair = (p24, p48) => percent(p24) && percent(p48) && p24 <= p48 ? { p24, p48 } : null
const active = row => row && (row.active === undefined || row.active === true) && !row.withdrawn && !row.corrected
const target = row => row?.window?.target_kind === 'deadline' ? timestamp(row.window.target_at) : NaN
const commitment = row => active(row) && row.kind === 'signal' && row.signal_type === 'dated_commitment'
  && (row.score?.band == null || row.score.band === 'dated_commitment') && row.signal_tier !== 'tease'

function announcementOf(raw, outlook, now, updatedAt) {
  // latest_alert persists after a watch closes. A model percentage, hint or
  // tease alone is never an announcement, regardless of its numeric score.
  const alert = raw.latest_alert, signal = raw.official_signal, display = outlook?.display_signal
  const deadline = target(alert), at = timestamp(signal?.at)
  if (raw.mode !== 'announced' || alert?.kind !== 'watch' || alert.state !== 'active'
    || alert.corrected !== false || !active(alert) || !commitment(signal)
    || typeof alert.id !== 'string' || !alert.id.trim() || signal.tweet_id !== alert.id
    || !(at <= Math.min(now, updatedAt)) || timestamp(alert.source_at) !== at
    || !(deadline > now) || target(signal) !== deadline) return null

  // Only a matching typed signal can identify a banked grant or global reset.
  // Never infer the type from the prose, the probability model or the URL.
  if (display != null && (!commitment(display) || display.tweet_id !== alert.id || timestamp(display.at) !== at
    || target(display) !== deadline
    || outlook.mode !== 'announced' || (signal.reset_type && display.reset_type !== signal.reset_type))) return null
  const type = display?.reset_type ?? signal.reset_type
  const kind = type === 'global' || type === 'banked' ? type : 'unknown'
  const score = percent(alert.score) && alert.score === signal.score?.value
    && (display == null || display.score?.value === alert.score) ? alert.score : null
  const strong = kind !== 'unknown' && score !== null && score >= 85
    && (raw.signal_score == null || raw.signal_score.value === score)
  return { kind, at, deadline, score, strong }
}

function recentEvents(raw, outlook, now, updatedAt) {
  const events = []
  const recent = at => at > now - RECENT && at <= Math.min(now, updatedAt)
  // /developers documents last_reset_at as the latest confirmed global event.
  const lastReset = timestamp(raw.last_reset_at)
  const last = outlook?.last_opportunity
  const at = timestamp(last?.at), known = timestamp(last?.known_at)
  const valid = recent(at) && known >= at && known <= Math.min(now, updatedAt)
    && Array.isArray(last?.types) && active(last) && last.confirmed !== false
  if (recent(lastReset)) events.push({ kind: 'global', at: lastReset })
  else if (valid && last.types.includes('global') && last.evidence === 'accepted_global') {
    events.push({ kind: 'global', at })
  }

  // A completed opportunity is distinct from a signal, a credit expiry, or
  // an announcement awaiting observation. It says nothing about this account.
  if (valid && last.types.includes('banked') && (last.banked_state == null || last.banked_state === 'available')) {
    const historical = Array.isArray(outlook.history_times_utc) && outlook.history_times_utc.some(t => timestamp(t) === at)
    const observed = last.evidence === 'observed_banked' || last.evidence === 'banked_observed'
    const completed = (historical || last.banked_state === 'available')
      && (last.evidence == null || last.evidence === 'accepted_banked')
    if (observed || completed) {
      events.push({ kind: 'banked', at })
    }
  }
  return events
}

export function parseForecast(raw, now = Date.now()) {
  const updatedAt = timestamp(raw?.updated_at)
  const expiresAt = updatedAt + 30 * MINUTE
  if (!(updatedAt <= now + 2 * MINUTE && expiresAt > now)) return null

  // Never mix horizons from different models or different publication times.
  const candidate = raw.reset_outlook
  const outlook = candidate?.scope === 'global_or_new_banked'
    && (candidate.updated_at == null || timestamp(candidate.updated_at) === updatedAt) ? candidate : null
  const model = outlook?.probabilities
  const combined = pair(model?.model_24h, model?.model_48h)
  const global = pair(raw.probabilities?.rounded_24h, raw.probabilities?.rounded_48h)
  const probability = combined || global ? { ...(combined ?? global), combined: !!combined } : null
  const events = recentEvents(raw, outlook, now, updatedAt)
  const announcement = announcementOf(raw, outlook, now, updatedAt)
  if (!announcement && !probability && !events.length) return null
  return {
    updatedAt, expiresAt, deadline: announcement?.deadline ?? null, probability,
    global: combined ? global : null, announcement, events,
  }
}

// Banked grants can be announced without a deadline, or be visible only
// to the tracker's monitoring accounts. The public feed carries these facts
// separately from its forecast. Ignore guesses, previews and old records.
export function parseResetFeed(raw, now = Date.now()) {
  const checked = timestamp(raw?.fetched_at)
  if (raw?.stale !== false || !Array.isArray(raw.events)
    || !(checked <= now + 2 * MINUTE && checked > now - 30 * MINUTE)) return null
  const events = {}
  for (const row of raw.events) {
    const at = timestamp(row?.announced_at)
    if (!(at <= Math.min(now, checked) && at > now - RECENT)
      || row.preview !== false || !active(row) || row.confirmed === false) continue
    // Match the documented global confirmation rule and the observed grant
    // state, never a keyword in an untrusted post or the grant flag alone.
    if (row.group === 'reset' && row.announcement_state === 'announced' && row.scope === 'global'
      && row.observation_result === 'reset_observed') {
      if (!(events.global?.at >= at)) events.global = { kind: 'global', at }
    } else if (row.group === 'credits' && row.reset_kind === 'banked') {
      const announced = row.source === 'live' && ['announced', 'arriving'].includes(row.banked_state)
        && ['medium', 'high'].includes(row.confidence)
      const observed = row.source === 'observed' && row.banked_state === 'available' && row.confidence === 'high'
      const previous = events.banked
      if ((announced || observed) && (!previous || at > previous.at
        || (at === previous.at && observed && previous.announced))) {
        events.banked = { kind: 'banked', at, ...(announced ? { announced: true } : {}) }
      }
    }
  }
  return { checked, expiresAt: checked + 30 * MINUTE, events: Object.values(events) }
}

function withReports(snapshot, feed, now) {
  const value = current(snapshot, now)
  if (!feed || feed.expiresAt <= now) return value
  // Observations have their own publication clock. A short-lived model can
  // expire before the feed arrives. Never attach expired odds to a new grant.
  if (!value) return current({
    updatedAt: feed.checked, expiresAt: feed.expiresAt, events: feed.events,
    deadline: null, announcement: null, probability: null, global: null,
  }, now)
  const events = new Map(value.events.map(row => [row.kind, row]))
  let expiresAt = value.expiresAt
  for (const row of feed.events) {
    if (row.at > now - RECENT && row.at > (events.get(row.kind)?.at ?? 0)) {
      events.set(row.kind, row)
      // The combined response cannot outlive a report it displays.
      expiresAt = Math.min(expiresAt, feed.expiresAt)
    }
  }
  const signal = value.announcement
  // An observed reset supersedes an earlier deadline. A parallel banked
  // announcement never cancels a global watch or creates a false reset.
  const last = events.get(signal?.kind)
  const done = last && !last.announced && last.at >= signal.at
  return { ...value, expiresAt, events: [...events.values()], ...(done ? { announcement: null, deadline: null } : {}) }
}

function current(snapshot, now) {
  if (!(snapshot?.expiresAt > now)) return null
  const events = snapshot.events.filter(event => event.at > now - RECENT)
  const deadline = snapshot.deadline > now ? snapshot.deadline : null
  if (!deadline && !snapshot.probability && !events.length) return null
  return { ...snapshot, deadline, announcement: deadline ? snapshot.announcement : null, events }
}

export function createForecast({ enabled, alerts = () => false, version, fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 12000 }) {
  let cached = null, pending, checked = -Infinity, retryAt = 0, failures = 0, closed = false
  let feed, nextFeed = 0
  const published = time => withReports(cached, alerts() ? feed : null, time)
  const allowed = () => !closed && enabled() === true
  function cancel() {
    pending?.controller.abort()
    pending = undefined
    // Drop the snapshot but preserve the provider's minimum interval and backoff.
    cached = null
    feed = undefined
    nextFeed = 0
  }
  async function request(controller, checkFeed) {
    try {
      const response = await fetchImpl(checkFeed ? FEED_URL : FORECAST_URL, {
        method: 'GET', redirect: 'error', credentials: 'omit', signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'dsh-cost-meter/' + version + ' (+https://github.com/Han-1413141/dsh-cost-meter)' },
      })
      if (controller.signal.aborted) {
        await response.body?.cancel()
        return null
      }
      if (response.status !== 200) {
        const retry = response.headers.get('retry-after')
        if (retry) {
          const until = /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry)
          if (Number.isFinite(until)) retryAt = Math.max(retryAt, until)
        }
        await response.body?.cancel()
        return null
      }
      const raw = await readJsonBounded(response, 256 * 1024, { signal: controller.signal, timeoutMs })
      const header = response.headers.get('x-published-expires-at')
      const expires = header === null ? Infinity : timestamp(header)
      const time = now()
      if (!(expires > time) || controller.signal.aborted) return null
      const value = checkFeed ? parseResetFeed(raw, time) : parseForecast(raw, time)
      if (!value || expires <= (value.updatedAt ?? value.checked)) return null
      value.expiresAt = Math.min(value.expiresAt, expires)
      return value
    } catch { return null }
  }
  async function read() {
    if (!allowed()) { cancel(); return null }
    if (pending) return pending.promise
    const time = now()
    // /developers: at most one request per minute, including rapid toggles.
    // Some snapshots have a publication lifetime of just a few minutes.
    // Refresh a shorter-lived forecast on expiry without bypassing rate limits.
    const due = alerts() ? checked + MINUTE : Math.min(checked + 10 * MINUTE, cached?.expiresAt ?? Infinity)
    if (time < retryAt || time < Math.max(checked + MINUTE, due)) return published(time)
    // Swap one regular poll for the smaller live feed instead of fetching
    // the entire timeline or running a second poller. Never exceed 1 GET/min.
    // After a long pause check the primary global signal first. In a running
    // session, short publisher lifetimes must not starve grant checks.
    const checkFeed = alerts() && nextFeed > 0 && time >= nextFeed && cached !== null && time - checked <= 2 * MINUTE
    checked = time
    const controller = new AbortController()
    // Settle even when the transport ignores the abort signal.
    const aborted = new Promise(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }))
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const promise = Promise.race([aborted, request(controller, checkFeed)]).then(value => {
      clearTimeout(timer)
      if (pending?.controller !== controller) return null
      pending = undefined
      if (!allowed()) { cancel(); return null }
      if (checkFeed) {
        // A feed failure must not erase or extend a still-fresh forecast.
        feed = !controller.signal.aborted && alerts() ? value : null
        nextFeed = checked + 10 * MINUTE
        return published(now())
      }
      cached = controller.signal.aborted ? null : value
      if (cached && !nextFeed) nextFeed = checked + 2 * MINUTE
      if (cached) failures = 0
      else {
        failures = Math.min(failures + 1, 5)
        retryAt = Math.max(retryAt, checked + Math.min(10, 2 ** (failures - 1)) * MINUTE)
      }
      return published(now())
    })
    pending = { controller, promise }
    return promise
  }
  return { read, cancel, dispose() { closed = true; cancel() } }
}
