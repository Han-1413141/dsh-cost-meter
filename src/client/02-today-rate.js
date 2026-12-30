    // The day has one token count across API and subscription traffic.
    // In API-only mode the ratio is a share of API spend across that total.
    function todayRate(day = {}, config) {
      const locale = resolveLocale(config), lang = uiMode(locale)
      const tokens = billedInput(day) + (day.output ?? 0)
      const chinese = (locale.id ?? locale).startsWith('zh')
      const count = chinese && tokens >= 99999950 ? +(tokens / 1e8).toFixed(2) + (locale === 'zh' ? ' 亿' : ' 億')
        : chinese && tokens >= 1e4 ? +(tokens / 1e4).toFixed(2) + (locale === 'zh' ? ' 万' : ' 萬')
        : formatTokens(tokens)
      const amount = displayCostOf(day, config)
      const shared = !config.showTotalWithPlan && day.apiCost < day.cost
      const attempts = day.attempts
      // A positive aggregate can include another model with missing prices.
      // The ledger cannot always distinguish zero-rated from unpriced usage.
      const partial = !!(attempts?.unknown || attempts?.failed?.unpriced || attempts?.retried?.unpriced)
        || Object.entries(day.byProviderModel ?? {}).some(([key, row]) => config.modelStatistics?.[key]?.today !== false
          && !row.cost && (billedInput(row) || row.output))
      const unit = !partial && tokens > 0 && amount > 0 ? amount / tokens * 1e6 : null
      const label = shared ? uiText(lang, 'API 分摊', 'API share') : uiText(lang, '综合单价', 'Blended rate')
      const price = unit > 0 && Number.isFinite(unit) ? preciseMoney(unit, { ...config, decimals: Math.max(4, config.decimals ?? 0) }) : '—'
      const booked = ledgerMoney(day, config)
      return { tokens, count, label, price, shared, amount: booked + (partial && booked !== '—' ? ' + ?' : ''),
        hint: shared ? uiText(lang, '仅将 API 费用分摊到全部 Token，含套餐用量。', 'API costs spread across all tokens, including plan usage.')
          : uiText(lang, '按今日已记费用和全部 Token 折算，含按次费用。', 'Based on all tokens and recorded costs today, including per-request charges.') }
    }

    function TodayRate({ day, config }) {
      const { label, price, hint } = todayRate(day, config)
      return el('p', { className: 'cm-card-sub', title: hint }, label + '  ' + price + ' / 1M Token')
    }

    function todayDisplay(day, config, t) {
      const mode = config.sidebarTodayMetric ?? 'cost'
      const { count, label, amount, price, hint, shared } = todayRate(day, config)
      const rate = label + ' ' + price + '/1M'
      const value = el('span', { className: 'cm-today-values', 'data-both': mode === 'both' },
        mode !== 'tokens' ? el('span', { 'data-cm-today': 'cost' }, amount) : null,
        mode !== 'cost' ? el('span', { 'data-cm-today': 'tokens' }, count + ' ' + t('tokensUnit')) : null,
        mode !== 'tokens' && price !== '—' && el('span', { 'data-cm-unit-price': '', title: rate + ' · ' + hint },
          mode === 'both' && !shared ? price + '/1M' : rate))
      return { value, hint: ' · ' + rate + ' · ' + hint }
    }
    const sidebarTodayValue = (day, config, t) => todayDisplay(day, config, t).value
