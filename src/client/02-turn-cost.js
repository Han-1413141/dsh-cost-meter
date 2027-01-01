// Completed-turn summaries and the optional native reply action.
    // Shared by the day/session ledger readers and the per-turn RPC.
    function parseAttempts(value) {
      if (!value) return {}
      const attempts = {}
      for (const key of ['failed', 'retried']) {
        const row = value[key]
        if (row) attempts[key] = { ...parseFrozenMoney(row),
          ...mapFields(row, ['calls', 'cost', 'apiCost'], n => needNum(n, key)),
          ...(row.unpriced === undefined ? {} : { unpriced: needNum(row.unpriced, key) }) }
      }
      if (value.unknown !== undefined) attempts.unknown = needNum(value.unknown, 'unknown')
      return { attempts }
    }

    /* QWEN_CREDIT_RATES_SOURCE */
    function sessionCreditsText(usage, config) {
      const rates = qwenCreditRateLookup(config?.codingPlans?.qwen)
      let total = 0, found = false
      const add = (provider, model, buckets, plan) => {
        const rate = rates(scnetCanonModelId(model))
        if (!plan || planProviderIdOfLocal(provider, config, model) !== 'qwen' || !rate) return false
        total += scnetModelCredits(buckets, rate)
        found = true
        return true
      }
      if (Array.isArray(usage?.rows)) {
        for (const row of usage.rows) {
          if (!add(row.provider, row.model, { [row.bucket]: row.tokens }, row.plan)) return '—'
        }
      } else {
        const models = Object.entries(usage?.byProviderModel ?? {})
        for (const [key, row] of models) {
          const sep = key.indexOf(':'), provider = key.slice(0, sep), model = key.slice(sep + 1)
          if (!add(provider, model, row, billingClassOfLocal(provider, model, config) === 'plan')) return '—'
        }
        // Historical aggregates can include usage without any model attribution.
        for (const field of ['input', 'output', 'cacheRead', 'cacheWrite']) {
          if ((usage?.[field] ?? 0) > models.reduce((sum, [, row]) => sum + (row[field] ?? 0), 0)) return '—'
        }
      }
      const label = uiText(resolveLocale(config), ' Credits（估算）', ' Credits (est.)')
      return found ? total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: total > 0 && total < .005 ? 6 : 2 }) + label : '—'
    }

    function sessionMoney(usd, config) {
      return formatMoneyUsd(usd, config, config?.sessionMoneyPrecision === 'configured')
    }

    // Each footer owns its action anchor. Shared IDs or a global observer would mix concurrent chat views.
    const turnActionTargets = new WeakMap()
    const turnActionChanged = 'cm-turn-action-changed'
    function TurnCostActionAnchor() {
      const ref = useRef(null)
      useEffect(() => {
        const node = ref.current, footer = node?.closest('[data-turn-tail]')
        if (!footer) return
        turnActionTargets.set(footer, node)
        footer.dispatchEvent(new Event(turnActionChanged))
        return () => {
          if (turnActionTargets.get(footer) === node) {
            turnActionTargets.delete(footer)
            footer.dispatchEvent(new Event(turnActionChanged))
          }
        }
      }, [])
      // DSH renders the branch button outside the slot. Let the button itself
      // participate in the flex row, without leaving a gap when the slot is empty.
      return el('span', { ref, style: { display: 'contents' } })
    }
    function TurnCost(props) {
      const config = props.useCost?.(s => s)?.state?.config
      const [saved, setValue] = useState(null)
      const [failure, setError] = useState(''), [retry, setRetry] = useState(0)
      const details = useRef(null)
      const [expanded, setOpen] = useState(false), [target, setTarget] = useState(null)
      const inActions = config?.turnCostPlacement === 'actions'
      const start = props.turn?.start?.seq, end = props.turn?.end?.seq
      const sessionId = props.sessionId
      const ready = useSessionOpenState(props) === 'open'
      const pricingKey = ready ? turnPricingKey(config) : null
      // A recycled tail can render before its previous effects are cleaned up.
      // Never show the old bill or launch a detail read with the old open flag.
      const [owner, setOwner] = useState({ sessionId, start, end, pricingKey })
      const same = owner.sessionId === sessionId && owner.start === start && owner.end === end && owner.pricingKey === pricingKey
      const value = same ? saved : null, error = same && failure, open = same && expanded
      useEffect(() => {
        const footer = inActions && details.current?.closest('[data-turn-tail]')
        if (!footer) { setTarget(null); return }
        const sync = () => setTarget(turnActionTargets.get(footer) ?? null)
        sync(); footer.addEventListener(turnActionChanged, sync)
        return () => footer.removeEventListener(turnActionChanged, sync)
      }, [inActions, ready, start, end, sessionId])
      useEffect(() => {
        let active = true, deadline
        if (!same) { setOwner({ sessionId, start, end, pricingKey }); setOpen(false) }
        setValue(null); setError('')
        if (pricingKey === null || !sessionId || start == null || end == null) return
        const read = () => {
          deadline = setTimeout(() => {
            active = false
            setError(makeT(resolveLocale(config))('pageLoadTimeout'))
          }, 15000)
          return props.api.getTurnCost(sessionId, start, end).then(result => {
            if (active) setValue(result)
          }, e => {
            if (active) setError(String(e?.message || e || makeT(resolveLocale(config))('rpcFailed', { method: 'getTurnCost' })))
          }).finally(() => clearTimeout(deadline))
        }
        // Desktop restores many turn slots together. Only read history for a visible summary.
        let observer
        if (typeof IntersectionObserver === 'function' && details.current) {
          observer = new IntersectionObserver(entries => {
            if (!active || !observer || !entries.some(entry => entry.isIntersecting)) return
            observer.disconnect()
            observer = null
            void read()
          })
          observer.observe(details.current)
        } else void read()
        return () => { active = false; clearTimeout(deadline); observer?.disconnect() }
      }, [sessionId, start, end, pricingKey, retry])
      const extras = value?.extras
      const canShowExtras = !!value && !value.inherited && typeof props.api?.loadSettingsOverview === 'function'
      // When subagents are included the rules already participate in pricingKey.
      const detailRules = open && !config?.includeSubagentCost ? JSON.stringify(config?.backgroundTaskRules) : null
      useEffect(() => {
        if (!open || !canShowExtras || !sessionId || start == null || end == null || pricingKey === null) return
        let active = true, timer
        const unavailable = () => setValue(current => current && ({ ...current, extras: { ...current.extras, unavailable: true } }))
        const update = async () => {
          try {
            // The detail RPC returns a complete TurnCost, including late usage.
            const result = await loadWithDeadline(() => props.api.getTurnCost(sessionId, start, end, true), 'timeout')
            if (!active) return
            if (result.extras?.unavailable) unavailable()
            else setValue(result)
            if (result.extras?.live) timer = setTimeout(update, 8000)
          } catch { if (active) unavailable() }
        }
        void update()
        return () => { active = false; clearTimeout(timer) }
      }, [open, canShowExtras, sessionId, start, end, pricingKey, detailRules])
      if (pricingKey === null || start == null || end == null) return null
      const en = uiMode(resolveLocale(config))
      const names = { input: uiText(en, '输入', 'Input'), output: uiText(en, '输出', 'Output'), cacheRead: uiText(en, '缓存读取', 'Cache read'), cacheWrite: uiText(en, '缓存写入', 'Cache write'), reasoning: uiText(en, '推理', 'Reasoning') }
      const money = n => {
        const rate = Number(config.exchangeRate), value = n * (Number.isFinite(rate) && rate > 0 ? rate : 1)
        const decimals = config.decimals ?? 2
        // Preserve the existing tiny-charge visibility without forcing ordinary
        // amounts to eight decimals. The shared formatter already adds two places.
        return formatMoneyUsd(n, value > 0 && value < 10 ** -(decimals + 2) ? { ...config, decimals: Math.max(8, decimals) } : config, true)
      }
      const unitPrice = n => formatMoneyUsd(n, { ...config, decimals: Math.max(8, config.decimals ?? 2) }, true)
      const kinds = { model: uiText(en, '模型调用', 'Model call'), compaction: uiText(en, '上下文压缩', 'Context compaction'), search: uiText(en, '原生搜索', 'Native search'), fetch: uiText(en, '网页抓取', 'Web fetch') }
      const rowView = (row, i) => el('div', { key: i, style: { marginBottom: 4, overflowWrap: 'anywhere' } },
        prettyProviderKey(row.provider + ':' + row.model) + ' · ' + (names[row.bucket] || (row.bucket === 'fetchRequests' ? (uiText(en, '抓取请求', 'Fetch requests')) : (uiText(en, '搜索请求', 'Search requests')))) + (row.plan ? ' (Plan)' : '') + ': ' + (row.requests ? row.requests + (uiText(en, ' 次', ' requests')) : row.tokens.toLocaleString()),
        row.priced && ' × ' + unitPrice(row.rate) + (row.requests ? ' ≈ ' : ' / 1,000,000 ≈ ') + money(row.cost),
        !row.priced ? (uiText(en, '（未配置价格）', ' (price unavailable)')) : row.bucket === 'reasoning' && row.rate === 0 ? (uiText(en, '（不单独收费）', ' (no separate charge)')) : '')
      const title = uiText(en, '本轮按会话日志估算，可含安装前的调用。', 'This turn can include logged calls before installation.') + ' ' + makeT(resolveLocale(config))('todayCostTitle')
      const unknownOnly = value?.attempts?.unknown && !value.calls.length && !value.cost
      const agents = config.includeSubagentCost && extras?.agents
      const found = value?.found || !!agents
      const total = found && displayCostOf(value, config) + (agents ? displayCostOf(agents, config) : 0)
      // Credits have their own rates, independent of missing currency prices.
      const amount = found && config.sessionCostUnit === 'credits' ? ' · ' + sessionCreditsText(agents ? { rows: value.rows.concat(agents.rows) } : value, config)
        : !total && (unknownOnly || value?.rows?.some(r => !r.priced) || agents?.rows?.some(r => !r.priced)) ? ' · —'
        : found ? ' ≈ ' + (config.sessionMoneyPrecision === 'configured' || total > 0 && total * (config.exchangeRate || 1) < .005 ? money(total) : sessionMoney(total, config))
        : value?.inherited ? (uiText(en, ' · 继承历史', ' · inherited history')) : error ? ' ⚠' : ''
      const label = uiText(en, '本轮费用', 'Turn cost')
      const summary = amount + (unknownOnly && agents ? ' ⚠' : '')
      const mainBody = open && (error ? el('div', { role: 'alert', style: { overflowWrap: 'anywhere' } }, error, ' ',
          el('button', { type: 'button', className: 'cm-btn', onClick: () => setRetry(n => n + 1) }, uiText(en, '重试', 'Retry'))) : !value ? (uiText(en, '加载中…', 'Loading…')) : !value.found ? value.inherited ? (uiText(en, '继承的历史用量不在本会话重复计费。', 'Inherited usage is not billed again in this conversation.')) : (uiText(en, '没有完整用量记录', 'Complete usage records unavailable')) :
          el(Fragment, null,
            unknownOnly ? null : el('p', null, uiText(en, '主对话 ', 'Main ') + 'API ≈ ' + money(displayCostOf(value, { ...config, showTotalWithPlan: false })) + ' · Plan ≈ ' + money(displayCostOf(value, { ...config, showTotalWithPlan: true }) - displayCostOf(value, { ...config, showTotalWithPlan: false })) + (uiText(en, '（等值）', ' (equivalent)'))),
            attemptCosts(value, config, money),
            value.rows.map(rowView),
            el('details', null, el('summary', { style: { cursor: 'pointer' } }, (uiText(en, '逐次调用明细', 'Individual calls')) + ' (' + value.calls.length + ')'),
              value.calls.map((call, i) => el('details', { key: i, style: { margin: '6px 0' } },
                el('summary', { title: call.provider + ':' + call.model, style: { cursor: 'pointer', overflowWrap: 'anywhere' } }, '#' + (i + 1) + ' ' + kinds[call.kind] + (call.retry ? (uiText(en, ' · 重试', ' · Retry')) : '') + (call.failed ? (uiText(en, ' · 失败', ' · Failed')) : '') + ' · ' + prettyProviderKey(call.provider + ':' + call.model) + ' · ' + new Date(call.atMs).toLocaleTimeString() + ' · ' + (call.plan ? 'Plan ' : 'API ') + (call.priced ? '≈ ' + money(call.cost) : (uiText(en, '未配置价格', 'price unavailable'))) + (call.longContext ? (uiText(en, ' · 长上下文价格', ' · long context')) : '')),
                call.metering ? el('p', null, 'billion-context · ' + call.metering.upstream + (call.metering.attempt > 1 ? (uiText(en, ' · 重试 ', ' · Retry ')) + call.metering.attempt : '') + (!call.metering.complete ? (uiText(en, ' · 用量回执不完整', ' · partial usage')) : '')) : null,
                call.rows.map(rowView))))))
      const body = el(Fragment, null, mainBody, open && extras && canShowExtras
        ? el(BillingStatistics, { api: props.api, load: props.api.loadSettingsOverview, view: 'extras', config, extras, en, money, rowView, quiet: true }) : null)
      const compact = inActions && target && require('react-dom').createPortal
      if (compact) return el('div', { ref: details, className: 'cm-note', style: open ? undefined : { position: 'absolute', width: 1, height: 1, pointerEvents: 'none' } },
        compact(el('button', { type: 'button', className: 'cm-turn-action', title, 'aria-label': label + summary, 'aria-expanded': open,
          style: { order: 1, border: 0, background: 'var(--cm-turn-bg,transparent)', color: 'var(--dsw-alias-label-secondary,inherit)' },
          onClick: () => setOpen(!open) }, el(WalletIcon, { size: 12 }), ' ', summary.trim() || label), target), body)
      return el('div', { ref: details }, el('details', { className: 'cm-note', style: { fontSize: 12, marginTop: 6 },
        open, onToggle: event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open) } },
        el('summary', { style: { cursor: 'pointer' }, title }, label, summary), body))
    }
