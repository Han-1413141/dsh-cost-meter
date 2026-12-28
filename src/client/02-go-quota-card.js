// OpenCode Go 主窗口在侧栏、角标、输入区和设置页保持一致。
    function goMainWindow(config) {
      return oneOf(config?.goQuota?.main, ['weekly', 'monthly'], 'rolling')
    }

    // 主账号和附加账号使用不同的卡片组件，共用同一项纯文字排列偏好。
    function goTextClass(config) {
      return config?.goQuota?.textLayout === 'vertical' ? ' cm-go-vertical' : ''
    }

    // 悬停/展开保留完整重置时间，行内展示近似倒计时。
    function GoQuotaBox(props) {
      const { state, wide } = props
      const goQuota = state.goQuota
      const t = makeT(resolveLocale(state.config))
      const mainKey = goMainWindow(state.config)
      const hoverRefresh = useQuotaHoverRefresh(goQuota?.status === 'ok' ? goQuota[mainKey]?.resetsAt : undefined)
      if (!goQuota || goQuota.status !== 'ok') return null
      if (goQuota[mainKey] === null || typeof goQuota[mainKey]?.percent !== 'number') return null
      const view = goBoxBody(state, state.config, t, Date.now())
      const detail = goQuotaDetail(goQuota, state.config, t)
      return el(Tooltip, { portal: true, label: el('span', { style: { whiteSpace: 'pre-line' } }, detail), side: 'right', delayMs: 300 },
        el(QuotaDetails, { detail, t, trigger: el('summary', { 'data-cm-display': 'go', className: 'cm-bbox cm-go-card' + goTextClass(state.config) + (view.level === 'ok' ? '' : ' ' + view.level) + (wide ? '' : ' rail'), 'aria-label': detail, ...hoverRefresh },
          wide ? view.body : el('div', { className: 'cm-bbox-rail cm-num' }, view.rail)) }))
    }
