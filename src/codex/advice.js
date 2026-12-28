// Reuse successful quota reads. Keep at most six observations in memory for
// each unchanged window. Never share a rate across a source or window change.
const observedRates = new WeakMap()
const samplesByCache = new WeakMap()
export function recordQuotaPace(cache) {
  const { windows, fetchedAt, source, provider } = cache
  const prior = samplesByCache.get(cache)
  if (cache.status !== 'ok' || cache.stale || !windows || !Number.isFinite(fetchedAt)) {
    samplesByCache.delete(cache)
    return
  }
  if (prior?.windows === windows) return
  const state = { windows, source, provider }
  samplesByCache.set(cache, state)
  const minute = 60_000
  for (const key of ['five', 'weekly']) {
    const win = windows[key]
    const end = Date.parse(win?.resetsAt)
    if (!Number.isFinite(end) || end <= fetchedAt || !Number.isFinite(win.percent)) continue
    const same = prior?.source === source && prior?.provider === provider && prior?.[key]?.end === end
    const points = same ? prior[key].points : []
    const last = points.at(-1)
    if (last && (fetchedAt < last.at || fetchedAt - last.at > 12 * minute || win.percent < last.used)) points.length = 0
    state[key] = { end, points }
    // Frequent manual refreshes must not crowd out the automatic observations.
    if (points.length && fetchedAt - last.at < 2 * minute) {
      const rate = observedRates.get(prior.windows[key])
      if (rate) observedRates.set(win, rate)
      continue
    }
    points.push({ at: fetchedAt, used: win.percent })
    while (points.length > 6 || points[0].at < fetchedAt - 30 * minute) points.shift()
    const span = fetchedAt - points[0].at
    if (span < 10 * minute || points.length < 3 || win.percent - points[0].used < 3) continue
    // Median pairwise slope limits the influence of rounded or bursty samples.
    // A single jump surrounded by idle reads is insufficient evidence.
    const slopes = []
    let increases = 0
    for (let i = 1; i < points.length; i++) {
      if (points[i].used > points[i - 1].used) increases++
      for (let j = 0; j < i; j++) slopes.push((points[i].used - points[j].used) / (points[i].at - points[j].at))
    }
    if (increases < 2 || win.percent === last.used) continue
    slopes.sort((a, b) => a - b)
    const middle = slopes.length >> 1
    const rate = (slopes[middle] + slopes[(slopes.length - 1) >> 1]) / 2
    if (rate > 0) observedRates.set(win, { rate, minutes: Math.round(span / minute) })
  }
}

/** Local, read-only guidance. Both windows count the same work, so compare
 * time to first constraint, never add their percentages or their rates. */
export function resetAdvice(snap, info, announcement, en, now = Date.now(), inNotice = false) {
  const minute = 60_000, hour = 60 * minute
  const text = (zh, english) => en?.text ? en.text(zh, english) : en ? english : zh
  const time = ms => new Date(ms + 8 * hour).toISOString().slice(5, 16).replace('T', ' ') + ' UTC+8'
  const stamp = ms => Number.isSafeInteger(ms) && ms > now && ms <= 8640000000000000 - 8 * hour
  const hasCredit = Number.isSafeInteger(info?.available) && info.available > 0
  const expiry = hasCredit && stamp(info.active?.[0]) ? info.active[0] : Infinity
  const deadline = announcement?.kind === 'global' && announcement.strong === true && stamp(announcement.deadline)
    ? announcement.deadline : Infinity
  if (snap?.status !== 'ok' || snap.stale || (!hasCredit && !Number.isFinite(deadline))) return ''
  const fetched = snap.fetchedAt
  // Normal polling is every five minutes. Never project stale or pre-refresh usage.
  if (!Number.isSafeInteger(fetched) || fetched <= 0 || fetched > now || now - fetched > 10 * minute) return ''

  const windows = []
  for (const key of ['five', 'weekly']) {
    const win = snap.windows?.[key]
    if (!win) continue
    const used = win.percent
    if (!Number.isFinite(used) || used < 0 || used > 100) return ''
    const weekly = key === 'weekly'
    const name = weekly ? text('周额度', 'Weekly quota') : text('5 小时额度', '5h quota')
    const span = (weekly ? 168 : 5) * hour
    const end = Date.parse(win.resetsAt)
    if (end <= now) return ''
    const elapsed = fetched + span - end
    // Reject short samples and tiny usage. At a hard stop we need no rate.
    const average = elapsed >= (weekly ? 6 * hour : 15 * minute) && used >= 5
    const averageHit = average ? fetched + elapsed * (100 - used) / used : Infinity
    const recent = observedRates.get(win)
    const recentHit = recent && elapsed >= 0 ? fetched + (100 - used) / recent.rate : Infinity
    // A short burst is informative about the next task, not the coming week.
    const useRecent = recentHit < averageHit && recentHit <= fetched + 90 * minute && recentHit < end
    const estimate = useRecent ? recentHit : averageHit
    const reliable = average || useRecent
    const hit = used === 100 ? now : estimate < end ? Math.max(now, estimate) : Infinity
    windows.push({ name, used, end: elapsed >= 0 ? end : NaN, hit, reliable, recent: useRecent ? recent.minutes : 0 })
  }
  if (!windows.length) return ''
  const mostUsed = Math.max(...windows.map(w => w.used))
  const global = windows.some(w => !Number.isFinite(w.end) || deadline < w.end) && Number.isFinite(deadline)
  if (!hasCredit && !global) return ''
  // When both limits already bind, work can only resume after the later refresh.
  const blocked = windows.filter(w => w.used === 100)
  const first = blocked[0] ?? windows.reduce((a, b) => a.hit <= b.hit ? a : b)
  const hit = first.hit
  const ample = mostUsed < 80 && hit > deadline
  const early = global && ample ? (inNotice
    ? text('可把原定稍后做的任务提前，先用现有额度。', 'Bring planned work forward and use the remaining quota first.')
    : text('全局重置可能在 ' + time(deadline) + ' 前生效，余量不叠加，可提前做必要任务。',
      'A global reset may apply by ' + time(deadline) + '. Quota won’t stack. Bring planned work forward.')) : ''
  if (!mostUsed) return early || text('额度已满，先做必要任务，有消耗后再看。', 'Quota is full. Recheck after doing planned work.')
  const recovery = blocked.length ? Math.max(...blocked.map(w => w.end)) : first.end
  const label = blocked.length > 1 ? text('两项额度', 'Both limits') : first.name
  const reason = blocked.length ? text(label + '已用尽。', label + ' exhausted.')
    : !Number.isFinite(hit) ? ''
    : hit === now ? text(label + '可能已用尽，请刷新。', label + ' may be exhausted. Refresh to check.')
    : first.recent ? text('若延续近 ' + first.recent + ' 分钟的用量，' + label + '约 ' + time(hit) + ' 用尽。',
      label + ' may run out around ' + time(hit) + ' at the last ' + first.recent + ' minutes’ pace.')
    : text('按本期均速，' + label + '约 ' + time(hit) + ' 用尽。', label + ' may run out around ' + time(hit) + ' at this period’s average pace.')
  const join = (...parts) => parts.filter(Boolean).join(en ? ' ' : '')
  // A short interruption may be preferable to spending a full reset.
  const grace = 15 * minute
  if (Number.isFinite(hit) && recovery <= hit + grace && (!global || recovery <= deadline)) {
    return join(reason, text('若能等，' + time(recovery) + ' 自然恢复后再看。', 'If you can wait, recheck after the scheduled refresh at ' + time(recovery) + '.'))
  }
  if (global && deadline <= hit + grace) {
    const short = !reason && mostUsed >= 80 ? text('余量不多，优先安排紧急任务。', 'Quota is low. Prioritize urgent tasks.') : ''
    const note = join(early ? '' : reason, short, early || (!inNotice && text('全局重置可能在 ' + time(deadline) + ' 前生效。', 'A global reset may apply by ' + time(deadline) + '.')))
    if (!hasCredit) return note
    if (expiry <= deadline) return join(note, text('首张券在 ' + time(expiry) + ' 到期，若已受限且急用，别等到过期。',
      'First credit expires at ' + time(expiry) + '. If blocked and urgent, redeem before expiry.'))
    return join(note, text('能等就留券，受限且急用再考虑用券。', 'Save the credit unless blocked and unable to wait.'))
  }
  if (!hasCredit) return join(reason, early)
  const soon = expiry - now <= 48 * hour
  if (!soon && mostUsed <= 20) return join(reason, text('先用现有额度。手动用券通常需一项剩余低于 80%，到期前 48 小时放宽至低于 100%。',
    'Use quota first. Manual redemption needs one limit below 80% remaining, or below 100% in the last 48h.'))
  if (!blocked.length && Number.isFinite(expiry) && (soon || Number.isFinite(hit)) && expiry <= hit + grace) {
    return join(early, text('先用现有额度，首张券 ' + time(expiry) + ' 到期。到期前若仍有任务且额度不足，再考虑用券。',
      'Use quota first. First credit expires at ' + time(expiry) + '. Redeem before then if quota is short for planned work.'))
  }
  if (Number.isFinite(hit)) {
    const which = Number.isFinite(expiry) ? text('最早到期的券', 'the earliest-expiring credit') : text('券（先确认有效期）', 'a credit after checking expiry')
    const action = blocked.length ? text('急需继续时可现在用' + which + '。', 'If urgent, use ' + which + ' now.')
      : text('届时若受限且需继续，再用' + which + '。', 'If blocked and still working then, use ' + which + '.')
    const caution = global && deadline < recovery && deadline < expiry ? text('若能等到 ' + time(deadline) + '，先看全局重置是否生效。',
      'If you can wait until ' + time(deadline) + ', check for a global reset first.') : ''
    return join(reason, action, caution)
  }
  if (windows.some(w => !w.reliable)) return text('暂难估算用尽时间。先用现有额度，快用尽且需继续时再考虑用券。',
    'Too little data to estimate. Save the credit until nearly out and still working.')
  const next = Math.min(...windows.map(w => w.end))
  return text('按本期均速，先留券，' + time(next) + ' 自然恢复后再看。', 'At this pace, save the credit and recheck after the next refresh at ' + time(next) + '.')
}
