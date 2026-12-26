/** Local, read-only guidance. Both windows count the same work, so compare
 * time to first constraint, never add their percentages or their rates. */
export function resetAdvice(snap, info, announcement, en, now = Date.now()) {
  const minute = 60_000, hour = 60 * minute
  const text = (zh, english) => en ? english : zh
  const time = ms => new Date(ms + 8 * hour).toISOString().slice(5, 16).replace('T', ' ') + ' UTC+8'
  const stamp = ms => Number.isSafeInteger(ms) && ms > now && ms <= 8640000000000000 - 8 * hour
  const hasCredit = Number.isSafeInteger(info?.available) && info.available > 0
  const expiry = hasCredit && stamp(info.active?.[0]) ? info.active[0] : Infinity
  const deadline = announcement?.kind === 'global' && announcement.strong === true && stamp(announcement.deadline)
    ? announcement.deadline : Infinity
  if (snap?.status !== 'ok' || (!hasCredit && !Number.isFinite(deadline))) return ''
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
    const reliable = elapsed >= (weekly ? 6 * hour : 15 * minute) && used >= 5
    const estimate = reliable ? fetched + elapsed * (100 - used) / used : Infinity
    const hit = used === 100 ? now : estimate < end ? Math.max(now, estimate) : Infinity
    windows.push({ name, used, end: elapsed >= 0 ? end : NaN, hit, reliable })
  }
  if (!windows.length) return ''
  const mostUsed = Math.max(...windows.map(w => w.used))
  const global = windows.some(w => !Number.isFinite(w.end) || deadline < w.end) && Number.isFinite(deadline)
  if (!hasCredit && !global) return ''
  const early = global && mostUsed < 100 ? text(
    '全局重置可能在 ' + time(deadline) + ' 前覆盖本账号，余额不叠加，可提前做必要任务。',
    'A global reset may reach you by ' + time(deadline) + '. Quota won’t stack. Bring planned work forward.') : ''
  if (!mostUsed) return early || text('额度已满，先做必要任务，有消耗后再看。', 'Quota is full. Recheck after doing planned work.')

  // When both limits already bind, work can only resume after the later refresh.
  const blocked = windows.filter(w => w.used === 100)
  const first = blocked[0] ?? windows.reduce((a, b) => a.hit <= b.hit ? a : b)
  const hit = first.hit
  const recovery = blocked.length ? Math.max(...blocked.map(w => w.end)) : first.end
  const label = blocked.length > 1 ? text('两项额度', 'Both limits') : first.name
  const reason = blocked.length ? text(label + '已用尽。', label + ' exhausted.')
    : !Number.isFinite(hit) ? ''
    : hit === now ? text(label + '可能已用尽，请刷新。', label + ' may be exhausted. Refresh to check.')
    : text('按本期均速，' + label + '约 ' + time(hit) + ' 用尽。', label + ' may run out around ' + time(hit) + ' at this period’s average pace.')
  const join = (...parts) => parts.filter(Boolean).join(en ? ' ' : '')
  // A short interruption may be preferable to spending a full reset.
  const grace = 15 * minute
  if (Number.isFinite(hit) && recovery <= hit + grace && (!global || recovery <= deadline)) {
    return join(reason, text('若能等，' + time(recovery) + ' 自然恢复后再看。', 'If you can wait, recheck after the scheduled refresh at ' + time(recovery) + '.'))
  }
  if (global && deadline <= hit + grace) {
    const note = early || text('全局重置可能在 ' + time(deadline) + ' 前覆盖本账号。', 'A global reset may reach you by ' + time(deadline) + '.')
    if (!hasCredit) return join(reason, note)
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
