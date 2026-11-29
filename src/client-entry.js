// Wait for the restored conversation before fetching or evaluating the billing UI.
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter',
  factory: require => {
    const visibleSessionId = list => list.byId?.[list.current]?.retainedBy?.mainView > 0 ? list.current
      : Object.values(list.byId ?? {}).find(row => row?.retainedBy?.mainView > 0)?.id ?? list.current
    const inject = ['remote']

    const canWatchHistory = sessions => typeof sessions?.list?.getSnapshot === 'function'
      && typeof sessions.list.subscribe === 'function' && typeof sessions.binding === 'function'
    function afterInitialHistory(sessions, start) {
      if (!canWatchHistory(sessions)) { start(); return }
      let observed, stopSession, stopList, timer, done = false
      const stop = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        stopSession?.()
        stopList?.()
      }
      const ready = () => {
        const list = sessions.list.getSnapshot()
        const id = visibleSessionId(list)
        const session = id && sessions.binding(id)?.session
        if (session !== observed) {
          stopSession?.()
          observed = session
          stopSession = session?.subscribe(check)
        }
        if (list.phase === 'pending') return false
        if (!id || list.byId?.[id]?.blank) return true
        const phase = session?.getSnapshot().openState
        return phase === 'open' || phase === 'error'
      }
      function check() {
        if (done) return
        if (!ready()) { clearTimeout(timer); timer = undefined; return }
        // Give the renderer a turn to select and paint the restored conversation.
        // Recheck because DSH can publish the catalog before retaining the main view.
        if (timer === undefined) timer = setTimeout(() => {
          timer = undefined
          if (ready()) { stop(); start() }
        }, 120)
      }
      stopList = sessions.list.subscribe(check)
      check()
      return stop
    }

    function apply(ctx) {
      if (typeof ctx.get !== 'function' || typeof ctx.inject !== 'function') return activate(ctx)
      let started = false
      const start = () => {
        if (started) return
        started = true
        // Cordis owns the deferred UI and drops it when this entry is unloaded.
        return ctx.plugin ? ctx.plugin(activate) : activate(ctx)
      }
      const watchHistory = scope => scope.effect(() => afterInitialHistory(scope.get('sessions'), start), 'cost-meter: initial conversation')
      const sessions = ctx.get('sessions')
      if (sessions) {
        if (!canWatchHistory(sessions)) return activate(ctx)
        watchHistory(ctx)
        return
      }
      // Desktop and Web install the sessions service after discovering bundles.
      const registration = ctx.inject(['sessions'], watchHistory)
      if (!registration) return start()
      ctx.effect(() => {
        const timer = setTimeout(() => { if (!ctx.get('sessions')) start() }, 8000)
        return () => clearTimeout(timer)
      }, 'cost-meter: legacy client without sessions')
    }

    async function activate(ctx) {
      const ui = await require.async('./client.ui.js')
      return ui.apply(ctx)
    }
    return { inject, apply }
  },
})
