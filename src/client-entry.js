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
      let observedId, session, stopSession, timer, settled = false, done = false
      const stop = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        stopSession?.()
        stopList?.()
      }
      function schedule() {
        if (done || timer !== undefined) return
        timer = setTimeout(check, 120)
      }
      function check() {
        timer = undefined
        if (done) return
        const list = sessions.list.getSnapshot()
        if (list.phase === 'pending') { settled = false; return }
        const id = visibleSessionId(list)
        if (id !== observedId || (id && !session)) {
          stopSession?.()
          observedId = id
          session = id ? sessions.binding(id)?.session : undefined
          stopSession = session?.subscribe(schedule)
          settled = false
        }
        const phase = session?.getSnapshot().openState
        if (id && !list.byId?.[id]?.blank && phase !== 'open' && phase !== 'error') {
          settled = false
          return
        }
        // A catalog update may precede the main view. Recheck on a later turn;
        // hundreds of restoration events share one pending read of the snapshot.
        if (!settled) { settled = true; schedule(); return }
        stop()
        start()
      }
      const stopList = sessions.list.subscribe(schedule)
      schedule()
      return stop
    }

    // Cordis can dispose a plugin while a deferred chunk is still in flight.
    function canMount({ fiber }) {
      return fiber?.isLive !== false && !(fiber?.isDisposed ?? (fiber?.uid === null))
    }

    function apply(ctx) {
      if (typeof ctx.get !== 'function' || typeof ctx.inject !== 'function') return activate(ctx)
      let started = false
      const start = () => {
        if (started || !canMount(ctx)) return
        started = true
        // Cordis owns the deferred UI and drops it when this entry is unloaded.
        if ('use' in ctx && typeof ctx.use === 'function') return ctx.use(activate)
        return 'plugin' in ctx && ctx.plugin ? ctx.plugin(activate) : activate(ctx)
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

    // Keep the tab cheap. No billing chunk or history is requested until DSH
    // renders this specific view. The host owns placement, pinning and cleanup.
    function registerBillingView(slots, inject, Page, translate, load) {
      const name = 'conversation.view'
      const label = locale => locale === 'zh' ? '费用' : locale === 'en' ? 'Billing' : translate()('sectionLabel')
      function BillingView({ sessionId, useCost, api }) {
        const { state, error, status } = useCost(snapshot => snapshot)
        const { createElement: el, useLayoutEffect, useRef } = require('react')
        const view = useRef(null)
        // Only mark the nearest host, even when a conversation is embedded in another.
        // Keep the input mounted so switching back preserves the draft and its docks.
        useLayoutEffect(() => {
          const scroll = view.current?.closest('[data-conversation-scroll]')
          if (!scroll) return
          const content = scroll.closest('[data-conversation-content]')
          scroll.setAttribute('data-cm-billing', '')
          content?.setAttribute('data-cm-billing', '')
          return () => {
            scroll.removeAttribute('data-cm-billing')
            content?.removeAttribute('data-cm-billing')
          }
        }, [sessionId])
        if (!sessionId) return null
        const body = state ? el(Page, { key: sessionId, load, state, api, sessionId, ledgerFailed: status === 'error' })
          : status === 'error' || error
            ? el('button', { type: 'button', className: 'cm-btn', title: error, onClick: () => api.reload() }, '↻ ', error || translate()('rpcSyncFailed'))
            : el('p', { role: 'status' }, translate()('historySessionsLoading'))
        // The seat is a host sibling, outside the plugin's stylesheet scope.
        // Mount these host layout rules only for the lifetime of this view.
        return el('div', { ref: view, style: { display: 'contents' } },
          el('style', { 'data-cm-billing-layout': '' }, billingStyles), body)
      }
      // The tab owner snapshots labels. A plugin-only language change must
      // refresh that projection too, without accumulating pending injections.
      let dispose
      return locale => {
        dispose?.()
        dispose = slots.inject(name, () => slots.register({
          name, id: 'cost-meter-billing', order: 100, label: label(locale), inject,
        }, BillingView))
      }
    }

    // A pending interaction takes over the seat. In that case DSH still needs
    // its measured inset. Otherwise ignore the last measurement immediately.
    const billingScroll = '[data-conversation-scroll][data-cm-billing]:not(:has(> [data-composer-seat] :is([data-approval-key],[data-plan-review-key],[data-question-key])))'
    const billingStyles = `
      ${billingScroll} > [data-composer-seat],
      [data-conversation-content][data-cm-billing] > [data-width-handle] { display: none }
      ${billingScroll} .cm-stat.cm-bill {
        height: var(--dsh-conversation-viewport-height, 100%);
        max-height: var(--dsh-conversation-viewport-height, 100dvh);
      }`

    async function activate(ctx) {
      const ui = await require.async('./client.ui.js')
      if (!canMount(ctx)) return
      return ui.apply(ctx, registerBillingView)
    }
    return { inject, apply }
  },
})
