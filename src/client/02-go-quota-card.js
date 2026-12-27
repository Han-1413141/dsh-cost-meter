// OpenCode Go 侧栏卡壳：悬停/展开保留完整重置时间，行内展示近似倒计时。
    function GoQuotaBox(props) {
      const { state, wide } = props
      const goQuota = state.goQuota
      const t = makeT(resolveLocale(state.config))
      const mainKey = state.config?.goQuota?.main === 'weekly' || state.config?.goQuota?.main === 'monthly' ? state.config.goQuota.main : 'rolling'
      const hoverRefresh = useQuotaHoverRefresh(goQuota?.status === 'ok' ? goQuota[mainKey]?.resetsAt : undefined)
      if (!goQuota || goQuota.status !== 'ok') return null
      if (goQuota[mainKey] === null || typeof goQuota[mainKey]?.percent !== 'number') return null
      const view = goBoxBody(state, state.config, t, Date.now())
      const detail = goQuotaDetail(goQuota, state.config, t)
      return el(Tooltip, { portal: true, label: el('span', { style: { whiteSpace: 'pre-line' } }, detail), side: 'right', delayMs: 300 },
        el(QuotaDetails, { detail, t, trigger: el('summary', { 'data-cm-display': 'go', className: 'cm-bbox cm-go-card' + (view.level === 'ok' ? '' : ' ' + view.level) + (wide ? '' : ' rail'), 'aria-label': detail, ...hoverRefresh },
          wide ? view.body : el('div', { className: 'cm-bbox-rail cm-num' }, view.rail)) }))
    }
