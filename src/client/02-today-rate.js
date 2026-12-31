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
      const apiConfig = { ...config, showTotalWithPlan: false }
      const fullConfig = { ...config, showTotalWithPlan: true }
      const gaps = a => (a?.unknown ?? 0) + (a?.failed?.unpriced ?? 0) + (a?.retried?.unpriced ?? 0)
      let unattributed = gaps(day.attempts)
      const missing = new Set()
      let apiTokens = 0, planTokens = 0
      let excluded = 0, apiRecorded = false, planRecorded = false, planSubtotal = 0
      for (const [key, row] of Object.entries(day.byProviderModel ?? {})) {
        if (config.modelStatistics?.[key]?.today === false) {
          excluded += row.cost || 0
          continue
        }
        const metered = moneyCostOf(row)
        if (metered > 0) apiRecorded = true
        if (row.cost > metered) {
          planRecorded = true
          planSubtotal += displayCostOf(row, fullConfig) - displayCostOf(row, apiConfig)
        }
        const n = rateTokens(row), gap = gaps(row.attempts)
        if (!n && !gap) continue
        // Mixed model rows don't retain per-class token counters. For a
        // zero amount only the model's billing assignment identifies its class.
        let kind
        if (row.cost) {
          if (row.apiCost === 0) kind = 'plan'
          else if (metered === row.cost) kind = 'api'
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
      // Exclusions subtract grouped amounts from per-call totals. Ignore only
      // subtraction noise, never a real charge in a retained model bucket.
      // Grouped and per-call sums can differ by many ULPs after a long day.
      const tolerance = ((day.cost || 0) + excluded) * 1e-10
      const noise = excluded ? tolerance : 0
      const paidUsage = paid > (apiRecorded ? 0 : noise)
      const planUsage = day.cost - paid > (planRecorded ? 0 : noise)
      const api = excluded && !paidUsage ? 0 : displayCostOf(day, apiConfig)
      const full = displayCostOf(day, fullConfig)
      const difference = excluded && !planUsage ? 0 : Math.max(0, full - api)
      // Prefer the independent Plan subtotal at rounding boundaries. Older
      // ledgers can have incomplete buckets, so require agreement with the day.
      const plan = planSubtotal > 0 && Math.abs(planSubtotal - difference) <= tolerance ? planSubtotal : difference
      // A failed request with no receipt does not establish Plan usage.
      const hasPlan = planUsage || planTokens > 0
      const mixed = hasPlan && (paidUsage || apiTokens > 0 || missing.has('api'))
      const split = total === apiTokens + planTokens
      const preferPlan = split && planTokens !== apiTokens ? planTokens > apiTokens : plan > api
      const basis = !mixed ? hasPlan ? 'plan' : 'api' : selected || (preferPlan ? 'plan' : 'api')
      const tokens = !mixed || basis === 'total' ? total : !split ? null : basis === 'plan' ? planTokens : apiTokens
      const usd = basis === 'plan' ? plan : basis === 'api' ? api : full
      // A missing Plan price must not hide a complete API rate, or vice versa.
      const incomplete = kind => unattributed > 0 || missing.has(undefined) || (kind === 'total' ? missing.size > 0 : missing.has(kind))
      const hasGaps = incomplete('total')
      const partial = !paidUsage && !hasPlan ? hasGaps : incomplete(basis)
      const unit = !partial && tokens > 0 && usd > 0 ? usd / tokens * 1e6 : null
      const price = unit > 0 && Number.isFinite(unit) ? preciseMoney(unit, { ...config, decimals: Math.max(4, config.decimals ?? 0) }) : '—'
      const amount = partial && !usd ? '—' : preciseMoney(usd, config)
      const label = basis === 'plan' ? uiText(lang, 'Plan 等值', 'Plan equivalent') : mixed && basis === 'api' ? 'API' : uiText(lang, '综合单价', 'Blended rate')
      const hint = tokens == null ? uiText(lang, '明细不足，无法拆分 API 和 Plan 的 Token。', 'Not enough detail to split API and Plan tokens.')
        : uiText(lang, '按同一计费口径的费用和 Token 用量折算，含按次费用。', 'Based on costs and tokens under the same billing method, including per-request charges.')
      return { basis, mixed, partial, tokens, count: formatRateTokens(tokens, locale), label, price, amount, hint,
        hasGaps, api: !api && (mixed || partial) ? '—' : preciseMoney(api, config),
        plan: plan ? sidebarPlanMoney(plan, config) : '—' }
    }

    function TodayCard({ day, config, title, sub }) {
      const { label, price, amount, hint, mixed, basis, api, plan } = todayRate(day, config, 'total')
      const detail = mixed ? uiText(uiMode(resolveLocale(config)), 'Plan 等值', 'Plan equivalent') + ' ' + plan + ' · ' : ''
      return el(Card, { title, sub, value: mixed && !config.showTotalWithPlan ? 'API ' + api : basis === 'plan' ? plan : amount,
        breakdown: el('p', { className: 'cm-card-sub', title: hint }, detail + label + '  ' + price + ' / 1M Token') })
    }

    function sidebarPlanMoney(usd, config) {
      const symbol = config.symbol || '$'
      const rate = config.exchangeRate || 1
      const shown = usd * rate
      if (!Number.isFinite(shown)) return '—'
      // Totals and request buckets accumulate in different orders. Strip drift
      // beyond the supported ten display decimals before rounding half cents.
      const text = planAmountText(shown.toFixed(10), 2, false)
      return usd > 0 && text === '0.00' ? '<' + symbol + '0.01' : symbol + text
    }

    function sidebarTokens(n, config) {
      if (n == null) return '—'
      const scaled = (unit, suffix) => Math.round(n / (unit / 10)) / 10 + suffix
      // Promote at the rounding boundary instead of displaying 1000K or 1000M.
      if (config.sidebarTokenUnit === 'chinese') {
        const traditional = localeCode(config) === 'zh-TW'
        return n >= 99999500 ? scaled(1e8, traditional ? ' 億' : ' 亿')
          : n >= 1e4 ? scaled(1e4, traditional ? ' 萬' : ' 万') : String(n)
      }
      return n >= 999950000 ? scaled(1e9, 'B') : n >= 999950 ? scaled(1e6, 'M') : n >= 1e3 ? scaled(1e3, 'K') : String(n)
    }

    function todayDisplay(day, config, t) {
      const mode = config.sidebarTodayMetric ?? 'both'
      const fields = config.sidebarTodayFields
      const on = key => fields?.length ? fields.includes(key) : key !== 'rate' && mode !== (key === 'tokens' ? 'cost' : 'tokens')
      const apiOn = on('api'), planOn = on('plan'), tokensOn = on('tokens')
      // Visibility does not change the day's usage. A Plan can supply all
      // tokens while API spending consists entirely of per-request fees.
      const { tokens, api, plan, price, hint, basis } = todayRate(day, config, 'total')
      const money = apiOn && basis !== 'plan', equivalent = planOn && basis !== 'api'
      const cost = money || equivalent
      const rateLabel = uiText(uiMode(resolveLocale(config)), '综合单价', 'Blended rate')
      const rate = price !== '—' ? rateLabel + ' ' + price + '/1M' : ''
      const showRate = on('rate') && !!rate
      const detail = rate ? rate + ' · ' + hint : ''
      const planLabel = uiText(uiMode(resolveLocale(config)), 'Plan 等值', 'Plan equivalent') + ' '
      const planValue = equivalent && el(Fragment, null, planLabel, el('span', null, plan))
      const long = money ? api.length > 9 : equivalent && planLabel.length + plan.length > 16
      // Keep the top row stable as the first Plan call arrives or the user
      // hides the estimate. Long API amounts still get room above the tokens.
      const rows = money ? equivalent || tokensOn : equivalent && tokensOn && !showRate
      const value = (tokensOn || cost || showRate) && el('span', { className: 'cm-today-values', 'data-both': tokensOn && cost,
        'data-long': long || undefined, 'data-daily-rows': rows || undefined },
        cost && el('span', { 'data-cm-today': 'cost', 'data-cm-amount': money ? 'api' : 'plan', title: config.sidebarSimple && !config.sidebarTodayBalanceInline ? detail : undefined }, money ? api : planValue),
        tokensOn && el('span', { 'data-cm-today': 'tokens', title: tokens == null ? hint : String(tokens) }, sidebarTokens(tokens, config) + ' ' + t('tokensUnit')),
        money && equivalent && el('span', { className: 'cm-today-plan', 'data-cm-amount': 'plan' }, planValue),
        showRate && el('span', { 'data-cm-unit-price': tokensOn ? rateLabel : '', title: detail }, tokensOn || basis === 'plan' && equivalent ? price + '/1M' : rate))
      // The icon share follows the visible amount(s), independently of tokens.
      return { value, basis: money && equivalent ? 'total' : money ? 'api' : 'plan', cost,
        mixed: money && equivalent, hint: (cost || showRate) && detail ? ' · ' + detail : '' }
    }
