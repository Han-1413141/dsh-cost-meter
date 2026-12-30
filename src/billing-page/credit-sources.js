    const scnetRates = /* SCNET_RATES */ {}
    const validCredit = value => Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER

    // A quota reading is only a denominator. Its numerator must describe
    // the same window. Account-wide readings stay separate from DSH samples.
    function quotaReferences(state, { codingPlanWindowLabel, planProviderLabelOf }, t) {
      const now = Date.now(), samples = []
      const fresh = (at, minutes = 15) => Number.isFinite(at) && at > 0 && at <= now &&
        now - at <= Math.max(1, minutes) * 60000
      const eligible = (row, minutes) => row?.status === 'ok' && fresh(row.fetchedAt, minutes)
      const add = (name, credits, stats) => {
        if (!validCredit(credits)) return
        const match = stats?.localCost > 0 && stats.localTokens > 0
        samples.push({ name, credits, ...(match ? { usd: stats.localCost, tokens: stats.localTokens } : {}) })
      }
      for (const [id, plan] of Object.entries(state.codingPlans ?? {})) {
        if (!plan?.enabled || plan.display === 'off') continue
        const accounts = [plan, ...(plan.accountQuotas ?? [])]
        for (const [index, row] of accounts.entries()) {
          if (!eligible(row, plan.refreshMinutes)) continue
          const title = planProviderLabelOf(id, t) + (accounts.length > 1 ? ' · ' + (row.accountLabel || '#' + (index + 1)) : '')
          const windows = row.windows ?? {}
          for (const [key, win] of Object.entries(windows)) {
            if (!validCredit(win?.creditUsed) || win.unlimited) continue
            const end = Date.parse(win.resetsAt)
            if (win.resetsAt && !(end > now)) continue
            const period = win.creditPeriodUnknown ? ' · ' + (end ? new Date(end).toLocaleString() : '#' + (Object.keys(windows).indexOf(key) + 1))
              : key === 'quota' ? '' : ' · ' + codingPlanWindowLabel(key, t)
            // planStats aggregates one provider per canonical window. Duplicate
            // windows, multiple accounts and unknown cycle starts cannot match.
            const stats = state.planStats?.providers?.[id]?.windows?.[key]
            const group = state.config.queryAccounts?.['codingPlans.' + id]
            const sameWindow = accounts.length === 1 && !group?.accounts?.length && !win.creditPeriodUnknown &&
              ['zai', 'opendesign'].includes(id) &&
              ['fiveHour', 'weekly'].includes(key) && end > now && !Object.keys(windows).some(k => k.startsWith(key + '_')) &&
              stats?.matchedCredits === win.creditUsed && stats.resetsAt === win.resetsAt &&
              stats.percent === win.percent && state.planStats.generatedAt >= row.fetchedAt
            add(title + period, win.creditUsed, sameWindow ? stats : null)
          }
        }
        if (id === 'trae' && eligible(plan, plan.refreshMinutes) && !plan.trae?.incomplete) {
          for (const edition of plan.trae?.editions ?? []) {
            if (!edition.creditsFailed && !edition.creditsUnavailable && edition.accountCount === 1)
              add('Trae · ' + edition.panel, edition.credits?.consumed)
          }
        }
      }
      for (const source of state.gatewayQuotas ?? []) {
        const cfg = state.config.gatewayQuotas?.sources?.find(item => item.id === source.id)
        if (!cfg?.enabled || cfg.display === 'off' || cfg.settingsHidden ||
          !eligible(source, cfg.refreshMinutes) || !['magpie', 'cliproxyapi'].includes(source.type)) continue
        for (const [i, account] of (source.accounts ?? []).entries()) {
          if (account.status !== 'ok' || cfg?.hiddenAccountIds?.includes(account.id)) continue
          if (source.type === 'magpie' && (cfg.countDisplay === 'totalRemaining' || account.id?.startsWith('merged:'))) continue
          const title = [source.label || source.type, account.provider, '#' + (i + 1)].join(' · ')
          const pool = account.credits
          if (pool?.fetchedAt && !fresh(Date.parse(pool.fetchedAt), cfg.refreshMinutes)) continue
          const windows = (account.windows ?? []).filter(win => win.scope === 'credits')
          const visible = windows.filter(win => !cfg.hiddenWindows?.includes(win.id) &&
            (!win.resetsAt || Date.parse(win.resetsAt) > now))
          // A gateway refresh does not renew the upstream balance. An
          // aggregate may include hidden or expired component windows.
          const expiredPack = pool?.packages?.some(pack => pack.resetsAt && !(Date.parse(pack.resetsAt) > now))
          if (!expiredPack && !cfg.hiddenWindows?.length && windows.length === visible.length &&
            /^(credits?|积分)$/i.test(pool?.unit) && validCredit(pool.used)) {
            add(title, pool.used)
          } else {
            for (const win of visible) add(title + ' · ' + win.label, win.creditUsed)
          }
        }
      }
      return samples
    }

    // A gateway can serve distinct plans. Reuse the same model assignments
    // and routed provider rules as the rest of the client for every source.
    function planSamples(state, detail, helpers, text, t, stale) {
      const { displayCostOf, rateTokens, planProviderIdOfLocal } = helpers
      const { scnetModelCredits, scnetCanonModelId, qwenCreditRateLookup } = helpers.creditMath()
      const { config } = state
      const samples = []
      const qwen = qwenCreditRateLookup(config.codingPlans?.qwen)
      const add = (groups, provider, model, usd, tokens, usage) => {
        const assigned = helpers.sessionPlanIdOf({ next: { provider, model } }, config, state)
        const bound = config.codingPlans?.qwen?.localAccounts?.some(a => a.enabled && a.provider === provider)
        const plan = assigned ?? (bound ? 'qwen' : null)
        const group = plan && plan !== provider ? provider + ' / ' + plan : provider
        const sample = groups.get(group) ?? { usd: 0, tokens: 0, credits: 0 }
        sample.usd += usd
        sample.tokens = tokens == null || sample.tokens == null ? null : sample.tokens + tokens
        // Local estimates come from the same usage rows as the amount.
        // Never scale a day or session by a whole account's credit balance.
        if (tokens == null || tokens === 0 && usd > 0) sample.credits = NaN
        else if (tokens > 0) {
          let rate
          if (plan === 'qwen') rate = qwen(scnetCanonModelId(model))
          if (plan === 'scnet') {
            const parts = model.normalize('NFKC').split('/')
            const route = parts.at(-2)
            const id = route && (route === provider || planProviderIdOfLocal(route, config) === 'scnet') ? parts.at(-1) : model
            const key = scnetCanonModelId(id)
            if (Object.hasOwn(scnetRates, key)) rate = scnetRates[key]
          }
          sample.credits += rate ? scnetModelCredits(usage, rate) : NaN
        }
        groups.set(group, sample)
      }
      const append = (name, groups) => {
        for (const [group, sample] of groups) if (sample.usd > 0 && Number.isFinite(sample.usd)) {
          const { usd, tokens, credits } = sample
          const estimate = validCredit(credits) && tokens > 0 ? { credits, estimated: true } : {}
          samples.push({ name: name + ' · ' + group, usd, tokens, ...estimate })
        }
      }
      const gaps = row => [row.attempts?.unknown ?? 0, row.attempts?.failed?.unpriced ?? 0, row.attempts?.retried?.unpriced ?? 0]
      const ledger = (record, scope, name) => {
        if (!record || stale) return
        const groups = new Map(), missing = gaps(record)
        const total = { ...config, showTotalWithPlan: true }, api = { ...config, showTotalWithPlan: false }
        for (const [key, row] of Object.entries(record.byProviderModel ?? {})) {
          const split = key.indexOf(':')
          if (split < 1 || config.modelStatistics?.[key]?.[scope] === false) continue
          const failures = gaps(row)
          failures.forEach((n, i) => { missing[i] -= n })
          // Some successful unpriced calls have no attempt marker. Avoid
          // offering a partial equivalent for the same provider and plan.
          const uncertain = failures.some(Boolean) || (!row.cost && (row.input || row.cacheRead || row.cacheWrite || row.output))
          if (!uncertain && !(row.cost > row.apiCost)) continue
          const plan = displayCostOf(row, total) - displayCostOf(row, api)
          // A mixed model still has a known Plan equivalent. Its combined
          // token count cannot be used for a plan-only extrapolation.
          const tokens = rateTokens(row)
          add(groups, key.slice(0, split), key.slice(split + 1), !uncertain && plan > 0 ? plan : NaN,
            row.apiCost === 0 && tokens > 0 ? tokens : null, row)
        }
        // An unattributed gap could belong to any plan in this period.
        if (!missing.some(n => n > 0)) append(name, groups)
      }
      if (!config.hideTodayCost) ledger(state.today, 'today', text('今日', 'Today'))
      ledger(state.month, 'summary', text('本月', 'This month'))
      if (detail && !detail.attempts?.unknown && !detail.recorded.attempts?.unknown) {
        const groups = new Map()
        for (const row of detail.rows) if (row.plan) {
          const measured = ['input', 'cacheRead', 'cacheWrite', 'output'].includes(row.bucket)
          add(groups, row.provider, row.model, row.priced ? row.cost : NaN,
            measured ? row.tokens : 0, { [row.bucket]: row.tokens })
        }
        append(text('本会话', 'This conversation'), groups)
      }
      const quota = stale ? [] : quotaReferences(state, helpers, t)
      // Prefer a ready-to-use quota window, then a full local estimate.
      return [...quota.filter(row => row.usd), ...samples.filter(row => row.estimated),
        ...quota.filter(row => !row.usd), ...samples.filter(row => !row.estimated)]
    }
