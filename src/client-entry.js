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

    // Keep the optional panel in the entry chunk, outside the host's size-limited UI bundle.
    // The same renderer is passed to the sidebar, quota editor and overview at activation.
    const qoder = (() => {
      const number = (value, words, compact = false) => {
        if (!Number.isFinite(value)) return '—'
        const locale = words('zh-CN', 'en-US')
        const full = value.toLocaleString(locale, { maximumFractionDigits: 2 })
        if (compact && full.length > 6) {
          if (Math.abs(value) >= 1e15) return value.toExponential(1)
          return value.toLocaleString(locale, { notation: 'compact', maximumSignificantDigits: 3 })
        }
        return Math.abs(value) >= 1e5 ? value.toLocaleString(locale, { notation: 'compact', maximumSignificantDigits: 4 }) : full
      }
      const messages = new Map([
        ['账号已停用', 'Account disabled'], ['暂无额度数据', 'No credit data'],
        ['额度刷新失败', 'Refresh failed'], ['额度刷新失败，显示上次快照', 'Refresh failed. Showing the last snapshot.'],
      ])
      const message = (value, words) => String(value || '').split('；').map(part => {
        const english = messages.get(part) ?? part.replace(/^仅显示前 (\d+) 个账号$/, 'First $1 accounts only')
          .replace(/^(每个账号)?仅显示前 (\d+) 个个人积分池$/, 'First $2 personal pools per account only')
        return words(part, english)
      }).join(words('；', '. '))
      const info = account => {
        const raw = account.realm || ''
        const where = /^(cn|china|mainland)$/i.test(raw) ? 'China'
          : /^(intl|international|global|overseas)$/i.test(raw) ? 'Global' : raw
        return [account.label || account.id, where].filter(Boolean).join(' · ')
      }
      const poolName = (pool, words) => {
        const label = pool.label || ''
        return words(label, label.replace(/^基础额度/, 'Base').replace(/^资源包/, 'Pack')
          .replace(/^共享池$/, 'Shared').replace(/^积分包/, 'Pack '))
      }
      const personal = account => account.windows?.find(w => w.id === 'qoder-credits' &&
        Number.isFinite(w.creditLimit) && Number.isFinite(w.creditRemaining))
      const pools = account => (account.windows ?? []).filter(w => w.id === 'qoder-shared' || w.id.startsWith('qoder-pool-'))
      const note = value => value ? require('react').createElement('div', { className: 'cm-qnote' }, value) : null
      const summary = (total, words) => {
        const { createElement: el } = require('react')
        return el('div', { className: 'cm-qs' },
          el('span', null, words('合计额度', 'Total quota')),
          el('span', { className: 'cm-qsv' }, number(total?.creditLimit, words)),
          el('span', null, words('剩余额度', 'Remaining')),
          el('span', { className: 'cm-qsv' }, number(total?.creditRemaining, words)))
      }
      const counts = (pool, words, compact) => pool.reading === '∞' ? ['∞', '∞', '—']
        : [pool.creditLimit, pool.creditRemaining, pool.creditUsed].map(value => number(value, words, compact))
      const grid = (rows, words, compact) => {
        const { createElement: el } = require('react')
        const cell = (className, value, key, title = value) => el('span', { key, className, title }, value)
        return el('div', { className: 'cm-qt' },
          el('span', null), cell('cm-qc', words('原本', 'Total')), cell('cm-qc', words('剩余', 'Left')), cell('cm-qc', words('消耗', 'Used')),
          ...rows.flatMap(pool => [
            cell('cm-qp', poolName(pool, words), pool.id),
            ...counts(pool, words, compact).map((value, index) =>
              cell('cm-qv', value, pool.id + ':' + index, [pool.creditLimit, pool.creditRemaining, pool.creditUsed][index])),
          ]))
      }
      const table = (account, words, sidebar = false) => {
        const { createElement: el, Fragment } = require('react')
        const total = personal(account), rows = pools(account)
        const showTotal = total && (!sidebar || !rows.some(row => row.id !== 'qoder-shared'))
        const empty = !total && !rows.length ? words('暂无额度数据', 'No credit data') : ''
        return el(Fragment, null, showTotal ? summary(total, words) : null, rows.length ? grid(rows, words, sidebar) : null,
          note(message(account.message, words) || empty))
      }
      const box = (snapshot, selectedId, direction, words) => {
        const list = snapshot.accounts
        if (!list.length) return null
        const page = list.findIndex(a => a.id === selectedId) + 1
        const account = list[page - 1]
        const details = []
        let total, body
        if (!account) {
          // Organization credits can appear on several accounts. Never sum those balances.
          const totals = list.map(personal).filter(Boolean)
          if (totals.length) {
            const sum = key => totals.reduce((n, w) => n + w[key], 0)
            total = { creditLimit: sum('creditLimit'), creditRemaining: sum('creditRemaining'), creditUsed: sum('creditUsed') }
          }
          const notes = []
          if (totals.length !== list.length) notes.push(words('含个人额度的账号 ', 'Accounts with personal credits ') + totals.length + '/' + list.length)
          if (list.some(a => pools(a).some(w => w.id === 'qoder-shared'))) notes.push(words('共享池另列', 'Shared pools excluded'))
          if (list.some(a => a.status === 'stale')) notes.push(words('含上次快照', 'Includes stale data'))
          if (snapshot.message) notes.push(message(snapshot.message, words))
          const { createElement: el, Fragment } = require('react')
          body = el(Fragment, null, summary(total, words), note(notes.join(' · ')))
          details.push(words('当前账号数 ', 'Accounts ') + list.length, ...notes)
        } else {
          total = personal(account)
          const { createElement: el, Fragment } = require('react')
          body = el(Fragment, null, note(info(account)), table(account, words, true))
          details.push(info(account))
          for (const pool of pools(account)) details.push(poolName(pool, words) + ' ' + counts(pool, words).join(' / '))
          if (account.message) details.push(message(account.message, words))
        }
        if (total) details.push(words('合计额度', 'Total quota') + ' ' + number(total.creditLimit, words) + ' · ' +
          words('剩余额度', 'Remaining') + ' ' + number(total.creditRemaining, words))
        const used = total?.creditUsed ?? (total && total.creditLimit - total.creditRemaining)
        const percent = total?.creditLimit > 0 ? Math.max(0, Math.min(100, used / total.creditLimit * 100)) : null
        return {
          page: (page + 1) + '/' + (list.length + 1) + ' ⇄', next: list[page]?.id ?? '__all__', details, body,
          level: percent >= 100 ? 'over' : percent >= 80 ? 'warn' : 'ok',
          rail: percent === null ? '—' : (direction === 'remaining' ? 100 - percent : percent).toFixed(2) + '%',
        }
      }
      return { info, message, table, box }
    })()

    async function activate(ctx) {
      const ui = await require.async('./client.ui.js')
      if (!canMount(ctx)) return
      return ui.apply(ctx, registerBillingView.bind(null, ctx), qoder)
    }
    return { inject, apply }
  },
})
