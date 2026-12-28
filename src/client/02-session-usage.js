// Session ledger reads shared by the composer dock and the session header.
    function mergeSessionUsage(projection, snapshot, include, config) {
      // The ledger owns retained spending; old/inherited projection tokens do not.
      const base = snapshot ? snapshot.own : projection
      if (!include || !snapshot?.subagentCount) return base
      const extra = snapshot.subagents, out = { ...base }
      for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', ...frozenMoneyFields]) out[key] = (base?.[key] ?? 0) + (extra?.[key] ?? 0)
      out.apiCost = recordedApiCost(base, config) + moneyCostOf(extra)
      for (const key of ['byModel', 'byProviderModel']) {
        out[key] = { ...base?.[key] }
        for (const [id, row] of Object.entries(extra?.[key] ?? {})) {
          const combined = { ...out[key][id] }
          combined.apiCost = moneyCostOf(combined) + moneyCostOf(row)
          for (const field of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', ...frozenMoneyFields]) combined[field] = (combined[field] ?? 0) + (row[field] ?? 0)
          out[key][id] = combined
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
      const canRead = !!sessionId && typeof props.api?.getSessionCost === 'function'
      const refreshRef = useRef(null)
      useProjectionRefresh(props, projection)
      // Hosts may return a fresh projection object on every render (#284).
      // Subscribe to billing values, never to that object's identity.
      const projectionRevision = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost'].map(key => projection?.[key] ?? '').join(':')
      // A new billing revision requests fresher data without cancelling an
      // outstanding read. Only a change of session or scope invalidates it.
      useEffect(() => {
        if (!ready || !canRead) return
        let active = true, inFlight = false, queued = false, deadline
        const refresh = async () => {
          if (!active || (typeof document !== 'undefined' && document.hidden)) return
          if (inFlight) {
            queued = true
            return
          }
          inFlight = true
          try {
            const value = await Promise.race([
              props.api.getSessionCost(sessionId),
              new Promise((_, reject) => { deadline = setTimeout(reject, 15000) }),
            ])
            if (active) setSnapshot({ id: sessionId, include, value })
          } catch {
            // A timeout or unsupported RPC must not leave the first read pending.
            if (active) setSnapshot(previous => previous?.id === sessionId && previous.include === include
              ? previous : { id: sessionId, include, value: null })
          } finally {
            clearTimeout(deadline)
            inFlight = false
            if (active && queued) {
              queued = false
              void refresh()
            }
          }
        }
        refreshRef.current = refresh
        const timer = include ? setInterval(refresh, 10000) : null
        const onVisible = () => { if (!document.hidden) void refresh() }
        if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', onVisible)
        return () => {
          active = false
          refreshRef.current = null
          clearTimeout(deadline)
          if (timer !== null) clearInterval(timer)
          if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', onVisible)
        }
      }, [ready, canRead, sessionId, include])
      useEffect(() => { void refreshRef.current?.() }, [ready, canRead, sessionId, include, state?.meta?.now, projectionRevision])
      const current = snapshot?.id === sessionId && snapshot?.include === include ? snapshot : null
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
