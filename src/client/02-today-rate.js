    // Ledger totals already exclude hidden models. Their original model
    // buckets remain available to the editor, so skip those when splitting.
    const rateTokens = row => billedInput(row) + (row.output ?? 0)

    function formatRateTokens(tokens, locale) {
      if (tokens == null) return '—'
      if (!(locale.id ?? locale).startsWith('zh') || tokens < 1e4) return formatTokens(tokens)
      return tokens >= 99999950 ? +(tokens / 1e8).toFixed(2) + (locale === 'zh' ? ' 亿' : ' 億')
        : +(tokens / 1e4).toFixed(2) + (locale === 'zh' ? ' 万' : ' 萬')
    }

    function todayRate(day = {}, config, selected) {
      const locale = resolveLocale(config), lang = uiMode(locale)
      const total = rateTokens(day)
      const paid = moneyCostOf(day)
      const api = displayCostOf(day, { ...config, showTotalWithPlan: false })
      const full = displayCostOf(day, { ...config, showTotalWithPlan: true })
      const plan = Math.max(0, full - api)
      const gaps = a => (a?.unknown ?? 0) + (a?.failed?.unpriced ?? 0) + (a?.retried?.unpriced ?? 0)
      let unattributed = gaps(day.attempts)
      const missing = new Set()
      let apiTokens = 0, planTokens = 0
      for (const [key, row] of Object.entries(day.byProviderModel ?? {})) {
        if (config.modelStatistics?.[key]?.today === false) continue
        const n = rateTokens(row), gap = gaps(row.attempts)
        if (!n && !gap) continue
        // Mixed model rows don't retain per-class token counters. For a
        // zero amount only the model's billing assignment identifies its class.
        let kind
        if (row.cost) {
          if (row.apiCost === 0) kind = 'plan'
          else if (moneyCostOf(row) === row.cost) kind = 'api'
        } else {
          const i = key.indexOf(':')
          if (i > 0) kind = billingClassOfLocal(key.slice(0, i), key.slice(i + 1), config)
        }
        if (kind === 'plan') planTokens += n
        if (kind === 'api') apiTokens += n
        if (!row.cost || gap) {
          missing.add(kind)
          unattributed -= gap
        }
      }
      const hasPlan = day.cost > paid || planTokens > 0 || missing.has('plan')
      const mixed = hasPlan && (paid > 0 || apiTokens > 0 || missing.has('api'))
      const split = total === apiTokens + planTokens
      const preferPlan = split && planTokens !== apiTokens ? planTokens > apiTokens : plan > api
      const basis = !mixed ? hasPlan ? 'plan' : 'api' : selected || (preferPlan ? 'plan' : 'api')
      const tokens = !mixed || basis === 'total' ? total : !split ? null : basis === 'plan' ? planTokens : apiTokens
      const usd = basis === 'plan' ? plan : basis === 'api' ? api : full
      // A missing Plan price must not hide a complete API rate, or vice versa.
      const partial = unattributed > 0 || missing.has(undefined) || (basis === 'total' ? missing.size > 0 : missing.has(basis))
      const unit = !partial && tokens > 0 && usd > 0 ? usd / tokens * 1e6 : null
      const price = unit > 0 && Number.isFinite(unit) ? preciseMoney(unit, { ...config, decimals: Math.max(4, config.decimals ?? 0) }) : '—'
      const amount = partial && !usd ? '—' : preciseMoney(usd, config) + (partial ? ' + ?' : '')
      const label = basis === 'plan' ? 'Plan' : mixed && basis === 'api' ? 'API' : uiText(lang, '综合单价', 'Blended rate')
      const hint = tokens == null ? uiText(lang, '明细不足，无法拆分 API 和 Plan 的 Token。', 'Not enough detail to split API and Plan tokens.')
        : uiText(lang, '按同一计费口径的费用和 Token 用量折算，含按次费用。', 'Based on costs and tokens under the same billing method, including per-request charges.')
      return { basis, mixed, tokens, count: formatRateTokens(tokens, locale), label, price, amount, hint }
    }

    function TodayCard({ day, config, title, sub }) {
      const { label, price, amount, hint, mixed, count, basis } = todayRate(day, config, config.showTotalWithPlan ? 'total' : null)
      const scope = basis === 'plan' ? uiText(uiMode(resolveLocale(config)), 'Plan 等值', 'Plan equivalent') : label
      return el(Card, { title, value: amount, sub: mixed ? count + ' Token' : sub,
        breakdown: el('p', { className: 'cm-card-sub', title: hint }, scope + '  ' + price + ' / 1M Token') })
    }

    function todayDisplay(day, config, t) {
      const mode = config.sidebarTodayMetric ?? 'cost'
      const { count, label, amount, price, hint, mixed, basis } = todayRate(day, config)
      const tagged = mixed || basis === 'plan'
      const rate = label + ' ' + price + '/1M'
      const value = el('span', { className: 'cm-today-values', 'data-both': mode === 'both' },
        mode !== 'tokens' ? el('span', { 'data-cm-today': 'cost' }, tagged ? label + ' ' + amount : amount) : null,
        mode !== 'cost' ? el('span', { 'data-cm-today': 'tokens' },
          (mode === 'tokens' ? formatRateTokens(rateTokens(day), resolveLocale(config)) : count) + ' ' + t('tokensUnit')) : null,
        mode !== 'tokens' && price !== '—' && el('span', { 'data-cm-unit-price': '', title: rate + ' · ' + hint },
          mode === 'both' || tagged ? price + '/1M' : rate))
      return { value, basis, mixed, hint: ' · ' + rate + ' · ' + hint }
    }
    const sidebarTodayValue = (day, config, t) => todayDisplay(day, config, t).value
