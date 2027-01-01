/** Session row amounts, loaded only when enabled. */
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.session-list.js', factory: (require, defineStyles) => {
    const uiMode = locale => locale?.text ? locale : locale === 'en'
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    function stylesheetText() {
      let text = '.cm-session-list-price{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;flex:none;order:-1}.cm-session-list-detail{font-size:12px;white-space:pre-line;color:var(--dsw-alias-label-secondary)}span:has(>.cm-session-list-price){display:inline-flex}:not(:hover):not(:focus-within)>span:has(>.cm-session-list-price)>:not(.cm-session-list-price){display:none}'
      return text
    }
    const sheet = defineStyles?.(stylesheetText)
    const React = require('react'), { createElement: el, useEffect, useRef, useSyncExternalStore } = React
    const number = value => { if (typeof value !== 'number' || !Number.isFinite(value)) throw Error('Invalid session amount'); return value }
    const string = value => { if (typeof value !== 'string') throw Error('Invalid session identity'); return value }
    const parseQuery = value => {
      if (!Array.isArray(value?.sessionIds) || value.sessionIds.length > 100 || !value.sessionIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 512) || !['total', 'today'].includes(value.period)) throw Error('Invalid session list query')
      return { sessionIds: value.sessionIds, period: value.period }
    }
    const parseRows = value => {
      if (!Array.isArray(value)) throw Error('Invalid session list amounts')
      return value.map(row => {
        if (typeof row?.found !== 'boolean') throw Error('Invalid session amount status')
        return { id: string(row.id), found: row.found,
          ...Object.fromEntries(['input', 'output', 'cacheRead', 'cacheWrite', 'calls', 'cost'].map(key => [key, number(row[key])])),
          ...Object.fromEntries(['apiCost', 'reasoning', 'costCny', 'apiCostCny', 'costEur', 'apiCostEur'].filter(key => row[key] !== undefined).map(key => [key, number(row[key])])) }
      })
    }
    const codec = (name, parse) => { const schema = { parse }; return { mode: 'strict', typeSymbol: 'dsh-cost-meter#' + name, schema, create: () => schema } }
    const CONTRIBUTION = { package: 'dsh-cost-meter-session-list', face: 'host', descriptors: [{ id: 'dsh-cost-meter#costMeter/getSessionListCosts', service: 'costMeter', namespace: 'costMeter', method: 'getSessionListCosts', invocation: { kind: 'direct' },
      parameters: [{ name: 'query', wire: 'query', source: 'json', codec: codec('SessionListQuery', parseQuery) }], result: codec('SessionListCosts', parseRows) }] }

    function createBatchReader(read, current) {
      const visible = new Map(), cache = new Map(), listeners = new Set(), queue = new Set()
      let revision = 0, generation = 0, timer, deadline, pending = false, disposed = false
      const publish = () => { revision++; for (const listener of [...listeners]) listener() }
      const schedule = () => { if (!disposed && !timer) timer = setTimeout(flush, 30) }
      const expired = (id, cutoff) => {
        const entry = cache.get(id)
        return entry?.generation !== generation || entry.at <= cutoff
      }
      async function flush() {
        timer = null
        const state = current()
        if (disposed || pending || !state?.config?.sessionListCosts || document.hidden) return
        // Freeze one refresh pass. Even when a batch takes longer than the
        // five-second TTL, early rows must not jump ahead of the remaining IDs.
        if (!queue.size) {
          const cutoff = Date.now() - 5000
          for (const id of visible.keys()) if (expired(id, cutoff)) queue.add(id)
        }
        const ids = []
        for (const id of queue) {
          queue.delete(id)
          if (visible.has(id)) ids.push(id)
          if (ids.length === 100) break
        }
        if (!ids.length) return
        const stamp = generation, batch = new Set(ids)
        let loaded = false
        pending = true
        try {
          const rows = parseRows(await Promise.race([
            read({ sessionIds: ids, period: state.config.sessionListCostPeriod ?? 'total' }),
            new Promise((_, reject) => { deadline = setTimeout(() => reject(Error('Session list timed out')), 15000) }),
          ]))
          if (disposed || generation !== stamp) return
          for (const row of rows) if (batch.delete(row.id)) cache.set(row.id, { at: Date.now(), generation, row })
          loaded = batch.size === 0
          // Keep visible rows until hidden. Evicting them to make room for
          // the next batch would continuously request the same IDs.
          if (cache.size > 500) for (const id of cache.keys()) {
            if (cache.size <= 500) break
            if (!visible.has(id)) cache.delete(id)
          }
          publish()
        } catch { /* Keep known amounts on a transient read failure; missing data remains —. */ }
        finally {
          clearTimeout(deadline)
          pending = false
          // A failed first batch must not cause a 30 ms retry loop when
          // more than 100 rows are visible. Wait for the next normal refresh.
          if (!loaded) queue.clear()
          if (!disposed && (generation !== stamp || queue.size)) schedule()
        }
      }
      return {
        subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) }, snapshot: () => revision,
        row: id => cache.get(id)?.row,
        show(id) {
          if ((pending || queue.size) && !visible.has(id) && expired(id, Date.now() - 5000)) queue.add(id)
          visible.set(id, (visible.get(id) ?? 0) + 1)
          schedule()
          return () => {
            const count = visible.get(id) - 1
            if (count > 0) visible.set(id, count)
            else {
              visible.delete(id)
              queue.delete(id)
              if (cache.size > 500) cache.delete(id)
            }
          }
        },
        refresh: schedule,
        invalidate(keepRows = false) {
          // A ledger update expires the TTL and any outstanding reply. Only a
          // different scope or a cleared ledger must drop confirmed amounts.
          generation++
          queue.clear()
          if (!keepRows) { cache.clear(); publish() }
          schedule()
        },
        dispose: () => { disposed = true; generation++; clearTimeout(timer); clearTimeout(deadline); visible.clear(); cache.clear(); queue.clear(); listeners.clear() },
      }
    }

    async function mount(ctx, source, resolveLocale, { formatMoneyUsd, displayCostOf, formatTokens, mountRemote }) {
      const unmount = await (mountRemote ? mountRemote(CONTRIBUTION) : ctx.get('remote').$mount(CONTRIBUTION))
      const remote = ctx.get('remote:costMeter') ?? ctx.get('remote.costMeter')
      const current = () => source.getSnapshot().state
      const reader = createBatchReader(async query => {
        const result = await remote.getSessionListCosts(query)
        if (!result?.ok) throw Error('Session list amounts unavailable')
        return result.value
      }, current)
      const style = document.createElement('style')
      if (!sheet?.managed) {
        style.textContent = stylesheetText()
        document.head.appendChild(style)
        sheet?.track(style)
      }
      function Row({ sessionId, detail = false }) {
        const snapshot = useSyncExternalStore(source.subscribe, source.getSnapshot), state = snapshot.state, config = state?.config ?? {}, node = useRef(null)
        useSyncExternalStore(reader.subscribe, reader.snapshot)
        const enabled = config.sessionListCosts === true
        useEffect(() => {
          if (!enabled || !sessionId) return
          let hide
          if (detail || typeof IntersectionObserver === 'undefined') return reader.show(sessionId)
          const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) { if (!hide) hide = reader.show(sessionId) }
            else { hide?.(); hide = null }
          })
          if (node.current) observer.observe(node.current)
          return () => { observer.disconnect(); hide?.() }
        }, [sessionId, enabled, detail])
        if (!enabled) return null
        const row = reader.row(sessionId), en = uiMode(resolveLocale(config))
        const label = config.sessionListCostPeriod === 'today' ? (uiText(en, '今日', 'Today')) : (uiText(en, '累计', 'Total'))
        const money = row?.found ? formatMoneyUsd(displayCostOf(row, config), config, config.sessionMoneyPrecision === 'configured') : '—'
        const title = label + ' ' + money + (row?.found ? '\n' + (uiText(en, '输入 ', 'Input ')) + formatTokens(row.input) + ' · ' + (uiText(en, '缓存 ', 'Cache ')) + formatTokens(row.cacheRead + row.cacheWrite) + ' · ' + (uiText(en, '输出 ', 'Output ')) + formatTokens(row.output) : '')
        return el(detail ? 'div' : 'span', { ref: node, className: detail ? 'cm-session-list-detail' : 'cm-session-list-price', title, 'aria-label': title }, detail ? title : money)
      }
      const slots = ctx.get('slots'), disposers = []
      const trailing = 'sidebar.session.row.trailing', action = 'sidebar.workspaces.session.row.action'
      const register = (name, detail) => slots.register({ name, id: 'cost-meter-session-list', order: 10 }, props => el(Row, { ...props, detail }))
      // The host switches from the resting trailing area to row actions on hover.
      // Both presentations subscribe to the same per-session cache and batch.
      for (const name of [trailing, action]) {
        disposers.push(slots.inject(name, () => register(name, false)))
      }
      disposers.push(slots.inject('sidebar.session.row.hover', () => register('sidebar.session.row.hover', true)))
      let scope, ledger
      const sync = () => {
        const state = current(), config = state?.config, total = state?.total
        const nextScope = JSON.stringify([config?.sessionListCosts, config?.sessionListCostPeriod, config?.includeSubagentCost, state?.meta?.dayKey])
        const nextLedger = JSON.stringify([total?.calls, total?.cost, total?.apiCost])
        if (nextScope === scope && nextLedger === ledger) return
        const keepRows = nextScope === scope && (total?.calls > 0 || total?.cost > 0 || total?.apiCost > 0)
        scope = nextScope
        ledger = nextLedger
        reader.invalidate(keepRows)
      }
      sync()
      const stop = source.subscribe(sync), interval = setInterval(reader.refresh, 10000)
      document.addEventListener('visibilitychange', reader.refresh)
      ctx.effect(() => () => { stop(); clearInterval(interval); document.removeEventListener('visibilitychange', reader.refresh); reader.dispose(); style.remove(); for (const dispose of disposers) dispose?.(); unmount() }, 'cost-meter: session list amounts')
      return { Row }
    }
    return { mount, CONTRIBUTION, createBatchReader, parseQuery, parseRows }
  },
})
