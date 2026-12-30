// A read-only view of the local day and the selected conversation.
// Session totals use the complete snapshot. The trace, turn groups and individual records have explicit pages.
window.__ModuleLoader__.load({
  id: 'dsh-cost-meter', chunk: 'client.billing-page.js',
  factory: (require, defineStyles) => {
    const React = require('react')
    const { createElement: el, Fragment, useState, useId, useEffect, useRef } = React
    const css = 'BILLING_STYLE_SOURCE'
    const sheet = defineStyles?.(() => css)
    const logos = /* ICON_LOGOS_SOURCE */ {}
    const pageSize = 50, turnPageSize = 25
    const paths = {
      copy: 'M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2M9 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2Z',
      check: 'm4 12 5 5L20 6',
      calculator: 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM8 6h8v2H8zM8 12h.1m3.9 0h.1m3.9 0h.1M8 15h.1m3.9 0h.1m3.9 0v3M8 18h.1m3.9 0h.1',
      agents: 'M15 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM21.5 21v-2a4 4 0 0 0-3.2-3.9M16 3.5a3.5 3.5 0 0 1 0 7',
      receipt: 'M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6m-6 5h4',
      tokens: 'm12 3 10 5-10 5L2 8l10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
      refresh: 'M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6m-5 4a8 8 0 0 0 14 5l3-3m0 6v-6h-6',
      next: 'm9 6 6 6-6 6', prev: 'm15 6-6 6 6 6',
      chart: 'M3 17 9 11l4 4 8-9m-6 0h6v6',
      map: 'M3 4h18v16H3zM11 4v16M11 11h10',
      expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
      pie: 'M10 3a9 9 0 1 0 11 11H10V3ZM14 3v7h7a9 9 0 0 0-7-7Z',
      cube: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10',
      calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18',
    }
    const icon = (name, size = 16) => el('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, el('path', { d: paths[name] }))
    const heading = (name, title) => el('h3', { className: 'cm-bill-heading' }, icon(name, 15), title)
    const action = (props, ...children) => el('button', { type: 'button', ...props }, ...children)
    function segment(label, options, selected, choose) {
      return el('div', { role: 'group', className: 'cm-bill-switch', 'aria-label': label }, ...options.map(([value, caption]) =>
        action({ key: String(value), 'aria-pressed': selected === value, onClick: () => choose(value) }, caption)))
    }
    const brands = {
      deepseek: 'deepseek', 'deepseek-official': 'deepseek', 'deepseek-account': 'deepseek',
      anthropic: 'claude', openai: 'openai', kimi: 'kimi', moonshot: 'kimi', qwen: 'qwen',
      zai: 'zai', minimax: 'minimax', openrouter: 'openrouter', siliconflow: 'siliconcloud',
    }
    function modelMark(provider) {
      const brand = Object.hasOwn(brands, provider) ? brands[provider] : null
      const logo = brand && logos[brand]
      return el('span', { className: 'cm-bill-logo', 'data-brand': brand, 'aria-hidden': true },
        logo ? el('svg', { viewBox: logo.viewBox, fill: 'currentColor', fillRule: logo.fillRule, width: 16, height: 16 },
          ...logo.paths.map((path, key) => el('path', { ...path, key }))) : icon('cube', 18))
    }
    const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0)
    const usage = rows => {
      const values = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
      for (const row of rows) if (Object.hasOwn(values, row.bucket)) values[row.bucket] += row.tokens
      // Reasoning tokens are already included in output. Search/fetch are requests.
      const inputs = values.input + values.cacheRead + values.cacheWrite
      return { ...values, inputs, tokens: inputs + values.output }
    }
    const partial = (value, missing, money, text) => missing
      ? value > 0 ? money(value) + ' + ?' : text('未定价', 'Unpriced')
      : money(value)
    const changed = (a, b) => Math.abs(a - b) > Math.max(1e-10, Math.abs(b) * 1e-8)
    const tokenCount = part => part.key === 'reasoning' ? 0 : part.tokens
    function partsOf(rows, names) {
      return Object.keys(names).map(key => {
        const matches = rows.filter(row => row.bucket === key)
        return { key, name: names[key], tokens: sum(matches, 'tokens'), cost: sum(matches, 'cost'),
          requests: matches.reduce((n, row) => n + (row.requests ?? 0), 0), missing: matches.some(row => !row.priced) }
      }).filter(row => row.cost || row.missing || (row.key !== 'reasoning' && (row.tokens || row.requests)))
    }

    function DailySummary({ day, config, locale, text, todayRate, t, stale, calculator, selected, select }) {
      // The day's selection is local to this summary. Keep automatic mode
      // live when a new call changes which class has the most usage.
      const quote = todayRate(day, config, selected)
      const [copied, setCopied] = useState('')
      useEffect(() => {
        if (copied !== 'ok') return
        const timer = setTimeout(() => setCopied(''), 1800)
        return () => clearTimeout(timer)
      }, [copied])
      const zh = (locale.id ?? locale).startsWith('zh')
      const { basis, mixed, price, amount: cost, tokens, count, hint } = quote
      const volume = count + (zh ? ' Token' : ' tokens')
      const scope = stale ? t('rpcSyncFailed') : text('今日', 'Today') + ' · DSH'
      const types = { api: text('API 费用', 'API cost'), plan: text('Plan 等值', 'Plan equivalent'),
        total: text('API + Plan 等值', 'API + Plan equivalent') }
      const type = types[basis], label = text('综合单价', 'Blended rate')
      const selector = mixed && !stale ? el('select', { className: 'cm-bill-day-basis', value: selected,
        'aria-label': text('今日', 'Today') + ' · ' + text('计费口径', 'Cost basis'),
        onChange: event => { select(event.target.value); setCopied('') } },
        el('option', { value: '' }, text('自动', 'Auto') + (!selected ? ' · ' + type : '')),
        ...Object.entries(types).map(([value, title]) => el('option', { key: value, value }, title))) : type
      const divisor = zh ? locale === 'zh' ? '百万 Token' : '百萬 Token' : '1M tokens'
      const summary = [scope, day.date, type + ' ' + cost, volume, label + ' ' + price + ' / ' + divisor, hint].filter(Boolean).join(' · ')
      useEffect(() => { setCopied('') }, [summary])
      const copy = async () => {
        // Never include session names, providers, balances or account details.
        try { await navigator.clipboard.writeText(summary); setCopied('ok') }
        catch { setCopied('manual') }
      }
      const copyLabel = copied === 'ok' ? text('已复制', 'Copied') : text('复制今日摘要', 'Copy today’s summary')
      return el('section', { className: 'cm-bill-today', 'aria-label': scope },
        el('span', { className: 'cm-bill-day', role: stale ? 'alert' : undefined }, icon('calendar', 15), scope,
          day.date && el('time', { dateTime: day.date }, day.date)),
        el('div', { className: 'cm-bill-totals' },
          el('span', null, selector, el('bdi', null, cost)),
          el('span', { title: tokens == null ? hint : tokens.toLocaleString() + ' tokens' }, el('bdi', null, count), zh ? 'Token' : 'tokens'),
          el('span', { title: hint, className: 'cm-bill-rate' }, label,
            el('bdi', null, price), '/ ' + divisor)),
        el('div', { className: 'cm-bill-day-actions' },
          !stale && action({ className: 'cm-bill-copy', title: copyLabel, 'aria-label': copyLabel, onClick: copy },
            icon(copied === 'ok' ? 'check' : 'copy', 15)),
          calculator),
        tokens == null && el('span', { className: 'cm-bill-day-incomplete' }, hint),
        !stale && copied === 'manual' && el('div', { className: 'cm-bill-manual-copy', role: 'status' },
          text('请选中摘要手动复制。', 'Select the summary and copy it manually.'),
          el('input', { value: summary, readOnly: true, 'aria-label': copyLabel, onFocus: event => event.target.select() })))
    }

    // A gateway can serve distinct plans. Reuse the same model assignments
    // and routed provider rules as the rest of the client for every source.
    function planSamples(state, detail, displayCostOf, rateTokens, planProviderIdOfLocal, text, stale) {
      const { config } = state
      const samples = []
      const groupOf = (provider, model) => {
        const plan = planProviderIdOfLocal(provider, config, model)
        return plan && plan !== provider ? provider + ' / ' + plan : provider
      }
      const add = (groups, group, usd, tokens) => {
        const sample = groups.get(group) ?? { usd: 0, tokens: 0 }
        sample.usd += usd
        sample.tokens = tokens == null || sample.tokens == null ? null : sample.tokens + tokens
        groups.set(group, sample)
      }
      const append = (name, groups) => {
        for (const [group, sample] of groups) if (sample.usd > 0 && Number.isFinite(sample.usd)) {
          samples.push({ name: name + ' · ' + group, ...sample })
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
          const group = groupOf(key.slice(0, split), key.slice(split + 1))
          const plan = displayCostOf(row, total) - displayCostOf(row, api)
          // A mixed model still has a known Plan equivalent. Its combined
          // token count cannot be used for a plan-only extrapolation.
          const tokens = rateTokens(row)
          add(groups, group, !uncertain && plan > 0 ? plan : NaN, row.apiCost === 0 && tokens > 0 ? tokens : null)
        }
        // An unattributed gap could belong to any plan in this period.
        if (!missing.some(n => n > 0)) append(name, groups)
      }
      if (!config.hideTodayCost) ledger(state.today, 'today', text('今日', 'Today'))
      ledger(state.month, 'summary', text('本月', 'This month'))
      if (detail && !detail.attempts?.unknown && !detail.recorded.attempts?.unknown) {
        const groups = new Map()
        for (const row of detail.rows) if (row.plan) {
          const group = groupOf(row.provider, row.model)
          add(groups, group, row.priced ? row.cost : NaN,
            ['input', 'cacheRead', 'cacheWrite', 'output'].includes(row.bucket) ? row.tokens : 0)
        }
        append(text('本会话', 'This conversation'), groups)
      }
      return samples
    }

    function positiveNumber(value) {
      const n = Number(value)
      return /^(?:[0-9]+\.?[0-9]*|\.[0-9]+)$/.test(value) && n > 0 && Number.isFinite(n) ? n : null
    }

    function CreditCalculator({ samples, config, text, money, tokenText }) {
      const [source, selectSource] = useState('0')
      const [manual, setManual] = useState('')
      const [manualTokens, setManualTokens] = useState('')
      const [spent, setSpent] = useState('')
      const [direction, setDirection] = useState('credits')
      const [target, setTarget] = useState('1000')
      const sample = samples[Number(source)]
      const currency = config.currency || config.symbol || 'USD'
      const scale = Number.isFinite(config.exchangeRate) && config.exchangeRate > 0 ? config.exchangeRate : 1
      const credits = text('积分', 'Credits'), amount = text('金额', 'Amount')
      const forward = direction === 'credits'
      const value = sample ? sample.usd * scale : positiveNumber(manual)
      const used = positiveNumber(spent), quantity = positiveNumber(target)
      const perCredit = value && used ? value / used : null
      const result = perCredit && quantity ? forward ? quantity * perCredit : quantity / perCredit : null
      const valid = n => n > 0 && Number.isFinite(n)
      const tokenNumber = raw => Number.isSafeInteger(positiveNumber(raw)) ? Number(raw) : null
      const tokens = sample?.tokens || tokenNumber(manualTokens)
      const tokenEstimate = valid(result) && tokens ? tokens * (forward ? quantity / used : quantity / value) : null
      const hasEstimate = valid(tokenEstimate) && tokenEstimate <= Number.MAX_SAFE_INTEGER
      const usageText = n => valid(n) && n <= Number.MAX_SAFE_INTEGER ? (n < 1 ? '<1' : tokenText(Math.round(n))) + ' Token' : '—'
      const currencyText = n => valid(n) && valid(n / scale) ? money(n / scale) : '—'
      const countText = n => valid(n) ? Number(n.toPrecision(8)).toString() + ' ' + credits : '—'
      const invalid = text('请输入大于 0 的数。', 'Enter a number greater than 0.')
      const field = (label, raw, change, placeholder, parse = positiveNumber) => {
        const bad = raw !== '' && !parse(raw)
        return el('label', null, label,
          el('input', { dir: 'ltr', type: 'text', inputMode: parse === tokenNumber ? 'numeric' : 'decimal', placeholder, value: raw, autoComplete: 'off',
            'aria-invalid': !!bad, onChange: event => change(event.target.value.trim()) }),
          bad && el('small', { role: 'alert' }, parse === tokenNumber ? text('请输入正整数。', 'Enter a positive whole number.') : invalid))
      }
      const basis = text('换算基准', 'Reference')
      const plan = text('Plan 等值', 'Plan equivalent') + ' (' + currency + ')'
      return el('div', { className: 'cm-bill-credits' },
        el('label', null, basis,
          el('select', { value: source, onChange: event => { selectSource(event.target.value); setSpent(''); setManualTokens('') } },
            ...samples.map((row, index) => el('option', { key: index, value: index }, row.name)),
            el('option', { value: samples.length }, text('手动输入', 'Enter manually')))),
        el('div', { className: 'cm-credit-pair' },
          sample ? el('label', null, plan, el('input', { dir: 'ltr', readOnly: true, value: money(sample.usd), title: money(sample.usd, true) }))
            : field(plan, manual, setManual, '0.00'),
          field(text('已用积分', 'Credits used'), spent, setSpent, '0')),
        sample?.tokens ? el('div', { className: 'cm-credit-reference' }, text('Token 用量', 'Token usage'),
          el('bdi', { title: tokens.toLocaleString() }, usageText(tokens)))
          : field(text('Token 用量（可选）', 'Token usage (optional)'), manualTokens, setManualTokens, '1000000', tokenNumber),
        el('div', { className: 'cm-credit-rate' }, text('每积分等值', 'Value per credit'),
          el('bdi', null, currencyText(perCredit))),
        segment(text('积分换算', 'Credit conversion'), [['credits', credits + ' → ' + amount], ['money', amount + ' → ' + credits]], direction,
          next => { if (next !== direction) { setDirection(next); setTarget(next === 'credits' ? '1000' : '1') } }),
        el('div', { className: 'cm-credit-pair cm-credit-estimate' },
          field(forward ? text('试算积分', 'Credits to convert') : text('试算金额', 'Amount to convert') + ' (' + currency + ')', target, setTarget, '0'),
          el('div', { 'aria-live': 'polite' }, forward ? text('Plan 等值', 'Plan equivalent') : credits,
            el('output', { dir: 'ltr' }, forward ? currencyText(result) : countText(result)),
            el('bdi', { className: 'cm-credit-tokens', title: hasEstimate ? tokenEstimate.toLocaleString() : undefined },
              hasEstimate ? '≈ ' + usageText(tokenEstimate) : '— Token'))),
        el('p', null, text('请使用同一套餐、同一时段的积分和 Plan 等值金额。结果仅供估算，不会扣费。',
          'Use credits and Plan equivalent from the same plan and period. This estimate does not incur a charge.')))
    }

    function otherLedgerCost(detail, basis, money, text) {
      if (basis === 'total') return ''
      const other = recordedAmount(detail.recorded, basis === 'plan' ? 'api' : 'plan')
      if (!other) return ''
      return (basis === 'plan' ? text('另有 API 费用 ', 'Also recorded API costs ') : text('另有 Plan 等值 ', 'Also recorded Plan equivalent ')) + money(other)
    }

    function Summary({ detail, basis, automatic, text, money, formatTokens, missing, history, sessionId, feeShare, enabled, ledgerMembers }) {
      const { inputs, cacheRead, output, tokens } = usage(detail.rows)
      const plan = Math.max(0, detail.cost - detail.apiCost)
      const hasPlan = plan > 0 || detail.rows.some(row => row.plan)
      const hasApi = detail.apiCost > 0 || detail.rows.some(row => !row.plan)
      const label = hasPlan ? hasApi ? text('API + Plan 等值', 'API + Plan equivalent') : text('Plan 等值', 'Plan equivalent') : text('API 费用', 'API cost')
      const other = otherLedgerCost(detail, basis, money, text)
      const actors = history?.hierarchy.filter(row => row.id !== sessionId && row.ownCalls > 0)
      const share = actors && sum(actors, 'ownCost')
      const unpriced = actors?.some(ownMissing)
      const metric = (title, value, hint, extra = '') => el('div', { className: 'cm-bill-metric' },
        el('span', null, title), el('strong', { className: extra, dir: 'ltr', title: String(value) }, value),
        el('small', { title: hint }, hint))
      const compact = (amount, total) => total ? feeShare(amount, total) : '—'
      const priced = !missing && detail.totalCalls
      return el('section', { className: 'cm-bill-summary' },
        metric(label, missing && !detail.cost ? '—' : money(detail.cost) + (missing ? ' + ?' : ''),
          missing ? text('仅显示已知费用', 'Known costs only') : hasPlan && hasApi
            ? 'API ' + money(detail.apiCost) + ' · Plan ' + money(plan)
            : (!automatic && other) || text('按本对话调用日志估算', 'Estimated from call logs'), 'cm-bill-sum'),
        metric(other ? text('当前口径调用次数', 'Calls in scope') : text('调用次数', 'Calls'), detail.totalCalls.toLocaleString(),
          priced ? text('平均每次 ', 'Per call ') + money(detail.cost / detail.totalCalls) : text('含未核定费用', 'Incomplete costs')),
        metric(text('步骤数', 'Steps'), history?.totalSteps.toLocaleString() ?? '—',
          priced && history?.totalSteps ? text('平均每步 ', 'Per step ') + money(history.cost / history.totalSteps) : '—'),
        metric(text('Token 用量', 'Tokens'), formatTokens(tokens),
          text('输入 ', 'In ') + formatTokens(inputs) + text(' · 输出 ', ' · Out ') + formatTokens(output)),
        metric(text('缓存命中率', 'Cache hit rate'), compact(cacheRead, inputs),
          text('缓存读取 ', 'Read ') + formatTokens(cacheRead)),
        metric(text('子代理与成员', 'Subagents & members'),
          actors?.length ? partial(share, unpriced, money, text) : '—',
          !actors ? text('暂无归属数据', 'Unavailable') : actors.length
            ? actors.length + text(' 个 · ', ' · ') + (unpriced && !share ? '—' : compact(share, history.cost))
            : ledgerMembers.length ? text('仅有账本记录', 'Ledger only')
            : enabled ? text('暂无成员调用日志', 'No member call logs') : text('未计入子代理', 'Subagents excluded')))
    }

    // Points retain their true height. Missing prices split the line rather than
    // drawing a drop to zero. The table exposes the same values by keyboard.
    function Trace({ detail, text, money, formatTokens, inspect, rate, currency, metric, setMetric, go }) {
      const [hover, setHover] = useState(null)
      const gradient = useId().replace(/[^a-z0-9_-]/gi, '')
      const { calls, offset } = detail, cost = metric === 'cost', cache = metric === 'cache'
      const values = calls.map(row => {
        if (cost) return row.priced ? row.cost : null
        const { tokens, inputs, cacheRead } = usage(row.rows)
        if (cache) return inputs ? 100 * cacheRead / inputs : null
        return tokens
      })
      const max = Math.max(0, ...values.filter(v => v != null))
      const scale = cost && Number.isFinite(rate) && rate > 0 ? rate : 1
      const unit = max > 0 ? 10 ** Math.floor(Math.log10(max * scale)) : 1
      const ceiling = cache ? 100 : max > 0 ? Math.ceil(max * scale / unit * 2) / 2 * unit / scale : 1
      const x = i => calls.length === 1 ? 50 : 100 * i / (calls.length - 1)
      const y = i => values[i] == null ? 100 : 100 * (1 - values[i] / ceiling)
      const selected = Math.min(calls.length - 1, hover ?? 0)
      const fmt = value => value == null ? cache ? text('无输入', 'No input') : text('未定价', 'Unpriced')
        : cost ? money(value) : cache ? value.toFixed(1) + '%' : formatTokens(value)
      const description = i => '#' + (i + offset + 1) + '  ·  ' + fmt(values[i])
      const open = i => inspect({ index: i + offset, call: calls[i] })
      const at = event => {
        const box = event.currentTarget.getBoundingClientRect()
        return Math.min(calls.length - 1, Math.max(0, Math.round((event.clientX - box.left) / box.width * (calls.length - 1))))
      }
      const keys = event => {
        const to = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: calls.length - 1 }
        if (!Object.hasOwn(to, event.key)) return
        event.preventDefault()
        setHover(Math.max(0, Math.min(calls.length - 1, to[event.key])))
      }
      // A monotone slope between adjacent samples smooths the trace without
      // inventing extra peaks or interpolating across an unpriced request.
      const slope = i => {
        if (values[i - 1] == null || values[i + 1] == null) return 0
        const left = y(i) - y(i - 1), right = y(i + 1) - y(i)
        return left * right > 0 ? 2 * left * right / (left + right) : 0
      }
      const segments = []
      values.forEach((value, i) => {
        if (value == null) return
        if (values[i - 1] == null) segments.push({ start: i, path: 'M' + x(i) + ' ' + y(i) })
        else {
          const dx = (x(i) - x(i - 1)) / 3
          segments.at(-1).path += ' C' + [x(i - 1) + dx, y(i - 1) + slope(i - 1) / 3,
            x(i) - dx, y(i) - slope(i) / 3, x(i), y(i)].join(' ')
        }
        segments.at(-1).end = i
      })
      const interval = calls.length > 10 ? 5 : calls.length > 5 ? 2 : 1
      const labels = calls.map((_, i) => i).filter(i => !i || i === calls.length - 1 ||
        (offset + i + 1) % interval === 0 && calls.length - 1 - i >= interval * .6 && i >= interval * .5)
      const title = text('调用趋势', 'Call history')
      return el('section', { className: 'cm-bill-trace cm-bill-card' },
        el('div', { className: 'cm-bill-head' }, heading('chart', title),
          el('span', { className: 'cm-bill-range', dir: 'ltr' }, [cost ? currency : cache ? '%' : 'tokens', calls.length < detail.totalCalls ? '#' + (offset + 1) + ' – #' + (offset + calls.length) + ' / ' + detail.totalCalls : ''].filter(Boolean).join(' · ')),
          el(Pagination, { detail, text, go }),
          segment(title, [['cost', text('费用', 'Cost')], ['tokens', 'Token'], ['cache', text('命中率', 'Cache hits')]], metric, value => { setHover(null); setMetric(value) })),
        !segments.length ? el('div', { className: 'cm-bill-blank' }, cache ? text('没有输入 Token', 'No input tokens') : text('未配置模型单价', 'No model rates configured')) :
        el('div', { className: 'cm-bill-plot', dir: 'ltr' },
          el('div', { className: 'cm-bill-axis', 'aria-hidden': true },
            ...[4, 3, 2, 1, 0].map(k => el('span', { key: k }, !k ? '0' : cache ? String(k * 25) : !max ? '' : cost
              ? String(Number((ceiling * k / 4 * scale).toPrecision(3))) : formatTokens(ceiling * k / 4)))),
          action({ className: 'cm-bill-graph', 'aria-label': title + ' · ' + description(selected), 'aria-haspopup': 'dialog',
            onFocus: () => setHover(previous => previous ?? 0),
            onPointerMove: event => setHover(at(event)), onPointerLeave: () => setHover(null), onBlur: () => setHover(null),
            onKeyDown: keys, onClick: event => open(event.detail ? at(event) : selected) },
            ...[0, 25, 50, 75, 100].map(v => el('span', { className: 'cm-bill-grid', key: 'grid-' + v, style: { top: v + '%' } })),
            el('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': true },
              el('defs', null, el('linearGradient', { id: gradient, x1: '0', y1: '0', x2: '0', y2: '1' },
                el('stop', { offset: '0%', stopColor: 'currentColor', stopOpacity: .28 }),
                el('stop', { offset: '100%', stopColor: 'currentColor', stopOpacity: .025 }))),
              ...segments.map(({ start, end, path }) => el('g', { key: start },
                el('path', { d: path + ' L' + x(end) + ' 100 H' + x(start) + ' Z', fill: 'url(#' + gradient + ')' }),
                el('path', { d: path, fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke' })))),
            ...values.map((value, i) => value != null && values[i - 1] != null && values[i + 1] != null ? null :
              el('i', { className: 'cm-bill-point', key: 'point-' + i, style: { left: x(i) + '%', top: y(i) + '%' } }, value == null ? cache ? '–' : '?' : null)),
            ...labels.map((i, k) => el('span', { className: 'cm-bill-tick', key: 'tick-' + i,
              'data-edge': k === 0 || k === labels.length - 1 || k === Math.floor(labels.length / 2),
              style: { left: x(i) + '%' } }, '#' + (offset + i + 1))),
            hover != null && values[selected] != null && el('span', { className: 'cm-bill-guide', style: { left: x(selected) + '%', top: y(selected) + '%' } }),
            hover != null && el('span', { className: 'cm-bill-tip', style: { left: x(selected) + '%', top: y(selected) + '%',
              '--tip-x': -x(selected) + '%' } }, description(selected)))))
    }

    function Allocation({ parts, money, text, formatTokens, feeShare, total, missing }) {
      const tokens = parts.reduce((n, row) => n + tokenCount(row), 0)
      const incomplete = parts.some(part => part.missing) || changed(sum(parts, 'cost'), total)
      const known = text('已知费用', 'Known costs')
      const costLabel = missing ? known : text('费用', 'Cost')
      const bar = (name, value, base) => base > 0 && el('div', { className: 'cm-bill-scale' },
        el('span', null, name),
        el('div', { className: 'cm-bill-bar', 'aria-hidden': true },
        ...parts.filter(row => value(row) > 0).map(row =>
          el('i', { key: row.key, 'data-part': row.key, style: { width: value(row) / base * 100 + '%' } }))))
      const output = parts.find(row => row.key === 'output')
      const reasoningCost = parts.find(row => row.key === 'reasoning')?.cost ?? 0
      const compare = !missing && !incomplete && total > 0 && output?.tokens && output.tokens < tokens
      return el('section', { className: 'cm-bill-card cm-bill-parts' },
        heading('tokens', text('输入与输出费用构成', 'Input and output costs')),
        el('div', { className: 'cm-bill-scales' }, bar('Token', tokenCount, tokens), bar(costLabel, row => row.cost, total)),
        incomplete ? el('p', { className: 'cm-bill-caption' },
          text('部分费用缺少定价或明细，无法分配的金额留空。', 'Some rates or itemized amounts are unavailable. Unallocated costs are left blank.')) : null,
        el('table', { className: 'cm-bill-table' },
          el('thead', null, el('tr', null, ...[text('计费项', 'Item'), text('用量', 'Usage'), text('Token 占比', 'Token share'),
            costLabel, text('费用占比', 'Cost share')].map((name, i) => el('th', { key: i }, name)))),
          el('tbody', null, ...parts.map(row => el('tr', { key: row.key, className: 'cm-bill-part' },
            el('th', { scope: 'row' }, el('i', { 'data-part': row.key }), row.name),
            el('td', { title: row.requests ? undefined : row.tokens.toLocaleString() + ' tokens' },
              row.requests ? row.requests + text(' 次', ' requests') : formatTokens(row.tokens)),
            el('td', null, tokenCount(row) ? feeShare(row.tokens, tokens) : '—'),
            el('td', null, el('strong', { dir: 'ltr' }, row.missing && !row.cost ? '—' : partial(row.cost, row.missing, money, text))),
            el('td', null, row.missing && !row.cost ? '—' : feeShare(row.cost, total)))))),
        compare ? el('p', { className: 'cm-bill-insight' },
          reasoningCost ? text('输出（含推理）占 Token 总量的 ', 'Output including reasoning accounts for ')
            : text('输出占 Token 总量的 ', 'Output accounts for '),
          el('b', null, feeShare(output.tokens, tokens)), text('，占费用的 ', ' of tokens and '),
          el('b', null, feeShare(output.cost + reasoningCost, total)), text('。', ' of costs.')) : null)
    }

    function Meter({ value, total }) {
      return el('span', { className: 'cm-bill-meter', 'aria-hidden': true },
        el('i', { style: { width: (total > 0 ? value / total * 100 : 0) + '%' } }))
    }

    function Pagination({ detail, text, go, turns = false, inTable = false }) {
      const size = turns ? turnPageSize : pageSize
      const offset = turns ? detail.turnOffset : detail.offset
      const count = turns ? detail.totalTurns : detail.totalCalls
      if (count <= size) return null
      const change = n => go(n, turns, inTable)
      return el('div', { className: 'cm-bill-pages' },
        action({ disabled: !offset, 'aria-label': text('上一页', 'Previous page'), onClick: () => change(offset - size) }, icon('prev')),
        el('span', { dir: 'ltr' }, (offset / size + 1) + ' / ' + Math.ceil(count / size)),
        action({ disabled: offset + size >= count, 'aria-label': text('下一页', 'Next page'), onClick: () => change(offset + size) }, icon('next')))
    }

    function memberName(detail, row, sessionId) {
      return row.sessionId && row.sessionId !== sessionId
        ? detail.agents.find(agent => agent.id === row.sessionId)?.title || row.sessionId : ''
    }
    const turnName = (row, text) => row.turn == null ? text('未标明轮次', 'Turn not recorded') : text('第 ', 'Turn ') + row.turn + text(' 轮', '')
    const turnKey = row => JSON.stringify([row.sessionId, row.turn])
    const turnInputs = row => row.input + row.cacheRead + row.cacheWrite

    function Ring({ rows, total, center, caption }) {
      let offset = 0
      const arcs = []
      for (const row of rows) {
        if (!total || !row.value) continue
        const length = row.value / total * 100
        arcs.push(el('circle', { key: row.key, 'data-part': row.key, cx: 60, cy: 60, r: 52,
          pathLength: 100, stroke: row.color, strokeDasharray: Math.max(length - Math.min(.38, length * .1), 0) + ' 100', strokeDashoffset: -offset }))
        offset += length
      }
      return el('div', { className: 'cm-bill-ring' },
        el('svg', { viewBox: '0 0 120 120', fill: 'none', strokeWidth: 12, 'aria-hidden': true },
          el('circle', { cx: 60, cy: 60, r: 52 }), ...arcs),
        el('div', null, el('strong', { dir: 'ltr' }, center), el('span', null, caption)))
    }

    // Node.cost includes its descendants. Only own amounts are disjoint.
    const ownMissing = actor => actor.ownCalls > 0 && (actor.operations.length ? actor.operations.some(row => row.unpriced) : actor.unpriced)
    const moneyShare = (cost, missing, total, feeShare) => missing && !cost ? '—' : feeShare(cost, total)

    const mapPercent = units => units ? (units / 10).toFixed(1) + '%' : '<0.1%'
    const stepUnit = (steps, text) => text(' 步', steps === 1 ? ' step' : ' steps')

    function Treemap({ history, basis, text, money, catalog, kit, open, filterBy, filter, missing }) {
      const [mode, setMode] = useState('operation')
      const [focus, setFocus] = useState('')
      const title = text('矩形分布', 'Treemap')
      const expand = text('放大矩形分布', 'Expand treemap')
      const grouping = history?.operations.length ? mode : 'operation'
      const data = catalog.maps[grouping]
      const hasTiles = !!data?.categories.length
      const selected = data?.categories.find(row => row.key === focus)
      const changeMode = next => { setMode(next); setFocus('') }
      const back = text('返回全部费用', 'All costs')
      return el('section', { className: 'cm-bill-card cm-bill-treemap' },
        el('div', { className: 'cm-bill-head' },
          selected ? action({ className: 'cm-bill-link cm-bill-map-back', title: back, 'aria-label': back,
            onClick: () => setFocus('') }, icon('prev', 14), el('b', { className: 'cm-bill-cut' }, selected.label)) : heading('map', title),
          data?.semantic && segment(text('分类方式', 'Grouping'),
            [['operation', text('按用途', 'By activity')], ['agent', text('按代理', 'By agent')]], grouping, changeMode),
          action({ className: 'cm-bill-enlarge', 'aria-label': expand, title: expand, 'aria-haspopup': 'dialog',
            disabled: !hasTiles, onClick: () => open({ type: 'blocks', title, grouping, focus: selected?.key }) }, icon('expand', 15))),
        hasTiles ? el(kit.FeeTreemap, { key: grouping, value: history, basis, money, text, colors: catalog.colors,
          actorName: catalog.actorName, groupName: catalog.groupName, onSelect: filterBy, initialGrouping: grouping,
          inline: { data, focus, setFocus, filter, missing } })
          : el('div', { className: 'cm-bill-empty' }, !history ? text('暂无步骤统计', 'No step data')
            : missing ? text('没有已定价费用', 'No priced cost') : text('当前费用为零', 'No charges')))
    }

    // Keep chart interactions inside this card. The original cost dialog
    // continues to use its own full-size views.
    function Breakdown(props) {
      const { history, text, money, kit, sessionId, basis, revision, catalog, filterBy, feeShare } = props
      const [mode, setMode] = useState('types')
      const [detail, setDetail] = useState(null)
      const source = useRef(null), back = useRef(null)
      const showDetail = row => {
        source.current = document.activeElement
        setDetail(row)
      }
      useEffect(() => {
        if (detail) back.current?.focus({ preventScroll: true })
        else if (source.current) {
          source.current.focus({ preventScroll: true })
          source.current = null
        }
      }, [detail])
      const select = next => {
        source.current = null
        setDetail(null)
        setMode(next)
      }
      const title = text('费用类型构成', 'Cost by category')
      const options = [
        ['types', text('归类占比', 'Categories'), text('占比', 'Share')],
        ['tree', text('父子归属', 'Ownership'), text('归属', 'Tree')],
        ['grid', text('步骤热力图', 'Step heatmap'), text('热力图', 'Heatmap')],
      ]
      const common = { api: kit.api, sessionId, basis, revision, value: history, money, text, ...catalog }
      const close = () => setDetail(null)
      const backLabel = mode === 'grid' ? text('返回热力图', 'Back to heatmap') : text('返回归类占比', 'Back to categories')
      const headingText = detail?.label || text('单步费用占比分布', 'Step cost share distribution')
      return el('section', { className: 'cm-bill-card cm-bill-breakdown', 'data-view': mode,
        onKeyDown: event => { if (event.key === 'Escape' && detail) { event.stopPropagation(); close() } } },
        el('div', { className: 'cm-bill-head' }, heading('pie', title),
          el('div', { className: 'cm-bill-links', role: 'group', 'aria-label': title },
            ...options.map(([key, label, short]) => action({ key, title: label, 'aria-label': label,
              'aria-pressed': mode === key, onClick: () => select(key), disabled: !history },
              el('span', { className: 'cm-bill-view-long' }, label), el('span', { className: 'cm-bill-view-short' }, short))))),
        !history ? el('div', { className: 'cm-bill-empty' }, text('暂无步骤统计', 'No step data')) :
          el(Fragment, null,
            el('div', { className: 'cm-bill-panel', hidden: !!detail },
              mode === 'types' ? el(CategoryShare, { ...props, onDistribution: () => showDetail({}) }) :
              mode === 'tree' ? el(kit.FeeOwnershipTree, { ...common, onSelect: filterBy, inline: true }) :
                el(kit.StepFeeGrid, { ...common, inline: true, onInspect: showDetail })),
            detail && el('div', { className: 'cm-bill-inside' },
              el('div', { className: 'cm-bill-head' },
                action({ className: 'cm-bill-link', ref: back, onClick: close }, icon('prev', 13), backLabel),
                el('span', { className: 'cm-bill-cut', title: headingText }, headingText)),
              el('div', { className: 'cm-bill-inside-body' }, mode === 'grid'
                ? el(kit.StepFeeInspector, { ...common, row: detail, deferContent: true })
                : el('div', { className: 'cm-bill-distribution' },
                  ...history.distribution.map(row => el('div', { key: row.key },
                    el('span', null, binLabel(row.key, text)), el(Meter, { value: row.steps, total: history.totalSteps }),
                    el('span', null, row.steps + text(' 步', ' steps')), el('strong', null, partial(row.cost, row.unpriced, money, text)),
                    el('span', null, moneyShare(row.cost, row.unpriced, history.cost, feeShare)))))))))
    }

    function CategoryShare({ history, text, money, missing, feeShare, catalog, onDistribution, filterBy, filter }) {
      const { actorName, groupName, colorOf } = catalog
      const categories = history.operations.length ? history.operations : history.groups
      const rows = categories.map(row => ({
        ...row, color: colorOf(row), value: row.cost, label: row.kind === 'subagent' ? actorName(row.sessionId) : groupName(row),
      }))
      const distribution = text('单步费用占比分布', 'Step cost share distribution')
      const compact = { coordination: text('代理协作', 'Coordination'), model: text('模型回复', 'Responses') }
      return el(Fragment, null,
        el('div', { className: 'cm-bill-categories' },
          el(Ring, { rows, total: history.cost, center: missing && !history.cost ? '—' : money(history.cost),
            caption: missing ? text('已知费用', 'Known costs') : text('会话费用', 'Total cost') }),
          el('div', { className: 'cm-bill-legend' },
            ...rows.map(row => {
              const match = history.operations.length ? { operation: row.key } : { group: row.key }
              const fee = partial(row.cost, row.unpriced, money, text)
              const steps = row.steps + stepUnit(row.steps, text)
              return action({ key: row.key, className: 'cm-bill-category', title: row.label + ' · ' + steps + ' · ' + fee,
                'aria-pressed': (filter.operation ?? filter.group) === row.key && !filter.agent,
                onClick: () => filterBy(match, row.label) },
                el('i', { className: 'cm-bill-dot', style: { background: row.color } }),
                el('span', { className: 'cm-bill-cut' }, compact[row.kind] && compact[row.kind] !== row.label
                  ? el(Fragment, null, el('span', { className: 'cm-bill-cat-long' }, row.label),
                    el('span', { className: 'cm-bill-cat-short' }, compact[row.kind])) : row.label),
                el('small', { className: 'cm-bill-cat-count', title: steps, 'aria-label': steps },
                  row.steps, el('span', null, stepUnit(row.steps, text))),
                el('span', { className: 'cm-bill-cat-cost', dir: 'ltr' }, fee),
                el('strong', null, catalog.maps.operation.shares.get(row.key) ?? moneyShare(row.cost, row.unpriced, history.cost, feeShare)))
            }))),
        history.distribution.length > 0 ? el('div', { className: 'cm-bill-bins' },
          action({ className: 'cm-bill-link', onClick: onDistribution, 'aria-label': distribution, title: distribution },
            el('span', { className: 'cm-bill-bin-long' }, distribution),
            el('span', { className: 'cm-bill-bin-short' }, text('单步占比', 'Steps')), icon('next', 12)),
          ...history.distribution.map(row => el('span', { key: row.key },
            binLabel(row.key, text), el('b', { title: row.steps + stepUnit(row.steps, text) },
              row.steps, el('span', null, stepUnit(row.steps, text)))))) : null)
    }

    function binLabel(key, text) {
      return { tiny: '<0.1%', small: '0.1%–1%', medium: '1%–5%', large: '≥5%', free: text('零费用', 'Free'), unpriced: text('未定价', 'Unpriced') }[key] ?? key
    }

    function ownerRows(history, sessionId) {
      // Show billed members under their parent when possible, including
      // children of inactive coordinators, without summing subtree totals.
      const children = new Map()
      for (const row of history?.hierarchy ?? []) {
        if (!children.has(row.parentId)) children.set(row.parentId, [])
        children.get(row.parentId).push(row)
      }
      const rows = []
      const seen = new Set()
      const pending = [...(children.get('') ?? [])].reverse().map(row => ({ row, depth: 0 }))
      while (pending.length) {
        const { row, depth } = pending.pop()
        if (seen.has(row.id)) continue
        seen.add(row.id)
        const visible = row.ownCalls > 0 || row.id === sessionId
        if (visible) rows.push({ ...row, depth })
        for (const child of (children.get(row.id) ?? []).slice().reverse()) {
          pending.push({ row: child, depth: visible ? depth + 1 : depth })
        }
      }
      return rows
    }

    function Owners({ text, money, feeShare, history, sessionId, catalog, filter, filterBy, enabled, ledgerMembers }) {
      const actors = ownerRows(history, sessionId)
      return el('section', { className: 'cm-bill-card cm-bill-owners' },
        el('div', { className: 'cm-bill-head' }, heading('agents', text('费用归属', 'Ownership')),
          el('small', { title: text('各成员自身的费用，不重复计算下级', 'Each member’s own costs, excluding descendants') },
            text('自身费用', 'Own cost'))),
        el('div', { className: 'cm-bill-list' },
          ...actors.map(row => {
            const label = catalog.actorName(row.id)
            const unpriced = ownMissing(row)
            return action({ className: 'cm-bill-owner', key: row.id, title: label, 'data-id': row.id,
              'data-depth': row.depth, style: { '--indent': Math.min(4, row.depth) }, 'aria-pressed': filter.agent === row.id && !!filter.ownOnly,
              onClick: () => filterBy({ agent: row.id, ownOnly: true }, label) },
              el('i', { className: 'cm-bill-dot', style: { background: catalog.colors.get('agent:' + row.id) } }),
              el('span', { className: 'cm-bill-cut' }, label),
              el('small', null, row.ownCalls, text(' 次', ' calls')),
              el('strong', { dir: 'ltr' }, partial(row.ownCost, unpriced, money, text)),
              el(Meter, { value: row.ownCost, total: history.cost }),
              el('span', { className: 'cm-bill-ratio' }, catalog.maps.agent?.shares.get(row.id) ?? moneyShare(row.ownCost, unpriced, history.cost, feeShare)))
          }),
          actors.length <= 1 ? el('div', { className: 'cm-bill-caption' }, !history ? text('暂无归属数据', 'Unavailable')
            : ledgerMembers.length ? text('部分成员仅有账本记录，见页首。', 'See ledger-only members above.')
              : enabled ? text('暂无可回放的成员调用', 'No member call logs')
              : text('未计入子代理，可在页面顶部开启。', 'Subagents are excluded. Enable them above.')) : null))
    }

    function kindNames(text) {
      return { model: text('模型调用', 'Model call'), search: text('原生搜索', 'Native search'),
        fetch: text('网页抓取', 'Web fetch'), compaction: text('上下文压缩', 'Compaction') }
    }

    function Groups({ detail, text, money, formatTokens, feeShare, missing, sessionId, turns }) {
      const kinds = kindNames(text)
      const title = turns ? text('轮次', 'Turn') : text('类型', 'Type')
      const labels = [title, text('调用次数', 'Calls'), text('输入（含缓存）', 'Input incl. cache'), text('命中率', 'Cache hits'),
        text('输出', 'Output'), missing ? text('已知费用', 'Known costs') : text('费用', 'Cost'), text('费用占比', 'Cost share')]
      const rows = turns ? detail.turns : detail.kinds
      return el(Fragment, null,
        el('table', { className: 'cm-bill-table cm-bill-groups' },
          el('thead', null, el('tr', null, ...labels.map((name, i) => el('th', { key: i }, name)))),
          el('tbody', null, ...rows.map(row => {
            const input = turnInputs(row)
            const member = memberName(detail, row, sessionId)
            const name = turns ? turnName(row, text) : kinds[row.kind] || row.kind
            const value = partial(row.cost, row.unpriced, money, text)
            return el('tr', { key: turns ? turnKey(row) : row.kind },
              el('th', { scope: 'row' }, name, member ? el('small', { className: 'cm-bill-cut', title: member }, text('成员 · ', 'Member · '), member) : null),
              el('td', null, row.calls),
              el('td', { title: input.toLocaleString() }, formatTokens(input)),
              el('td', null, feeShare(row.cacheRead, input)),
              el('td', { title: row.output.toLocaleString() }, formatTokens(row.output)),
              el('td', null, el('strong', { dir: 'ltr' }, value)),
              el('td', null, el('div', { className: 'cm-bill-share' }, el(Meter, { value: row.cost, total: detail.cost }),
                row.unpriced && !row.cost ? '—' : feeShare(row.cost, detail.cost))))
          }))),
        )
    }

    function Steps({ history, stepResult, text, money, formatTokens, feeShare, catalog, open, retry }) {
      const page = stepResult.value
      if (!page) return el('div', { className: 'cm-bill-empty' },
        stepResult.failed ? action({ className: 'cm-bill-link', onClick: retry }, text('步骤读取失败，重试', 'Reload steps'))
          : text('正在读取步骤…', 'Loading steps…'))
      const labels = [text('轮次 / 步骤', 'Turn / step'), text('类型 / 工具', 'Activity / tool'), text('归属', 'Owner'),
        text('调用', 'Calls'), text('非缓存输入', 'Uncached'), text('缓存读取', 'Cache read'), text('缓存写入', 'Cache write'),
        text('输出', 'Output'), text('费用', 'Cost'), text('占会话', 'Share')]
      return el(Fragment, null,
        el('div', { className: 'cm-bill-step-head' }, ...labels.map((label, key) => el('span', { key }, label))),
        !page.steps.length ? el('div', { className: 'cm-bill-empty' }, text('没有匹配的步骤', 'No matching steps')) : null,
        ...page.steps.map(row => {
          const position = row.turn == null ? text('未标明轮次', 'Unassigned') : turnName(row, text)
            + (row.step == null ? '' : text(' · 第 ', ' · ') + row.step + text(' 步', ''))
          const label = row.tools.join(' + ') || catalog.groupName(row)
          const owner = catalog.actorName(row.sessionId)
          const tokens = usage(row.rows)
          const category = catalog.byKey.get(row.operationKey) ?? row
          return action({ key: row.key, className: 'cm-bill-step', 'aria-haspopup': 'dialog',
            onClick: () => open({ type: 'step', row, title: position + ' · ' + label }) },
            el('span', { className: 'cm-bill-cut', title: position }, position),
            el('span', { className: 'cm-bill-cut', title: label },
              el('i', { className: 'cm-bill-dot', style: { background: catalog.colorOf(category) } }), label),
            el('span', { className: 'cm-bill-cut', title: owner }, owner),
            el('span', null, row.calls),
            ...['input', 'cacheRead', 'cacheWrite', 'output'].map(key => el('span', { key, title: tokens[key].toLocaleString() }, formatTokens(tokens[key]))),
            el('strong', { dir: 'ltr' }, partial(row.cost, row.unpriced, money, text)),
            el('span', null, moneyShare(row.cost, row.unpriced, history.cost, feeShare)), icon('next', 13))
        }))
    }

    function Records(props) {
      const { detail, text, group, setGroup, table, go, stepResult, stepQuery, setStepQuery, filter, filterBy, history } = props
      const page = stepResult.value
      const matches = stepQuery.label ? (page?.matchingSteps ?? '…') + ' / ' : ''
      const tabs = [['steps', text('逐步费用', 'Steps') + (history ? ' · ' + matches + history.totalSteps : '')],
        ['calls', text('逐次调用', 'Calls') + ' · ' + detail.totalCalls]]
      if (detail.totalTurns) tabs.push(['turns', text('按轮次', 'By turn')])
      if (detail.kinds.length) tabs.push(['kinds', text('按类型', 'By type')])
      const selected = tabs.some(([k]) => k === group) ? group : 'steps'
      const steps = selected === 'steps'
      const changePage = n => setStepQuery({ ...stepQuery, offset: n })
      const orderLabel = text('步骤排序', 'Step order')
      const count = page?.matchingSteps ?? page?.totalSteps ?? 0
      return el('section', { className: 'cm-bill-card cm-bill-records', ref: table, tabIndex: -1 },
        el('div', { className: 'cm-bill-head' },
          segment(text('费用明细', 'Billing details'), tabs, selected, setGroup),
          steps && stepQuery.label ? action({ className: 'cm-bill-clear', title: text('清除筛选', 'Clear filter') + ' · ' + stepQuery.label,
            onClick: () => filterBy({}, '') }, stepQuery.label, ' ×') : null,
          el('div', { className: 'cm-bill-controls' },
            steps && count > 100 ? el('div', { className: 'cm-bill-pages' },
              action({ disabled: !page.offset, 'aria-label': text('上页步骤', 'Previous steps'), onClick: () => changePage(page.offset - 100) }, icon('prev')),
              el('span', { dir: 'ltr' }, (page.offset / 100 + 1) + ' / ' + Math.ceil(count / 100)),
              action({ disabled: page.offset + 100 >= count, 'aria-label': text('下页步骤', 'Next steps'), onClick: () => changePage(page.offset + 100) }, icon('next'))) : null,
            steps ? el('select', { 'aria-label': orderLabel, value: stepQuery.order,
              onChange: event => setStepQuery({ filter, label: stepQuery.label, order: event.target.value, offset: 0 }) },
              el('option', { value: 'time' }, text('轨迹顺序', 'Chronological')),
              el('option', { value: 'cost' }, text('金额从高到低', 'Highest cost first'))) : null,
            selected === 'calls' || selected === 'turns' ? el(Pagination, { detail, text, go, turns: selected === 'turns', inTable: true }) : null)),
        el('div', { className: 'cm-bill-table-scroll', key: JSON.stringify([selected, detail.offset, detail.turnOffset, stepQuery]) },
          steps ? el(Steps, props) : selected === 'calls' ? el(Calls, props) : el(Groups, { ...props, turns: selected === 'turns' })))
    }

    function Calls({ detail, text, money, formatTokens, inspect, sessionId }) {
      const rows = detail.calls.map((call, i) => ({ call, index: detail.offset + i }))
      const kinds = kindNames(text)
      const head = [text('调用', 'Call'), text('模型', 'Model'), text('非缓存输入', 'Uncached input'), text('缓存读取', 'Cache read'), text('缓存写入', 'Cache write'), text('输出', 'Output'), text('费用', 'Cost')]
      const cell = n => el('span', { className: 'cm-bill-num', title: n.toLocaleString() }, formatTokens(n))
      return el(Fragment, null,
        el('div', { className: 'cm-bill-columns', 'aria-hidden': true }, ...head.map((name, i) => el('span', { key: i }, name))),
        !rows.length ? el('div', { className: 'cm-bill-blank' }, text('没有已定价费用', 'No priced costs')) : null,
        ...rows.map(({ call, index }) => {
          const { input, cacheRead, cacheWrite, output, tokens } = usage(call.rows)
          const at = new Date(call.atMs)
          const cost = partial(call.cost, !call.priced, money, text)
          const actor = memberName(detail, call, sessionId)
          const note = [call.plan ? text('Plan 等值', 'Plan equivalent') : '', call.kind === 'model' ? '' : kinds[call.kind],
            call.failed ? text('失败', 'Failed') : call.retry ? text('重试', 'Retry') : '',
            actor ? text('成员 · ', 'Member · ') + actor : ''].filter(Boolean).join(' · ')
          const time = at.toTimeString().slice(0, 8)
          const label = [text('调用 #', 'Call #') + (index + 1), at.toLocaleString(), call.provider, call.model, note,
            head[2], input, head[3], cacheRead, head[4], cacheWrite, head[5], output, cost].join(' ')
          return action({ key: index, className: 'cm-bill-row', onClick: () => inspect({ index, call }), 'aria-haspopup': 'dialog', 'aria-label': label },
            el('span', { className: 'cm-bill-when', title: at.toLocaleString(), dir: 'ltr' },
              el('span', null, '#' + (index + 1)), el('time', null, time)),
            el('span', { className: 'cm-bill-provider' }, modelMark(call.provider),
              el('span', { className: 'cm-bill-cut', title: [call.provider, call.model, actor].filter(Boolean).join(' / ') },
                call.model || call.provider, note ? el('small', null, note) : null,
                el('small', { className: 'cm-bill-mobile' }, time + '  ·  ' + formatTokens(tokens) + ' tokens'))),
            cell(input), cell(cacheRead), cell(cacheWrite), cell(output),
            el('strong', { dir: 'ltr' }, cost), icon('next', 14))
        }))
    }

    function Reports({ view, trace }) {
      return el(Fragment, null,
        el(Summary, view),
        el('div', { className: 'cm-bill-top' },
          el(Breakdown, view), el(Treemap, view),
          el(Allocation, { ...view, total: view.detail.cost })),
        el('div', { className: 'cm-bill-middle' }, trace, el(Owners, view)))
    }

    function sessionTime(detail, locale) {
      if (!detail?.calls.length || detail.totalCalls !== detail.calls.length) return null
      const start = new Date(detail.calls[0].atMs), end = new Date(detail.calls.at(-1).atMs)
      if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf())) return null
      const fmt = new Intl.DateTimeFormat(locale?.id || locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      return el('span', { className: 'cm-bill-caption cm-bill-time' }, icon('calendar', 15), fmt.formatRange(start, end))
    }

    // The ledger retains both cost components and a single combined count.
    // Missing replay rows are evidence of a gap, not zero-cost agents.
    const recordedAmount = (row, basis) => basis === 'total' ? row.cost :
      basis === 'plan' ? Math.max(0, row.cost - row.apiCost) : row.apiCost
    function unmatchedMembers(detail, history, sessionId, basis) {
      if (!detail || !history && detail.totalCalls) return []
      const visible = new Set(history?.hierarchy.filter(row => row.ownCalls).map(row => row.id))
      return detail.agents.filter(row => row.id !== sessionId && !visible.has(row.id) &&
        (recordedAmount(row, basis) > 0 || basis === 'total' && (row.calls || row.attempts?.unknown)))
    }

    function Reconciliation({ detail, text, money, missing, basis, ledgerMembers }) {
      const { recorded, totalCalls, cost, apiCost } = detail
      const ledgerUnknown = recorded.attempts?.unknown ?? 0
      const logUnknown = detail.attempts?.unknown ?? 0
      const countsDiffer = ledgerUnknown !== logUnknown
      const amount = recordedAmount(recorded, basis)
      const splitDiffers = basis === 'total' && changed(apiCost, recorded.apiCost)
      const totalsDiffer = changed(cost, amount) || splitDiffers || (basis === 'total' && totalCalls !== recorded.calls)
      if (!countsDiffer && !totalsDiffer && !ledgerMembers.length) return null
      const line = (row, count) => (basis === 'total' ? count + text(' 次调用 · ', ' calls · ') : '')
        + (missing ? text('仅显示已知费用', 'Known costs only') + ' · ' : '') + money(recordedAmount(row, basis))
        + (splitDiffers ? ' (API ' + money(row.apiCost) + ' · Plan ' + money(recordedAmount(row, 'plan')) + ')' : '')
      return el('div', { className: 'cm-bill-note', 'data-billing-detail-mismatch': true },
        totalsDiffer ? el('strong', null, text('账本与调用日志有差异，图表按可回放的调用统计。', 'Ledger and logs differ. Charts use replayable calls.')) : null,
        totalsDiffer ? el('span', null, text('账本', 'Ledger') + '  ' + line(recorded, recorded.calls)) : null,
        totalsDiffer && totalCalls > 0 ? el('span', null, text('调用日志', 'Call logs') + '  ' + line(detail, totalCalls)) : null,
        countsDiffer ? el('span', null, text('无回执失败的费用未知。账本 ', 'Unknown costs for failures without usage. Ledger '),
          ledgerUnknown, text(' 次，调用日志 ', ' · call logs '), logUnknown, text(' 次。', '.')) : null,
        ledgerMembers.length > 0 && el('details', { className: 'cm-bill-ledger' },
          el('summary', null, ledgerMembers.length, text(' 个成员仅有账本记录，未计入图表', ' members with ledger entries only, excluded from charts')),
          ...ledgerMembers.map(row => el('div', { key: row.id }, row.title || row.id, ' · ',
            row.attempts?.unknown && !recordedAmount(row, basis) ? text('费用未知', 'Unknown cost') : money(recordedAmount(row, basis))))))
    }

    function categoryCatalog(history, sessionId, text, kit, basis) {
      const actors = new Map((history?.hierarchy ?? []).map((row, i) => [row.id, row.title || text('成员 ', 'Member ') + i]))
      const kinds = kit.feeKinds(text)
      const colors = history ? kit.feeColors(history) : new Map()
      const actorName = id => id === sessionId ? text('主会话', 'Main session') : actors.get(id) || text('成员', 'Member')
      const groupName = row => row.kind === 'subagent' ? actorName(row.sessionId) :
        row.kind === 'tool' && row.tools.length ? row.tools.join(' + ') : kinds[row.kind] ?? row.kind
      const byKey = new Map((history?.operations ?? []).map(row => [row.key, row]))
      // Reuse the allocated tenths in the legend and owner list, including ties.
      const mapFor = grouping => {
        const data = kit.feeMapData(history, basis, grouping, groupName)
        const shares = new Map(data.categories.map(row => [row.key, mapPercent(row.share)]))
        return { ...data, shares }
      }
      const maps = { operation: history && mapFor('operation'), agent: history?.operations.length ? mapFor('agent') : null }
      return { actors, colors, actorName, groupName, byKey, maps, colorOf: row => colors.get(kit.feeColorKey(row)) ?? 'var(--cm-accent)' }
    }

    function DetailDialog({ popup, open, kit, money, text, sessionId, basis, revision, catalog, history, filterBy, names }) {
      const close = () => open(null)
      const common = { api: kit.api, sessionId, basis, revision, money, text }
      if (popup.call) return el(kit.CallPopup, { ...common, deferContent: true, row: popup, names, onClose: close })
      const charts = { ...common, value: history, ...catalog, onSelect: (filter, label) => { close(); filterBy(filter, label) } }
      let content
      if (popup.type === 'context') {
        content = el(Fragment, null,
          el(kit.ContextCosts, { ...common, compact: true, expanded: true }),
          kit.integration ? el(kit.ContextIntegrationSettings, kit.integration) : null)
      } else if (popup.type === 'step') {
        content = el(kit.StepFeeInspector, { ...common, row: popup.row, deferContent: true })
      } else if (history && popup.type === 'blocks') {
        content = el(kit.FeeTreemap, { ...charts, initialGrouping: popup.grouping, initialFocus: popup.focus })
      }
      return el(kit.FeeDialog, { title: popup.title, text, onClose: close },
        el('div', { className: 'cm-plan cm-bill-details' }, content ?? text('暂无可用记录', 'No records available')))
    }

    async function mount(ctx, store, resolveLocale, { loadStatistics, displayCostOf, todayRate, rateTokens, formatRateTokens, planProviderIdOfLocal, makeT }) {
      const kit = (await loadStatistics()).billing
      const { api, useRequest, refreshKeyOf, statisticsMoney, ExportEntry, compressionBillingNotice,
        attemptSummary, feeShare, requestNames, styles, SubagentCostSwitch } = kit

      function Statement({ state, ledgerFailed, dayChoice, api: client, sessionId, formatTokens, locale, text, preference }) {
        const { config } = state
        const { basis } = preference
        const [offset, setOffset] = useState(0), [revision, setRevision] = useState(0), [popup, open] = useState(null)
        const [metric, setMetric] = useState('cost'), [group, setGroup] = useState('steps')
        const [turnOffset, setTurnOffset] = useState(0)
        const [stepQuery, setStepQuery] = useState({ offset: 0, order: 'time', filter: {}, label: '' })
        const table = useRef(null), scope = useRef(null), lastPage = useRef(null), pageTarget = useRef(null)
        const money = statisticsMoney(config)
        const refreshKey = refreshKeyOf(state, revision)
        const read = { background: true, generation: String(refreshKey).slice(0, 96) }
        // Legacy requests rank by basis but retain all calls. Opt into the
        // same pre-pagination filter as trajectory. Exports retain both columns.
        const query = { sessionId, from: '', to: '', provider: '', model: '', basis, basisOnly: basis !== 'total', offset: 0 }
        const result = useRequest(api, 'getSessionBilling', { ...query, offset, turnOffset, ...read }, refreshKey)
        const { filter, order } = stepQuery
        const stepResult = useRequest(api, 'getSessionTrajectory', {
          sessionId, basis, offset: stepQuery.offset, order, ...filter, ...read,
        }, refreshKey)
        // Preserve the last *displayed* page and its true offsets while
        // loading another. Statement remounts on scope and currency changes.
        useEffect(() => { if (result.value) lastPage.current = result.value }, [result.value])
        const detail = result.value ?? lastPage.current
        const returnToPage = () => {
          setOffset(detail.offset)
          setTurnOffset(detail.turnOffset)
          pageTarget.current = 'table'
        }
        // Full trajectory responses always carry the unfiltered category
        // totals. Retain those during row filters, never a prior session.
        useEffect(() => { if (stepResult.value) scope.current = stepResult.value }, [stepResult.value])
        const history = stepResult.value ?? scope.current
        const busy = result.loading || detail?.refreshing || stepResult.loading || history?.refreshing
        const failed = result.failed || detail?.refreshFailed
        const stepFailed = stepResult.failed || history?.refreshFailed
        const retry = () => { void client.reload(); setRevision(n => n + 1) }
        const go = (n, turns, inTable) => {
          pageTarget.current = inTable ? 'table' : 'graph'
          if (turns) setTurnOffset(n)
          else setOffset(n)
        }
        const catalog = categoryCatalog(history, sessionId, text, kit, basis)
        const filterBy = (selection, label) => {
          const clear = (!selection.agent && !selection.group && !selection.operation) ||
            (group === 'steps' && JSON.stringify(filter) === JSON.stringify(selection))
          if (selection.agent) {
            const actor = catalog.actorName(selection.agent)
            if (selection.operation || selection.group) {
              if (!label.startsWith(actor + ' · ')) label = actor + ' · ' + label
            } else label = actor + (selection.ownOnly ? text(' · 仅自身', ' · own only') : text(' · 含下级', ' · incl. descendants'))
          }
          setGroup('steps')
          setStepQuery({ order, offset: 0, filter: clear ? {} : selection, label: clear ? '' : label })
          table.current?.scrollIntoView({ block: 'nearest' })
        }
        useEffect(() => {
          if (!result.value) return
          if (offset && detail.totalCalls <= offset) setOffset(0)
          if (turnOffset && detail.totalTurns <= turnOffset) setTurnOffset(0)
          if (pageTarget.current) {
            const target = pageTarget.current === 'table' ? table.current : table.current?.closest('.cm-bill')?.querySelector('.cm-bill-graph')
            target?.focus({ preventScroll: true })
            pageTarget.current = null
          }
        }, [result.value, offset, turnOffset])
        useEffect(() => {
          const page = stepResult.value
          if (page && page.offset && page.offset >= (page.matchingSteps ?? page.totalSteps)) setStepQuery(old => ({ ...old, offset: 0 }))
        }, [stepResult.value])
        const names = { input: text('非缓存输入', 'Uncached input'), cacheRead: text('缓存读取', 'Cache read'),
          cacheWrite: text('缓存写入', 'Cache write'), output: text('输出', 'Output'), reasoning: text('推理', 'Reasoning'), ...requestNames(text) }
        const hasCalls = !!detail?.totalCalls
        const missing = detail?.callShares.some(row => row.unpriced) || detail?.kinds.some(row => row.unpriced) || !!detail?.attempts?.unknown || !!detail?.recorded.attempts?.unknown
        // The same unreported attempt can exist in both sources. Report
        // differing counts side by side, never as additional payable calls.
        const attempts = detail?.attempts
        const split = (attempts?.unknown ?? 0) !== (detail?.recorded.attempts?.unknown ?? 0)
        const enabled = config.includeSubagentCost === true
        const ledgerMembers = unmatchedMembers(detail, history, sessionId, basis)
        const view = { detail, basis, automatic: preference.selection === 'auto', ledgerMembers, history, stepResult, kit, catalog, text, money, formatTokens, inspect: open, open,
          go, sessionId, missing, feeShare, names, enabled, revision: refreshKey, stepQuery, setStepQuery,
          filter: group === 'steps' ? filter : {}, filterBy, group, setGroup, table, retry, parts: hasCalls ? partsOf(detail.rows, names) : [] }
        const legacy = styles()
        const showDay = state.today && !config.hideTodayCost
        const title = text('积分换算', 'Credit conversion')
        // Freeze the source at open time. A background refresh must not
        // pair a new equivalent amount with credits entered for an older one.
        const referenceDetail = failed || result.loading || detail?.refreshing ? null : detail
        // Older servers have no preferredBasis. A pure Plan ledger still
        // identifies the only useful choice, even if the API page is empty.
        const suggested = referenceDetail && (referenceDetail.preferredBasis ||
          (referenceDetail.recorded.cost > 0 && referenceDetail.recorded.apiCost === 0 ? 'plan' : 'api'))
        useEffect(() => {
          if (suggested && !popup) preference.detect(suggested)
        }, [suggested, popup, preference.detect])
        const calculator = action({ className: 'cm-stat-btn cm-bill-calc', 'aria-haspopup': 'dialog',
          onClick: () => open({ type: 'credits', samples: planSamples(state, referenceDetail, displayCostOf, rateTokens, planProviderIdOfLocal, text, ledgerFailed) }) },
          icon('calculator', 15), title)
        const reference = text('上下文费用参考', 'Context cost reference')
        const different = detail && history && (detail.totalCalls !== history.totalCalls || changed(detail.cost, history.cost))
        return el('div', { className: 'cm-stat cm-bill', lang: locale?.id || locale, dir: locale?.dir || 'ltr', 'data-session-id': sessionId },
          legacy && el('style', null, legacy), !sheet?.managed && el('style', null, css),
          el('div', { className: 'cm-bill-shell' },
            showDay && el(DailySummary, { key: state.meta.dayKey, day: state.today, config, locale, text,
              todayRate, t: makeT(locale), stale: ledgerFailed, calculator, ...dayChoice }),
            el('header', { className: 'cm-bill-header' },
              el('h2', null, icon('receipt', 18), text('本会话费用明细', 'Conversation costs')),
              sessionTime(detail, locale),
              el('div', { className: 'cm-bill-tools' },
                el('select', { className: 'cm-bill-basis', 'aria-label': text('计费口径', 'Cost basis'),
                  value: preference.selection, disabled: preference.saving, onChange: event => preference.choose(event.target.value),
                  title: text('计费口径与费用明细共用', 'Shared with conversation cost details') },
                  el('option', { value: 'auto' }, text('自动', 'Auto') + (preference.selection === 'auto'
                    ? ' · ' + (basis === 'plan' ? text('Plan 等值', 'Plan equivalent') : text('API 费用', 'API cost')) : '')),
                  el('option', { value: 'api' }, text('API 费用', 'API cost')),
                  el('option', { value: 'plan' }, text('Plan 等值', 'Plan equivalent')),
                  el('option', { value: 'total' }, text('API + Plan 等值', 'API + Plan equivalent'))),
                el(SubagentCostSwitch, { api, enabled, text }),
                !showDay && calculator,
                action({ className: 'cm-stat-btn', onClick: () => open({ type: 'context', title: reference }), 'aria-haspopup': 'dialog' }, reference),
                el(ExportEntry, { api, query, text }),
                action({ className: 'cm-stat-btn cm-bill-refresh', onClick: retry, disabled: busy, 'aria-busy': !!busy,
                  'aria-label': text('刷新统计', 'Refresh statistics'), title: text('刷新统计', 'Refresh statistics') },
                  icon('refresh', 14), el('span', null, busy ? text('刷新中…', 'Refreshing…') : text('刷新', 'Refresh'))))),
            el('div', { className: 'cm-bill-notices' },
              preference.error && el('span', { role: 'alert' }, preference.error),
            failed || stepFailed ? el('div', { role: 'alert', className: 'cm-bill-note' },
                failed ? result.error || text('账单更新未完成', 'Billing refresh incomplete') :
                  stepResult.error || text('步骤更新未完成', 'Step refresh incomplete'),
                action({ className: 'cm-bill-link', onClick: retry }, text('重试', 'Retry')),
              failed && !result.value && detail && action({ className: 'cm-bill-link', onClick: returnToPage }, text('返回已加载页', 'Return to loaded page')),
              stepFailed && stepQuery.offset > 0 ? action({ className: 'cm-bill-link', onClick: () => setStepQuery(old => ({ ...old, offset: 0 })) },
                text('返回步骤首页', 'First steps page')) : null) : null,
              compressionBillingNotice(text, state.billionContext),
              detail && el(Reconciliation, view),
              different ? el('span', null, text('步骤与调用统计有差异，归属和分类按步骤记录显示。', 'Step totals differ. Categories and ownership use step data.')) : null,
              detail?.rows.some(row => row.plan) ? el('span', null,
                text('含套餐 API 等值，不等于账户扣款。', 'Includes the plan’s API equivalent, not an account charge.')) : null,
              attempts && attemptSummary(split ? { attempts: { ...attempts, unknown: 0 } } : detail, basis, money, text),
            basis !== 'total' && (attempts?.unknown || detail?.recorded.attempts?.unknown)
              ? el('span', null, text('无回执的失败次数按整个会话统计。', 'Failures without receipts cover all calls in this conversation.')) : null,
              detail?.kinds.some(row => row.unpriced) ? el('span', null, text('存在未定价调用', 'Some calls are unpriced')) : null),
            detail ? hasCalls ? el(Fragment, null,
              el(Reports, { view,
                trace: el(Trace, { key: offset, ...view, rate: Number(config.exchangeRate), currency: config.currency, metric, setMetric }) }),
              el(Records, view))
              : el('div', { className: 'cm-bill-empty' }, icon('receipt', 28),
                text('当前口径没有可回放的调用。缺少明细不代表零费用。', 'No calls available for this selection. Missing details do not mean zero cost.'),
                !view.automatic && otherLedgerCost(detail, basis, money, text),
                basis !== 'total' && action({ className: 'cm-bill-link', onClick: () => preference.choose('total') },
                  text('切换至 API + Plan 等值', 'Show API + Plan equivalent')))
            : !failed ? el('div', { role: 'status', className: 'cm-bill-empty' }, text('正在读取本对话的用量明细…', 'Loading usage records…')) : null,
            popup?.type === 'credits'
              ? el(kit.FeeDialog, { title: 'Token Plan · ' + title, compact: true, text, onClose: () => open(null) },
                el(CreditCalculator, { samples: popup.samples, config, text, tokenText: n => formatRateTokens(n, locale),
                  money: statisticsMoney({ ...config, decimals: Math.max(4, config.decimals ?? 0) }) }))
              : popup ? el(DetailDialog, { ...view, popup }) : null))
      }

      return function BillingPage(props) {
        const { config } = props.state
        const locale = resolveLocale(config)
        const text = (zh, en) => locale?.text?.(zh, en) ?? (locale === 'zh' ? zh : en)
        const [detected, detect] = useState(() => {
          // Use this session's ledger as a first-paint hint only. The replay
          // below covers the complete session, including previous days.
          const current = props.state.today?.sessions?.find(row => row.id === props.sessionId)
          return current ? todayRate(current, config).basis : 'api'
        })
        const [choice, setChoice] = useState(null)
        const date = props.state.today?.date
        const dayChoice = { selected: choice?.date === date ? choice?.value : '', select: value => setChoice({ date, value }) }
        const saved = kit.useStatisticsBasis(config, api, text, true)
        const preference = { ...saved, selection: saved.basis, detect, basis: saved.basis === 'auto' ? detected : saved.basis }
        return el(Statement, { ...props, locale, text, preference, dayChoice, key: JSON.stringify([
          props.sessionId, config.currency, config.exchangeRate, config.includeSubagentCost, preference.basis,
        ]) })
      }
    }
    return { mount }
  },
})
