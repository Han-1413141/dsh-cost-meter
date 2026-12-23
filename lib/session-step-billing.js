// Session events are emitted on append. Watch only steps started by a live host.
export function installStepBilling(ctx, runtime) {
  const steps = new Map()
  ctx.on('llm/stream', (options, next) => {
    // DSH auxiliary requests (e.g. a title or timeline report) may share the
    // active session but never own the conversation step's fallback charge.
    const step = options?.purpose ? undefined : steps.get(options?.sessionId)
    if (!step) return runtime().billStream(options, next)
    step.pending++
    return runtime().billStream(options, next, handled => {
      step.pending--
      if (handled) step.handled = true
    })
  }, { global: true, prepend: true })

  ctx.on('session/event', (session, event) => {
    const id = session?.id
    if (!id || !event) return
    const { turn, step } = event.data ?? {}
    if (event.type === 'step/start') {
      if (!Number.isSafeInteger(turn) || !Number.isSafeInteger(step) || !(event.time > 0)) return
      steps.set(id, { turn, step, startedAt: event.time, pending: 0, handled: false })
      return
    }
    const current = steps.get(id)
    if (!current) return
    if (event.type === 'turn/end' && current.turn === turn) { steps.delete(id); return }
    if (turn !== current.turn || step !== current.step) return
    if (event.type === 'assistant/attempt') {
      steps.set(id, { ...current, pending: 0, handled: false })
      return
    }
    if (event.type === 'step/end') { steps.delete(id); return }
    if (event.type !== 'assistant/message') return
    steps.delete(id)
    if (!current.handled && current.pending === 0 && event.data.usage && Number.isSafeInteger(event.seq) && event.seq >= 0) {
      runtime().billMessage(id, event, current.startedAt)
    }
  }, { global: true })
}
