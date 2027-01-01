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

    const billingId = 'cost-meter-billing'
    function followBillingView(ctx, slots) {
      const name = 'conversation.session.header.actions'
      slots.inject(name, () => {
        const header = slots.entriesOfSlot?.('conversation.session.header')?.[0]
        if (!header?.store || typeof header.inject !== 'function') return () => {}
        // DSH uses a session-scoped store for both the tabs and the body.
        // Reuse that handle so a switch follows the view ID even in More.
        let billingSession
        const list = ctx.get('sessions')?.list
        const remove = slots.register({
          name, id: 'cost-meter-follow-billing', store: header.store,
          inject: (id, actions) => ({ selectView: header.inject(id, actions)?.selectView }),
        }, function FollowBilling({ sessionId, useStore, selectView }) {
          const view = useStore(s => s.view)
          const targeted = useStore(s => s.viewRequest?.view === s.view && !!s.viewRequest?.focus?.kind)
          require('react').useLayoutEffect(() => {
            const follow = billingSession && billingSession !== sessionId
            billingSession = view === billingId ? sessionId : undefined
            if (follow && !billingSession && !targeted && slots.entriesOfSlot('conversation.view').some(e => e.options.id === billingId)) {
              selectView?.(billingId)
            }
          }, [sessionId, view, targeted, selectView])
          return null
        })
        // Blank sessions have no header actions. Stop following before the
        // first message makes their header visible.
        const stop = list?.subscribe?.(() => {
          if (!billingSession) return
          const snapshot = list.getSnapshot()
          if (snapshot.byId?.[visibleSessionId(snapshot)]?.blank) billingSession = undefined
        })
        return () => { stop?.(); remove() }
      })
    }

    // No billing chunk or history is requested until DSH renders this view.
    function registerBillingView(ctx, slots, inject, Page, translate, load) {
      followBillingView(ctx, slots)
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
          name, id: billingId, order: 100, label: label(locale), inject,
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

    // Qoder 积分面板专用渲染（侧栏与设置页共用）：只依赖传入的账号与文案函数，不访问其它状态。
    globalThis.__cmQoder = (() => {
      const ALL = '__all__'
      const number = value => {
        if (!Number.isFinite(value)) return '—'
        const abs = Math.abs(value)
        if (abs >= 1e8) return (value / 1e8).toLocaleString(undefined, { maximumFractionDigits: 2 }) + '亿'
        if (abs >= 1e5) return (value / 1e4).toLocaleString(undefined, { maximumFractionDigits: 2 }) + '万'
        return value.toLocaleString(undefined, { maximumFractionDigits: 2 })
      }
      const region = realm => {
        const raw = String(realm ?? '').trim()
        const key = raw.toLowerCase()
        if (key === 'cn' || key === 'china' || key === 'mainland') return 'China'
        if (key === 'intl' || key === 'international' || key === 'global' || key === 'overseas') return 'Global'
        return raw
      }
      const view = account => {
        const windows = Array.isArray(account?.windows) ? account.windows : []
        const total = windows.find(w => w.id === 'qoder-credits')
        if (!total || total.creditLimit == null || total.creditRemaining == null) return null
        const used = w => w.creditUsed ?? Math.max(0, w.creditLimit - w.creditRemaining)
        const pools = windows
          .filter(w => (w.id.startsWith('qoder-pool-') || w.id === 'qoder-shared') && w.creditLimit != null && w.creditRemaining != null)
          .map(w => ({ id: w.id, label: w.label || '', limit: w.creditLimit, remaining: w.creditRemaining, used: used(w) }))
        return {
          total: { limit: total.creditLimit, remaining: total.creditRemaining, used: used(total), percent: total.percent },
          pools,
        }
      }
      const summaryRow = (limit, remaining, words) => {
        const { createElement: el } = require('react')
        return el('div', { className: 'cm-qs' },
          el('div', { className: 'cm-qs1' },
            el('span', { className: 'cm-qsl' }, words('合计额度', 'Total quota')),
            el('span', { className: 'cm-qsv' }, number(limit))),
          el('div', { className: 'cm-qs1' },
            el('span', { className: 'cm-qsl' }, words('剩余额度', 'Remaining')),
            el('span', { className: 'cm-qsv' }, number(remaining))))
      }
      const grid = (v, words) => {
        const { createElement: el } = require('react')
        const cols = [['原本', 'Original'], ['剩余', 'Remaining'], ['消耗', 'Used']]
        const cells = [el('span', { className: 'cm-qp cm-qh' }, '')]
        cols.forEach(([zh, en], i) => cells.push(el('span', { key: 'h' + i, className: 'cm-qc cm-qh' }, words(zh, en))))
        v.pools.forEach((pool, i) => {
          cells.push(
            el('span', { key: 'p' + i, className: 'cm-qp' }, pool.label),
            el('span', { key: 'v' + i + '0', className: 'cm-qv' }, number(pool.limit)),
            el('span', { key: 'v' + i + '1', className: 'cm-qv' }, number(pool.remaining)),
            el('span', { key: 'v' + i + '2', className: 'cm-qv' }, number(pool.used)),
          )
        })
        return el('div', { className: 'cm-qt' }, cells)
      }
      const table = (v, words) => {
        const { createElement: el, Fragment } = require('react')
        return el(Fragment, null, summaryRow(v.total.limit, v.total.remaining, words), v.pools.length ? grid(v, words) : null)
      }
      const pageOf = (accounts, id) => {
        const i = Array.isArray(accounts) ? accounts.findIndex(a => a.id === id) : -1
        return i >= 0 ? i + 1 : 0
      }
      const infoOf = account => {
        const name = account?.label || account?.id || ''
        const prefixed = String(account?.plan ?? '').split('·')
        const fromPlan = prefixed.length > 1 && /^(cn|china|mainland|intl|international|global|overseas)$/i.test(prefixed[0].trim()) ? prefixed[0].trim() : ''
        const where = region(account?.realm) || region(fromPlan)
        return where ? name + ' · ' + where : name
      }
      const aggregate = accounts => {
        let limit = 0, remaining = 0, used = 0, any = false
        for (const account of accounts || []) {
          const v = view(account)
          if (!v) continue
          any = true
          limit += v.total.limit
          remaining += v.total.remaining
          used += v.total.used
        }
        return any ? { total: { limit, remaining, used, percent: limit > 0 ? used / limit * 100 : 0 }, pools: [] } : null
      }
      const box = (snapshot, manualId, source, direction, words) => {
        if (source?.type !== 'qoder') return null
        const list = Array.isArray(snapshot?.accounts) ? snapshot.accounts : []
        if (!list.length) return null
        let stored = ''
        if (!manualId) {
          try { stored = globalThis.window?.localStorage?.getItem?.('cm.gw.' + source.id) || '' } catch {}
        }
        const selectedId = manualId || stored
        const total = list.length + 1
        const page = pageOf(list, selectedId)
        const account = page > 0 ? list[page - 1] : null
        const v = page > 0 ? view(account) : aggregate(list)
        const pct = v ? (Number.isFinite(v.total.percent) ? v.total.percent : (v.total.limit > 0 ? Math.max(0, Math.min(100, v.total.used / v.total.limit * 100)) : 0)) : 0
        const detail = []
        const mode = source.countDisplay === 'remaining' || source.countDisplay === 'used' ? source.countDisplay : direction
        const lv = !v ? 'ok' : pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'
        const r = v ? (mode === 'remaining' ? 100 - pct : pct).toFixed(2) + '%' : '—'
        const base = { sw: (page + 1) + '/' + total + ' ⇄', next: page + 1 < total ? list[page].id : ALL, lv, r }
        if (page === 0) {
          detail.push(words('所有账号', 'All accounts') + ' · ' + list.length)
          if (v) detail.push(words('合计额度', 'Total quota') + ' ' + number(v.total.limit) + ' · ' + words('剩余额度', 'Remaining') + ' ' + number(v.total.remaining))
          return { ...base, d: detail, b: summaryRow(v?.total.limit, v?.total.remaining, words) }
        }
        const info = infoOf(account)
        detail.push(info)
        if (v) {
          detail.push(words('合计额度', 'Total quota') + ' ' + number(v.total.limit) + ' · ' + words('剩余额度', 'Remaining') + ' ' + number(v.total.remaining))
          for (const pool of v.pools) detail.push(pool.label + ' ' + number(pool.limit) + ' / ' + number(pool.remaining) + ' / ' + number(pool.used))
        }
        if (account.message) detail.push(account.message)
        const { createElement: el, Fragment } = require('react')
        const empty = account.message || words('暂无额度数据', 'No credit data')
        const sub = el('div', { className: 'cm-gw-sub' }, info)
        const body = v ? grid(v, words) : el('div', { className: 'cm-gw-sub' }, empty)
        return { ...base, d: detail, b: el(Fragment, null, sub, body) }
      }
      return { view, number, table, box }
    })()

    async function activate(ctx) {
      const ui = await require.async('./client.ui.js')
      if (!canMount(ctx)) return
      return ui.apply(ctx, registerBillingView.bind(null, ctx))
    }
    return { inject, apply }
  },
})
