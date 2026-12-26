// The public tracker can revise a signal at any time. Never infer an event
// from a probability or use arbitrary text, links or identifiers from the feed.
const minute = 60_000
const validTime = ms => Number.isSafeInteger(ms) && ms > 0 && ms <= 8640000000000000
const validScore = n => Number.isFinite(n) && n >= 0 && n <= 100
const validKind = kind => kind === 'global' || kind === 'banked'

export function decodeForecast(raw) {
  if (!raw) return null
  const { updatedAt, expiresAt, deadline, announcement: a } = raw
  if (!validTime(updatedAt) || !validTime(expiresAt) || expiresAt <= updatedAt || expiresAt > updatedAt + 30 * minute) return null
  function pair(p) {
    return validScore(p?.p24) && validScore(p.p48) && p.p24 <= p.p48 ? { p24: p.p24, p48: p.p48 } : null
  }
  const p = pair(raw.probability)
  const probability = p && typeof raw.probability.combined === 'boolean' ? { ...p, combined: raw.probability.combined } : null
  const global = probability?.combined ? pair(raw.global) : null
  const events = Array.isArray(raw.events) ? raw.events.slice(0, 2)
    .filter(row => validKind(row?.kind) && validTime(row.at) && row.at <= expiresAt)
    .map(({ kind, at, announced }) => ({ kind, at, announced: kind === 'banked' && announced === true })) : []
  const valid = validTime(deadline) && deadline > updatedAt && a?.deadline === deadline
    && validTime(a.at) && a.at <= updatedAt && (validKind(a.kind) || a.kind === 'unknown')
    && !events.some(event => !event.announced && event.kind === a.kind && event.at >= a.at)
  const score = validScore(a?.score) ? a.score : null
  const announcement = valid ? { at: a.at, deadline, kind: a.kind, score,
    strong: a.strong === true && validKind(a.kind) && score >= 85 } : null
  return announcement || probability || events.length
    ? { updatedAt, expiresAt, deadline: announcement?.deadline ?? null, probability, global, announcement, events } : null
}

export function activeForecast(value, now) {
  return value?.updatedAt <= now + 2 * minute && value.expiresAt > now ? value : null
}

// Keep the confirmed event separate from the preceding announcement. A score
// change, another poll or a new locale must not show the same notice twice.
export function resetEvents(config, value, expiry, now) {
  const feed = config.codexResetAlerts !== false && activeForecast(value, now)
  const notices = []
  if (feed) {
    const signal = feed.announcement
    if (signal?.strong && signal.at <= now && signal.deadline > now) {
      notices.push({ kind: signal.kind, phase: 'upcoming', time: signal.deadline, at: signal.at })
    }
    for (const event of feed.events) {
      if (event.announced && signal?.strong && signal.kind === 'banked' && signal.deadline > now) continue
      if (event.at <= now && event.at > now - 120 * minute) {
        notices.push({ kind: event.kind, phase: event.announced ? 'announced' : 'reported', time: event.at })
      }
    }
    notices.sort((a, b) => Number(a.kind === 'banked') - Number(b.kind === 'banked'))
  }
  if (config.codexResetExpiryAlerts === true && validTime(expiry) && expiry > now && expiry <= now + 1440 * minute) {
    notices.push({ kind: 'expiry', phase: 'local', time: expiry })
  }
  return notices.map(event => ({ ...event, id: [event.kind, event.phase, event.at ?? event.time].join('-') }))
}
