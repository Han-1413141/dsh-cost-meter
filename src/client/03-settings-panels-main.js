// dsh-cost-meter 客户端源码片段 3/3:非独立模块,按文件名排序由 scripts/build.mjs 拼接构建(见片段 01 头注释)。
    // ── 设置页「费用」 ──────────────────────────────────────────────────────

    function ledgerMoney(row, config, detail = false) {
      if (row.attempts?.unknown && !row.calls && !row.cost) return '—'
      return (detail ? preciseMoney : formatMoneyUsd)(displayCostOf(row, config), config)
    }

    function preciseMoney(usd, config) {
      const shown = formatMoneyUsd(usd, config, true)
      // A tiny charge must not look free just because the configured precision is low.
      const zero = formatMoneyUsd(0, config, true)
      if (!(usd > 0) || shown !== zero) return shown
      const precise = formatMoneyUsd(usd, { ...config, decimals: 10 }, true)
      return precise === zero ? (config.symbol || '$') + (usd * (config.exchangeRate || 1)).toExponential(2) : precise
    }

    // These are parts of the displayed amount, never additional charges.
    function attemptCosts({ attempts }, config, money, hint = false) {
      if (!attempts) return null
      const en = uiMode(resolveLocale(config))
      const parts = [], labels = []
      for (const [key, label] of [['failed', uiText(en, '其中失败', 'Failed calls')], ['retried', uiText(en, '重试成功', 'Successful retries')]]) {
        const row = attempts[key]
        if (!row?.calls) continue
        const value = displayCostOf(row, config)
        const shown = row.unpriced && !value ? null : money ? money(value) : ledgerMoney(row, config, true)
        labels.push(label + ' ' + (shown ?? (uiText(en, '未定价', 'unpriced'))))
        parts.push(el('div', { key }, label + ' ' + row.calls + (uiText(en, ' 次', '')),
          shown ? el('strong', null, ' · ' + shown) : null,
          row.unpriced ? (uiText(en, ' · 无单价 ', ' · unpriced ')) + row.unpriced + (uiText(en, ' 次', '')) : null))
      }
      if (attempts.unknown) labels.push(attempts.unknown + (uiText(en, ' 次费用未知', ' unknown')))
      if (hint) return labels.join(' · ') || undefined
      if (attempts.unknown) parts.push(el('div', { key: 'unknown' }, en
        ? 'Failed without usage: ' + attempts.unknown + ' · cost unknown'
        : attempts.unknown + ' 次失败无回执，费用未知'))
      if (!parts.length) return null
      return el(money ? 'div' : 'details', { className: 'cm-attempts' },
        money ? null : el('summary', { style: { cursor: 'pointer' } }, labels.join(' · ')), parts)
    }

    const div = (className, ...children) => el('div', { className }, ...children)

    function Card(props) {
      return div('cm-card',
        el('p', { className: 'cm-card-title' }, props.title),
        div('cm-card-value cm-num', props.value),
        el('p', { className: 'cm-card-sub' }, props.sub), props.breakdown)
    }

    const loadedPages = new WeakMap(), pendingPages = new WeakMap()
    function loadWithDeadline(load, message) {
      let timer
      return Promise.race([Promise.resolve().then(load), new Promise((_, reject) => { timer = setTimeout(() => reject(Error(message)), 15000) })]).finally(() => clearTimeout(timer))
    }
    // Loading the chunk and registering its RPCs can stall independently.
    // Release a late registration so it cannot survive a successful retry.
    async function mountWithDeadline(ctx, contribution, message) {
      const pending = Promise.resolve().then(() => ctx.get('remote').$mount(contribution))
      try { return await loadWithDeadline(() => pending, message) }
      catch (error) {
        pending.then(unmount => unmount()).catch(() => {})
        throw error
      }
    }
    // Several panels can require the same chunk in one commit, or while a
    // hover is still loading it. Keep failed loads retryable and scoped to
    // the loader supplied by this host.
    function pageTask(load) {
      if (loadedPages.has(load)) return Promise.resolve(loadedPages.get(load))
      if (pendingPages.has(load)) return pendingPages.get(load)
      let task
      try { task = load() } catch (error) { return Promise.reject(error) }
      pendingPages.set(load, task)
      task.then(page => { loadedPages.set(load, page); pendingPages.delete(load) }, () => pendingPages.delete(load))
      return task
    }
    const warmPage = (load, props) => load && pageTask(load).then(page => page.prefetch?.(props)).catch(() => {})
    function BillingAccuracyNote({ state }) {
      const meter = state?.billionContext
      if (!meter || !(meter.unresolved > 0 || ['needs_update', 'changed', 'bridge_missing'].includes(meter.compatibility))) return null
      return el('p', { className: 'cm-note', 'data-billing-accuracy': 'billion-context' }, uiText(resolveLocale(state.config), 'billion-context 部分用量记录不完整，费用统计可能存在偏差。', 'Some billion-context usage records are incomplete; cost totals may differ from the provider bill.'))
    }
    function BillingStatistics(props) {
      const load = props.load ?? props.api.loadStatistics
      // A cached page can mount with the current props, without another loader/effect round trip.
      const Page = loadedPages.get(load)
      const [, redraw] = useState(0), [failure, setError] = useState(''), [retry, setRetry] = useState(0)
      // A shared chunk can have subscribers in different UI languages.
      const error = failure === 'pageLoadTimeout' ? makeT(resolveLocale(props.state?.config))(failure) : failure
      useEffect(() => {
        let active = true
        setError('')
        if (typeof load !== 'function' || Page) return
        pageTask(load).then(() => { if (active) redraw(n => n + 1) }, e => { if (active) setError(String(e.message ?? e)) })
        return () => { active = false }
      }, [load, retry])
      if (Page) return el(Page, { ...props, formatMoneyUsd, formatTokens, resolveLocale })
      // Keep the original sidebar usable while this optional presentation loads or fails.
      if (props.fallback) return el(Fragment, null, props.fallback, error && !props.quiet ? el('button', { type: 'button', className: 'cm-btn small', title: error, onClick: () => setRetry(n => n + 1) }, uiText(resolveLocale(props.state?.config), '重试图标布局', 'Retry icon layout')) : null)
      if (props.quiet) return null
      return el('div', { className: error ? '' : 'cm-loading', role: error ? 'alert' : 'status', 'aria-label': uiText(resolveLocale(props.state?.config), '正在读取', 'Loading') }, error || el(Fragment, null, el('i'), el('i'), el('i')), error ? el('button', { className: 'cm-btn', onClick: () => setRetry(n => n + 1) }, '↻') : null)
    }

    /**
     * 费用明细弹窗的定位与尺寸。
     *
     * 样式写在 01 片段的 .cm-stat-dialog 规则里,**不用内联样式**。两个理由:
     *
     * 1. 内联样式会盖掉皮肤对 [role=dialog] 的定位规则。v1.8.6 补 role="dialog" 的
     *    本意就是让皮肤能接管这个弹窗的样式(issue #219),内联 inset/margin 会让
     *    皮肤把弹窗钉到底部一类的规则失效。
     * 2. 顶部避让量要走回退链,并注册成 <length>(@property --cm-dialog-top):
     *    宿主变量「存在但为空值/非法值」时,var() 不会走 fallback,calc()/inset 会在
     *    计算值阶段整条失效(IACVT)——弹窗失去高度上限、被内容撑到视口外且无法滚动,
     *    比修复前更差。注册后非法值整体退回 initial-value 0px,仍是一份可用的兜底。
     *
     * 回退链的取值来源(顺序不能换:全屏时 chrome-top 为 0,后一级仍是 48px,
     * 排前面会让全屏白留空隙),两级都是 DSH ≥0.2.0 的现行机制:
     *   --dsh-frame-chrome-top      Windows 标题栏高,全屏由宿主置 0;darwin 未定义
     *   --dsh-frame-top-clearance   darwin 红绿灯区 48px
     *   0px                         纯 Web / 未标记环境:与修复前一致
     */
    const STAT_DIALOG_CLASS = 'cm-stat-dialog'

    // 费用明细弹窗:标题栏入口与输入区下方入口共用。
    function CostDetailsDialog(props) {
      const dialog = React.useRef(null)
      const outsidePress = React.useRef(false)
      useEffect(() => { if (props.open) dialog.current?.showModal() }, [props.open])
      if (!props.open) return null
      const en = uiMode(resolveLocale(props.state?.config))
      const label = costDetailsLabel(en)
      const close = props.onClose
      const outside = event => {
        if (event.target !== event.currentTarget) return false
        const box = event.currentTarget.getBoundingClientRect()
        return event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom
      }
      return el('dialog', { ref: dialog, role: 'dialog', className: STAT_DIALOG_CLASS, 'aria-label': label, onCancel: close,
        onPointerDown: event => { outsidePress.current = outside(event) },
        onClick: event => { if (outsidePress.current && outside(event)) close(); outsidePress.current = false },
      },
        el('header', { className: 'cm-stat-dialog-head' }, el('strong', null, label), el('button', { type: 'button', className: 'cm-btn', autoFocus: true, 'aria-label': uiText(en, '关闭', 'Close'), onClick: close }, '×')),
        div('cm-stat-dialog-body', props.state ? el(BillingStatistics, { key: props.sessionId, state: props.state, api: props.api, sessionId: props.sessionId }) : el('p', { role: props.error ? 'alert' : 'status' }, props.error || (uiText(en, '加载中…', 'Loading…')), el('button', { type: 'button', className: 'cm-btn', onClick: () => props.api.reload() }, uiText(en, '重试', 'Retry')))))
    }

    function SessionStatisticsButton(props) {
      const snapshot = props.useCost?.(s => s), state = snapshot?.state
      const [openedId, setOpenedId] = useState(null)
      const hidden = state?.config?.hideSessionCostHeader === true
      const open = !hidden && !!props.sessionId && openedId === props.sessionId
      useEffect(() => { setOpenedId(null) }, [props.sessionId, hidden])
      // Prefetch only on hover/focus. A mounted fee button must not replay logs.
      if (!props.sessionId || hidden) return null
      const en = uiMode(resolveLocale(state?.config))
      const label = costDetailsLabel(en)
      const hover = () => warmPage(props.api.loadStatistics, { state, sessionId: props.sessionId })
      return el(Fragment, null,
        el('button', { type: 'button', className: 'cm-btn cm-stat-entry cm-stat-header', title: label, 'aria-label': label, 'aria-haspopup': 'dialog', 'data-cm-display': 'session-header', onMouseEnter: hover, onFocus: hover, onClick: () => setOpenedId(props.sessionId) }, uiText(en, '费用明细', 'Cost details')),
        el(CostDetailsDialog, { open, onClose: () => setOpenedId(null), sessionId: props.sessionId, state, error: snapshot?.error, api: props.api }))
    }

    // History and cross-day ranking are only used on the usage tab.
    function sessionPanel(props, view) {
      return el(BillingStatistics, { ...props, view, load: props.api.loadSettingsOverview,
        makeT, displayCostOf, sessionCell, sessionLabel, shortSessionId, ledgerMoney, attemptCosts, todayRate, Tooltip })
    }
    const HistoryPanel = props => sessionPanel(props, 'history')
    const SessionRankPanel = props => sessionPanel(props, 'rank')

    // Project updates, save indicators and tab hints leave the ledger snapshot intact.
    const TodaySessions = React.memo?.(SessionTable, (a, b) => a.state === b.state) ?? SessionTable
    function SessionTable(props) {
      const { state } = props
      const t = makeT(resolveLocale(state.config))
      const sessions = state.today.sessions ?? []
      if (sessions.length === 0) return el('p', { className: 'cm-empty' }, t('noSessionsToday'))
      const showId = state.config?.showSessionId === true
      return div('cm-scroll',
        el('table', { className: 'cm-table' },
          el('thead', null, el('tr', null,
            el('th', null, t('colSession')), el('th', { className: 'num' }, t('colCalls')),
            el('th', { className: 'num' }, t('colInTok')), el('th', { className: 'num' }, t('colCacheTok')), el('th', { className: 'num' }, t('colOutTok')),
            el('th', { className: 'num' }, t('colCost')))),
          el('tbody', null, sessions.map(session => el('tr', { key: session.id },
            sessionCell(session, showId, t, state.config),
            el('td', { className: 'num' }, String(session.calls)),
            el('td', { className: 'num' }, formatTokens(session.input)),
            el('td', { className: 'num' }, formatTokens(session.cacheRead + session.cacheWrite)),
            el('td', { className: 'num' }, formatTokens(session.output)),
            el('td', { className: 'num', title: attemptCosts(session, state.config, null, true) }, ledgerMoney(session, state.config, true)))))))
    }

    const shortSessionId = id => String(id).slice(0, 14) + '…'
    const sessionTime = at => at ? new Date(at).toLocaleString() : ''
    function sessionLabel(session, t) {
      const title = session.title?.trim()
      const label = title && title !== session.id ? title : [t('untitledSession'), sessionTime(session.at)].filter(Boolean).join(' · ')
      if (session.runs) return label + ' · ' + session.runs.length + ' ' + t('taskRuns')
      return (session.agent ? t(session.unclassified ? 'unclassifiedAgent' : 'agentLabel') + ' · ' : '') + label
    }
    function SessionRuns({ session, label, t, config }) {
      const [open, setOpen] = useState(false)
      return el('details', { onToggle: e => setOpen(e.currentTarget.open) },
        el('summary', { style: { cursor: 'pointer' }, onClick: () => setOpen(true) }, label),
        open && session.runs.map(run => el('div', { key: run.id, title: run.id, style: { whiteSpace: 'normal', overflowWrap: 'anywhere', marginTop: 6 } },
          [sessionTime(run.at), run.workspace, formatMoneyUsd(displayCostOf(run, config), config, true), t('colCalls') + ' ' + run.calls].filter(Boolean).join(' · '))))
    }
    function sessionCell(session, showId, t, config) {
      const label = sessionLabel(session, t)
      if (session.runs) return el('td', null, el(SessionRuns, { session, label, t, config }))
      return el('td', { title: label + ' · ' + session.id },
        div('cm-sess-title', label),
        showId ? div('cm-sess-id', shortSessionId(session.id)) : null)
    }

    // ── 预算面板(设置页顶部) ──────────────────────────────────────────────

    function BudgetPanel(props) {
      const { state, draft, setDraft, t } = props
      const config = state.config
      const budget = draft?.budget ?? config.budget
      const rate = Number(config.exchangeRate)
      // 已用金额优先用宿主按周期聚合的 budgetUsed(支持自定义区间);缺失时回退客户端计算。
      const periodCost = state.budgetUsed ?? (
        budget.period === 'day' ? displayCostOf(state.today, config)
          : budget.period === 'all' ? displayCostOf(state.total, config)
            : displayCostOf(state.month, config))
      const used = periodCost * (Number.isFinite(rate) && rate > 0 ? rate : 1)
      const amount = Math.max(0, Number(budget.amount) || 0)
      const pct = budget.enabled && amount > 0 ? Math.min(999, used / amount * 100) : null
      const level = pct === null ? 'ok' : pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'
      const setBudget = (field, value) => {
        if (draft === null) return
        setDraft({ ...draft, budget: { ...(draft.budget ?? config.budget), [field]: value } })
      }
      const rangeText = budget.period === 'custom'
        ? budget.customStart + ' → ' + (budget.customEnd ?? t('periodDay'))
        : null
      const statusLine = budget.enabled && pct !== null
        ? t('budgetStatus', {
          period: t(PERIOD_KEYS[budget.period] ?? 'periodMonth'),
          amount: summaryAmount(amount, config),
          used: summaryAmount(used, config),
          pct: pct.toFixed(2),
        })
          + (level === 'over' ? t('overLimit') : level === 'warn' ? t('nearLimit') : '')
        : null
      return div('cm-budget',
        div('cm-budget-head',
          el('h3', { className: 'cm-h' }, t('budget')),
          el('label', { className: 'cm-check' },
            el('input', {
              type: 'checkbox',
              checked: budget.enabled === true,
              onChange: event => setBudget('enabled', event.target.checked),
            }),
            el('span', null, t('enableBudget')))),
        budget.enabled
          ? el(Fragment, null,
            div('cm-budget-bar',
              el('div', {
                className: 'cm-budget-fill ' + (level === 'ok' ? '' : level),
                style: { width: (pct === null ? 0 : Math.min(100, pct)) + '%' },
              })),
            el('div', { className: 'cm-budget-line' + (level === 'over' ? ' over' : '') + ' cm-num' }, statusLine),
            div('cm-budget-controls',
              div('cm-field',
                el('label', null, t('budgetAmountLabel')),
                numInput({ value: budget.amount }, v => setBudget('amount', v))),
              div('cm-field',
                el('label', null, t('budgetPeriodLabel')),
                el('select', {
                  className: 'cm-input',
                  value: budget.period,
                  onChange: event => setBudget('period', event.target.value),
                },
                  el('option', { value: 'day' }, t('periodDay')),
                  el('option', { value: 'month' }, t('periodMonth')),
                  el('option', { value: 'all' }, t('periodAll')),
                  el('option', { value: 'custom' }, t('periodCustomRange')))),
              budget.period === 'custom'
                ? el(Fragment, null,
                  div('cm-field',
                    el('label', null, t('startDate')),
                    el('input', {
                      className: 'cm-input', type: 'date',
                      value: budget.customStart ?? '',
                      onChange: event => setBudget('customStart', event.target.value === '' ? null : event.target.value),
                    })),
                  div('cm-field',
                    el('label', null, t('endDate')),
                    el('input', {
                      className: 'cm-input', type: 'date',
                      value: budget.customEnd ?? '',
                      onChange: event => setBudget('customEnd', event.target.value === '' ? null : event.target.value),
                    })))
                : null),
            rangeText !== null
              ? el('p', { className: 'cm-hint' }, t('rangeText', { range: rangeText }))
              : null)
          : null)
    }

    // ── 峰谷面板(独立于预算:启用开关、提示开关、样式切换、时段条预览与窗口状态) ──

    function PeakPanel(props) {
      return el(BillingStatistics, { ...props, load: props.api.loadPricing, mode: 'peak-settings', peakHelpers: { peakPhaseAt, resolveLocale, peakNoticeEl } })
    }

    function numInput(props, onChange) {
      const value = props.value
      return el('input', {
        className: 'cm-input narrow',
        type: 'number', step: 'any', min: '0',
        placeholder: props.placeholder, title: props.title, 'aria-label': props.label,
        value: typeof value === 'number' ? String(value) : '',
        onChange: event => {
          const text = event.target.value
          // 清空语义分三档(emptyMode):
          //  'clear'  → 回调 null,由调用方删除该字段/档位(价格 offPeak/peak 行);
          //  'ignore' → 不提交,保留原值(必填结构如基础价、汇率——写 0 会静默
          //             改变计费或被服务端拒绝);
          //  默认     → 提交 0(预算等 0 为合法值的场景)。
          if (text === '') {
            if (props.emptyMode === 'clear') { onChange(null); return }
            if (props.emptyMode === 'ignore') return
            onChange(0); return
          }
          const parsed = Number(text)
          // 负数直接忽略,避免把负值写进价格/预算配置(min 属性挡不住手动输入)。
          if (Number.isFinite(parsed) && parsed >= 0) onChange(parsed)
        },
      })
    }

    /** provider 展示名归一:历史请求携带的 'zen' 是错误叫法,统一展示为 'go'。 */
    const prettyProvider = provider => (provider === 'zen' ? 'go' : provider)
    // Labels only: retain the original model ID in ledger keys, pricing and requests.
    const prettyProviderKey = key => key.replace(/^zen:/i, 'go:').replace(/^(deepseek(?:-official|-account)?):deepseek-(?:v4(?:\.1)?-)?flash(?:-vision-exp)?$/i, '$1:DeepSeek V4.1 Flash')

    /** 按模型统计面板:今日/近90天两个口径,费用排行、Token 消耗(堆叠)、缓存命中率、性价比。
     *  纯前端聚合:state.today.byProviderModel 与 state.history[].byProviderModel(宿主已逐次计费)。
     *  口径:命中率 = 缓存读/(缓存读+非缓存输入);综合单价 = 费用/总token×1M;性价比 = 总token/费用。 */
    function modelStatsRows(state, config, t, source, summaryOnly) {
      const fields = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'cost', 'calls']
      const num = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0
      const addRow = (out, key, b) => {
        if (!b || typeof b !== 'object') return
        const row = out[key] ?? (out[key] = Object.fromEntries([...fields, 'apiCost'].map(k => [k, 0])))
        for (const k of fields) row[k] += num(b[k])
        // 收起时只展示 Token。仅有费用的旧账仍需按原币种和计费方式显示。
        if (summaryOnly && (billedInput(row) || row.output)) return
        for (const k of frozenMoneyFields) if (Number.isFinite(b[k])) row[k] = (row[k] ?? 0) + b[k]
        const sep = key.indexOf(':')
        row.apiCost += num(b.apiCost ?? (billingClassOfLocal(sep > 0 ? key.slice(0, sep) : 'deepseek', sep > 0 ? key.slice(sep + 1) : key, config) === 'plan' ? 0 : b.cost))
      }
      // 旧账本依次回退 byModel、会话内分模型明细、会话模型和未分模型合计。
      const modelMapOf = src => {
        if (!src || typeof src !== 'object') return {}
        if (src.byProviderModel && Object.keys(src.byProviderModel).length) return src.byProviderModel
        if (src.byModel && Object.keys(src.byModel).length) return Object.fromEntries(Object.entries(src.byModel).map(([k, v]) => [k.includes(':') ? k : 'deepseek:' + k, v]))
        const rebuilt = {}
        for (const s of Array.isArray(src.sessions) ? src.sessions : []) {
          if (!s || typeof s !== 'object') continue
          if (s.byProviderModel && Object.keys(s.byProviderModel).length) {
            for (const [key, b] of Object.entries(s.byProviderModel)) addRow(rebuilt, key, b)
          } else addRow(rebuilt, (s.provider || 'deepseek') + ':' + (s.model || 'unknown'), s)
        }
        if (Object.keys(rebuilt).length) return rebuilt
        return fields.some(k => num(src[k]) > 0) ? { 'deepseek:legacy': src } : {}
      }
      const aggregate = source => {
        const out = {}
        const add = map => { for (const [key, b] of Object.entries(map ?? {})) addRow(out, key, b) }
        if (source === 'today') add(modelMapOf(state.today))
        else {
          const end = Date.parse((state.meta?.dayKey || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z')
          for (const day of state.history ?? []) {
            const stamp = Date.parse(day.date + 'T00:00:00Z')
            if (stamp <= end && stamp >= end - 89 * 86400000) add(modelMapOf(day))
          }
        }
        return Object.entries(out).map(([key, b]) => {
          const sep = key.indexOf(':')
          const provider = (sep > 0 ? key.slice(0, sep) : 'deepseek').toLowerCase()
          const model = sep > 0 ? key.slice(sep + 1) : key
          const tokens = billedInput(b) + b.output
          const hitDen = b.cacheRead + b.input
          return {
            label: state.modelLabels?.[key] ?? (key === 'deepseek:legacy' ? t('modelStatsLegacy')
              : (provider === 'deepseek' || provider === '' ? model : prettyProvider(provider) + ':' + model)),
            key, provider, model, ...b, tokens,
            // 计费方式(issue #64):plan=订阅额度(费用为等值口径),api=按量计费。
            cls: !summaryOnly && billingClassOfLocal(provider, model, config),
            hitRate: hitDen > 0 ? b.cacheRead / hitDen : null,
            // 缓存字段疑似未上报(issue #65 讨论):多轮长上下文却恒零命中,直连
            // DeepSeek 的 prefix cache 几乎不可能(同会话第二轮起大量命中)——大概率
            // 是中转/代理层剥掉了 usage 的缓存扩展字段。此时命中率不可统计、金额按
            // 全未命中价计(上界),界面明确标注而非误导性的 0.0%。
            cacheUnreported: cacheUnreportedOf(b),
            blended: tokens > 0 && b.cost > 0 ? b.cost / tokens * 1e6 : null,
            perUsd: b.cost > 0 ? tokens / b.cost : null,
          }
        }).filter(r => (r.tokens > 0 || r.cost > 0) && config.modelStatistics?.[r.key]?.[source === 'today' ? 'today' : 'summary'] !== false)
      }
      const rows = aggregate(source)
      return summaryOnly ? rows : rows.sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
    }

    function ModelStatsPanel(props) {
      const { state, config, t, initialTab, draft, setDraft, UsageHeader, ModelSummary } = props
      const [selected, setTab] = useState(initialTab)
      const [open, setOpen] = useState(false)
      // 仅在今日为空且没有手选时段时读取历史。切换明细时才计算完整的费用排行。
      const [tab, rows] = React.useMemo(() => {
        const read = period => modelStatsRows(state, config, t, period, !open)
        if (selected) return [selected, read(selected)]
        const today = read('today')
        const history = today.length ? [] : read('history')
        return history.length ? ['history', history] : ['today', today]
      }, [state, config, selected, open, t('modelStatsLegacy')])
      const pct = v => (Math.max(0, Math.min(1, v)) * 100).toFixed(1) + '%'
      const maxCost = rows.reduce((m, r) => Math.max(m, r.cost), 0)
      const maxTokens = rows.reduce((m, r) => Math.max(m, r.tokens), 0)
      const maxPerUsd = rows.reduce((m, r) => Math.max(m, r.perUsd ?? 0), 0)
      const tabBtn = (key, label) => el('button', {
        type: 'button', className: 'cm-mstats-tab' + (tab === key ? ' active' : ''), 'aria-pressed': tab === key,
        onClick: () => setTab(key),
      }, label)
      // 计费方式标记(issue #64):Plan 行附「Plan 订阅」小标签(费用为等值口径)。
      const classChip = r => r.cls === 'plan'
        ? el('span', { className: 'cm-plan-tag', title: t('billingClassLabel') + ' · ' + (planProviderLabelOf(planProviderIdOfLocal(r.provider, config, r.model), t) || t('billingClassPlan')) }, t('billingClassPlan'))
        : null
      const classSelect = r => el('select', { className: 'cm-input', title: t('billingClassLabel'), 'aria-label': r.label + ' · ' + t('billingClassLabel'),
        value: config.planBilling?.models?.[r.key] === 'plan' && config.planBilling?.modelPlans?.[r.key] ? 'plan:' + config.planBilling.modelPlans[r.key] : config.planBilling?.models?.[r.key] ?? 'auto', disabled: draft === null,
        onChange: event => {
          const models = { ...(draft.planBilling?.models ?? {}) }
          const modelPlans = { ...(draft.planBilling?.modelPlans ?? {}) }
          const value = event.target.value
          delete modelPlans[r.key]
          if (value.startsWith('plan:')) { models[r.key] = 'plan'; modelPlans[r.key] = value.slice(5) }
          else models[r.key] = value // Send 'auto' explicitly so a merged patch can remove the saved override.
          setDraft({ ...draft, planBilling: { ...draft.planBilling, models, modelPlans } })
        } },
        el('option', { value: 'auto' }, t('billingClassAuto')),
        el('option', { value: 'plan' }, t('billingClassPlan')),
        el('option', { value: 'api' }, t('billingClassApi')),
        PLAN_PROVIDER_IDS_LOCAL.map(id => el('option', { key: id, value: 'plan:' + id }, t('billingClassPlan') + ' · ' + planProviderLabelOf(id, t))))
      const barRow = (name, frac, barClass, valueText, tagNode) => div('cm-mstats-row',
        tagNode ? div('cm-mstats-label',
          el('span', { className: 'cm-mstats-name', title: name }, name), tagNode)
          : el('span', { className: 'cm-mstats-name', title: name }, name),
        div('cm-mstats-barbg',
          el('div', { className: 'cm-mstats-bar ' + barClass, style: { width: pct(frac) } })),
        el('span', { className: 'cm-mstats-val' }, valueText))
      const title = t('modelStatsTitle'), locale = resolveLocale(config)
      return el('section', { className: 'cm-budget cm-use-models' },
        el(UsageHeader, { kind: 'model', title, open, onClick: () => setOpen(!open), t,
          label: locale.id ? title : uiText(locale, '按模型统计', 'By model') },
          (open || rows.length || selected) ? div('cm-mstats-tabs',
            tabBtn('today', t('modelStatsToday')), tabBtn('history', t('modelStatsHistory'))) : null),
        !open && rows.length ? el(ModelSummary, { rows, formatTokens, config, ledgerMoney }) : null,
        !open && selected && !rows.length ? el('p', { className: 'cm-note' }, t('modelStatsEmpty')) : null,
        open ? div('cm-collapse-body',
        rows.length === 0
          ? el('p', { className: 'cm-note' }, t('modelStatsEmpty'))
          : el(Fragment, null,
            // 1) 费用排行(降序,橙色条;Plan 行附计费方式标记)。
            div('cm-mstats-h', t('modelStatsCostH')),
            rows.map(r => el(Fragment, { key: 'c:' + r.key },
              barRow(r.label, maxCost > 0 ? r.cost / maxCost : 0, 'cost', formatMoneyUsd(r.cost, config),
                el(Fragment, null,
                  classChip(r),
                  classSelect(r),
                  r.cacheUnreported ? el('span', { className: 'cm-plan-tag', title: t('modelStatsHitUnreportedTip') }, '⚠') : null)))),
            // 2) Token 消耗(堆叠:输入/缓存/输出)。
            div('cm-mstats-h', t('modelStatsTokensH')),
            div('cm-mstats-legend',
              el('span', null, el('span', { className: 'cm-mstats-dot', style: { background: 'var(--dsw-alias-state-business-primary)' } }), t('modelStatsInput')),
              el('span', null, el('span', { className: 'cm-mstats-dot', style: { background: '#ff9800' } }), t('modelStatsCache')),
              el('span', null, el('span', { className: 'cm-mstats-dot', style: { background: '#34a853' } }), t('modelStatsOutput'))),
            [...rows].sort((a, b) => b.tokens - a.tokens).map(r => el('div', { className: 'cm-mstats-row', key: 't:' + r.key },
              el('span', { className: 'cm-mstats-name', title: r.label }, r.label),
              div('cm-mstats-barbg',
                el('div', { className: 'cm-mstats-seg in', style: { width: pct(maxTokens > 0 ? r.input / maxTokens : 0) } }),
                el('div', { className: 'cm-mstats-seg cache', style: { width: pct(maxTokens > 0 ? (r.cacheRead + r.cacheWrite) / maxTokens : 0) } }),
                el('div', { className: 'cm-mstats-seg out', style: { width: pct(maxTokens > 0 ? r.output / maxTokens : 0) } })),
              el('span', { className: 'cm-mstats-val' }, formatTokens(r.tokens)))),
            // 3) 缓存命中率(绿条;无缓存流量的模型显示—;疑似未上报(issue #65
            // 中转链路)显示「未上报?」并附说明——此时金额按全未命中价计,为上界)。
            div('cm-mstats-h', t('modelStatsHitH')),
            [...rows].sort((a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1)).map(r => el(Fragment, { key: 'h:' + r.key },
              barRow(r.label, r.hitRate ?? 0, 'hit',
                r.cacheUnreported ? t('modelStatsHitUnreported')
                  : r.hitRate === null ? '—' : (r.hitRate * 100).toFixed(1) + '%',
                r.cacheUnreported ? el('span', { className: 'cm-plan-tag', title: t('modelStatsHitUnreportedTip') }, '⚠') : null))),
            // 4) 性价比:每美元 token 数(紫条),右侧附综合单价。
            div('cm-mstats-h', t('modelStatsValueH')),
            [...rows].sort((a, b) => (b.perUsd ?? -1) - (a.perUsd ?? -1)).map(r => el(Fragment, { key: 'v:' + r.key },
              barRow(r.label, maxPerUsd > 0 ? (r.perUsd ?? 0) / maxPerUsd : 0, 'value',
                r.perUsd === null ? '—' : formatTokens(r.perUsd) + ' tok/$' + (r.blended !== null ? ' · ' + t('modelStatsBlended', { price: '$' + r.blended.toFixed(2) }) : '')))),
             el('p', { className: 'cm-mstats-note' }, t('modelStatsNote'))))
        : null)
    }

    // ── Token Plan 用量统计(issue #64):每 1% 额度与满窗估算 + 日/周/月曲线 ──

    /** Plan 提供商显示名(复用额度面板的 labelKey;Go 单独)。 */
    function planProviderLabelOf(id, t) {
      if (id === 'go') return 'OpenCode Go / Go Plus'
      const added = { codex: 'Codex / ChatGPT', 'volcengine-agent': 'Volcengine Agent Plan', 'tencent-coding': 'Tencent Coding Plan', 'tencent-token': 'Tencent Token Plan', supergrok: 'SuperGrok' }
      if (added[id]) return added[id]
      const row = CODING_PLAN_ROWS.find(r => r.id === id)
      return row !== undefined ? t(row.labelKey) : id
    }
    function PlanStatsPanel(props) { return el(BillingStatistics, { ...props, load: loadPlanSettings, mode: 'plan-stats' }) }

    // ── 余额面板(设置页,按 balance.display 配置挂载) ────────────────────────

    const displayOptions = t => [
      el('option', { key: 'sidebar', value: 'sidebar' }, t('balanceSidebar')),
      el('option', { key: 'settings', value: 'settings' }, t('balanceSettings')),
      el('option', { key: 'both', value: 'both' }, t('balanceBoth')),
      el('option', { key: 'off', value: 'off' }, t('off')),
    ]
    const cmMsg = m => (m != null ? el('div', { className: 'cm-msg ' + m.kind }, m.text) : null)
    function SearchCoverageNote({ message, t }) {
      const [shown, setShown] = useState(null)
      const id = React.useId(), anchor = useRef(null)
      useEffect(() => {
        if (!shown) return
        const outside = event => { if (!anchor.current?.contains(event.target)) setShown(null) }
        const escape = event => { if (event.key === 'Escape') setShown(null) }
        document.addEventListener('pointerdown', outside, true)
        document.addEventListener('keydown', escape)
        return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape) }
      }, [shown])
      return el('span', { ref: anchor, className: 'cm-search-note',
        onPointerEnter: event => { if (event.pointerType === 'mouse') setShown(value => value ?? 'hover') },
        onPointerLeave: () => setShown(value => value === 'hover' ? null : value),
        onBlur: () => setShown(null),
        onKeyDown: event => { if (event.key === 'Escape' && shown) { event.stopPropagation(); setShown(null) } } },
        el('button', { type: 'button', 'aria-label': t('searchCoverageNote'), 'aria-expanded': !!shown, 'aria-controls': id,
          onClick: () => setShown(value => value === 'pinned' ? null : 'pinned') }, el('span', { 'aria-hidden': true }, 'i')),
        el('span', { id, className: 'cm-search-note-text', hidden: !shown }, message))
    }

    function BalancePanel(props) {
      const { state, api, t, draft, setDraft } = props
      const [busy, msg, doRefresh] = useQuotaRefresh(t, () => api.refreshBalance())
      const balance = state.balance
      const config = state.config
      // 余额差对账(issue #18):drift 时在面板内展示警告行,开关随草稿保存。
      const reconcile = state.reconcile
      const reconcileOn = (draft?.balance ?? config.balance ?? {}).reconcile !== false
      const toggleReconcile = event => {
        if (draft === null || typeof setDraft !== 'function') return
        setDraft({ ...draft, balance: { ...(draft.balance ?? config.balance ?? {}), reconcile: event.target.checked } })
      }
      const money = value => formatBalanceMoney(value, config, balance?.currency)
      const body = balance.status === 'ok'
        ? div('cm-bal-line',
          el('span', null, t('balanceLine', {
            total: money(balance.totalBalance),
            granted: money(balance.grantedBalance),
            toppedUp: money(balance.toppedUpBalance),
            time: balance.fetchedAt > 0 ? new Date(balance.fetchedAt).toLocaleTimeString() : '—',
          })))
        : balance.status === 'error'
          ? div('cm-bal-line err', t('balanceQueryFailedHint', { message: balance.message || t('unknownError') }))
          : el('div', { className: 'cm-bal-line' + (balance.message ? ' warn' : '') }, balance.message || t('balanceNotQueried'))
      return el('div', { tabIndex: -1, 'data-balance-panel': '', className: 'cm-budget' },
        div('cm-budget-head',
          div('cm-balance-heading', el('h3', { className: 'cm-h' }, t('accountBalance')),
            reconcile?.searchMessage ? el(SearchCoverageNote, { message: reconcile.searchMessage, t }) : null),
          el('button', { className: 'cm-btn small', onClick: doRefresh, disabled: busy }, busy ? t('refreshing') : t('refreshBalance'))),
        body,
        div('cm-field', el('label', null, t('balanceSourceChoice')),
          el('select', { className: 'cm-input', 'aria-label': t('balanceSourceChoice'), value: (draft?.balance ?? config.balance)?.source ?? 'auto', disabled: !draft,
            onChange: e => setDraft({ ...draft, balance: { ...draft.balance, source: e.target.value } }) },
          el('option', { value: 'auto' }, t('balanceSourceAuto')), el('option', { value: 'account' }, t('balanceSourceAccount')))),
        el('p', { className: 'cm-hint' }, t('balanceSourceHint')),
        el('label', null, t('balanceApiKey')),
        el(AccountCredentialLauncher, { state, draft, setDraft, target: 'balance', configured: balance.keyConfigured, source: balance.keySource, t, api, placeholder: 'sk-…' }),
        balanceWarning(reconcile) ? div('cm-bal-line warn', '⚠ ' + balanceWarning(reconcile)) : null,
        el('label', { className: 'cm-check' },
          el('input', { type: 'checkbox', checked: reconcileOn, onChange: toggleReconcile }),
          t('reconcileLabel')),
        cmMsg(msg))
    }

    // ── 额度区统一卡片(订阅 / OpenCode Go / 网关 / 自定义余额共用外壳)──────────
    // 只在用户切换查询时联动配置面板，自动保存和刷新不干预手动展开或收起。
    // 展开状态只存组件内存,不写配置、不写 localStorage。

    /** 统一卡片外壳。入参见下方各 XxxQuotaCard 的调用。 */
    function QuotaCard(props) {
      const card = useRef(null)
      useEffect(() => { if (props.targeted) { card.current?.scrollIntoView({ block: 'start' }); card.current?.focus({ preventScroll: true }) } }, [props.targeted])
      const { name, enabled, saved, busy, onCloseGuide, statusNode, configNode, errorMsg, onToggle, onRefresh, onLogin, loginRequired, onRemove, t } = props
      // A temporary selection must not change the card's own expansion state.
      const open = !!onCloseGuide || props.open
      const onToggleOpen = onCloseGuide ?? props.onToggleOpen
      // A temporary move must not discard an edited, unsaved form. Keep only
      // edited controls mounted and never copy their contents into grid state.
      const [keepDraft, setKeepDraft] = useState(false)
      const expandable = configNode != null
      // 启用和停用会重排列表。仅在用户切换后，让刚操作的卡头保持可见。
      const toggledHeader = useRef(null)
      useEffect(() => {
        toggledHeader.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        toggledHeader.current = null
      }, [enabled])
      const changeQuery = event => {
        const checked = event.target.checked
        toggledHeader.current = event.currentTarget?.closest('.cm-budget-head')
        if (!onCloseGuide && expandable && open !== checked) onToggleOpen()
        onToggle(checked)
      }
      const [confirmRemove, setConfirmRemove] = useState(false)
      const toggleLabel = props.toggleLabel ?? t('quotaQuery')
      const pending = saved?.enabled !== true || saved.display === 'off' && saved.showInComposer !== true
      const buttonAction = loginRequired ? onLogin : onRefresh
      const buttonText = busy === true ? t(loginRequired ? 'loggingIn' : 'refreshing') : loginRequired ? t('loginCodingPlan') : t('refresh')
      return el('div', { ref: card, ...props.searchProps, 'data-quota-plan': props.planId, tabIndex: props.targeted ? -1 : undefined, className: 'cm-budget cm-quota-card' },
        div('cm-budget-head',
          el('label', { className: 'cm-check cm-quota-toggle' },
            el('input', { type: 'checkbox', role: 'switch', 'aria-label': toggleLabel + ' · ' + name, checked: enabled === true, onChange: changeQuery }),
            toggleLabel),
          el('h3', { className: 'cm-quota-name cm-h' },
            expandable ? el('button', { type: 'button', className: 'cm-collapse-h', 'aria-expanded': open === true,
              title: t(open ? 'quotaCollapse' : 'quotaExpand'), onClick: onToggleOpen },
              el('span', { className: 'cm-quota-arrow', 'aria-hidden': true }),
              el('span', { className: 'cm-quota-label' }, props.heading ?? name)) : name),
          div('cm-quota-tools',
            enabled && props.onSidebar ? el('label', { className: 'cm-check cm-quota-sidebar' },
              el('input', { type: 'checkbox', checked: ['both', 'sidebar'].includes(props.display),
                'aria-label': name + ' · ' + t('quotaSidebar'), onChange: event => props.onSidebar(event.target.checked ? 'both' : 'settings') }), t('quotaSidebar')) : null,
            div('cm-quota-actions',
              props.modelSetup?.trigger,
              props.onHide && el('button', { type: 'button', className: 'cm-btn small', onClick: props.onHide,
                'aria-label': t('quotaHide') + ' · ' + name }, t('quotaHide')),
              onRemove ? confirmRemove ? el(Fragment, null,
                el('button', { type: 'button', className: 'cm-btn small', onClick: () => { setConfirmRemove(false); onRemove() } }, t('quotaRemoveConfirm')),
                el('button', { type: 'button', className: 'cm-btn small', onClick: () => setConfirmRemove(false) }, t('cancel')))
                : el('button', { type: 'button', className: 'cm-btn small', onClick: () => setConfirmRemove(true) }, t('quotaRemove')) : null,
              el('button', {
                className: 'cm-btn small', onClick: buttonAction,
                disabled: busy === true || enabled !== true || pending,
                title: t(enabled !== true ? 'quotaEnableFirst' : pending ? 'quotaRefreshReady' : loginRequired ? 'loginCodingPlan' : 'refresh'),
              }, buttonText)))),
        statusNode, props.priceAction, props.modelSetup?.panel,
        expandable && (open || keepDraft) ? el('div', {
          className: open ? 'cm-collapse-body' : undefined, hidden: !open,
          onInputCapture: onCloseGuide && !keepDraft ? () => setKeepDraft(true) : undefined,
        }, configNode) : null,
        errorMsg != null ? el('div', { className: 'cm-msg ' + errorMsg.kind }, errorMsg.text) : null)
    }

    /** 四类共用的刷新状态机(原四块各写一遍 try/catch,这里只留一份)。 */
    function useQuotaRefresh(t, run) {
      const [busy, setBusy] = useState(false)
      const [msg, setMsg] = useState(null)
      const pending = useRef(false)
      const trigger = async () => {
        if (pending.current) return
        pending.current = true
        setBusy(true)
        setMsg(null)
        try {
          const result = await run()
          setMsg({ kind: result.ok ? 'ok' : 'err', text: result.message })
        } catch (error) {
          setMsg({ kind: 'err', text: t('syncFailed', { message: error?.message ?? String(error) }) })
        } finally {
          pending.current = false
          setBusy(false)
        }
      }
      return [busy, msg, trigger]
    }

    /** 排序:已启用的排前面,两组内部各自保持默认顺序(纯由 enabled 派生,不落盘)。 */
    const sortQuotaCards = cards => {
      const on = cards.filter(card => card.enabled === true)
      const off = cards.filter(card => card.enabled !== true)
      return [...on, ...off]
    }

    /** 额度窗口行(Go 与 Coding Plan 共用):无百分比的文本窗口显示为纯文本行。 */
    const quotaWindowRow = (t, label, win, direction, main, key = label) => {
      if (win?.status === 'rate-limited') label += ' · ' + t('goLimited')
      const resets = win?.resetsAt && el('span', { className: 'cm-go-reset' },
        t('goResetAt', { time: new Date(win.resetsAt).toLocaleString() }))
      if (typeof win?.percent !== 'number') {
        return el('div', { key, className: 'cm-go-row' + (main ? ' main' : '') },
          el('span', { className: 'cm-go-label' }, label),
          el('span', { className: 'cm-go-num' }, typeof win?.text === 'string' ? win.text : '—'), resets)
      }
      const percent = Math.max(0, Math.min(100, Number(win.percent) || 0))
      const barView = simpleBarByDirection(percent, direction)
      return el('div', { key, className: 'cm-go-row' + (main ? ' main' : '') },
        el('span', { className: 'cm-go-label' }, label),
        div('cm-go-bar',
          el('div', { className: 'cm-go-fill', style: { width: barView.width + '%' } })),
        el('span', { className: 'cm-go-num' }, barView.label === null ? '—' : t('goQuotaPercent', { percent: barView.label.toFixed(2) })),
        resets)
    }
    function CustomBalanceEntryPanel(props) {
      return el(BillingStatistics, { ...props, mode: 'custom-balance', load: loadPlanSettings })
    }

    function GoQuotaSettings({ config, goQuota, draft, setDraft, t, api, connection }) {
      const cfg = draft?.goQuota ?? config.goQuota
      const set = (key, value) => { if (draft) setDraft({ ...draft, goQuota: { ...cfg, [key]: value } }) }
      return el(Fragment, null,
        connection,
        [['display', 'goQuotaDisplayLabel'], ['main', 'goMainLabel']].map(([key, label]) => el('div', { key, className: 'cm-field' }, el('label', null, t(label)),
          el('select', { className: 'cm-input', value: key === 'display' ? quotaPlacementValue(cfg, (draft ?? config).quotaStrip, 'go') : cfg[key], onChange: e => key === 'display' ? draft && setDraft({ ...draft, goQuota: { ...cfg, ...quotaPlacementPatch(e.target.value) } }) : set(key, e.target.value) }, key === 'display' ? quotaPlacementOptions(t) : ['rolling', 'weekly', 'monthly'].map((v, i) => el('option', { key: v, value: v }, t(['goWindowRolling', 'goWindowWeekly', 'goWindowMonthly'][i])))))),
        div('cm-field', el('label', null, t('goQuotaRefreshIntervalLabel')),
          numInput({ value: cfg.refreshMinutes }, v => set('refreshMinutes', Math.min(1440, Math.max(1, Math.floor(v)))))),
        el('label', null, t('goQuotaKeyLabel')),
        el(AccountCredentialLauncher, { state: { config }, draft, setDraft, target: 'goQuota', configured: goQuota?.keyConfigured, source: goQuota?.keySource, t, api, placeholder: 'sk-…' }))
    }

    function GoQuotaCard(props) {
      const { state, api, t, draft, setDraft } = props
      const [open, setOpen] = useState(false)
      const goQuota = state.goQuota ?? {}
      const config = state.config
      const enabled = draft?.goQuota?.enabled ?? config.goQuota?.enabled ?? false
      const setGoQuota = (field, value) => {
        if (draft === null) return
        setDraft({ ...draft, goQuota: { ...(draft.goQuota ?? config.goQuota), [field]: value } })
      }
      const [busy, msg, doRefresh] = useQuotaRefresh(t, () => api.refreshGoQuota())
      const mainKey = goMainWindow(config)
      const goOrder = [mainKey, ...['rolling', 'weekly', 'monthly'].filter(k => k !== mainKey)]
      const goLabelOf = k => k === 'rolling' ? 'goWindowRolling' : k === 'weekly' ? 'goWindowWeekly' : 'goWindowMonthly'
      const goWinOf = k => k === 'rolling' ? goQuota.rolling : k === 'weekly' ? goQuota.weekly : goQuota.monthly
      const body = enabled === false
        ? null
        : goQuota.status === 'ok'
          ? div('cm-go-list',
      goOrder.map(k => quotaWindowRow(t, t(goLabelOf(k)), goWinOf(k), barDirectionOf(config, 'go'), k === mainKey)),
            div('cm-go-time', t('goQuotaFetchedAt', {
              time: goQuota.fetchedAt > 0 ? new Date(goQuota.fetchedAt).toLocaleTimeString() : '—',
            })))
          : goQuota.status === 'error'
            ? div('cm-bal-line err', goQuota.message || t('unknownError'))
            : goQuota.status === 'off' && goQuota.message
              ? el('p', { className: 'cm-note' }, goQuota.message)
              : null
      return el(QuotaCard, {
        modelSetup: props.modelSetup, onCloseGuide: props.onCloseGuide, searchProps: props.searchProps,
        display: (draft ?? config).goQuota?.display, onSidebar: value => setGoQuota('display', value),
        onHide: props.onHide, name: t('goQuotaTitle'), enabled, saved: config.goQuota, busy, open, statusNode: el(Fragment, null, goQuota.accountLabel && el('strong', null, goQuota.accountLabel), body, props.accountRows), errorMsg: msg,
        configNode: el(GoQuotaSettings, { config, goQuota, draft, setDraft, t, api, connection: props.connection }), onToggleOpen: () => setOpen(v => !v),
        onToggle: value => setGoQuota('enabled', value),
        onRefresh: doRefresh,
        t,
      })
    }

    // ── Coding Plan 额度面板(Anthropic / Z.ai·GLM / MiniMax,各家独立开关与凭据) ───

    const CODING_PLAN_ROWS = [
      { id: 'opendesign', labelKey: 'codingPlanOpendesign' },
      { id: 'anthropic', labelKey: 'codingPlanAnthropic' },
      { id: 'zai', labelKey: 'codingPlanZai' },
      { id: 'minimax', labelKey: 'codingPlanMinimax' },
      { id: 'kimi', labelKey: 'codingPlanKimi' },
      { id: 'openrouter', labelKey: 'codingPlanOpenrouter' },
      { id: 'siliconflow', labelKey: 'codingPlanSiliconflow' },
      { id: 'commandcode', labelKey: 'codingPlanCommandcode' },
      { id: 'ollama-cloud', labelKey: 'Ollama Cloud' },
      { id: 'openkodo', labelKey: 'OpenKodo' },
      { id: 'modelgo', labelKey: 'ModelGo' },
      { id: 'clinepass', labelKey: 'codingPlanClinepass' },
      { id: 'scnet', labelKey: 'codingPlanScnet' },
      { id: 'volcengine', labelKey: 'codingPlanVolcengine' },
      // 火山 Agent Plan 与 Coding Plan 是同一账号下的两份订阅,额度接口不同,各占一张卡(issue #660)。
      { id: 'volcengine-agent', labelKey: 'codingPlanVolcengineAgent' },
      { id: 'qwen', labelKey: 'codingPlanQwen' },
      { id: 'tokenplus', labelKey: 'codingPlanTokenPlus' },
      { id: 'mimo', labelKey: 'codingPlanMimo' },
      { id: 'baidu-coding', labelKey: 'codingPlanBaidu' },
      { id: 'workbuddy', labelKey: 'wbT' },
      { id: 'trae', labelKey: 'traeT' },
      { id: 'factory', labelKey: 'codingPlanFactory' },
      { id: 'modelgo-cn', labelKey: 'ModelGo CN' },
    ]

    /** 单个 Coding Plan 订阅卡片(11 家共用:开关在标题行,展示/间隔/计划额度/凭据收在展开区)。 */
    function loadPlanSettings() {
      return loadWithDeadline(() => require.async('./client.plan-accounts.js'), 'pageLoadTimeout')
        .then(module => module.mount({ formatTokens, planProviderLabelOf, planProviderIdOfLocal, Tooltip, GoQuotaCard, sortQuotaCards, CODING_PLAN_ROWS, GATEWAY_PROVIDERS, miniMaxRow, miniMaxResetText, GATEWAY_PROVIDER_LABELS, useQuotaRefresh, miniMaxWindowsOf, MiniMaxPlanCard, barDirectionOf, quotaWindowRow, codingPlanWindowLabel, quotaLabel, codingPlanWindowEntries, numInput, CredentialField, QuotaCard, gatewayWindowReading, gatewayWindowLabel, gatewayCredits, resolveLocale, formatMoneyUsd, formatBalanceMoney, quotaPlacementValue, quotaPlacementPatch, quotaPlacementOptions, displayOptions, BalanceBar, segmentsForCustomBalance, customBalanceUnitOf, customBalanceDetailText, formatCustomBalanceMoney, resolveCustomBalanceLabel }))
    }
    function PlanQuotaCard(props) { return el(BillingStatistics, { ...props, load: loadPlanSettings }) }
    function AccountCredentialLauncher(props) {
      const [open, setOpen] = useState(false)
      return open || props.state.config.queryAccounts?.[props.target]?.accounts?.length
        ? el(PlanQuotaCard, { ...props, mode: 'credential' })
        : el(Fragment, null, el(CredentialField, props), el('button', { type: 'button', className: 'cm-btn small', onClick: () => setOpen(true) }, uiText(resolveLocale(props.state.config), '管理账号', 'Manage accounts')))
    }

    function QuotasSection(props) {
      return el(PlanQuotaCard, { ...props, mode: 'quotas' })
    }

    function UsagePanel(props) {
      const snapshot = props.useCost?.(s => s)
      const state = props.state ?? snapshot?.state
      return state ? sessionPanel({ ...props, state }, 'usage') : null
    }

    // ── Codex 订阅兼容(契约 E) ────────────────────────────────────────────────
    // 一次性提示与设置页 Codex 分区体积较大,整体搬到按需 chunk client.codex.js;
    // 主包只留懒加载骨架:宿主未检出 Codex(installed/promptDue 非 true)时不加载 chunk。
    function CodexLazy(props) {
      return props.ready ? el(BillingStatistics, { ...props, load: props.api.loadCodex, quiet: props.view === 'prompt' }) : null
    }

    // 常驻 sidebar.footer.action 的挂载点:仅 promptDue 为 true 时挂 CodexCompatPrompt。
    function CodexCompatPromptSlot(props) {
      const snapshot = props.useCost?.(s => s)
      const state = snapshot?.state
      return el(CodexLazy, { ...props, state, view: 'prompt', ready: state?.codexCompat?.enabled === true && state?.codexCompat?.promptDue, locale: resolveLocale(state?.config) })
    }

    // 迁移阶段两个入口均保留完整配置；DSH 切换设置页用途时再改为 true。
    const SETTINGS_DISPLAY_ONLY = false
    function CostOverview(props) {
      const snapshot = props.useCost?.(s => s)
      return el(BillingStatistics, { state: snapshot?.state, snapshot, api: props.api, load: props.api.loadSettingsOverview,
        helpers: { makeT, Card, TodayCard, ledgerMoney, attemptCosts, BillingAccuracyNote, displayCostOf, quotaWindowRow, codingPlanWindowLabel, quotaLabel, formatBalanceMoney,
          formatCustomBalanceMoney, balanceMessage, gatewayWindowReading, gatewayWindowLabel, gatewayCredits, CODING_PLAN_ROWS, Tooltip, TodaySessions, BudgetBoxContent, useCodexQuota, codingPlanWindowEntries } })
    }

    // getStateSince reuses the catalog while pricesRev matches. Price editors
    // replace it on edits. Keep the draft independent without walking every
    // model on each poll, display edit or dirty check.
    const priceTableTexts = new WeakMap()
    function priceTableText(prices) {
      if (!prices || typeof prices !== 'object') return JSON.stringify(prices)
      if (!priceTableTexts.has(prices)) priceTableTexts.set(prices, JSON.stringify(prices))
      return priceTableTexts.get(prices)
    }
    function settingsSnapshot(config) {
      if (!config) return null
      return { fields: JSON.stringify({ ...config, prices: null }), prices: priceTableText(config.prices) }
    }
    function sameSettings(a, b) {
      return a === b || (a != null && b != null && a.fields === b.fields && a.prices === b.prices)
    }
    function copySettings(snapshot) {
      const config = JSON.parse(snapshot.fields)
      if (snapshot.prices === undefined) delete config.prices
      else {
        config.prices = JSON.parse(snapshot.prices)
        if (config.prices && typeof config.prices === 'object') priceTableTexts.set(config.prices, snapshot.prices)
      }
      return config
    }

    function CostSection(props) {
      const costStore = props.useCost ? props.useCost(s => s) : undefined
      const api = props.api
      const state = costStore?.state ?? null
      // A ready snapshot can render its isolated, editable copy on the first pass.
      const [draft, setDraft] = useState(() => state && copySettings(settingsSnapshot(state.config)))
      const [message, setMessage] = useState(null)
      const [confirmFetch, setConfirmFetch] = useState(false)
      const [historyAction, setHistoryAction] = useState(null)
      const [historyRevision, setHistoryRevision] = useState(0)
      const [busy, setBusy] = useState(false)
      // 只渲染当前价格分区；模型定价为首屏，价格表和同步操作按需挂载。
      const [pricingView, setPricingView] = useState('models')
      const [priceTarget, setPriceTarget] = useState(null)
      // 设置页当前标签(issue #29):概览/额度/用量/价格/显示;仅切可见分区,不拆配置与保存逻辑。
      const [activeTab, setTab] = useState('overview')
      const [project, setProject] = useState(null)
      const commandPlan = state?.config?.codingPlans?.commandcode
      const showCommandCode = commandPlan?.enabled === true || (state?.commandCodeKeyConfigured ?? commandPlan?.keyConfigured) === true
      const codexInstalled = state?.codexCompat?.installed === true && state?.codexCompat?.enabled === true
      const hiddenTab = activeTab === 'codex' && !codexInstalled || activeTab === 'commandcode' && !showCommandCode
      const tab = hiddenTab ? 'overview' : activeTab === 'export' ? 'statistics' : activeTab
      useEffect(() => {
        if (tab !== 'usage') { setHistoryAction(null); return }
        // Usage always mounts these two panels. Load their chunks alongside
        // the parent, only after entering the tab. Each panel owns its errors.
        for (const load of [loadPlanSettings, api?.loadBillingStorage]) if (load) pageTask(load).catch(() => {})
      }, [tab, api])
      useEffect(() => { if (tab !== 'pricing' || pricingView !== 'models') setPriceTarget(null) }, [tab, pricingView])
      useEffect(() => { if (hiddenTab) setTab('overview') }, [hiddenTab])
      const [quotaTarget, setQuotaTarget] = useState(null)
      useEffect(() => {
        if (tab !== 'overview' && quotaTarget === 'balance') { setQuotaTarget(null); return }
        if (tab !== 'overview' || quotaTarget !== 'balance' || typeof document === 'undefined') return
        const node = document.querySelector('[data-balance-panel]')
        node?.scrollIntoView?.({ block: 'start' })
        node?.focus?.({ preventScroll: true })
      }, [tab, quotaTarget])
      // 自动保存状态:idle(无改动) | saving | saved | error。
      const [saveState, setSaveState] = useState({ status: 'idle', at: 0, error: null })
      const savedRef = React.useRef(null)
      const saving = React.useRef(false)
      // 本轮草稿的 diff 基点(冻结基线):草稿存在期间不随轮询推进,
      // 保证防抖 diff 始终对照「草稿创建那一刻」的基线,只提交真正改动的键。
      const draftBaseRef = React.useRef(null)
      const saveQueue = React.useRef(Promise.resolve()), saveGeneration = React.useRef(0), flushSave = React.useRef(null)
      useEffect(() => () => { flushSave.current?.() }, [])

      useEffect(() => {
        if (state !== null) {
          const incoming = settingsSnapshot(state.config)
          // Capture the previous snapshot before scheduling an update: React may
          // execute the updater after savedRef advances to the incoming config.
          // A quick undo can match the old snapshot while its replacement
          // is still on the wire. Keep the undo dirty until that write settles.
          const saved = savedRef.current, pending = saving.current
          if (saved === null && draft !== null) draftBaseRef.current = state.config
          else setDraft(prev => {
            const previous = settingsSnapshot(prev)
            const dirty = prev !== null && (pending || !sameSettings(previous, saved))
            // Keep a dirty draft's original diff base across polls (B-10).
            if (!dirty) draftBaseRef.current = state.config
            // A dictionary arriving during an acknowledged save only changes
            // presentation. Do not invalidate the save generation for an identical draft.
            if (sameSettings(previous, incoming) || (dirty && prev.activeLocale === state.config.activeLocale)) return prev
            return dirty ? { ...prev, activeLocale: state.config.activeLocale } : copySettings(incoming)
          })
          savedRef.current = incoming
        }
      }, [state])

      // Short debounce plus a single write queue; stale responses cannot mark a newer draft saved.
      useEffect(() => {
        const generation = ++saveGeneration.current
        if (draft === null || api === undefined) return
        const edited = settingsSnapshot(draft)
        if (!saving.current && sameSettings(edited, savedRef.current)) {
          flushSave.current = null
          setSaveState(prev => prev.status === 'saving' ? { status: 'idle', at: 0, error: null } : prev)
          return
        }
        setSaveState(prev => (prev.status === 'saving' ? prev : { ...prev, status: 'saving' }))
        const enqueue = () => { saveQueue.current = saveQueue.current.catch(() => {}).then(async () => {
          if (generation !== saveGeneration.current) return
          // 只提交发生变化的顶层键(diff 补丁):多窗口同开时,旧窗口的草稿
          // 不再整份覆盖其它窗口已保存的改动(否则会互相回弹)。
          // diff 基点取草稿创建时冻结的 draftBaseRef:期间到达的新 state 只推进
          // savedRef、不参与本次 diff,避免未编辑过的键以陈旧值被重复提交(B-10)。
          const patch = {}
          const base = draftBaseRef.current
          if (base !== null && typeof base === 'object') {
            for (const key of Object.keys(draft)) {
              if (key === 'activeLocale' || draft[key] === base[key]) continue
              const changed = key === 'prices' ? edited.prices !== priceTableText(base.prices)
                : JSON.stringify(draft[key]) !== JSON.stringify(base[key])
              if (changed) patch[key] = draft[key]
            }
          }
          if (Object.keys(patch).length === 0) {
            savedRef.current = edited
            setSaveState({ status: 'saved', at: Date.now(), error: null })
            return
          }
          try {
            // 只改排列时，不用旧草稿覆盖另一窗口的 Go 查询开关或显示位置。
            // 其他编辑保留完整配置，尤其不能拆开发送显示位置的 display 和 showInComposer。
            const go = patch.goQuota
            const layoutOnly = go && go.textLayout !== base.goQuota?.textLayout &&
              Object.keys(go).every(key => key === 'textLayout' || go[key] === base.goQuota?.[key])
            saving.current = true
            await api.updateConfig(layoutOnly ? { ...patch, goQuota: { textLayout: go.textLayout } } : patch)
            savedRef.current = edited
            // 保存成功后把 diff 基点推进到「基线 + 已提交补丁」的新配置,
            // 与服务端实际状态对齐,下一轮 diff 从这里算起。
            if (base !== null && typeof base === 'object') draftBaseRef.current = { ...base, ...patch }
            if (generation === saveGeneration.current) setSaveState({ status: 'saved', at: Date.now(), error: null })
          } catch (error) {
            if (generation === saveGeneration.current) setSaveState({ status: 'error', at: 0, error: error?.message ?? String(error) })
          } finally { saving.current = false }
        }) }
        flushSave.current = enqueue
        const timer = setTimeout(enqueue, 120)
        return () => { clearTimeout(timer) }
      }, [draft, api])

      // 语言跟随当前草稿(切换语言立即生效),草稿为空时用已保存配置。
      const locale = resolveLocale({ ...(draft ?? state?.config), activeLocale: costStore?.locale })
      const t = makeT(locale)

      // A language change can put the selected tab beyond either edge of
      // the mobile strip. Only scroll the strip, without moving focus.
      const tabs = useRef(null)
      useEffect(() => {
        const row = tabs.current
        if (!row) return
        const reveal = () => {
          const item = row.querySelector('[aria-selected=true]')
          if (!item || row.scrollWidth <= row.clientWidth) return
          const bounds = row.getBoundingClientRect(), box = item.getBoundingClientRect()
          row.scrollLeft += Math.min(0, box.left - bounds.left) || Math.max(0, box.right - bounds.right)
        }
        reveal()
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(reveal)
        observer.observe(row)
        return () => observer.disconnect()
      }, [tab, locale, !!state])

      if (costStore === undefined || state === null) {
        return el('div', { className: 'cm-section', lang: locale.id ?? locale, dir: locale.dir, ref: api?.observeSidebarDocument, 'data-cm-follow-skin': state?.config?.followSkinTransparency ? '' : undefined },
          el('p', { className: 'cm-empty' }, costStore?.status === 'loading' ? t('readingLedger') : t('ledgerUnavailable')),
          costStore?.error && el('p', { className: 'cm-err', role: 'alert' }, t('ledgerReadFailed', { message: costStore.error })),
          el('button', { className: 'cm-btn', disabled: costStore?.status === 'loading' || !api?.reload, onClick: api?.reload }, t('refresh')))
      }
      const config = state.config

      const doFetch = async () => {
        if (busy) return
        setBusy(true)
        setMessage(null)
        try {
          const result = await api.fetchPrices()
          setMessage({ kind: result.ok ? 'ok' : 'err', text: result.message })
          // 同步成功后,草稿整体对齐到返回的最新配置,价格表等显示立即刷新。
          if (result.ok && result.state && typeof result.state.config === 'object') {
            const incoming = settingsSnapshot(result.state.config)
            setDraft(copySettings(incoming))
            savedRef.current = incoming
          }
        } catch (error) {
          setMessage({ kind: 'err', text: t('syncFailed', { message: error?.message ?? String(error) }) })
        } finally {
          setBusy(false)
          setConfirmFetch(false)
        }
      }
      const doReset = async () => {
        if (busy) return
        setBusy(true)
        try {
          await api.resetHistory()
          setHistoryRevision(n => n + 1)
          setMessage({ kind: 'ok', text: t('historyCleared') })
        } catch (error) {
          setMessage({ kind: 'err', text: t('clearFailed', { message: error?.message ?? String(error) }) })
        } finally {
          setBusy(false)
          setHistoryAction(null)
        }
      }
      // 导入安装前历史(issue #27):回放宿主全部会话日志,补账本缺失的日期/会话。
      const doImportLegacy = async () => {
        if (busy) return
        setBusy(true)
        setMessage(null)
        try {
          const result = await api.importLegacyHistory()
          if (result.ok) setHistoryRevision(n => n + 1)
          setMessage({ kind: 'ok', text: result.message })
        } catch (error) {
          setMessage({ kind: 'err', text: t('legacyImportFailed', { message: error?.message ?? String(error) }) })
        } finally {
          setBusy(false)
          setHistoryAction(null)
        }
      }
      const setField = (field, value) => {
        if (draft === null) return
        setDraft({ ...draft, [field]: value })
      }
      // 设置页标签(issue #29):按用途分五组,切换只改可见分区,不拆配置模型与保存逻辑。
      const tabItems = [
        ['overview', t('tabOverview')],
        ['statistics', uiText(locale, '计费统计', 'Cost statistics')],
        ['quotas', t('tabQuotas')],
        ...(showCommandCode ? [['commandcode', 'CommandCode']] : []),
        ['usage', t('tabUsage')],
        ['pricing', t('tabPricing')],
        // Codex 订阅兼容只在宿主确认插件已安装且启用时显示。
        ...(codexInstalled ? [['codex', 'Codex']] : []),
        ['display', t('tabDisplay')],
      ]
      const warmTab = id => id !== tab && warmPage(({ statistics: api.loadStatistics, codex: api.loadCodex })[id], { state })
      // 自动保存状态常驻标签栏右侧:在任意标签页改动配置都能看到保存反馈。
      const platformView = project?.selected !== 'local' && project?.validUntil > Date.now()
      const saveBadge = saveState.status === 'saving'
        ? el('span', { className: 'cm-hint' }, t('saving'))
        : saveState.status === 'error'
          ? el('span', { className: 'cm-msg err' }, t('autoSaveFailed', { message: saveState.error ?? '' }))
          : el('span', { className: 'cm-hint' }, saveState.status === 'saved' ? t('autoSavedAt', { time: new Date(saveState.at).toLocaleTimeString() }) : t('autoSaveHint'))
      return el('div', { className: 'cm-section', lang: locale.id ?? locale, dir: locale.dir, ref: api?.observeSidebarDocument, 'data-cm-follow-skin': state?.config?.followSkinTransparency ? '' : undefined },
        // 标签栏:概览/额度/用量/价格/显示;右侧为全局自动保存状态。
        el('div', { className: 'cm-tabs-row' },
          el('div', { className: 'cm-tabs', role: 'tablist', ref: tabs },
            tabItems.map(([id, label]) => el('button', {
              key: id, type: 'button', role: 'tab', 'aria-selected': String(tab === id),
              className: 'cm-tab' + (tab === id ? ' active' : ''),
              onMouseEnter: () => warmTab(id),
              onFocus: () => warmTab(id),
              onClick: () => setTab(id),
            }, label))),
          saveBadge),
        el(BillingStatistics, { state, api, load: api.loadCommunity, locale, quiet: true }),
        // 操作结果提示(价格同步/历史导入/清除):全局展示,不随触发按钮所在标签页。
        costStore.status === 'error' && costStore.error && el('div', { className: 'cm-msg err', role: 'alert' },
          t('ledgerReadFailed', { message: costStore.error }), ' ',
          el('button', { type: 'button', className: 'cm-btn small', onClick: () => api?.reload?.() }, t('refresh'))),
        cmMsg(message),
        tab === 'commandcode' && el(BillingStatistics, { state, api, load: api.loadCommandCode, codingPlanWindowEntries }),
        tab === 'statistics' ? el(BillingStatistics, { state, api, autoExport: activeTab === 'export' }) : null,
        // ── 概览:汇总卡片、今日会话、预算、官方余额 ──
        tab === 'overview' ? el(Fragment, { key: 'overview' },
        // 汇总卡片(今日卡片受 hideTodayCost 门控,issue #46;金额为真金白银口径,issue #64)
        div('cm-overview-grid',
        api.deepseekProjects && el(BillingStatistics, {
          state, api, load: api.loadPricing, mode: 'project-scope', quiet: true, project, setProject,
        }),
        el('div', { className: 'cm-cards', style: { '--cm-overview-count': config.hideTodayCost === true ? 2 : 3 } },
          platformView
            ? el(BillingStatistics, { state, api, t, load: api.loadPricing, mode: 'project-cards', project, helpers: { Card, summaryAmount } })
            : [['today', 'cardToday'], ['month', 'cardMonth'], ['total', 'cardTotal']].map(([key, label]) => {
            if (key === 'today' && config.hideTodayCost === true) return null
            const day = state[key]
            return el(key === 'today' ? TodayCard : Card, { key, title: t(label), day, config, value: ledgerMoney(day, config),
              breakdown: key === 'total' ? attemptCosts(day, config) : null,
              sub: key === 'total' ? t('cardTotalSub', { calls: day.calls }) : t('callsTokens', {
                calls: day.calls, input: formatTokens(day.input), cache: formatTokens(day.cacheRead + day.cacheWrite), output: formatTokens(day.output),
              }) })
          }))),
        !platformView && el(BillingStatistics, { state, t, api, load: api.loadPricing, mode: 'external', quiet: true, helpers: { Card, displayCostOf } }),
        !platformView && el(BillingAccuracyNote, { state }),
        !platformView && el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'check', quiet: true, onPrices: () => { setTab('pricing'); setPricingView('tools') } }),
        // 宿主/浏览器时区错位提示(issue #74):宿主以非本地时区运行时,「今日」
        // 的日界与用户感知不同(本地午夜后的调用记前一日),避免误判为漏计。
        (() => {
          const tzMismatch = timezoneMismatchOf(state)
          return tzMismatch !== null
            ? el('p', { className: 'cm-note', key: 'tz-hint' }, t('timezoneHint', { host: tzMismatch.hostLabel, browser: tzMismatch.browserLabel }))
            : null
        })(),
        // 「含 Plan 总额」快捷开关:紧贴汇总卡片下方,切换全部金额展示口径
        // (关 = 真金白银 API 渠道;开 = 含 Plan 订阅等值),随自动保存即时生效。
        !platformView && el('label', { className: 'cm-cards-toggle', title: t('cardsTogglePlanTotalHint') },
          el('input', {
            type: 'checkbox',
            checked: (draft ?? config).showTotalWithPlan === true,
            onChange: event => {
              const base = draft ?? config
              if (base == null) return
              setDraft({ ...base, showTotalWithPlan: event.target.checked })
            },
          }),
          el('span', null, t('cardsTogglePlanTotal'))),
        // 今日会话
        div('cm-stack',
          div('cm-budget-head',
            el('h3', { className: 'cm-h' }, t('todaySessions')),
            el('button', { type: 'button', className: 'cm-btn small', onClick: () => setTab('export') }, uiText(locale, '导出费用记录', 'Export cost records'))),
          el(TodaySessions, { state, t })),
        // 预算
        el(BudgetPanel, { state, draft, setDraft, t }),
        // 官方余额(按显示配置;hideOfficialBalance 开启时整体不渲染,issue #45;从显示设置跳转时允许定位)
        (config.balance?.display === 'settings' || config.balance?.display === 'both' || quotaTarget === 'balance') && config.hideOfficialBalance !== true
          ? el(BalancePanel, { state, api, t, draft, setDraft })
          : null)
        : null,
        // ── 额度:订阅 / OpenCode Go / 网关 / 自定义余额统一成一串卡片 ──
        tab === 'quotas' ? el(QuotasSection, { key: 'quotas', state, api, t, draft, setDraft, openDisplay: () => setTab('display'), targetPlan: quotaTarget,
          openBalance: () => { setQuotaTarget('balance'); setTab('overview') },
          modelPage: BillingStatistics, saveError: saveState.status === 'error',
          useSessions: props.useSessions, visibleSessionId, billingClassOfLocal, sessionPlanIdOf,
          openPrice: key => { setPriceTarget(key); setPricingView('models'); setTab('pricing') } })
        : null,
        // ── 用量:热图、按模型统计、历史、按会话统计、历史数据操作 ──
        tab === 'usage' ? el(Fragment, { key: 'usage' },
        // Token 用量统计(position=cost 时留在费用分节;移至通用/独立分节后不在此渲染)
        (!USAGE_POSITION_SWITCHABLE || (config.usage?.position ?? 'cost') === 'cost')
          ? el(UsagePanel, { state, api })
          : null,
        el(BillingStatistics, { state, api, view: 'panels', load: api.loadSettingsOverview },
          (UsageHeader, ModelSummary) => el(Fragment, null,
            el(ModelStatsPanel, { state, config: draft ?? config, t, draft, setDraft, UsageHeader, ModelSummary }),
            // 导入或清除成功后丢弃旧的日期缓存与排行请求，普通快照刷新不重复拉取。
            el('div', { className: 'cm-use-pair', key: historyRevision },
              el(HistoryPanel, { state, api }),
              el(SessionRankPanel, { state, api })),
            el(PlanStatsPanel, { state, config: draft ?? config, t, UsageHeader }),
            div('cm-use-pair',
              el(BillingStatistics, { state, api, load: api.loadBillingStorage, draft, setDraft, locale, t, UsageHeader,
                disabled: saveState.status === 'saving' || (draft ?? config).billingStorageRetentionDays !== config.billingStorageRetentionDays }),
              el('details', { className: 'cm-use-data', onToggle: event => {
                if (!event.currentTarget.open) setHistoryAction(null)
              } },
                el(UsageHeader, { kind: 'data', title: t('historyDataTitle') }),
                div('cm-buttons',
                  // 切换确认时不要复用已聚焦的按钮，避免长按 Enter 连续触发。
                  historyAction ? el(Fragment, { key: historyAction },
                    el('span', { className: 'cm-hint' }, t(historyAction === 'reset' ? 'confirmReset' : 'confirmImportLegacy')),
                    historyAction === 'reset'
                      ? el('button', { type: 'button', className: 'cm-btn danger', onClick: doReset, disabled: busy }, t('confirmClear'))
                      : el('button', { type: 'button', className: 'cm-btn', onClick: doImportLegacy, disabled: busy }, t('apply')),
                    el('button', { type: 'button', autoFocus: true, className: 'cm-btn', onClick: () => setHistoryAction(null) }, t('cancel')))
                  : el(Fragment, null,
                    el('button', { type: 'button', className: 'cm-btn', onClick: () => setHistoryAction('import'), disabled: busy }, t('importLegacy')),
                    el('button', { type: 'button', className: 'cm-btn danger', onClick: () => setHistoryAction('reset'), disabled: busy }, t('clearAllHistory')))),
                el('p', { className: 'cm-note' }, t('legacyImportNote')))))))
        : null,
        // ── Codex:订阅兼容检出与历史用量并入(契约 E,组件在按需 chunk client.codex.js) ──
        tab === 'codex' ? el(CodexLazy, { key: 'codex', state, api, t, locale, view: 'panel', ready: codexInstalled })
        : null,
        // ── 显示:界面语言、徽章/侧边栏位置、图框开关等 ──
        tab === 'display' ? el(Fragment, { key: 'display' },
        // 存量明文密钥未迁出提示(v1.6.8):仅在确有密钥无法自动导入凭据库时出现。
        state?.secretMigration?.pending?.length > 0
          ? el(SecretMigrationNotice, { pending: state.secretMigration.pending, t })
          : null,
        // 显示设置：独立加载的交互预览，共用草稿与自动保存。
        el(BillingStatistics, { state: { ...state, displayPreviewCodex: codexQuotaCache.source === (state.config.codexQuotaSource ?? 'auto') ? codexQuotaSnapshot() : { status: 'idle', windows: {} } }, api, load: api.loadDisplay, draft, setDraft, t, locale,
          numInput, displayOptions, quotaPlacementValue, quotaPlacementPatch, quotaPlacementOptions, USAGE_POSITION_SWITCHABLE, formatMoneyUsd,
          planOptions: CODING_PLAN_ROWS.map(row => [row.id, t(row.labelKey)]), codingPlanWindowEntries,
          onNavigate: (page, plan) => { setQuotaTarget(plan); setTab(page) },
          renderSidebar: (preview, data = state, examples = true) => renderSidebarFooter({ ...data, config: preview }, true, undefined, true, undefined, examples),
          renderCorner: data => el(CornerChips, { useCost: () => ({ state: data }) }),
          renderStyleSample: (preview, data = state, examples = true) => {
            if (preview.sidebarStyle === 'entry' && !preview.sidebarSimple) {
              return el('div', { className: 'cm-footer-stack', style: { alignItems: 'flex-start' } },
                el('span', { className: 'cm-btn small', style: { display: 'inline-grid', placeItems: 'center', width: '36px', height: '36px', padding: 0, borderRadius: '12px' } }, el(WalletIcon, { size: 18 })))
            }
            if (!examples || preview.sidebarStyle === 'icons') return renderSidebarFooter({ ...data, config: preview }, true, undefined, true)
            const simple = preview.sidebarSimple === true
            const sampleConfig = { ...preview, peakNotice: false, hideBudget: false, hideTodayCost: false,
              budget: { ...preview.budget, enabled: true, amount: Number(preview.budget?.amount) > 0 ? preview.budget.amount : 100 } }
            const sampleState = { ...data, config: sampleConfig }
            const windows = miniMaxWindowsOf(data.codingPlans?.minimax?.windows ?? {})
            return el('div', { className: 'cm-footer-stack' + (simple ? ' simple' : preview.sidebarStyle === 'compact' ? ' compact' : '') },
              el(BudgetBoxContent, { state: sampleState, wide: true, summary: simple }),
              el(MiniMaxPlanCard, { five: windows.five ?? { percent: 24 }, seven: windows.seven ?? { percent: 18 }, fetchedAt: 0, t, wide: true, direction: barDirectionOf(preview, 'plan') }))
          } }))
        : null,
        // ── 价格:峰谷计价、价格表、模型名匹配、官方价格同步、OpenRouter 公开报价 ──
        tab === 'pricing' ? el('div', { key: 'pricing', className: 'cm-pricing-page' },
        div('cm-pricing-heading',
          el('div', null, el('h3', { className: 'cm-h' }, uiText(locale, '价格设置', 'Pricing')), el('p', { className: 'cm-note' }, uiText(locale, '价格修改用于后续调用，历史费用沿用原价格。', 'New prices apply to future calls. Historical costs keep their original rates.'))),
          el('span', { className: 'cm-pricing-unit' }, uiText(locale, '每百万 Token', 'Per 1M tokens'))),
        el('div', { className: 'cm-pricing-nav', role: 'tablist', 'aria-label': uiText(locale, '价格分区', 'Pricing sections') },
          [['models', '模型定价', 'Model pricing'], ['catalog', '参考价格表', 'Price tables'], ['tools', '同步与规则', 'Sync & rules']].map(([key, zh, en]) => el('button', { key, id: 'cm-pricing-' + key, type: 'button', role: 'tab', 'aria-selected': pricingView === key, 'aria-controls': 'cm-pricing-panel', tabIndex: pricingView === key ? 0 : -1, className: 'cm-pricing-nav-item' + (pricingView === key ? ' active' : ''), onClick: () => setPricingView(key), onKeyDown: event => { const keys = ['models', 'catalog', 'tools']; const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (step) { event.preventDefault(); const next = keys[(keys.indexOf(key) + step + 3) % 3]; setPricingView(next); event.currentTarget.parentElement.querySelector('#cm-pricing-' + next)?.focus() } } }, uiText(locale, zh, en)))),
        el('div', { id: 'cm-pricing-panel', className: 'cm-pricing-content', role: 'tabpanel', 'aria-labelledby': 'cm-pricing-' + pricingView },
        pricingView === 'models' ?
        el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'matching', draft, setDraft, t, locale, resolveClientPrice, prettyProviderKey, setField, priceTarget, setPriceTarget, priceEditor: { priceFactor, priceMultiplierSettings, priceAt } }) : null,
        // 参考价格表：只在此分区挂载；未直接显示的模型保留在厂商分组。
        pricingView === 'catalog' ? div('cm-pricing-catalog',
          el('h3', { className: 'cm-h' }, t('priceTableTitle')),
          el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'catalog', draft, setDraft, t, locale, priceEditor: { priceAt, priceFactor, normalizeClientTier },
            hasUnsavedChanges: () => !sameSettings(settingsSnapshot(draft), savedRef.current) })) : null,
        pricingView === 'tools' ? div('cm-pricing-tools',
        el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'billing', draft, setDraft, locale }),
        el('section', { className: 'cm-pricing-tool' }, el(PeakPanel, { state, draft, setDraft, t, api }), el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'schedule', draft, setDraft, locale })),
        el('section', { className: 'cm-pricing-tool' }, el(BillingStatistics, { state, api, load: api.loadPricing, mode: 'history', locale, disabled: busy || !sameSettings(settingsSnapshot(draft), savedRef.current) })),
        // 官方价格同步(与价格表同组;自动保存状态已移至标签栏常驻)
        el('section', { className: 'cm-pricing-tool' },
          el('h3', { className: 'cm-h' }, t('dataSync')),
          (draft ?? config).currency === 'CNY' && (draft ?? config).prices?.currency !== 'CNY'
            ? el('div', { className: 'cm-note', role: 'status' },
              t('pricingCnyHint', { rate: (draft ?? config).exchangeRate }),
              (draft ?? config).pricingCurrency !== 'CNY' ? el('button', { className: 'cm-btn small', disabled: busy, onClick: () => setField('pricingCurrency', 'CNY') }, t('pricingCurrencyCny')) : null)
            : null,
          // 官方价格币种(issue #47):决定同步抓取英文(美元)还是中文(人民币)官方页。
          div('cm-field',
            el('label', null, t('pricingCurrencyLabel')),
            el('select', {
              className: 'cm-input',
              value: draft?.pricingCurrency === 'CNY' ? 'CNY' : 'USD',
              onChange: event => setField('pricingCurrency', event.target.value),
            },
              el('option', { value: 'USD' }, t('pricingCurrencyUsd')),
              el('option', { value: 'CNY' }, t('pricingCurrencyCny'))),
            el('p', { className: 'cm-note' }, t('pricingCurrencyNote'))),
          div('cm-buttons',
            confirmFetch
              ? el(Fragment, null,
                el('span', { className: 'cm-hint' }, t('confirmFetch')),
                el('button', { className: 'cm-btn', onClick: doFetch, disabled: busy }, t('apply')),
                el('button', { className: 'cm-btn', onClick: () => setConfirmFetch(false) }, t('cancel')))
              : el('button', { className: 'cm-btn', onClick: () => setConfirmFetch(true), disabled: busy }, t('syncFromDocs'))),
          el('p', { className: 'cm-note' },
            t('lastSync', { time: config.fetchedAt !== null ? new Date(config.fetchedAt).toLocaleString() : t('neverSynced') })
            + t('source', { source: config.priceSource === 'official' ? t('sourceOfficial') : t('sourceBundled') })),
          // 同步范围消歧(issue #85):同步按钮只抓 DeepSeek 官方定价页,第三方目录价
          // (z-ai / Kimi / Qwen 等)不随该按钮更新——随插件版本发布维护,可在价格表
          // 展开对应厂商编辑,或用「模型名匹配」为任意模型指定价格条目。
          el('p', { className: 'cm-note' }, t('syncScopeNote'))),
        // OpenRouter 公开报价(只读查阅,非必做设置):放在价格标签末尾,先呈现要操作的
        // 设置项;它本身是按需加载块,靠后渲染等于延后加载,不增加首屏开销。
        el('section', { className: 'cm-pricing-tool' }, el(BillingStatistics, { state, api, load: api.loadOpenRouter }))) : null))
        : null,
        el(BillingStatistics, { state, api, load: api.loadCommunity, locale, quiet: true, footer: true }))
    }

    // ── 插件主体 ────────────────────────────────────────────────────────────

    const inject = ['remote']

    async function apply(ctx, registerBillingView) {
      const remote = ctx.remote
      if (remote === undefined || typeof remote.$mount !== 'function') return
      const inactive = () => ctx.fiber?.isLive === false || (ctx.fiber?.isDisposed ?? (ctx.fiber?.uid === null))
      const unmount = await remote.$mount(CONTRIBUTION)
      if (inactive()) { await unmount(); return }
      ctx.effect(() => () => { unmount() }, 'cost-meter: remote contribution')
      const costMeter = ctx.get('remote:costMeter') ?? ctx.get('remote.costMeter')
      if (costMeter === undefined) return
      let subsRpc = null, desktopSubs, loadingSubs
      ctx.inject(['connection'], connectionCtx => connectionCtx.effect(() => {
        const rpc = connectionCtx.get('connection')?.rpc
        subsRpc = rpc ?? null
        desktopSubs?.setRpc(subsRpc)
        resetCodexQuota(rpc, () => costMeter.getPiAiCodexQuota(), () => costMeter.getChatgptSubQuota())
        notifyCodexQuota()
        return () => {
          if (subsRpc === rpc) { subsRpc = null; desktopSubs?.setRpc(null) }
          if (codexQuotaCache.rpc === rpc) { resetCodexQuota(null); notifyCodexQuota() }
        }
      }, 'cost-meter: Codex quota transport'))
      const readLocale = () => {
        try { return supportedLocale(ctx.get('locale')?.getSnapshot?.().active) }
        catch { return null }
      }
      let desktopTrae, loadingTrae, desktopAgy, loadingAgy, agyDisposed = false
      ctx.effect(() => () => { agyDisposed = true; desktopAgy?.dispose(); desktopSubs?.dispose(); desktopTrae?.dispose() }, 'cost-meter: Desktop quota transport')
      const store = makeStore({ status: 'loading', error: null, state: null }, snapshot => {
        const locale = readLocale() || supportedLocale(snapshot.state?.meta?.locale) || detectBrowserLocale()
        const serviceLanguage = (supportedLocale(snapshot.state?.config?.locale) ?? locale) === 'zh' ? 'zh' : 'en'
        if (!desktopTrae && !loadingTrae && snapshot.state?.codingPlans?.trae?.browserFallback && require.async) {
          loadingTrae = require.async('./client.trae-quota.js').then(module => {
            if (agyDisposed) return
            const update = () => store.set(store.getSnapshot())
            desktopTrae = module.mount(update)
            update()
          }).catch(() => {}).finally(() => { loadingTrae = null })
        }
        if (desktopTrae && snapshot.state) snapshot = { ...snapshot, state: desktopTrae.decorate(snapshot.state, serviceLanguage) }
        if (!desktopAgy && !loadingAgy && snapshot.state?.gatewayQuotas?.some(row => row.browserAccessDenied) && require.async) {
          loadingAgy = require.async('./client.agy-quota.js').then(module => {
            if (agyDisposed) return
            const update = () => store.set(store.getSnapshot())
            desktopAgy = module.mount(update)
            update()
          }).catch(() => {}).finally(() => { loadingAgy = null })
        }
        if (!desktopSubs && !loadingSubs && snapshot.state?.config?.gatewayQuotas?.sources?.some(row => row.type === 'subscriptions' && row.enabled && row.display !== 'off') && require.async) {
          loadingSubs = require.async('./client.subscriptions-quota.js').then(module => {
            if (agyDisposed) return
            const update = () => store.set(store.getSnapshot())
            desktopSubs = module.mount(update, subsRpc)
            update()
          }).catch(() => {}).finally(() => { loadingSubs = null })
        }
        if (desktopAgy && snapshot.state) snapshot = { ...snapshot, state: desktopAgy.decorate(snapshot.state, serviceLanguage) }
        if (desktopSubs && snapshot.state) snapshot = { ...snapshot, state: desktopSubs.decorate(snapshot.state, serviceLanguage) }
        return { ...snapshot, locale, ...(snapshot.state ? { state: { ...snapshot.state, config: { ...snapshot.state.config, activeLocale: locale } } } : {}) }
      })

      // RPC 层错误兜底文案(按当前配置语言)。
      const rpcT = () => makeT(resolveLocale(store.getSnapshot().state?.config || { activeLocale: store.getSnapshot().locale }))

      const call = async (method, args) => {
        const result = await costMeter[method](...(args ?? []))
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          throw new Error(result?.error?.message ?? rpcT()('rpcFailed', { method }))
        }
        return result.value
      }
      // 宿主 RPC 返回完整 state 的统一落点(ready + 清错误)。
      const refreshState = state => {
        retrySeconds = 1
        store.set({ status: 'ready', error: null, state })
        return state
      }
      let lastPoll = Date.now()
      let reloading = false
      let active = true, retrySeconds = 1
      let retriedOpenDesignAt
      let configRevision = 0, savingConfig = 0, configWrites = Promise.resolve()
      // 宿主在价格表版本未变时省略 config.prices(占轮询载荷 56%):此时沿用上一份,
      // 保证 config.prices 在客户端始终存在(渲染与改价逻辑都按它非空处理)。
      // 版本号相同即价格表逐字节相同,因此沿用上一份与用新下发的那份等价;
      // 版本号缺失(旧宿主)或不相同时一律用新下发的那份(其中必含完整价格表)。
      const withCarriedPrices = (next, previous) => {
        if (typeof next?.pricesRev !== 'string' || next.pricesRev !== previous?.pricesRev) return next
        const carried = previous?.config?.prices
        if (carried === undefined) return next
        return { ...next, config: { ...next.config, prices: carried } }
      }
      // The local snapshot already has the whole catalog. Reuse its revision
      // for the first quota refresh as well as later polls.
      const readState = previous => typeof previous?.pricesRev === 'string' && previous.config?.prices && typeof costMeter.getStateSince === 'function'
        ? call('getStateSince', [previous.pricesRev]) : call('getState')
      const reload = async ({ background = false } = {}) => {
        if (!active || reloading || savingConfig) return
        if (background && retrySeconds > 1 && Date.now() - lastPoll < retrySeconds * 1000) return
        const revision = configRevision
        const current = () => active && revision === configRevision && savingConfig === 0
        reloading = true
        lastPoll = Date.now()
        const prev = store.getSnapshot()
        if (prev.state === null) store.set({ ...prev, status: 'loading' })
        try {
          const state = await (prev.state === null ? call('getLocalState') : readState(prev.state))
          if (!current()) return
          refreshState(withCarriedPrices(state, prev.state))
          if (prev.state === null) {
            if (state.codingPlans?.opendesign?.status === 'loading') {
              // Publish the workspace quota as soon as it finishes, even if
              // another provider is still busy. A completed request stays cached.
              const plan = await call('getOpenDesignState').catch(() => null)
              if (!current()) return
              if (plan) refreshState(plan)
            }
            const local = store.getSnapshot().state
            const fresh = await readState(local)
            if (current()) refreshState(withCarriedPrices(fresh, local))
          }
          // activeLocale 只属于本客户端快照,持久化配置始终保留 auto。
        } catch (error) {
          if (!current()) return
          const message = error?.message ?? String(error)
          const unavailable = /\bHTTP\s+503\b/i.test(message)
          const latest = store.getSnapshot()
          // The host can be briefly unavailable even after getLocalState succeeded.
          // Back off from completion. Never retry writes or discard a usable snapshot.
          lastPoll = Date.now()
          retrySeconds = !latest.state || unavailable ? Math.min(retrySeconds * 2, 60) : 1
          if (unavailable && latest.status === 'ready' && retrySeconds === 2) return
          store.set({ status: 'error', error: unavailable ? 'HTTP 503' : message, state: latest.state ?? prev.state })
        } finally {
          reloading = false
        }
      }
      ctx.effect(() => ctx.on('connection/reset', () => { void reload() }), 'cost-meter: reconnect reload')
      // 侧边栏「今日费用/余额」与设置页看板依赖 getState 快照渲染,没有推送通道:
      // 默认 60s 轮询,启用模型卡片时按其 10–60s 设置(页面隐藏时跳过) + visibilitychange 重新可见时立即刷新,避免冻结在加载时刻(#3)。
      const pollTimer = setInterval(() => {
        const { state, status } = store.getSnapshot(), cfg = state?.config.sidebarModels
        const retryAt = state?.codingPlans?.opendesign?.retryAt
        if (!document.hidden && !savingConfig && retryAt > 0 && Date.now() >= retryAt && retriedOpenDesignAt !== retryAt) {
          retriedOpenDesignAt = retryAt
          const revision = configRevision
          void call('getOpenDesignState').then(fresh => {
            const latest = store.getSnapshot()
            const plans = latest.state?.codingPlans
            if (active && configRevision === revision && plans?.opendesign?.retryAt === retryAt && fresh.codingPlans?.opendesign) {
              store.set({ ...latest, state: { ...latest.state, codingPlans: { ...plans, opendesign: fresh.codingPlans.opendesign } } })
            }
          }).catch(() => {})
        }
        // 热安装首屏可早于 Host RPC 注册；失败后按 2/4/8/.../60 秒恢复，只重试读取。
        // ModelGo 首次读取在后台完成，短暂轮询快照，复用宿主在途请求。
        const seconds = !state || retrySeconds > 1 ? retrySeconds
          : status === 'ready' && modelGoIds.some(id => state.codingPlans?.[id]?.status === 'loading') ? 2
          : cfg?.enabled || cfg?.dock ? cfg.refreshSeconds : 60
        if (!document.hidden && Date.now() - lastPoll >= (seconds || 60) * 1000) void reload()
      }, 1000)
      ctx.effect(() => () => { active = false; clearInterval(pollTimer) }, 'cost-meter: poll timer')
      const refreshLocale = () => {
        if (!active || inactive()) return
        const snapshot = store.getSnapshot()
        const locale = readLocale() || supportedLocale(snapshot.state?.meta?.locale) || detectBrowserLocale()
        if (locale !== snapshot.locale) store.set(snapshot)
      }
      const bindLocale = child => child.effect(() => {
        refreshLocale()
        const stop = child.get('locale')?.subscribe?.(refreshLocale)
        return () => { stop?.(); refreshLocale() }
      }, 'cost-meter: DSH locale')
      // Native bootstrap may provide locale after this plugin; inject observes arrival/removal.
      if (typeof ctx.inject === 'function') ctx.inject(['locale'], bindLocale)
      else if (readLocale()) bindLocale(ctx)
      ctx.effect(() => ctx.on('locale/change', refreshLocale), 'cost-meter: locale change')
      window.addEventListener?.('languagechange', refreshLocale)
      ctx.effect(() => () => window.removeEventListener?.('languagechange', refreshLocale), 'cost-meter: browser locale')
      const onVisible = () => { if (document.visibilityState === 'visible') void reload({ background: true }) }
      document.addEventListener('visibilitychange', onVisible)
      ctx.effect(() => () => { document.removeEventListener('visibilitychange', onVisible) }, 'cost-meter: visibility reload')

      const receive = async (promise, errorKey = 'rpcSyncFailed', valueMessage = false) => {
        const result = await promise
        if (result?.ok !== true) throw new Error(result?.error?.message ?? (valueMessage ? result?.value?.message : undefined) ?? rpcT()(errorKey))
        if (result.value.state !== undefined) refreshState(result.value.state)
        return result.value
      }
      const pages = {}
      const loadPage = name => {
        if (!pages[name]) {
          const chunk = loadWithDeadline(() => require.async('./client.' + name + '.js'), rpcT()('pageLoadTimeout'))
          // The conversation billing page always mounts the statistics API.
          const ready = name === 'billing-page' ? Promise.all([chunk, pageTask(api.loadStatistics)]).then(([module]) => module) : chunk
          const task = ready
            .then(module => module.mount(ctx, store, resolveLocale, { formatMoneyUsd, displayCostOf, todayRate, rateTokens, formatRateTokens, planProviderIdOfLocal,
              mountRemote: contribution => mountWithDeadline(ctx, contribution, rpcT()('pageLoadTimeout')),
              creditMath: () => ({ scnetModelCredits, scnetCanonModelId, qwenCreditRateLookup }), codingPlanWindowLabel, planProviderLabelOf, sessionPlanIdOf, modelRouteBase, explicitBillingClassLocal,
              makeT, formatTokens, useRenderedDocuments: true, loadStatistics: api.loadStatistics, updateConfig: patch => api.updateConfig(patch) }))
            .catch(error => { if (pages[name] === task) delete pages[name]; throw error })
          pages[name] = task
        }
        return pages[name]
      }
      const api = {
        loadBillingStorage: () => loadPage('billing-storage'),
        getQuotaSourceRecovery: () => call('getQuotaSourceRecovery', []),
        billingStorage: async options => call('billingStorage', [billingStorageOptionsCodec.parse(options)]),
        loadSettingsOverview: () => loadPage('settings-overview'),
        loadStatistics: () => loadPage('statistics'),
        loadOpenRouter: () => loadPage('openrouter'),
        loadCommandCode: () => loadPage('commandcode'),
        loadQuotaModels: () => loadPage('quota-models'),
        // The lazy chunk mounts its own auth descriptor; call only after that page is loaded.
        superGrokAuth: request => loadPage('supergrok-auth').then(() => call('superGrokAuth', [request])),
        loadCommunity: () => loadPage('community'),
        loadPricing: () => loadPage('pricing'),
        observeSidebarDocument(node) {
          if (node?.ownerDocument && require.async) {
            const doc = node.ownerDocument
            void loadPage('sidebar-order').then(page => page.observeDocument?.(doc)).catch(() => {})
          }
        },
        loadDisplay: () => Promise.all([loadPage('display'), loadPage('sidebar-order')]).then(([view]) => view),
        loadCodex: () => loadPage('codex'),
        readForecast: () => call('getCodexResetForecast'),
        reload,
        updateConfig: async patch => {
          const { activeLocale: _local, ...savedPatch } = patch
          // 使保存前发出的旧查询失效，避免套餐开关或工作区回退。
          configRevision++; savingConfig++
          // All mounted entries share this queue; a slow earlier save cannot undo a later one.
          const write = configWrites.catch(() => {}).then(async () => {
            const state = await call('updateConfig', [savedPatch])
            refreshState(state)
            if (patch.planBilling) setTimeout(() => { void reload() }, 1500)
            return state
          })
          configWrites = write
          try { return await write } finally { savingConfig--; configRevision++ }
        },
        fetchPrices: async () => receive(costMeter.fetchPrices()),
        // 交回自动同步(OpenRouter 手改价):成功即刷新本地快照,失败抛出带原因的错误。
        releasePriceLock: async id => {
          const result = await receive(costMeter.releasePriceLock(id), 'rpcSyncFailed', true)
          if (!result.ok) throw new Error(result.message)
          return result
        },
        resetHistory: async () => {
          const state = await call('resetHistory')
          return refreshState(state)
        },
        // Codex 订阅兼容(契约 D/E):并入/忽略 Codex 历史用量,宿主返回完整 state。
        applyCodexCompatHistory: async () => refreshState(await call('applyCodexCompatHistory')),
        dismissCodexCompat: async () => refreshState(await call('dismissCodexCompat')),
        // 导入安装前历史(issue #27):返回 { ok, message, state? },成功时刷新本地快照。
        importLegacyHistory: async () => {
          const result = await costMeter.importLegacyHistory()
          if (result === null || typeof result !== 'object' || result.ok !== true) {
            throw new Error(result?.error?.message ?? result?.value?.message ?? rpcT()('legacyImportFailed', { message: 'RPC failed' }))
          }
          if (result.value.state !== undefined) refreshState(result.value.state)
          return result.value
        },
        // 按需拉取某天会话明细(issue #22),返回当日完整记录。
        getDaySessions: async date => call('getDaySessions', [date]),
        // 跨全部日期的会话排行(issue #22 不分日期视角):支持费用/时间升降序与实时顺序。
        getSessionCost: async id => call('getSessionCost', [id]),
        getTurnCost: async (id, start, end, extras = false) => call(extras ? 'getTurnCostDetails' : 'getTurnCost', [id, start, end, store.getSnapshot().state?.config?.currency]),
        getTopSessions: async (limit, sort, dir) => call('getTopSessions', [limit, sort, dir]),
        refreshBalance: async () => receive(costMeter.refreshBalance(), 'rpcBalanceFailed'),
        refreshGoQuota: async () => receive(costMeter.refreshGoQuota()),
        refreshGatewayQuota: async (sourceId = null) => {
          if (loadingAgy) await loadingAgy
          if (loadingSubs) await loadingSubs
          if (sourceId != null) {
            const local = desktopSubs?.refresh(sourceId) ?? desktopAgy?.refresh(sourceId)
            if (local) return local
            const result = await receive(costMeter.refreshGatewayQuota(sourceId))
            if (!result.ok) {
              if (loadingAgy) await loadingAgy
              if (loadingSubs) await loadingSubs
              return desktopSubs?.refresh(sourceId) ?? desktopAgy?.refresh(sourceId) ?? result
            }
            return result
          }
          const tasks = []
          const subsTask = desktopSubs?.refresh(null)
          if (subsTask) tasks.push(subsTask)
          const agyTask = desktopAgy?.refresh(null)
          if (agyTask) tasks.push(agyTask)
          const sources = store.getSnapshot().state?.config?.gatewayQuotas?.sources ?? []
          if (sources.some(row => row.type !== 'subscriptions')) {
            tasks.push(receive(costMeter.refreshGatewayQuota()))
          }
          if (tasks.length === 0) return receive(costMeter.refreshGatewayQuota())
          const results = await Promise.all(tasks)
          return results.find(r => r && !r.ok) ?? results[0]
        },
        refreshCustomBalance: async (index = null) => receive(index == null ? costMeter.refreshCustomBalance() : costMeter.refreshCustomBalance(index)),
        // 「立即登录」:用已保存的账号密码登录一次内置站点,写回会话后强刷该条目。
        loginCustomBalance: async (index = null) => receive(index == null ? costMeter.loginCustomBalance() : costMeter.loginCustomBalance(index)),
        refreshCodingPlan: async provider => {
          const trae = provider.split('@')[0] === 'trae'
          if (trae) {
            const local = desktopTrae?.refresh()
            if (local) return local
          }
          const result = await receive(costMeter.refreshCodingPlan(provider))
          if (!trae || !result.state?.codingPlans?.trae?.browserFallback) return result
          await loadingTrae
          return desktopTrae?.refresh() ?? result
        },
        loginCodingPlan: async provider => receive(costMeter.loginCodingPlan(provider)),
        scnetConsole: action => receive(costMeter.scnetConsole(action)),
        deepseekProjects: () => call('deepseekProjects', []),
        // OpenDesign 设备码授权:一次点击 = 开授权页 + 轮询 + 写凭据库 + 立刻刷新额度。
        loginOpenDesign: async () => receive(costMeter.loginOpenDesign()),
        // 密钥写入/清除(v1.6.8):值只沿此通道单向送入 DSH 凭据库,服务端永不回传明文。
        async setCredential(target, value) {
          try { return await receive(costMeter.setCredential(target, value)) }
          catch { return { ok: false, message: rpcT()('rpcSyncFailed') } }
        },
        clearCredential: async target => receive(costMeter.clearCredential(target), 'rpcSyncFailed', true),
      }

      const loadModelPrices = event => {
        if (event.target?.closest?.('[data-slot="conversation.input.model"]')) void api.loadOpenRouter().catch(() => {})
      }
      for (const event of ['pointerover', 'focusin']) ctx.effect(() => {
        document.addEventListener(event, loadModelPrices)
        return () => document.removeEventListener(event, loadModelPrices)
      })
      void reload()

      const slots = ctx.get('slots')
      if (slots === undefined) return
      const injected = () => ({ hooks: { cost: store }, api })
      const syncBillingView = registerBillingView?.(slots, injected, BillingStatistics, rpcT, () => loadPage('billing-page'))
      const providerCard = 'settings.models.provider-card'
      function CommandCodeModelCard(props) {
        const [open, setOpen] = useState(false)
        const state = props.useCost(s => s.state)
        if (props.provider?.provider && props.provider.provider !== 'commandcode') return null
        return el('details', { onToggle: e => setOpen(e.currentTarget.open) }, el('summary', null, 'CommandCode'),
          open && state && el(BillingStatistics, { state, api, load: api.loadCommandCode, codingPlanWindowEntries }))
      }
      slots.inject('plugins.bundle.config', () => slots.register({
        name: 'plugins.bundle.config', key: 'dsh-cost-meter', inject: injected,
      }, CostSection))
      // 标题栏费用明细入口;输入区下方入口由会话费用行(DockLine)自身承载,整行可点击,不重复注册。
      slots.inject('conversation.session.header.actions', () => slots.register({ name: 'conversation.session.header.actions', id: 'cost-meter-statistics', order: 1, inject: injected }, SessionStatisticsButton))
      // 通用插槽注册去重:共享「失效旧注册→bump gen→注入→生成期护栏→记录 dispose→卸载清理」逻辑。
      const slotActive = () => ({ gen: 0, dispose: null })
      const registerSlot = (active, slotName, options, component, enabled = true) => {
        if (active.dispose !== null) { active.dispose(); active.dispose = null }
        active.gen += 1
        const gen = active.gen
        if (!enabled) return
        slots.inject(slotName, () => {
          if (active.gen !== gen) return
          const dispose = typeof options === 'function' ? options() : slots.register(options, component)
          if (active.gen !== gen) { dispose(); return }
          active.dispose = dispose
          return () => { if (active.dispose === dispose) active.dispose = null; dispose() }
        })
      }

      // Keep saved dock/header/off choices while sharing the clickable cost entry.
      const sessionActive = slotActive()
      const turnActive = slotActive(), turnActions = slotActive()
      const registerSession = position => {
        const name = position === 'header' ? 'conversation.session.header.actions' : 'conversation.composer.dock'
        registerSlot(sessionActive, name, { name, id: 'cost-meter', order: position === 'header' ? -5 : 5,
          inject: () => ({ ...injected(), entryPosition: position }) }, DockLine, position !== 'off')
      }
      const footerActive = slotActive()
      const registerFooter = enabled => {
        registerSlot(footerActive, 'sidebar.footer.action', { name: 'sidebar.footer.action', id: 'cost-meter', order: 0, inject: injected }, SidebarFooterSlot, enabled)
      }
      const cornerActive = slotActive()
      const registerCorner = enabled => {
        registerSlot(cornerActive, 'conversation.composer.dock', { name: 'conversation.composer.dock', id: 'cost-meter-corner', order: 9, inject: injected }, CornerChips, enabled)
      }
      // 输入框上方额度横条(conversation.input.dock 渲染于输入卡片上方):静态注册,
      // 组件内部按 quotaStrip.enabled 门控,无可用数据时整条隐藏。
      slots.inject('conversation.input.dock', () => {
        const dispose = slots.register(
          { name: 'conversation.input.dock', id: 'cost-meter-qstrip', order: 100, inject: injected },
          QuotaStrip,
        )
        return dispose
      })
      // Display introductions share one optional entry. Billing/safety notices below stay independent.
      slots.inject('sidebar.footer.action', () => slots.register(
        { name: 'sidebar.footer.action', id: 'cost-meter-display-onboarding', order: 1, inject: injected }, DisplayOnboarding))
      // Codex 订阅兼容一次性提示(契约 E):常驻 sidebar.footer.action,组件内部按
      // state.codexCompat.promptDue 门控;旧宿主无该键,组件始终渲染空,也不加载 chunk。
      slots.inject('sidebar.footer.action', () => slots.register(
        { name: 'sidebar.footer.action', id: 'cost-meter-codex-compat', order: 1, inject: injected }, CodexCompatPromptSlot))

      // 峰/谷切换前弹窗提醒:全局 fixed 浮层(fixed 定位与宿主位置无关),挂在常驻的
      // sidebar.footer.action 插槽——conversation.composer.dock 仅在有活跃会话的页面渲染,
      // 挂那里会导致 hero/设置页不弹提醒、预览按钮失效(issue:预览点了没反应)。
      // 组件内部再按配置门控(peakAlertEnabled + peakEnabled);开关变化时重挂/卸载。
      const peakAlertActive = slotActive()
      const registerPeakAlert = enabled => {
        registerSlot(peakAlertActive, 'sidebar.footer.action', () => slots.register({ name: 'sidebar.footer.action', id: 'cost-meter-peak-alert', order: 0, inject: injected }, PeakAlert), null, enabled)
      }
      // 预览 API 在 activate 顶层注册(不依赖任何插槽挂载):设置页按钮与控制台均经
      // 此入口派发事件;弹窗宿主组件挂载时置 __cmPeakAlertLive,未挂载时给出可诊断提示。
      window.cmPeakAlertPreview = kind => {
        if (window.__cmPeakAlertLive !== true) {
          // eslint-disable-next-line no-console
          console.warn('[dsh-cost-meter] 弹窗组件未挂载:需启用峰谷计价并重启 dsh web 后再预览。')
          return
        }
        window.dispatchEvent(new CustomEvent(PEAK_ALERT_PREVIEW_EVENT, { detail: { kind: kind === 'offpeak' ? 'offpeak' : 'peak' } }))
      }

      // 设置页「费用/Cost」分节:语言变化时撤销旧注册并重建,让侧边栏标签同步。
      const sectionActive = slotActive()
      const registerSection = locale => {
        registerSlot(sectionActive, 'settings.section', { name: 'settings.section', id: 'cost-meter', order: 30, label: makeT(locale)('sectionLabel'), inject: injected }, SETTINGS_DISPLAY_ONLY ? CostOverview : CostSection, true)
      }
      // Token 用量统计「通用设置」行(position = general 时,注入宿主通用设置页的 settings.general.item 插槽)。
      const generalUsageActive = slotActive()
      const registerGeneralUsage = enabled => {
        registerSlot(generalUsageActive, 'settings.general.item', { name: 'settings.general.item', id: 'cost-meter-usage', order: 30, inject: injected }, UsagePanel, enabled)
      }
      // Token 用量统计「独立分节」(position = section 时,像「费用」一样拥有自己的设置导航项)。
      const usageSectionActive = slotActive()
      const registerUsageSection = (enabled, locale) => {
        registerSlot(usageSectionActive, 'settings.section', { name: 'settings.section', id: 'cost-meter-usage', order: 31, label: makeT(locale)('usageSectionLabel'), inject: injected }, UsagePanel, enabled)
      }
      const commandCodeCard = slotActive()
      let lastCommandCodeNs
      let lastPosition = null
      let lastTurn = false, lastTurnActions = false
      let lastFooter = null
      let lastCorner = null
      let lastSectionLocale = null
      let lastUsagePosition = null
      let lastPeakAlert = null
      let requestedLanguage
      const sync = () => {
        const snapshot = store.getSnapshot(), state = snapshot.state
        const code = localeCode(state?.config || { activeLocale: snapshot.locale })
        if (requestedLanguage !== code) {
          requestedLanguage = code
          loadLanguage(code)?.then(() => {
            if (active && requestedLanguage === code) store.set(store.getSnapshot())
          }).catch(() => { if (requestedLanguage === code) requestedLanguage = null })
        }
        if (state?.config?.sessionListCosts) void loadPage('session-list').catch(() => {})
        const position = state?.config?.position ?? 'dock'
        const showTurn = !!state && state.config?.hideTurnCost !== true
        const showToday = state?.config?.sidebar !== false && state?.config?.hideTodayCost !== true
        const balanceDisplay = state?.config?.balance?.display ?? 'both'
        const showBalance = (balanceDisplay === 'sidebar' || balanceDisplay === 'both') && state?.config?.hideOfficialBalance !== true
        const side = entry => entry?.enabled === true && ['sidebar', 'both'].includes(entry.display)
        const footer = showToday || showBalance || state?.config?.localSavings?.enabled === true || state?.config?.codexQuotaEnabled === true || state?.config?.sidebarModels?.enabled === true
          || (state?.config?.budget?.enabled === true && state?.config?.hideBudget !== true)
          || (state?.config?.goQuota?.enabled === true && ['sidebar', 'both'].includes(state.config.goQuota.display))
          || (state?.config?.peakEnabled === true && state.config.peakNotice !== false)
          || Object.values(state?.config?.codingPlans ?? {}).some(side)
          || (state?.config?.gatewayQuotas?.sources ?? []).some(side)
          || visibleCustomEntries(state, state?.config).length > 0
        if (state?.config?.followSkinTransparency) void loadPage('display').catch(() => {})
        if (footer && require.async) void loadPage('sidebar-order').catch(() => {})
        const cornerEnabled = state?.config?.corner?.enabled === true || state?.config?.sidebarModels?.dock === true
        const sectionLocale = resolveLocale(state?.config || { activeLocale: store.getSnapshot().locale })
        const usagePosition = state?.config?.usage?.position ?? 'cost'
        const settingsNs = state?.commandCodeSettingsNs || 'cost-meter'
        if (settingsNs !== lastCommandCodeNs) {
          lastCommandCodeNs = settingsNs
          registerSlot(commandCodeCard, providerCard, { name: providerCard, key: settingsNs, inject: injected }, CommandCodeModelCard)
        }
        if (position !== lastPosition) {
          lastPosition = position
          registerSession(position)
        }
        const showActions = showTurn && state.config.turnCostPlacement === 'actions'
        if (showActions !== lastTurnActions) {
          lastTurnActions = showActions
          const name = 'conversation.chat.assistant-actions'
          registerSlot(turnActions, name, { name, id: 'cost-meter-turn-action', order: 100 }, TurnCostActionAnchor, showActions)
        }
        if (showTurn !== lastTurn) {
          lastTurn = showTurn
          registerSlot(turnActive, 'conversation.chat.turnTail', { name: 'conversation.chat.turnTail', id: 'cost-meter-turn', order: 10, select: e => e, inject: injected }, TurnCost, showTurn)
        }
        if (footer !== lastFooter) {
          lastFooter = footer
          registerFooter(footer)
        }
        if (cornerEnabled !== lastCorner) {
          lastCorner = cornerEnabled
          registerCorner(cornerEnabled)
        }
        // 峰谷计价启用即常驻挂载(提醒开关关闭时也保留组件,供设置页预览弹窗)。
        const peakAlertOn = state?.config?.peakEnabled === true
        if (peakAlertOn !== lastPeakAlert) {
          lastPeakAlert = peakAlertOn
          registerPeakAlert(peakAlertOn)
        }
        const localeChanged = sectionLocale !== lastSectionLocale
        if (localeChanged) {
          lastSectionLocale = sectionLocale
          registerSection(sectionLocale)
          syncBillingView?.(sectionLocale)
        }
        if (usagePosition !== lastUsagePosition) {
          lastUsagePosition = usagePosition
          if (USAGE_POSITION_SWITCHABLE) {
            registerGeneralUsage(usagePosition === 'general')
            registerUsageSection(usagePosition === 'section', sectionLocale)
          }
        } else if (USAGE_POSITION_SWITCHABLE && usagePosition === 'section' && localeChanged) {
          registerUsageSection(true, sectionLocale)
        }
      }
      sync()
      const stopSync = store.subscribe(sync)

      ctx.effect(() => () => { stopSync() }, 'cost-meter: slot sync')
      return stopSync
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
