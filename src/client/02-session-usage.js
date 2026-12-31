// Session ledger reads shared by the composer dock and the session header.
    function combineSessionAmounts(base, extra, apiCost) {
      const out = { ...base, apiCost }
      for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost']) out[key] = (base?.[key] ?? 0) + (extra?.[key] ?? 0)
      // A partial frozen amount hides the other contributor. Fall back to
      // the combined USD amount just as for an incomplete ledger row (#300).
      for (const suffix of ['Cny', 'Eur']) {
        const total = 'cost' + suffix, api = 'apiCost' + suffix
        const missing = row => (row?.cost > 0 && !(row[total] > 0)) || (moneyCostOf(row) > 0 && !(row[api] > 0))
        if (missing(base) || missing(extra)) { delete out[total]; delete out[api] }
        else for (const key of [total, api]) if (Number.isFinite(extra?.[key])) out[key] = (base?.[key] ?? 0) + extra[key]
      }
      return out
    }

    function mergeSessionUsage(projection, snapshot, include, config) {
      // The ledger owns retained spending; old/inherited projection tokens do not.
      const base = snapshot ? snapshot.own : projection
      if (!include || !snapshot?.subagentCount) return base
      const extra = snapshot.subagents
      const out = combineSessionAmounts(base, extra, recordedApiCost(base, config) + moneyCostOf(extra))
      for (const key of ['byModel', 'byProviderModel']) {
        out[key] = { ...base?.[key] }
        for (const [id, row] of Object.entries(extra?.[key] ?? {})) {
          const previous = out[key][id]
          out[key][id] = combineSessionAmounts(previous, row, moneyCostOf(previous) + moneyCostOf(row))
        }
      }
      return out
    }
    function useSessionOpenState(props) {
      return props.useSession?.(session => session?.openState) ?? 'open'
    }
    function useSessionUsage(props) {
      const phase = useSessionOpenState(props)
      const ready = phase === 'open'
      const projection = props.useProjection ? props.useProjection('costUsage') : undefined
      const state = props.useCost?.(s => s)?.state
      const config = state?.config
      const [snapshot, setSnapshot] = useState(null)
      const sessionId = props.sessionId
      const include = config?.includeSubagentCost === true
      const matches = row => row?.id === sessionId && row?.include === include
      const visible = props.entryPosition === 'header' || config?.hideSessionCostDock !== true
      const canRead = visible && !!sessionId && typeof props.api?.getSessionCost === 'function'
      const refreshRef = useRef(null)
      useProjectionRefresh(props, projection)
      // Hosts may return a fresh projection object on every render (#284).
      // Subscribe to billing values, never to that object's identity.
      const projectionRevision = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost'].map(key => projection?.[key] ?? '').join(':')
      // A new billing revision requests fresher data without cancelling an
      // outstanding read. Only a change of session or scope invalidates it.
      useEffect(() => {
        if (!ready || !canRead) return
        const doc = globalThis.document
        let active = true, inFlight = false, queued = false, deadline, fallback, timer
        const refresh = async () => {
          clearTimeout(fallback)
          if (!active) return
          if (doc?.hidden || inFlight) {
            queued = true
            return
          }
          queued = false
          inFlight = true
          try {
            const value = await Promise.race([
              props.api.getSessionCost(sessionId),
              new Promise((_, reject) => { deadline = setTimeout(reject, 15000) }),
            ])
            if (active) setSnapshot({ id: sessionId, include, value })
          } catch {
            // A timeout or unsupported RPC must not leave the first read pending.
            if (active) setSnapshot(previous => matches(previous) ? previous : { id: sessionId, include, value: null })
          } finally {
            clearTimeout(deadline)
            inFlight = false
            if (active && queued) void refresh()
          }
        }
        refreshRef.current = refresh
        // The main store refreshes on resume. Its snapshot or any new projection
        // reads the ledger immediately and cancels this fallback for a slow host.
        const visibility = event => {
          clearInterval(timer)
          clearTimeout(fallback)
          if (doc?.hidden) return
          if (include) timer = setInterval(refresh, 10000)
          if (queued) void refresh()
          else if (event) fallback = setTimeout(refresh, 200)
        }
        visibility()
        doc?.addEventListener?.('visibilitychange', visibility)
        return () => {
          active = false
          refreshRef.current = null
          clearTimeout(fallback)
          clearTimeout(deadline)
          clearInterval(timer)
          doc?.removeEventListener?.('visibilitychange', visibility)
        }
      }, [ready, canRead, sessionId, include])
      useEffect(() => { void refreshRef.current?.() }, [ready, canRead, sessionId, include, state?.meta?.now, projectionRevision])
      const current = matches(snapshot) ? snapshot : null
      const saved = current?.value
      const includesMembers = saved?.subagentCount > 0
      return { usage: mergeSessionUsage(projection, saved, config?.includeSubagentCost || includesMembers, config), config, includesMembers,
        waitingForSession: canRead && !current && !ready ? phase : null,
        pending: canRead && !current && ready,
        unrecorded: !!saved && !saved.found && !saved.subagentCount }
    }

    function sessionCostStatus(state) {
      const en = uiMode(resolveLocale(state.config))
      if (state.waitingForSession === 'error') return uiText(en, 'DSH 未能打开本会话', 'DSH could not open this session')
      if (state.waitingForSession) return uiText(en, '等待 DSH 打开本会话…', 'Waiting for DSH to open this session…')
      return state.pending ? (uiText(en, '正在读取本会话费用…', 'Loading session cost…')) : state.unrecorded ? (uiText(en, '本会话暂无账本记录', 'Session cost: no ledger records')) : !state.usage ? (uiText(en, '本会话费用暂不可用', 'Session cost unavailable')) : ''
    }
