import { attemptUsage } from './session-billing-events.js'

// Only a live step can own a stream receipt. A retry can reuse both turn and
// step, so each assistant/attempt closes one request, even without a receipt.
export function installStepBilling(ctx, runtime) {
  const steps = new Map()
  const start = (turn, step, startedAt, retry = false) => ({
    turn, step, startedAt, retry, pending: 0, handled: false,
  })
  const flush = (current, failed = false) => {
    if (!current?.charge) return
    const charge = current.charge
    current.charge = undefined
    clearTimeout(current.timer)
    if (charge({ retry: current.retry, retryKey: current.retryKey, failed: failed || current.failed })) current.handled = true
  }
  const settle = (current, id, event, failed) => {
    const complete = () => {
      flush(current, failed)
      if (current.handled || !Number.isSafeInteger(event.seq) || event.seq < 0) return
      const usage = attemptUsage(event.data)
      if (!usage && !failed) return
      runtime().billMessage(id, event, current.startedAt, current.route, {
        failed, retry: current.retry, retryKey: current.retryKey, unknown: !usage,
      })
    }
    if (current.pending) current.complete = complete
    else complete()
  }

  ctx.on('llm/stream', (options, next) => {
    // Auxiliary calls (title, timeline, compaction) can share a session but
    // never settle the primary request or consume its retry marker.
    const step = options?.purpose ? undefined : steps.get(options?.sessionId)
    if (!step) return runtime().billStream(options, next)
    if (!step.pending) {
      flush(step)
      step.route = { provider: options.provider, model: options.model }
    }
    step.pending++
    return runtime().billStream(options, next, (handled, charge, failed) => {
      step.pending--
      if (handled) step.handled = true
      if (charge) {
        flush(step)
        step.charge = charge
        step.failed = failed
        // Older hosts may omit a durable settlement. Never hold a known
        // receipt indefinitely when no message or step/end arrives.
        step.timer = setTimeout(flush, 30_000, step)
        step.timer.unref?.()
      }
      if (step.pending === 0) {
        if (step.complete) step.complete()
        else if (failed || steps.get(options.sessionId) !== step) flush(step)
      }
    })
  }, { global: true, prepend: true })

  ctx.on('session/event', (session, event) => {
    const id = session?.id
    if (!id || !event) return
    const { turn, step } = event.data ?? {}
    const current = steps.get(id)
    if (event.type === 'step/start') {
      if (!Number.isSafeInteger(turn) || !Number.isSafeInteger(step) || !(event.time > 0)) return
      flush(current)
      const next = start(turn, step, event.time)
      if (current?.retry && current.turn === turn && current.step === step) {
        next.retry = true
        next.retryKey = current.retryKey
        next.route = current.route
      }
      steps.set(id, next)
      return
    }
    if (!current) return
    if (event.type === 'request/header') {
      const config = event.data?.header?.config
      if (config) current.route = { provider: config.provider, model: config.model }
      return
    }
    if (event.type === 'turn/end' && current.turn === turn) { flush(current); steps.delete(id); return }
    if (turn !== current.turn || step !== current.step) return
    if (event.type === 'step/end') { flush(current); steps.delete(id); return }
    if (event.type === 'llm/retry') { flush(current, true); return }
    if (event.type === 'llm/retry-started' || event.type === 'assistant/attempt') {
      const attempt = event.type === 'assistant/attempt'
      if (attempt) {
        if (!current.route) {
          try { current.route = session.requestHeader?.()?.config } catch {}
        }
        settle(current, id, event, true)
      } else flush(current, true)
      const next = start(turn, step, !attempt && event.time > 0 ? event.time : current.startedAt, true)
      next.route = current.route
      next.retryKey = event.seq ?? event.time
      steps.set(id, next)
      return
    }
    if (event.type !== 'assistant/message') return
    steps.delete(id)
    settle(current, id, event, event.data.interrupted === true)
  }, { global: true })
  ctx.effect?.(() => () => {
    for (const step of steps.values()) flush(step)
    steps.clear()
  })
}
