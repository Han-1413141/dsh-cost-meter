// Future settings display page. Reads the shared snapshots; no configuration draft,
// credential API, history operation or separate cost-meter poller lives here.
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.settings-overview.js',
  factory: (require, defineStyles) => {
    const uiText = (lang, zh, en) => lang?.text?.(zh, en) ?? (lang === true || lang === 'en' ? en : zh)
    const { createElement: el, Fragment, useState, useRef, useMemo, useEffect, memo } = require('react')
    const usageStyles = 'USAGE_STYLE_SOURCE'
    const sheet = defineStyles?.(() => usageStyles)

    // ── Token 用量统计(历史总量 + 每日格子热图;显示位置可配) ────────────────

    const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

    /** 单日 token 总量(输入 + 缓存读写 + 输出)。 */
    const dayTokensOf = day => (day.input ?? 0) + (day.output ?? 0) + (day.cacheRead ?? 0) + (day.cacheWrite ?? 0)

    // Save indicators and unrelated draft edits leave the heatmap's inputs intact.
    const UsagePanel = memo?.(UsageGrid) ?? UsageGrid
    function UsageGrid({ state, resolveLocale, makeT, ledgerMoney, formatTokens, Tooltip }) {
      const config = state.config
      const locale = resolveLocale(config)
      const t = makeT(locale)
      const history = Array.isArray(state.history) ? state.history : []
      if (history.length === 0) {
        return el('div', null,
          el('h3', { className: 'cm-h' }, t('usageTitle')),
          el('p', { className: 'cm-empty' }, t('usageEmpty')))
      }
      const todayKey = state.meta?.dayKey ?? ''
      // Codex 用量图风格:最近 26 周的方格热图(列 = 周、行 = 周一至周日),
      // 格子 aspect-ratio 自适应,横向铺满整个设置页宽度;未来日与零消耗日同款格子,矩形完整;
      // 月份标签在网格下方,标在月份变化的列;无星期标签(与参考样式一致)。
      const byDate = new Map(history.map(day => [day.date, day]))
      const dayKeyOf = d => {
        const pad = n => String(n).padStart(2, '0')
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      }
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const end = new Date(today)
      end.setDate(end.getDate() + (6 - (today.getDay() + 6) % 7)) // 对齐到本周周日
      const WEEKS = 26
      const columns = []
      const monthLabels = []
      let lastMonth = -1
      for (let w = WEEKS - 1; w >= 0; w -= 1) {
        for (let i = 0; i < 7; i += 1) {
          const d = new Date(end)
          d.setDate(d.getDate() - (w * 7 + (6 - i)))
          const day = byDate.get(dayKeyOf(d))
          columns.push(day !== undefined ? { day, tokens: dayTokensOf(day) } : { day: { date: dayKeyOf(d) }, tokens: 0 })
        }
        const m = new Date(end)
        m.setDate(m.getDate() - (w * 7 + 6))
        monthLabels.push(m.getMonth() !== lastMonth ? (locale.id ? m.toLocaleString(locale.id, { month: 'short' }) : locale === 'en' ? EN_MONTHS[m.getMonth()] : String(m.getMonth() + 1) + '月') : '')
        lastMonth = m.getMonth()
      }
      const maxDay = Math.max(...columns.map(x => x.tokens), 1)
      const levelOf = tokens => {
        const ratio = tokens / maxDay
        return ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.75 ? 3 : 4
      }
      const cell = entry => {
        const { day, tokens } = entry
        const cls = 'cm-ug-cell' + (tokens > 0 ? ' l' + levelOf(tokens) : '') + (day.date === todayKey ? ' today' : '')
        const tip = t('usageDay', {
          date: day.date,
          tokens: formatTokens(tokens),
          input: formatTokens(day.input ?? 0),
          cache: formatTokens((day.cacheRead ?? 0) + (day.cacheWrite ?? 0)),
          output: formatTokens(day.output ?? 0),
          calls: day.calls ?? 0,
          cost: ledgerMoney(day, config),
        })
        return el(Tooltip, { key: day.date, label: tip, side: 'top', delayMs: 200 },
          el('div', { className: cls }))
      }
      const total = state.total
      return el('div', { className: 'cm-ug' },
        el('h3', { className: 'cm-h' }, t('usageTitle')),
        el('div', { className: 'cm-ug-total' }, t('usageTotal', {
          tokens: formatTokens(dayTokensOf(total)),
          input: formatTokens(total.input ?? 0),
          cache: formatTokens((total.cacheRead ?? 0) + (total.cacheWrite ?? 0)),
          output: formatTokens(total.output ?? 0),
          calls: total.calls ?? 0,
        })),
        el('div', { className: 'cm-ug-grid', style: { gridTemplateColumns: 'repeat(' + WEEKS + ',1fr)' } },
          columns.map(cell)),
        el('div', { className: 'cm-ug-months', style: { gridTemplateColumns: 'repeat(' + WEEKS + ',1fr)' } },
          monthLabels.map((m, i) => el('span', { key: 'm' + String(i), className: 'cm-ug-monthc' }, m))))
    }

    function Overview({ state, snapshot, helpers: h, resolveLocale, formatMoneyUsd, formatTokens }) {
      const config = state?.config ?? { activeLocale: snapshot?.locale }
      const locale = resolveLocale(config), t = h.makeT(locale)
      const text = (zh, en) => uiText(locale, zh, en)
      const codex = h.useCodexQuota(config.codexQuotaEnabled === true, config.codexQuotaSource)
      if (!state) return el('div', { className: 'cm-section', role: snapshot?.error ? 'alert' : 'status' },
        snapshot?.error || t(snapshot?.status === 'loading' ? 'readingLedger' : 'ledgerUnavailable'))
      const section = (key, title, body) => el('section', { key, className: 'cm-budget', 'data-overview-source': key },
        el('h3', { className: 'cm-h' }, title), body)
      const note = value => el('p', { className: 'cm-note' }, value)
      const fetched = live => live?.fetchedAt > 0 ? note(t('goQuotaFetchedAt', { time: new Date(live.fetchedAt).toLocaleString(locale.id ?? (locale === 'en' ? 'en-US' : 'zh-CN')) })) : null
      const status = (live, body) => el(Fragment, null,
        ['ok', 'partial'].includes(live?.status) ? body : el('p', { className: live?.status === 'error' ? 'cm-err' : 'cm-note', role: live?.status === 'error' ? 'alert' : undefined }, live?.message || t('codingPlanNotQueried')),
        ['ok', 'partial'].includes(live?.status) && live.message ? note(live.message) : null, fetched(live))
      const windows = (wins, provider) => {
        const entries = (h.codingPlanWindowEntries ? h.codingPlanWindowEntries(wins, provider, config) : Object.entries(wins ?? {})).filter(([, win]) => win != null)
        return entries.length ? el('div', { className: 'cm-go-list' }, entries.map(([name, win]) =>
          h.quotaWindowRow(t, (win.label || h.codingPlanWindowLabel(name === 'five' ? '5h' : name, t)) + (typeof win.percent === 'number' ? text(' · 剩余', ' · remaining') : ''), win, 'remaining', false, name))) : note(t('codingPlanNotQueried'))
      }
      const cards = []
      if (config.balance?.display !== 'off' && config.hideOfficialBalance !== true) {
        const live = state.balance
        cards.push(section('balance', t('accountBalance'), status(live,
          el('div', { className: 'cm-card-value cm-num' }, live?.totalBalance == null ? '—' : h.formatBalanceMoney(live.totalBalance, config, live.currency)))))
      }
      if (config.goQuota?.enabled === true && config.goQuota?.display !== 'off') {
        const live = state.goQuota
        for (const row of live?.accountQuotas ?? []) cards.push(section('go@' + row.accountId, t('goQuotaTitle') + ' · ' + row.accountLabel, status(row, windows(row.windows, 'go'))))
        cards.push(section('go', [t('goQuotaTitle'), live?.accountLabel].filter(Boolean).join(' · '), status(live, windows({
          [t('goWindowRolling')]: live?.rolling, [t('goWindowWeekly')]: live?.weekly, [t('goWindowMonthly')]: live?.monthly,
        }))))
      }
      if (config.codexQuotaEnabled === true) cards.push(section('codex', t('codexQuotaTitle'), status(codex, windows(codex.windows))))
      for (const { id, labelKey } of h.CODING_PLAN_ROWS) {
        const cfg = config.codingPlans?.[id], live = state.codingPlans?.[id]
        if (cfg?.enabled === true && cfg.display !== 'off') for (const row of [live, ...(live?.accountQuotas ?? [])]) {
          cards.push(section(id + (row?.accountId ? '@' + row.accountId : ''), [t(labelKey), row?.accountLabel].filter(Boolean).join(' · '), status(row, windows(row?.windows, id))))
        }
      }
      const customEntries = config.customBalances?.length ? config.customBalances : config.customBalance ? [config.customBalance] : []
      customEntries.forEach((entry, index) => {
        if (!entry.enabled || entry.display === 'off') return
        const live = state.customBalances?.find(item => item.index === index) ?? (index === 0 && !state.customBalances?.length ? state.customBalance : null)
        cards.push(section('custom-' + index, (locale !== 'zh' ? entry.labelEn || entry.label : entry.label) || t('customBalanceTitle'), status(live && entry.adapter === 'aliyun' ? { ...live, message: h.balanceMessage(live, config, entry) } : live,
          el('div', { className: 'cm-card-value cm-num' }, live?.remaining == null ? '—' : h.formatCustomBalanceMoney(live.remaining, config, live, entry)))))
      })
      const labelOf = value => h.quotaLabel(value, t, config.translateGatewayQuotaLabels, config.activeLocale)
      for (const source of config.gatewayQuotas?.sources ?? []) {
        if (!source.enabled || source.display === 'off') continue
        const snapshot = state.gatewayQuotas?.find(item => item.id === source.id)
        const live = source.type === 'qoder' && h.qoder && snapshot?.message
          ? { ...snapshot, message: h.qoder.message(snapshot.message, text) } : snapshot
        const creditRow = (value, key) => value ? el('p', { key, className: 'cm-note cm-num' },
          (labelOf(value.label) || labelOf(value.unit) || t('credits')) + ' · ' + text('剩余 ', 'Remaining ') + (value.remaining ?? '—') + (value.limit == null ? '' : ' / ' + value.limit)) : null
        const gatewayWindow = (win, j) => {
          const reading = h.gatewayWindowReading(win, 'remaining', t, source.countDisplay, config)
          return [win.id || j, { ...win, label: labelOf(h.gatewayWindowLabel(win, t)), ...(reading ? { text: labelOf(reading), percent: undefined } : {}) }]
        }
        cards.push(section('gateway-' + source.id, source.label || source.id, status(live,
          live?.accounts?.length ? live.accounts.map((account, i) => {
            if (source.type === 'qoder' && h.qoder) return el('div', { key: account.id || i },
              el('h4', { className: 'cm-h', style: { overflowWrap: 'anywhere' } }, h.qoder.info(account)),
              h.qoder.table(account, text))
            const credits = h.gatewayCredits(account, source, config, t)
            return el('div', { key: account.id || i },
            el('h4', { className: 'cm-h' }, account.label || account.provider),
            account.message ? note(account.message) : null,
            account.windows?.length || !credits ? windows(Object.fromEntries((account.windows ?? []).map(gatewayWindow))) : null,
            creditRow(credits), (credits?.packages ?? []).map((pkg, j) => creditRow(pkg, pkg.id || j)))
          }) : note(t('gatewaySourceNoAccounts')))))
      }
      return el('div', { className: 'cm-section', 'data-settings-overview': true },
        note(text('在「插件 → 费用计量」中调整设置。', 'Configure in Plugins → Cost meter.')),
        snapshot?.error ? el('p', { className: 'cm-err', role: 'alert' }, t('ledgerReadFailed', { message: snapshot.error })) : null,
        el('div', { className: 'cm-overview-grid' }, el('div', { className: 'cm-cards', style: { '--cm-overview-count': config.hideTodayCost === true ? 2 : 3 } },
          [['today', 'cardToday'], ['month', 'cardMonth'], ['total', 'cardTotal']].filter(([key]) => key !== 'today' || config.hideTodayCost !== true).map(([key, label]) => {
            const day = state[key]
            return el(key === 'today' ? h.TodayCard : h.Card, { key, title: t(label), day, config, value: h.ledgerMoney(day, config),
              breakdown: key === 'total' ? h.attemptCosts(day, config) : null, sub: t('callsTokens', { calls: day.calls, input: formatTokens(day.input), cache: formatTokens(day.cacheRead + day.cacheWrite), output: formatTokens(day.output) }) })
          }))),
        el(h.BillingAccuracyNote, { state }),
        note(t('cardsTogglePlanTotal') + ': ' + text(config.showTotalWithPlan ? '已开启' : '已关闭', config.showTotalWithPlan ? 'On' : 'Off')),
        config.budget?.enabled && config.hideBudget !== true ? el(h.BudgetBoxContent, { state, wide: true }) : null,
        el('h3', { className: 'cm-h' }, text('余额与额度', 'Balances and quotas')),
        cards.length ? el('div', { className: 'cm-quota-list' }, cards) : note(text('尚未启用余额或额度来源。', 'No balance or quota sources enabled.')),
        el(UsagePanel, { state, resolveLocale, formatMoneyUsd, formatTokens, ...h }),
        el('h3', { className: 'cm-h' }, t('todaySessions')), el(h.TodaySessions, { state }))
    }
    // The compact views only read the current snapshot. Do not fetch session lists until opened.
    const usageIcons = {
      model: 'M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5',
      history: 'M3 4v5h5M3 9a9 9 0 1 1 .7 7M12 7v5l3 2',
      sessions: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
      plan: 'M10 3a9 9 0 1 0 11 11H10V3Zm4 0v7h7a9 9 0 0 0-7-7Z',
      storage: 'M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0Zm0 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
      data: 'M4 7h16M4 17h16M9 4v6M15 14v6',
    }
    function UsageHeader({ kind, title, label = title, action, open, onClick, t, children }) {
      const icon = el('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        el('path', { d: usageIcons[kind] }))
      if (kind === 'data') return el('summary', { className: 'cm-h' }, icon, title)
      return el('div', { className: 'cm-budget-head' },
        el('h3', { className: 'cm-h' },
          el('button', { type: 'button', className: 'cm-collapse-h', 'aria-expanded': open,
            'aria-label': title.includes(label) ? title : label + ' · ' + title, onClick },
            icon, el('span', null, label),
            el('span', { className: 'cm-use-action' }, open ? t('quotaCollapse') : action || t('quotaExpand')))),
        children)
    }

    // Preserve source order for equal token counts without sorting a whole
    // day's sessions or every model just to show three entries.
    function topThree(rows, tokens, include) {
      const best = []
      for (const row of rows) {
        if (include && !include(row)) continue
        const value = tokens(row)
        let pos = best.length
        while (pos && tokens(best[pos - 1]) < value) pos--
        if (pos === 3) continue
        best.splice(pos, 0, row)
        if (best.length > 3) best.pop()
      }
      return best
    }
    function ModelSummary({ rows, formatTokens, config, ledgerMoney }) {
      // Keep the denominator across all visible models, even when the list is truncated.
      const total = rows.reduce((sum, row) => sum + row.tokens, 0)
      const top = topThree(rows, row => row.tokens)
      return el('div', { className: 'cm-use-list' }, top.map(row => {
        const share = total ? Number((100 * row.tokens / total).toFixed(1)) + '%' : null
        return el('div', { key: row.key, className: 'cm-use-row' },
          el('span', { title: row.label, className: 'cm-use-label' }, row.label),
          el('span', { className: 'cm-use-track', 'aria-hidden': true }, share && el('i', { style: { width: share } })),
          el('span', { className: 'cm-use-share' }, share),
          el('strong', null, row.tokens ? formatTokens(row.tokens) + ' tok' : ledgerMoney(row, config)))
      }))
    }

    const hasUsage = row => dayTokensOf(row) > 0 || row.calls > 0 || row.cost > 0 || row.attempts?.unknown > 0
    function usageList(rows, props, t) {
      return el('div', { className: 'cm-use-list' }, rows.map(row => {
        const session = props.view === 'rank'
        const label = session ? props.sessionLabel(row, t) : row.date
        const showId = session && props.state.config.showSessionId && !row.runs
        return el('div', { key: row.id ?? row.date, className: 'cm-use-row' },
          el('span', { className: 'cm-use-name' },
            el('span', { className: 'cm-use-label', title: label }, label),
            showId && el('span', { className: 'cm-sess-id' }, props.shortSessionId(row.id))),
          el('strong', null, row.attempts?.unknown && !dayTokensOf(row) ? '—' : props.formatTokens(dayTokensOf(row)) + ' tok'),
          !session && el('span', { className: 'cm-use-cost', title: props.attemptCosts(row, props.state.config, null, true) },
            props.ledgerMoney(row, props.state.config)))
      }))
    }

    function HistoryPanel(props) {
      const { state, makeT, resolveLocale, todayRate } = props
      const locale = resolveLocale(state.config), t = makeT(locale)
      const partial = state.today && todayRate?.(state.today, state.config, 'total').hasGaps
      const [open, setOpen] = useState(false)
      // The ledger sends history newest first, including occasional empty days.
      const days = []
      if (!open) for (const day of state.history ?? []) {
        if (hasUsage(day)) days.push(day)
        if (days.length === 3) break
      }
      return el('section', { className: 'cm-budget cm-use-history' },
        el(UsageHeader, { kind: 'history', title: t('history'), open, onClick: () => setOpen(!open), t }),
        open ? el('div', { className: 'cm-collapse-body' }, el(HistoryTable, props))
          : days.length ? usageList(days, props, t) : null,
        partial && el('details', { className: 'cm-note cm-usage-cost-note' },
          el('summary', { style: { cursor: 'pointer' } }, uiText(locale, '今日费用说明', 'About today’s cost')),
          el('p', null, uiText(locale,
            '今日金额只计入已知费用。部分汇总记录无法区分免费用量和缺少单价的用量。标有「≈」的综合单价按已知费用和已记录的 Token 折算，可能偏低。「—」表示金额或单价无法确定。',
            'Today’s amount includes only known costs. Some totals cannot distinguish free usage from missing prices. Rates marked ≈ use known costs and recorded tokens and may be too low. A dash means the amount or rate is unavailable.')),
          state.today.attempts?.unknown > 0 && el('p', null, state.today.attempts.unknown,
            uiText(locale, ' 次失败未返回用量。', ' failed requests returned no usage.'))))
    }

    function HistoryTable(props) {
      const { state, api, makeT, resolveLocale, formatTokens, sessionCell } = props
      const t = makeT(resolveLocale(state.config))
      // 点击日期行展开当日会话明细(issue #22):按需经 getDaySessions 拉取并缓存。
      const [openDate, setOpenDate] = useState(null)
      const [cache, setCache] = useState({})
      // 正在加载会话明细的日期集合:允许多个日期并行加载,互不阻塞(单槽 busyDate 会
      // 让后点的日期直接跳过拉取,误显示「暂无会话记录」)。
      const [busyDates, setBusyDates] = useState(() => new Set())
      const rows = state.history ?? []
      if (rows.length === 0) return el('p', { className: 'cm-empty' }, t('noHistory'))
      const toggle = date => {
        if (openDate === date) { setOpenDate(null); return }
        setOpenDate(date)
        if (cache[date] !== undefined || busyDates.has(date)) return
        setBusyDates(prev => {
          const next = new Set(prev)
          next.add(date)
          return next
        })
        api.getDaySessions(date)
          .then(day => setCache(c => ({ ...c, [date]: Array.isArray(day?.sessions) ? day.sessions : [] })))
          .catch(() => setCache(c => ({ ...c, [date]: 'error' })))
          .finally(() => setBusyDates(prev => {
            const next = new Set(prev)
            next.delete(date)
            return next
          }))
      }
      const sessionRows = sessions => sessions.map(session => el('tr', { key: session.id },
        sessionCell(session, state.config?.showSessionId === true, t, state.config),
        el('td', { className: 'num' }, String(session.calls)),
        el('td', { className: 'num' }, formatTokens(session.input)),
        el('td', { className: 'num' }, formatTokens(session.cacheRead + session.cacheWrite)),
        el('td', { className: 'num' }, formatTokens(session.output)),
        el('td', { className: 'num', title: props.attemptCosts(session, state.config, null, true) }, props.ledgerMoney(session, state.config, true))))
      return el('div', { className: 'cm-scroll', tabIndex: 0, role: 'region', 'aria-label': t('history') },
        el('table', { className: 'cm-table' },
          el('thead', null, el('tr', null,
            el('th', null, t('colDate')), el('th', { className: 'num' }, t('colCalls')),
            el('th', { className: 'num' }, t('colInTok')), el('th', { className: 'num' }, t('colCacheTok')), el('th', { className: 'num' }, t('colOutTok')),
            el('th', { className: 'num' }, t('colCost')))),
          el('tbody', null, rows.flatMap(day => {
            const base = el('tr', { key: day.date, className: 'cm-row-click', onClick: () => toggle(day.date) },
              el('td', null, el('button', { type: 'button', className: 'cm-use-date', title: t('historyExpandHint'), 'aria-expanded': openDate === day.date }, day.date)),
              el('td', { className: 'num' }, String(day.calls)),
              el('td', { className: 'num' }, formatTokens(day.input)),
              el('td', { className: 'num' }, formatTokens(day.cacheRead + day.cacheWrite)),
              el('td', { className: 'num' }, formatTokens(day.output)),
              el('td', { className: 'num', title: props.attemptCosts(day, state.config, null, true) }, props.ledgerMoney(day, state.config)))
            if (openDate !== day.date) return [base]
            const cached = cache[day.date]
            const detail = busyDates.has(day.date) && cached === undefined
              ? el('p', { className: 'cm-empty' }, t('historySessionsLoading'))
              : cached === 'error'
                ? el('p', { className: 'cm-empty' }, t('historySessionsError'))
                : !Array.isArray(cached) || cached.length === 0
                  ? el('p', { className: 'cm-empty' }, t('historyNoSessions'))
                  : el('table', { className: 'cm-table' },
                    el('thead', null, el('tr', null,
                      el('th', null, t('colSession')), el('th', { className: 'num' }, t('colCalls')),
                      el('th', { className: 'num' }, t('colInTok')), el('th', { className: 'num' }, t('colCacheTok')), el('th', { className: 'num' }, t('colOutTok')),
                      el('th', { className: 'num' }, t('colCost')))),
                    el('tbody', null, sessionRows(cached)))
            return [base, el('tr', { key: day.date + '-sessions' }, el('td', { colSpan: 6 }, detail))]
          }))))
    }

    // 按会话统计(issue #22 不分日期视角):全部历史会话排行,默认收起、展开时按需拉取;排序可切换。
    function SessionRankPanel(props) {
      const { state, api, makeT, resolveLocale, formatTokens, sessionCell } = props
      const t = makeT(resolveLocale(state.config))
      const [open, setOpen] = useState(false)
      const [limit, setLimit] = useState(100)
      // 排序模式:cost-desc / cost-asc / time-desc / time-asc / recent(实时顺序)。
      const [sortMode, setSortMode] = useState('cost-desc')
      const [rows, setRows] = useState(null)
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState(false)
      // 请求序号:并发/连续切换排序或条数时,只有最新一次请求允许写入结果,
      // 防止先发后至的旧响应覆盖新数据(乱序响应竞态)。
      const seqRef = useRef(0)
      const load = (n, mode) => {
        const [sort, dir] = mode === 'recent' ? ['recent', 'desc'] : mode.split('-')
        const seq = ++seqRef.current
        setBusy(true)
        setErr(false)
        api.getTopSessions(n, sort, dir)
          .then(res => {
            if (seq !== seqRef.current) return
            setRows(Array.isArray(res?.sessions) ? res.sessions : [])
          })
          .catch(() => {
            if (seq !== seqRef.current) return
            setErr(true)
          })
          .finally(() => {
            if (seq !== seqRef.current) return
            setBusy(false)
          })
      }
      const toggle = () => setOpen(previous => !previous)
      useEffect(() => {
        if (open) load(limit, sortMode)
        return () => { seqRef.current++ }
      }, [open, state.config.includeSubagentCost, state.config.backgroundTaskRules])
      const changeLimit = n => {
        setLimit(n)
        if (open || rows !== null) load(n, sortMode)
      }
      const changeSort = mode => {
        setSortMode(mode)
        if (open || rows !== null) load(limit, mode)
      }
      const today = open ? [] : topThree(state.today?.sessions ?? [], dayTokensOf, hasUsage)
      return el('section', { className: 'cm-budget cm-use-sessions' },
        el(UsageHeader, { kind: 'sessions', title: t('sessionRankTitle'), open, onClick: toggle, t,
          label: today.length ? t('todaySessions') : t('sessionRankTitle'),
          action: today.length ? uiText(resolveLocale(state.config), '全部记录', 'All sessions') : null }),
        today.length ? usageList(today, props, t) : null,
        open ? el('div', { className: 'cm-collapse-body' },
          el('p', { className: 'cm-hint' }, t('sessionRankHint')),
          el('div', { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '6px 0' } },
            el('div', { className: 'cm-field' },
              el('label', null, t('sessionRankSort')),
              el('select', { className: 'cm-input', 'aria-label': t('sessionRankSort'), value: sortMode, onChange: event => changeSort(event.target.value) },
                el('option', { value: 'cost-desc' }, t('sessionSortCostDesc')),
                el('option', { value: 'cost-asc' }, t('sessionSortCostAsc')),
                el('option', { value: 'time-desc' }, t('sessionSortTimeDesc')),
                el('option', { value: 'time-asc' }, t('sessionSortTimeAsc')),
                el('option', { value: 'recent' }, t('sessionSortRecent')))),
            el('div', { className: 'cm-field' },
              el('label', null, t('sessionRankLimit')),
              el('select', { className: 'cm-input', 'aria-label': t('sessionRankLimit'), value: String(limit), onChange: event => changeLimit(Number(event.target.value)) },
                el('option', { value: '50' }, '50'),
                el('option', { value: '100' }, '100'),
                el('option', { value: '200' }, '200')))),
          busy ? el('p', { className: 'cm-empty' }, t('sessionRankLoading'))
            : err ? el('p', { className: 'cm-empty' }, t('sessionRankError'))
              : rows === null || rows.length === 0 ? el('p', { className: 'cm-empty' }, t('sessionRankEmpty'))
                : el('div', { className: 'cm-scroll', tabIndex: 0, role: 'region', 'aria-label': t('sessionRankTitle') },
                  el('table', { className: 'cm-table' },
                    el('thead', null, el('tr', null,
                      el('th', null, t('colDate')), el('th', null, t('colSession')), el('th', { className: 'num' }, t('colCost')),
                      el('th', { className: 'num' }, t('colCalls')), el('th', { className: 'num' }, t('colInTok')),
                      el('th', { className: 'num' }, t('colCacheTok')), el('th', { className: 'num' }, t('colOutTok')))),
                    el('tbody', null, rows.map(session => el('tr', { key: session.date + ':' + session.id },
                      el('td', null, session.date),
                      sessionCell(session, state.config?.showSessionId === true, t, state.config),
                      el('td', { className: 'num', title: props.attemptCosts(session, state.config, null, true) }, props.ledgerMoney(session, state.config, true)),
                      el('td', { className: 'num' }, String(session.calls)),
                      el('td', { className: 'num' }, formatTokens(session.input)),
                      el('td', { className: 'num' }, formatTokens((session.cacheRead ?? 0) + (session.cacheWrite ?? 0))),
                      el('td', { className: 'num' }, formatTokens(session.output))))))))
          : null)
    }

    function ModelStatsPanel(props) {
      const { state, config, t, initialTab, draft, setDraft, UsageHeader, ModelSummary } = props
      const { modelStatsRows, div, formatTokens, formatMoneyUsd, ledgerMoney, resolveLocale, planProviderLabelOf, planProviderIdOfLocal, PLAN_PROVIDER_IDS_LOCAL } = props.helpers
      const [selected, setTab] = useState(initialTab)
      const [open, setOpen] = useState(false)
      // 仅在今日为空且没有手选时段时读取历史。切换明细时才计算完整的费用排行。
      const [tab, rows] = useMemo(() => {
        const read = period => {
          const rows = modelStatsRows(state, config, t, period, !open)
          if (!open) return rows
          // 费用排行包含套餐等值。性价比仍按原始美元金额计算。
          const total = { ...config, showTotalWithPlan: true }
          for (const row of rows) row.rankCost = props.helpers.displayCostOf(row, total)
          return rows.sort((a, b) => b.rankCost - a.rankCost || b.tokens - a.tokens)
        }
        if (selected) return [selected, read(selected)]
        const today = read('today')
        const history = today.length ? [] : read('history')
        return history.length ? ['history', history] : ['today', today]
      }, [state, config, selected, open, t('modelStatsLegacy')])
      const pct = v => (Math.max(0, Math.min(1, v)) * 100).toFixed(1) + '%'
      const maxCost = open ? rows.reduce((m, r) => Math.max(m, r.rankCost), 0) : 0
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
              barRow(r.label, maxCost > 0 ? r.rankCost / maxCost : 0, 'cost', formatMoneyUsd(r.rankCost, config),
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

    function TurnExtras({ config, extras, en, money, rowView }) {
      const { agents, background, until, live, unavailable, incomplete } = extras
      const text = (zh, english) => uiText(en, zh, english)
      const agentName = text('子代理任务', 'Subagents')
      const backgroundName = text('后台自治任务', 'Background tasks')
      const section = (group, heading, isBackground) => {
        if (!group?.calls) return null
        return el('details', { style: { marginBlock: 8 } },
          el('summary', { style: { cursor: 'pointer' } },
            heading + (isBackground || !config.includeSubagentCost ? text('（另计）', ' (additional)') : '')
              + ' ≈ ' + money(config.showTotalWithPlan ? group.cost : group.apiCost) + ' · ' + group.count
              + (isBackground ? text(' 次运行', ' runs') : text(' 个任务', ' tasks')) + ' / ' + group.calls + text(' 次调用', ' calls')),
          el('p', null, 'API ≈ ' + money(group.apiCost) + ' · Plan ≈ ' + money(group.cost - group.apiCost) + text('（等值）', ' (equivalent)')),
          group.types?.map(type => el('p', { key: type.label }, type.label + ' · ' + type.count + text(' 次运行', ' runs'))),
          group.rows.map(rowView))
      }
      return el('div', { 'data-cm-turn-extras': true },
        section(agents, agentName, false), section(background, backgroundName, true),
        background && el('p', null, text('按同工作区内的启动时间归属，可能与本轮无关。统计至 ', 'Grouped by start time in this workspace. These runs may be unrelated. Through ')
          + new Date(until).toLocaleString() + (live ? text(' · 可能继续增加', ' · may increase') : '')),
        (unavailable || incomplete) && el('p', { role: 'status' }, text('部分任务记录不可用。', 'Some task records are unavailable.')))
    }

    function SettingsOverview(props) {
      if (props.view === 'panels') return el('div', { className: 'cm-usage-panels' },
        !sheet?.managed && el('style', { ref: sheet?.ref() }, usageStyles), props.children(UsageHeader, ModelSummary, ModelStatsPanel))
      if (props.view === 'usage') return el(UsagePanel, props)
      if (props.view === 'extras') return el(TurnExtras, props)
      const Page = props.view === 'history' ? HistoryPanel : props.view === 'rank' ? SessionRankPanel : Overview
      return el(Page, props)
    }
    return { mount: () => SettingsOverview }
  },
})
