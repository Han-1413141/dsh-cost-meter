export const DS_BOT_USAGE_EVENT = 'cost-meter/ds-bot-usage'

// A v4 file stores the cut in the log. The persistence API can supply it directly.
export function sessionBillingHeader(id, header, inheritedEventCount) {
  const marker = { type: 'session', id, createdAt: header?.createdAt }
  if (typeof header?.isSeeded === 'boolean') marker.isSeeded = header.isSeeded
  if (typeof header?.parentSession === 'string' && header.parentSession) marker.parentSession = header.parentSession
  if (Number.isSafeInteger(header?.seedLength) && header.seedLength >= 0) marker.seedLength = header.seedLength
  if (Number.isSafeInteger(inheritedEventCount) && (inheritedEventCount > 0 || inheritedEventCount === 0 && marker.isSeeded !== undefined)) {
    marker.seedLength = inheritedEventCount
  }
  return marker
}

export function inheritedPrefixLength(header, records) {
  if (Number.isSafeInteger(header?.seedLength) && header.seedLength >= 0) return header.seedLength
  if (header?.isSeeded === false) return 0
  // Nested forks retain their ancestors' markers. An ordinary restart also writes
  // end-seed, but only the fork marker carries inherited: true.
  for (let i = records.length - 1; i >= 0; i--) {
    const row = records[i]
    if (row?.type === 'session/end-seed' && row.data?.inherited === true && Number.isSafeInteger(row.seq) && row.seq >= 0) return row.seq
  }
  return null
}

export function inheritedBoundaryRecord(row) {
  return row.data?.inherited === true ? { type: row.type, seq: row.seq, data: { inherited: true } } : null
}

export function attemptUsage(data) {
  if (hasTokenSample(data?.usage)) return data.usage
  if (Array.isArray(data?.stream)) {
    for (let i = data.stream.length - 1; i >= 0; i--) {
      const chunk = data.stream[i]?.chunk
      if (chunk?.type === 'usage' && hasTokenSample(chunk.usage)) return chunk.usage
    }
  }
  return null
}

// An explicit zero is a sample. A missing or empty object tells us nothing.
const tokenFields = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']
function hasTokenSample(usage) {
  return usage != null && tokenFields.some(key => usage[key] != null && Number.isFinite(Number(usage[key])) && Number(usage[key]) >= 0)
}

export function failedFinish(row) {
  const chunk = row.type === 'assistant/chunk' && row.data?.chunk
  return chunk?.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')
}

// The pre-scan shares a single object between a legacy usage chunk and its
// settlement. A later failure can therefore mark that chunk without creating
// a second charge or reporting its usage as missing. Never mutate host rows.
export function createAttemptTracker() {
  const active = new Map()
  return (event, seed, index) => {
    const { type, data } = event
    const chunk = type === 'assistant/chunk' && data?.chunk?.type === 'usage' && hasTokenSample(data.chunk.usage)
    const message = type === 'assistant/message'
    const failed = type === 'assistant/attempt' || message && data?.interrupted === true
    const scheduled = type === 'llm/retry', started = type === 'llm/retry-started'
    const finish = failedFinish(event)
    if (!chunk && !message && !failed && !scheduled && !started && !finish && type !== 'step/start') return
    const key = `${seed}:${data?.turn ?? 0}:${data?.step ?? 0}`
    let current = active.get(key)
    if (type === 'step/start') {
      // A repeated start for the same coordinates can sit between the failed
      // settlement and its resend. Keep that boundary, even at the same time.
      if (current?.failed) active.set(key, { index: current.index + 1 })
      else if (!current?.index || current.settled) active.delete(key)
      return
    }
    if (scheduled || started) {
      // A queued retry can be cancelled during backoff. Only its start is
      // evidence of a new request. A v2+ attempt already closed the last one.
      if (current?.chunk) current.failed = true
      if (started) active.set(key, { index: current?.failed ? current.index + 1 : current?.index || 1, start: Number(event.time) })
      return
    }
    // A new legacy stream after a terminal chunk is a distinct resend. A
    // subsequent durable settlement instead supersedes that terminal marker.
    if (chunk && current?.failed) current = { index: current.index + 1 }
    if (!current && message && !failed) return
    const attempt = current ?? { index: 0 }
    if (chunk || finish) {
      if (chunk) attempt.chunk = true
      else { attempt.failed = true; attempt.finishAt = index }
      active.set(key, attempt)
    } else {
      delete attempt.finishAt
      // Some extension-driven resends have no llm/retry-started event.
      if (failed || attempt.failed) {
        attempt.failed = true
        active.set(key, { index: attempt.index + 1 })
      } else if (!attempt.index) active.delete(key)
      else active.set(key, { index: attempt.index, start: attempt.start, settled: true })
    }
    return attempt
  }
}
