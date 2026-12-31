// Read-only views of session logs and ledger totals. Pagination applies to
// detail lists, never to the summary metrics or call history.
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
    const partial = (value, missing, money, text) => missing && !value ? text('未定价', 'Unpriced') : money(value)
    const changed = (a, b) => Math.abs(a - b) > Math.max(1e-10, Math.abs(b) * 1e-8)
    const tokenCount = part => part.key === 'reasoning' ? 0 : part.tokens
    function partsOf(rows, names) {
      return Object.keys(names).map(key => {
        const matches = rows.filter(row => row.bucket === key)
        return { key, name: names[key], tokens: sum(matches, 'tokens'), cost: sum(matches, 'cost'),
          requests: matches.reduce((n, row) => n + (row.requests ?? 0), 0), missing: matches.some(row => !row.priced) }
      }).filter(row => row.cost || row.missing || (row.key !== 'reasoning' && (row.tokens || row.requests)))
    }

    const creditFormat = new Intl.NumberFormat('en-US', { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 })
    const shownCredits = value => value > 0 && value < .005 ? '<0.01' : creditFormat.format(value)
    function DailySummary({ state, detail, locale, text, helpers, kit, stale, selected, select }) {
      const { config, today: day } = state
      const { todayRate, makeT, formatRateTokens } = helpers
      const t = makeT(locale)
      const [samples, open] = useState(null)
      const summary = useRef(null), restoreFocus = useRef(false)
      useEffect(() => {
        if (!samples && restoreFocus.current) {
          restoreFocus.current = false
          summary.current?.focus({ preventScroll: true })
        }
      }, [samples])
      // The day's selection is local to this summary. Keep automatic mode
      // live when a new call changes which class has the most usage.
      const quote = todayRate(day, config, selected)
      const zh = (locale.id ?? locale).startsWith('zh')
      const { basis, mixed, price, amount: cost, tokens, count, hint } = quote
      const credit = !stale && basis !== 'api' && day.date === state.meta.dayKey && day.cost > day.apiCost
        ? planSamples(state, helpers, text, t) : null
      const sample = credit?.primary
      const money = kit.statisticsMoney({ ...config, decimals: Math.max(4, config.decimals ?? 0) })
      const title = text('积分换算', 'Credit conversion')
      const unit = text('积分', 'Credits')
      // Only the local, day-scoped estimate is a daily quantity. A five-hour
      // or weekly reading contributes a labelled unit rate, never a day total.
      const period = sample?.estimated ? text('估', 'Est.') : sample?.period
      const perCredit = sample?.usd && sample.usd / sample.credits
      const rate = perCredit > 0 && Number.isFinite(perCredit)
        ? money(perCredit).replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1') + '/' + text('积分', 'credit') : ''
      const reading = sample && (sample.estimated
        ? shownCredits(sample.credits) + text(' Credits（估算）', ' Credits (est.)')
        : text('已用', 'Used') + ' ' + shownCredits(sample.credits) + ' ' + unit)
      const description = sample && [title, sample.name, reading, rate].filter(Boolean).join(' · ')
      const scope = stale ? t('rpcSyncFailed') : text('今日', 'Today') + ' · DSH'
      const types = { api: text('API 费用', 'API cost'), plan: text('Plan 等值', 'Plan equivalent'),
        total: text('API + Plan 等值', 'API + Plan equivalent') }
      const type = types[basis], label = text('综合单价', 'Blended rate')
      const selector = mixed && select && !stale ? el('select', { className: 'cm-bill-day-basis', value: selected,
        'aria-label': text('今日', 'Today') + ' · ' + text('计费口径', 'Cost basis'),
        onChange: event => select(event.target.value) },
        el('option', { value: '' }, text('自动', 'Auto') + (!selected ? ' · ' + type : '')),
        ...Object.entries(types).map(([value, title]) => el('option', { key: value, value }, title))) : type
      const divisor = zh ? locale === 'zh' ? '百万 Token' : '百萬 Token' : '1M tokens'
      return el('section', { className: 'cm-bill-today', 'aria-label': scope, ref: summary, tabIndex: -1 },
        el('span', { className: 'cm-bill-day', role: stale ? 'alert' : undefined }, icon('calendar', 15), scope,
          day.date && el('time', { dateTime: day.date }, day.date)),
        el('div', { className: 'cm-bill-totals' },
          el('span', null, selector, el('bdi', null, cost)),
          el('span', { title: tokens == null ? hint : tokens.toLocaleString() + ' tokens' }, el('bdi', null, count), zh ? 'Token' : 'tokens'),
          el('span', { title: hint, className: 'cm-bill-rate' }, label,
            el('bdi', null, price), '/ ' + divisor)),
        sample && action({ className: 'cm-stat-btn cm-bill-calc', 'aria-haspopup': 'dialog',
          title: description, 'aria-label': description, onClick: () => open(credit.references(detail)) },
          icon('calculator', 14), rate && el('span', null, period), rate ? el('strong', null, rate) : title),
        samples && el(kit.FeeDialog, { title: 'Token Plan · ' + title, compact: true, text, onClose: () => {
          restoreFocus.current = !sample
          open(null)
        } }, el(CreditCalculator, { samples, config, text, tokenText: n => formatRateTokens(n, locale), money })),
        tokens == null && el('span', { className: 'cm-bill-day-incomplete' }, hint))
    }

    /* PLAN_CREDIT_SOURCES */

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
      const value = sample?.usd ? sample.usd * scale : positiveNumber(manual)
      const used = sample?.credits ?? positiveNumber(spent), quantity = positiveNumber(target)
      const perCredit = value && used ? value / used : null
      const result = perCredit && quantity ? forward ? quantity * perCredit : quantity / perCredit : null
      const valid = n => n > 0 && Number.isFinite(n)
      const tokenNumber = raw => Number.isSafeInteger(positiveNumber(raw)) ? Number(raw) : null
      const tokens = sample?.tokens || tokenNumber(manualTokens)
      const tokenEstimate = valid(result) && tokens ? tokens * (forward ? quantity / used : quantity / value) : null
      const hasEstimate = valid(tokenEstimate) && tokenEstimate <= Number.MAX_SAFE_INTEGER
      const usageText = n => valid(n) && n <= Number.MAX_SAFE_INTEGER ? (n < 1 ? '<1' : tokenText(Math.round(n))) + ' Token' : '—'
      const currencyText = n => valid(n) && valid(n / scale) ? money(n / scale) : '—'
      const countText = n => valid(n) ? shownCredits(n) + ' ' + credits : '—'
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
      const auto = !!sample?.credits
      const badge = sample?.estimated ? text(' Credits（估算）', ' Credits (est.)').trim() : text('自动', 'Auto')
      return el('div', { className: 'cm-bill-credits' },
        el('label', null,
          el('span', { className: 'cm-credit-reference' }, basis,
            auto && el('span', { className: 'cm-credit-auto' }, badge)),
          el('select', { value: source, onChange: event => {
            selectSource(event.target.value); setManual(''); setSpent(''); setManualTokens('')
          } },
            ...samples.map((row, index) => el('option', { key: index, value: index }, row.name)),
            el('option', { value: samples.length }, text('手动输入', 'Enter manually')))),
        auto ? sample.usd
          ? el('div', { className: 'cm-credit-reference' }, plan, el('bdi', { title: money(sample.usd, true) }, money(sample.usd)))
          : field(plan + ' · ' + text('手动输入', 'Enter manually'), manual, setManual, '0.00')
          : el('div', { className: 'cm-credit-pair' },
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
        el('p', null, !auto ? text('请使用同一套餐、同一时段的积分和 Plan 等值金额。结果仅供估算，不会扣费。',
          'Use credits and Plan equivalent from the same plan and period. This estimate does not incur a charge.')
          : sample.estimated ? text('按模型抵扣率和本地用量估算，实际积分以服务商为准。',
            'Estimated from local usage and model credit rates. Your provider determines the actual credits.')
          : sample.usd ? text('按同一时段的额度读数和本地用量估算，其他设备的用量可能影响结果。',
            'Based on quota and local usage for the same period. Usage on other devices can affect this estimate.')
          : text('已读取账户积分，请填写同一时段的 Plan 等值金额。',
            'Account credits loaded. Enter the Plan equivalent for the same period.')))
    }

    function otherLedgerCost(detail, basis, money, text) {
      if (basis === 'total') return ''
      const other = recordedAmount(detail.recorded, basis === 'plan' ? 'api' : 'plan')
      if (!other) return ''
      return (basis === 'plan' ? text('另有 API 费用 ', 'Also recorded API costs ') : text('另有 Plan 等值 ', 'Also recorded Plan equivalent ')) + money(other)
    }

    function Summary({ detail, basis, automatic, text, money, detailMoney, formatTokens, missing, history, ownership, feeShare, enabled, ledgerMembers }) {
      const { inputs, cacheRead, output, tokens } = usage(detail.rows)
      const plan = Math.max(0, detail.cost - detail.apiCost)
      const hasPlan = plan > 0 || detail.rows.some(row => row.plan)
      const hasApi = detail.apiCost > 0 || detail.rows.some(row => !row.plan)
      const label = hasPlan ? hasApi ? text('API + Plan 等值', 'API + Plan equivalent') : text('Plan 等值', 'Plan equivalent') : text('API 费用', 'API cost')
      const other = otherLedgerCost(detail, basis, money, text)
      const { members, memberCost, memberMissing, memberShare } = ownership
      const metric = (title, value, hint, extra = '', tooltip = String(value)) => el('div', { className: 'cm-bill-metric' },
        el('span', null, title), el('strong', { className: extra, dir: 'ltr', title: tooltip }, value),
        el('small', { title: hint }, hint))
      const compact = (amount, total) => total ? feeShare(amount, total) : '—'
      const priced = !missing && detail.totalCalls
      return el('section', { className: 'cm-bill-summary' },
        metric(label, missing && !detail.cost ? '—' : money(detail.cost),
          missing ? text('仅显示已知费用', 'Known costs only') : hasPlan && hasApi
            ? 'API ' + money(detail.apiCost) + ' · Plan ' + money(plan)
            : (!automatic && other) || text('按本对话调用日志估算', 'Estimated from call logs'), 'cm-bill-sum', missing && !detail.cost ? '—' : detailMoney(detail.cost)),
        metric(other ? text('当前口径调用次数', 'Calls in scope') : text('调用次数', 'Calls'), detail.totalCalls.toLocaleString(),
          priced ? text('平均每次 ', 'Per call ') + money(detail.cost / detail.totalCalls) : text('含未核定费用', 'Incomplete costs')),
        metric(text('步骤数', 'Steps'), history?.totalSteps.toLocaleString() ?? '—',
          priced && history?.totalSteps ? text('平均每步 ', 'Per step ') + money(history.cost / history.totalSteps) : '—'),
        metric(text('Token 用量', 'Tokens'), formatTokens(tokens),
          text('输入 ', 'In ') + formatTokens(inputs) + text(' · 输出 ', ' · Out ') + formatTokens(output)),
        metric(text('缓存命中率', 'Cache hit rate'), compact(cacheRead, inputs),
          text('缓存读取 ', 'Read ') + formatTokens(cacheRead)),
        metric(text('子代理与成员', 'Subagents & members'),
          members.length ? partial(memberCost, memberMissing, money, text) : '—',
          !history ? text('暂无归属数据', 'Unavailable') : members.length
            ? members.length + text(' 个 · ', ' · ') + memberShare
            : ledgerMembers.length ? text('仅有账本记录', 'Ledger only')
            : enabled ? text('暂无成员调用日志', 'No member call logs') : text('未计入子代理', 'Subagents excluded')))
    }

    // Plot the full snapshot. Keep the SVG independent of pointer movement,
    // and draw dense histories as one path, with a break at every missing value.
    function plotHistory(values, cache, scale, linear) {
      const last = values.length - 1
      const max = values.reduce((n, v) => v == null ? n : Math.max(n, v), 0)
      const unit = max > 0 ? 10 ** Math.floor(Math.log10(max * scale)) : 1
      const ceiling = cache ? 100 : max > 0 ? Math.ceil(max * scale / unit * 2) / 2 * unit / scale : 1
      const x = i => last ? 100 * i / last : 50
      // On long traces, outliers can otherwise compress almost every call
      // into the bottom few pixels. The scale is labelled and reversible.
      const skewed = !cache && last >= 120 && max > 0 &&
        values.reduce((n, v) => n + (v != null && v < max / 10 ? 1 : 0), 0) > values.length * .9
      const root = skewed && !linear
      const y = i => 100 * (1 - (root ? Math.sqrt(values[i] / ceiling) : values[i] / ceiling))
      const tick = k => ceiling * (root ? (k / 4) ** 2 : k / 4)
      const dense = values.length > 120
      // Monotone interpolation preserves extrema for short conversations.
      const slope = i => {
        if (values[i - 1] == null || values[i + 1] == null) return 0
        const left = y(i) - y(i - 1), right = y(i + 1) - y(i)
        return left * right > 0 ? 2 * left * right / (left + right) : 0
      }
      let line = '', area = '', path = '', start = 0
      const dots = []
      for (let i = 0; i <= last; i++) {
        if (values[i] == null) continue
        const point = +x(i).toFixed(5) + ' ' + +y(i).toFixed(5)
        if (values[i - 1] == null) {
          start = i
          path = 'M' + point
        } else if (dense) path += 'L' + point
        else {
          const dx = (x(i) - x(i - 1)) / 3
          path += 'C' + [x(i - 1) + dx, y(i - 1) + slope(i - 1) / 3,
            x(i) - dx, y(i) - slope(i) / 3, x(i), y(i)].join(' ')
        }
        if (values[i + 1] == null) {
          line += path + (i === start ? 'h0' : '')
          area += path + 'L' + x(i) + ' 100H' + x(start) + 'Z'
          if (!dense || !start) dots.push(start)
          if (i !== start && (!dense || i === last)) dots.push(i)
        }
      }
      const base = 10 ** Math.floor(Math.log10(Math.max(1, last / 8)))
      const step = [1, 2, 2.5, 5, 10].map(n => Math.ceil(n * base)).find(n => n >= last / 9)
      const labels = [0]
      for (let i = step - 1; i < last - step * .65; i += step) if (i) labels.push(i)
      if (last) labels.push(last)
      return { x, y, max, tick, line, area, labels, dots, skewed }
    }

    function Trace({ detail, text, money, formatTokens, inspect, rate, currency, metric, setMetric }) {
      const [hover, setHover] = useState(null)
      const [linear, setLinear] = useState(false)
      const gradient = useId().replace(/[^a-z0-9_-]/gi, '')
      const cost = metric === 'cost', cache = metric === 'cache'
      const scale = cost && Number.isFinite(rate) && rate > 0 ? rate : 1
      const values = React.useMemo(() => detail.trend?.[metric] ?? detail.calls.map(row => {
        if (cost) return row.priced ? row.cost : null
        const { tokens, inputs, cacheRead } = usage(row.rows)
        return cache ? inputs ? 100 * cacheRead / inputs : null : tokens
      }), [detail, metric])
      const { x, y, max, tick, line, area, labels, dots, skewed } = React.useMemo(
        () => plotHistory(values, cache, scale, linear), [values, cache, scale, linear])
      const last = values.length - 1
      const base = detail.trend ? 0 : detail.offset
      const selected = Math.min(last, hover ?? 0)
      const fmt = value => value == null ? cache ? text('无输入', 'No input') : text('未定价', 'Unpriced')
        : cost ? money(value) : cache ? value.toFixed(1) + '%' : formatTokens(value)
      const description = i => '#' + (base + i + 1) + '  ·  ' + fmt(values[i])
      const open = i => {
        const index = base + i
        const call = detail.calls[index - detail.offset]
        inspect(call ? { index, call } : { type: 'trend', index, snapshotId: detail.snapshotId, generatedAt: detail.generatedAt })
      }
      const at = event => {
        const box = event.currentTarget.getBoundingClientRect()
        const position = (event.clientX - box.left) / box.width * last
        let best = Math.min(last, Math.max(0, Math.round(position)))
        // A pixel can contain several calls. Aiming at a spike picks its
        // nearest point in that column. Arrow keys still visit every index.
        if (last > box.width) {
          const radius = last / box.width * .65
          let distance = Infinity
          for (let i = Math.max(0, Math.ceil(position - radius)); i <= Math.min(last, position + radius); i++) {
            const dy = Math.abs(box.top + box.height * (values[i] == null ? 1 : y(i) / 100) - event.clientY)
            const score = dy + Math.abs(i - position) / radius
            if (score < distance) { best = i; distance = score }
          }
        }
        return best
      }
      const keys = event => {
        const to = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: last }
        if (!Object.hasOwn(to, event.key)) return
        event.preventDefault()
        setHover(Math.max(0, Math.min(last, to[event.key])))
      }
      const title = text('调用趋势', 'Call history')
      return el('section', { className: 'cm-bill-trace cm-bill-card' },
        el('div', { className: 'cm-bill-head' }, heading('chart', title),
          el('span', { className: 'cm-bill-range', dir: 'ltr' }, cost ? currency : cache ? '%' : 'tokens'),
          values.length < detail.totalCalls && el('small', null, text('当前页', 'Current page')),
          skewed && action({ className: 'cm-bill-link cm-bill-scale-toggle', onClick: () => setLinear(v => !v),
            title: text('切换纵轴刻度', 'Change vertical scale') },
            linear ? text('线性刻度', 'Linear scale') : text('平方根刻度', 'Square root scale')),
          segment(title, [['cost', text('费用', 'Cost')], ['tokens', 'Token'], ['cache', text('命中率', 'Cache hits')]], metric, value => { setHover(null); setMetric(value) })),
        !line ? el('div', { className: 'cm-bill-blank' }, cache ? text('没有输入 Token', 'No input tokens') : text('未配置模型单价', 'No model rates configured')) :
        el('div', { className: 'cm-bill-plot', dir: 'ltr' },
          el('div', { className: 'cm-bill-axis', 'aria-hidden': true },
            ...[4, 3, 2, 1, 0].map(k => el('span', { key: k }, !k ? '0' : cache ? String(k * 25) : !max ? '' : cost
              ? String(Number((tick(k) * scale).toPrecision(3))) : formatTokens(tick(k))))),
          action({ className: 'cm-bill-graph', 'aria-label': title + ' · ' + description(selected), 'aria-haspopup': 'dialog',
            onFocus: () => setHover(previous => previous ?? 0),
            onPointerMove: event => setHover(at(event)), onPointerLeave: () => setHover(null), onBlur: () => setHover(null),
            onKeyDown: keys, onClick: event => open(event.detail ? at(event) : selected) },
            ...[0, 25, 50, 75, 100].map(v => el('span', { className: 'cm-bill-grid', key: 'grid-' + v, style: { top: v + '%' } })),
            el('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': true },
              el('defs', null, el('linearGradient', { id: gradient, x1: '0', y1: '0', x2: '0', y2: '1' },
                el('stop', { offset: '0%', stopColor: 'currentColor', stopOpacity: .28 }),
                el('stop', { offset: '100%', stopColor: 'currentColor', stopOpacity: .025 }))),
              el('path', { d: area, fill: 'url(#' + gradient + ')' }),
              el('path', { d: line, fill: 'none', stroke: 'currentColor', strokeWidth: last >= 120 ? 1.25 : 2.4,
                strokeLinejoin: 'round', strokeLinecap: 'round', vectorEffect: 'non-scaling-stroke' })),
            ...dots.map(i => el('i', { className: 'cm-bill-point', key: 'point-' + i, style: { left: x(i) + '%', top: y(i) + '%' } })),
            ...labels.map((i, k) => el('span', { className: 'cm-bill-tick', key: 'tick-' + i,
              'data-edge': k === 0 || k === labels.length - 1 || k === Math.floor(labels.length / 2),
              style: { left: x(i) + '%' } }, '#' + (base + i + 1))),
            hover != null && values[selected] != null && el('span', { className: 'cm-bill-guide', style: { left: x(selected) + '%', top: y(selected) + '%' } }),
            hover != null && el('span', { className: 'cm-bill-tip', style: { left: x(selected) + '%', top: (values[selected] == null ? 100 : y(selected)) + '%',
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

    function Pagination({ detail, text, go, turns = false }) {
      const size = turns ? turnPageSize : pageSize
      const offset = turns ? detail.turnOffset : detail.offset
      const count = turns ? detail.totalTurns : detail.totalCalls
      if (count <= size) return null
      const change = n => go(n, turns)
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

    function Treemap({ history, basis, text, money, detailMoney, catalog, kit, open, filterBy, filter, missing }) {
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
        hasTiles ? el(kit.FeeTreemap, { key: grouping, value: history, basis, money, detailMoney, text, colors: catalog.colors,
          actorName: catalog.actorName, groupName: catalog.groupName, onSelect: filterBy, initialGrouping: grouping,
          inline: { data, focus, setFocus, filter, missing } })
          : el('div', { className: 'cm-bill-empty' }, !history ? text('暂无步骤统计', 'No step data')
            : missing ? text('没有已定价费用', 'No priced cost') : text('当前费用为零', 'No charges')))
    }

    // Keep chart interactions inside this card. The original cost dialog
    // continues to use its own full-size views.
    function Breakdown(props) {
      const { history, text, money, detailMoney, kit, sessionId, basis, revision, catalog, filterBy, feeShare } = props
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
                el(kit.StepFeeGrid, { ...common, money: detailMoney, inline: true, onInspect: showDetail })),
            detail && el('div', { className: 'cm-bill-inside' },
              el('div', { className: 'cm-bill-head' },
                action({ className: 'cm-bill-link', ref: back, onClick: close }, icon('prev', 13), backLabel),
                el('span', { className: 'cm-bill-cut', title: headingText }, headingText)),
              el('div', { className: 'cm-bill-inside-body' }, mode === 'grid'
                ? el(kit.StepFeeInspector, { ...common, money: detailMoney, row: detail, deferContent: true })
                : el('div', { className: 'cm-bill-distribution' },
                  ...history.distribution.map(row => el('div', { key: row.key },
                    el('span', null, binLabel(row.key, text)), el(Meter, { value: row.steps, total: history.totalSteps }),
                    el('span', null, row.steps + text(' 步', ' steps')), el('strong', null, partial(row.cost, row.unpriced, detailMoney, text)),
                    el('span', null, moneyShare(row.cost, row.unpriced, history.cost, feeShare)))))))))
    }

    function CategoryShare({ history, text, money, detailMoney, missing, feeShare, catalog, onDistribution, filterBy, filter }) {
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
              return action({ key: row.key, className: 'cm-bill-category', title: row.label + ' · ' + steps + ' · ' + partial(row.cost, row.unpriced, detailMoney, text),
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

    function ownershipOf(history, sessionId, agentMap, feeShare) {
      const rows = ownerRows(history, sessionId)
      const main = rows.find(row => row.id === sessionId)
      // Descendants already contribute to their parent's subtree total. Rank
      // and add only each participant's own calls, just like the agent map.
      const members = rows.filter(row => row.id !== sessionId).sort((a, b) => b.ownCost - a.ownCost || b.ownCalls - a.ownCalls)
      const memberCost = sum(members, 'ownCost'), memberMissing = members.some(ownMissing)
      // Sum the tenths already apportioned to the agent tiles. Rounding
      // this subtotal independently can put the two sides off by 0.1%.
      const memberShare = memberCost && agentMap?.categories.length
        ? mapPercent(agentMap.categories.reduce((n, tile) => tile.key === sessionId ? n : n + tile.share, 0))
        : moneyShare(memberCost, memberMissing, history?.cost ?? 0, feeShare)
      return { rows, main, members, expanded: !!main && members.length >= 4,
        memberCost, memberCalls: sum(members, 'ownCalls'), memberMissing, memberShare }
    }

    function Owners({ text, money, detailMoney, feeShare, history, sessionId, ownership, catalog, filter, filterBy, enabled, ledgerMembers, basis }) {
      const { rows, main, members, expanded, memberCost, memberCalls, memberMissing, memberShare } = ownership
      const calls = n => n.toLocaleString() + text(' 次', ' calls')
      const owner = row => {
        const label = catalog.actorName(row.id)
        const unpriced = ownMissing(row)
        const parent = expanded && row.parentId && row.parentId !== sessionId ? catalog.actorName(row.parentId) : ''
        const title = parent ? parent + ' › ' + label : label
        const ratio = catalog.maps.agent?.shares.get(row.id) ?? moneyShare(row.ownCost, unpriced, history.cost, feeShare)
        return action({ className: 'cm-bill-owner', key: row.id, title, 'data-id': row.id,
          'data-depth': row.depth, style: { '--indent': Math.min(4, row.depth) }, 'aria-pressed': filter.agent === row.id && !!filter.ownOnly,
          onClick: () => filterBy({ agent: row.id, ownOnly: true }, label) },
          el('i', { className: 'cm-bill-dot', style: { background: expanded && row === main ? 'var(--blue)' : catalog.colors.get('agent:' + row.id) } }),
          el('span', { className: 'cm-bill-cut' }, label),
          el('small', null, calls(row.ownCalls)),
          el('strong', { dir: 'ltr', title: partial(row.ownCost, unpriced, detailMoney, text) }, partial(row.ownCost, unpriced, money, text)),
          !expanded && el(Meter, { value: row.ownCost, total: history.cost }),
          el('span', { className: 'cm-bill-ratio' }, ratio))
      }
      const note = text('各成员自身的费用，不重复计算下级', 'Each member’s own costs, excluding descendants')
      const ledger = ledgerMembers.length > 0 && el(LedgerMembers, { text, money, basis, ledgerMembers })
      const title = heading('agents', text('费用归属', 'Ownership'))
      if (expanded) {
        const mainShare = history.cost ? main.ownCost / history.cost : 0
        return el('section', { className: 'cm-bill-card cm-bill-owners cm-bill-roster' },
          el('div', { className: 'cm-bill-head' }, title,
            el('span', { className: 'cm-bill-caption', title: note }, text('按自身费用排序', 'Ranked by own cost')),
            el('div', { className: 'cm-bill-split' }, owner(main),
              el('div', { className: 'cm-bill-members-total' },
                el('i', { className: 'cm-bill-dot' }), members.length + text(' 个成员合计', ' members combined'),
                el('small', null, calls(memberCalls)),
                el('strong', { dir: 'ltr' }, partial(memberCost, memberMissing, money, text)),
                el('span', { className: 'cm-bill-ratio' }, memberShare)))),
          history.cost > 0 && el('div', { className: 'cm-bill-split-bar', 'aria-hidden': true },
            el('i', { style: { width: mainShare * 100 + '%' } })),
          el('div', { className: 'cm-bill-members' }, ...members.map(owner)),
          ledger)
      }
      return el('section', { className: 'cm-bill-card cm-bill-owners' },
        el('div', { className: 'cm-bill-head' }, title, el('small', { title: note }, text('自身费用', 'Own cost'))),
        el('div', { className: 'cm-bill-list' }, ...rows.map(owner),
          ledger || (rows.length <= 1 && el('div', { className: 'cm-bill-caption' }, !history ? text('暂无归属数据', 'Unavailable')
            : enabled ? text('暂无可回放的成员调用', 'No member call logs')
            : text('未计入子代理，可在页面顶部开启。', 'Subagents are excluded. Enable them above.')))))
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
      // The toolbar can wrap in a narrow dock. Pin the column names below it.
      useEffect(() => {
        const section = table.current, toolbar = section.firstElementChild
        const measure = () => section.style.setProperty('--bill-toolbar', toolbar.offsetHeight + 'px')
        measure()
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
        observer?.observe(toolbar)
        return () => observer?.disconnect()
      }, [table])
      useEffect(() => {
        const section = table.current
        if (section.getBoundingClientRect().top < section.closest('.cm-bill').getBoundingClientRect().top) {
          section.scrollIntoView({ block: 'start' })
        }
      }, [selected, detail.offset, detail.turnOffset, stepQuery, table])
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
            selected === 'calls' || selected === 'turns' ? el(Pagination, { detail, text, go, turns: selected === 'turns' }) : null)),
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
              el('span', { className: 'cm-bill-cut', title: [call.provider, call.model, note].filter(Boolean).join(' / ') },
                el('span', { className: 'cm-bill-cut' }, call.model || call.provider), note ? el('small', null, note) : null,
                el('small', { className: 'cm-bill-mobile' }, time + '  ·  ' + formatTokens(tokens) + ' tokens'))),
            cell(input), cell(cacheRead), cell(cacheWrite), cell(output),
            el('strong', { dir: 'ltr' }, cost), icon('next', 14))
        }))
    }

    function Reports({ view, trace }) {
      const ownership = React.useMemo(() => ownershipOf(view.history, view.sessionId, view.catalog.maps.agent, view.feeShare),
        [view.history, view.sessionId, view.catalog.maps.agent, view.feeShare])
      return el(Fragment, null,
        el(Summary, { ...view, ownership }),
        el('div', { className: 'cm-bill-top' },
          el(Breakdown, view), el(Treemap, view),
          el(Allocation, { ...view, total: view.detail.cost })),
        el('div', { className: 'cm-bill-middle', 'data-roster': ownership.expanded || undefined },
          trace, el(Owners, { ...view, ownership })))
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

    function LedgerMembers({ text, money, basis, ledgerMembers }) {
      return el('details', { className: 'cm-bill-ledger' },
        el('summary', null, ledgerMembers.length, text(' 个成员仅有账本记录，未计入图表', ' members with ledger entries only, excluded from charts')),
        ...ledgerMembers.map(row => el('div', { key: row.id }, row.title || row.id, ' · ',
          row.attempts?.unknown && !recordedAmount(row, basis) ? text('费用未知', 'Unknown cost') : money(recordedAmount(row, basis)))))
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

    // Resolve a point outside the loaded page without moving the table. An
    // insertion during refresh can change an index, so require the same snapshot.
    function TrendCall({ popup, common, kit, names, query, onClose }) {
      const { index, snapshotId, generatedAt } = popup
      const { api, revision, text } = common
      const result = kit.useRequest(api, 'getSessionBilling', { ...query, offset: index, turnOffset: 0,
        knownTrend: snapshotId, background: true, generation: String(revision).slice(0, 96) }, revision)
      const page = result.value
      const same = page && (snapshotId ? page.snapshotId === snapshotId : page.generatedAt === generatedAt)
      const call = same && page.offset === index ? page.calls[0] : null
      if (call) return el(kit.CallPopup, { ...common, deferContent: true, row: { index, call }, names, onClose })
      return el(kit.FeeDialog, { title: text('调用 #', 'Call #') + (index + 1), text, onClose },
        el('p', { className: 'cm-stat-sub', role: 'status' }, result.loading ? text('读取中', 'Loading')
          : result.error || text('该调用的详细记录尚未载入，请刷新费用页面。', 'Refresh the cost view to load this call’s details.')))
    }

    function DetailDialog({ popup, open, kit, money, text, sessionId, basis, revision, catalog, history, filterBy, names, query }) {
      const close = () => open(null)
      const common = { api: kit.api, sessionId, basis, revision, money, text }
      if (popup.type === 'trend') return el(TrendCall, { popup, common, kit, names, query, onClose: close })
      if (popup.call) return el(kit.CallPopup, { ...common, deferContent: true, row: popup, names, onClose: close })
      const charts = { ...common, value: history, ...catalog, onSelect: (filter, label) => { close(); filterBy(filter, label) } }
      let content
      if (popup.type === 'context') {
        content = el(kit.ContextCosts, { ...common, compact: true, expanded: true })
      } else if (popup.type === 'step') {
        content = el(kit.StepFeeInspector, { ...common, row: popup.row, deferContent: true })
      } else if (history && popup.type === 'blocks') {
        content = el(kit.FeeTreemap, { ...charts, initialGrouping: popup.grouping, initialFocus: popup.focus })
      }
      return el(kit.FeeDialog, { title: popup.title, text, onClose: close },
        el('div', { className: 'cm-plan cm-bill-details' }, content ?? text('暂无可用记录', 'No records available')))
    }

    const basisTitle = (basis, text) => basis === 'total' ? text('API + Plan 等值', 'API + Plan equivalent')
      : basis === 'plan' ? text('Plan 等值', 'Plan equivalent') : text('API 费用', 'API cost')

    function PageHeader({ text, preference, scope, chooseScope, time, busy, retry, kit, query, children }) {
      const scopes = [['session', text('本会话', 'Conversation')], ['today', text('今日汇总', 'Today')], ['all', text('累计汇总', 'All time')]]
      const title = scope === 'session' ? text('本会话费用明细', 'Conversation costs') : scopes.find(([id]) => scope === id)[1]
      return el('header', { className: 'cm-bill-header' },
        el('h2', { 'aria-label': title }, icon('receipt', 18),
          el('span', { className: 'cm-bill-scope', role: 'group', 'aria-label': text('统计范围', 'Reporting period') },
            ...scopes.map(([id, label]) => action({ key: id, 'aria-pressed': scope === id, onClick: () => chooseScope(id) }, label)))),
        time,
        el('div', { className: 'cm-bill-tools' },
          el('select', { className: 'cm-bill-basis', 'aria-label': text('计费口径', 'Cost basis'),
            value: preference.selection, disabled: preference.saving, onChange: event => preference.choose(event.target.value),
            title: text('计费口径与费用明细共用', 'Shared with conversation cost details') },
            el('option', { value: 'auto' }, text('自动', 'Auto') + (preference.selection === 'auto'
              ? ' · ' + basisTitle(preference.basis, text) : '')),
            ...['api', 'plan', 'total'].map(value => el('option', { key: value, value }, basisTitle(value, text)))),
          children,
          query && el(kit.ExportEntry, { api: kit.api, query, text }),
          action({ className: 'cm-stat-btn cm-bill-refresh', onClick: retry, disabled: busy, 'aria-busy': !!busy,
            'aria-label': text('刷新统计', 'Refresh statistics'), title: text('刷新统计', 'Refresh statistics') },
            icon('refresh', 14), el('span', null, busy ? text('刷新中…', 'Refreshing…') : text('刷新', 'Refresh')))))
    }

    const tokenTotal = row => turnInputs(row) + row.output
    const hasUsage = row => row.calls || row.cost || tokenTotal(row) || row.attempts?.unknown || row.attempts?.failed?.calls
    const dateSpan = (from, to) => from === to ? from : from + ' – ' + to

    // Reduce only the bars. Peak, average and daily comparisons always use
    // individual ledger days, including empty dates within the retained range.
    function ledgerSeries(days, metric, basis, kit, missingRate) {
      const cost = metric === 'cost'
      const points = days.map(day => {
        const missing = day.attempts?.unknown ?? 0
        const unpriced = cost && kit.noRecordedPrice(day, day.unpriced ?? missingRate)
        const partial = (metric !== 'calls' && missing > 0) || unpriced || (cost && (day.unpriced || kit.unpricedAttempts(day) > 0))
        let value = day.calls
        if (cost) value = kit.unknownOnly(day) || unpriced ? null : recordedAmount(day, basis)
        if (metric === 'tokens') value = kit.unknownOnly(day) ? null : tokenTotal(day)
        return { date: day.date, missing, value, partial, calls: day.calls, tokens: tokenTotal(day) }
      })
      const width = Math.ceil(points.length / 60) || 1
      const bars = []
      for (let i = 0; i < points.length; i += width) {
        const group = points.slice(i, i + width)
        const known = group.filter(p => p.value !== null)
        bars.push({ from: group[0].date, to: group.at(-1).date, partial: group.some(p => p.partial),
          missing: sum(group, 'missing'), value: known.length ? sum(known, 'value') : null,
          calls: sum(group, 'calls'), tokens: sum(group, 'tokens') })
      }
      const known = points.filter(p => p.value !== null)
      const peak = known.reduce((best, p) => !best || p.value > best.value ? p : best, null)
      const partial = points.some(p => p.partial)
      const reference = days.length > 1 && !partial ? sum(points, 'value') / points.length : null
      return { points, bars, peak, width, partial, average: reference, metric }
    }

    function DayPlot({ series, text, format, chooseRange, today, title, restore }) {
      const { bars, peak, width, average, metric } = series
      const [cursor, move] = useState(null), [pinned, pin] = useState(null)
      const graph = useRef(null)
      useEffect(() => {
        if (!restore.current) return
        const i = bars.findIndex(b => b.from === restore.current.from && b.to === restore.current.to)
        restore.current = null
        if (i >= 0) { pin(i); graph.current?.children[i]?.focus() }
      }, [bars, restore])
      const last = bars.length - 1
      const highlighted = today ? last : bars.findIndex(b => b.from <= peak?.date && b.to >= peak?.date)
      const index = cursor ?? pinned ?? Math.max(0, highlighted)
      const max = Math.max(0, ...bars.map(b => b.value ?? 0))
      // Moving across the plot only changes the inspection row. Keep the
      // selected range (and the detail action's target) independent of hover.
      const labels = React.useMemo(() => bars.map(b => {
        const unknown = metric === 'tokens' ? text('用量未知', 'Unknown usage') : text('费用未知', 'Unknown cost')
        const value = b.value === null ? unknown : (b.partial ? text('已知 ', 'Known ') : '') + format(b.value, true)
        return dateSpan(b.from, b.to) + ' · ' + (b.from !== b.to ? text('合计', 'Total') + ' ' : '') + value
          + (b.missing ? text(' · 无回执 ', ' · No receipt ') + b.missing : '')
      }), [bars, metric, format, text])
      const clear = () => {
        graph.current?.children[pinned]?.focus({ preventScroll: true })
        pin(null)
      }
      const keys = (event, i) => {
        const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: last }
        if (!Object.hasOwn(to, event.key)) return
        event.preventDefault()
        event.currentTarget.parentElement.children[Math.max(0, Math.min(last, to[event.key]))].focus()
      }
      const tickCount = bars.length <= 8 ? bars.length : 5
      const ticks = Array.from({ length: tickCount }, (_, i) => Math.round(last * i / (tickCount - 1)))
      const selected = bars[pinned], point = bars[index]
      const details = text('查看明细', 'View details')
      return el('div', { className: 'cm-bill-day-plot', onKeyDown: event => {
        if (event.key !== 'Escape' || !selected || event.target.tagName === 'SELECT') return
        event.preventDefault()
        event.stopPropagation()
        clear()
      } },
        el('div', { className: 'cm-bill-day-info', 'data-long': width > 1 || series.partial },
          el('strong', { dir: 'ltr' }, labels[index]),
          metric === 'cost' && point.calls > 0 && el('small', { className: 'cm-bill-day-usage' },
            point.calls.toLocaleString() + text(' 次调用', ' calls') + ' · ' + point.tokens.toLocaleString() + ' Token'),
          today && el('small', null, index === last ? text('今天截至目前', 'Today so far') : text('全天', 'Full day'))),
        el('div', { className: 'cm-bill-day-grid', dir: 'ltr' },
          el('div', { className: 'cm-bill-day-scale', 'aria-hidden': true },
            ...[1, .5, 0].map(n => el('span', { key: n }, !n ? '0' : max ? format(max * n) : ''))),
          el('div', { className: 'cm-bill-day-bars', role: 'group', 'aria-label': title, ref: graph,
            onPointerLeave: () => move(null), onBlur: () => move(null) },
            ...bars.map((b, i) => action({
              key: b.from, className: 'cm-stat-bar', 'data-highlight': i === index, 'data-unknown': b.value === null,
              tabIndex: i === index ? 0 : -1, 'aria-label': labels[i], 'aria-pressed': i === pinned,
              onPointerEnter: () => move(i), onFocus: () => move(i), onKeyDown: e => keys(e, i),
              onClick: () => pin(i === pinned ? null : i),
            }, el('span', { style: { height: max && b.value ? 'max(2px, ' + b.value / max * 100 + '%)' : 0 } },
              today && el('i', { 'aria-hidden': true }, format(b.value))))),
            !today && width === 1 && average > 0 && max > 0 && el('i', { className: 'cm-bill-mean', 'aria-hidden': true,
              style: { bottom: average / max * 100 + '%' } })),
          el('div', { className: 'cm-bill-day-ticks', 'aria-hidden': true, 'data-dense': tickCount > 5 },
            ...ticks.map(i => el('span', { key: i, style: { left: (i + .5) / bars.length * 100 + '%' } },
              today && i === last ? text('今天', 'Today') : bars[i].from.slice(5).replace('-', '/'))))),
        el('div', { className: 'cm-bill-day-actions' },
          !today && el('select', { className: 'cm-bill-date-picker', 'aria-label': text('选择日期', 'Select dates'),
            value: '', onChange: e => { move(null); pin(Number(e.target.value)) } },
            el('option', { value: '', disabled: true }, text('选择日期', 'Select dates')),
            ...bars.map((b, i) => el('option', { key: b.from, value: i }, (i === pinned ? '✓ ' : '') + labels[i]))),
          selected ? action({ className: 'cm-bill-unpin', onClick: clear }, text('取消固定', 'Unpin'))
            : el('small', null, text('点击固定', 'Pin a bar')),
          !today && action({ className: 'cm-bill-drill', disabled: !selected,
            'aria-label': selected ? details + ' · ' + dateSpan(selected.from, selected.to) : details,
            onClick: () => chooseRange({ from: selected.from, to: selected.to }) }, details, icon('next', 13))))
    }

    function LedgerTrend({ data, basis, kit, text, money, detailMoney, formatTokens, today, chooseRange, metric, setMetric, missingRate, restore }) {
      const days = today ? [...(data.previousDays ?? []), ...data.days] : data.days
      if (days.length < 2) return null
      const series = ledgerSeries(days, metric, basis, kit, missingRate)
      const { points, peak, partial } = series
      const cost = metric === 'cost'
      const format = (n, detail = false) => n == null ? '—' : cost ? (detail ? detailMoney : money)(n)
        : detail ? n.toLocaleString() + (metric === 'tokens' ? ' Token' : text(' 次调用', ' calls'))
          : metric === 'tokens' ? formatTokens(n) : n.toLocaleString(undefined, { maximumFractionDigits: 1 })
      const title = today ? text('今日对比', 'Today in context') : text('每日趋势', 'Daily trend')
      const facts = []
      if (today) {
        const history = points.slice(0, -1)
        const current = points.at(-1), previous = history.at(-1)
        const diff = current.partial || previous.partial ? null : current.value - previous.value
        const average = history.some(p => p.partial) ? null : sum(history, 'value') / history.length
        facts.push([text('今日较昨日全天', 'Today vs. yesterday'), diff === null ? '—' : (diff > 0 ? '+' : diff < 0 ? '−' : '') + format(Math.abs(diff))],
          [text('昨日全天', 'Yesterday'), format(previous.partial ? null : previous.value)],
          [text('前 ' + history.length + ' 日均值', 'Previous ' + history.length + 'd avg.'), format(average)])
      } else {
        facts.push([text('单日最高', 'Peak day') + (peak?.value ? ' · ' + peak.date : ''), format(peak?.value)],
          [text('日均（含空白日）', 'Avg. incl. idle days'), format(series.average)],
          [text('有调用的天数', 'Days with calls'), days.filter(day => day.calls).length + ' / ' + days.length])
      }
      return el('section', { className: 'cm-bill-card cm-bill-days' },
        el('div', { className: 'cm-bill-head' }, heading('chart', title),
          partial && el('small', null, cost ? text('仅显示已知费用', 'Known costs only') : text('仅显示已知用量', 'Known usage only')),
          segment(title, [['cost', basisTitle(basis, text)], ['calls', text('有回执调用', 'Calls with usage')], ['tokens', 'Token']], metric, setMetric)),
        el('div', { className: 'cm-bill-day-body' },
          el(DayPlot, { key: days[0].date + ':' + data.to + ':' + days.length, series, text, format, chooseRange, today, title, restore }),
          el('div', { className: 'cm-bill-day-facts' }, ...facts.map(([name, value], i) =>
            el('div', { key: name }, el('small', null, !today && i === 1 && series.width === 1 && series.average > 0 && el('i', { className: 'cm-bill-mean-key' }), name), el('strong', { dir: 'ltr' }, value))))))
    }

    function LedgerOverview({ data, basis, text, money, detailMoney, formatTokens, kit, missingRate }) {
      const top = data.totals, input = turnInputs(top)
      const metric = (name, value, hint, part) => el('div', { className: 'cm-bill-metric' },
        el('span', null, name), el('strong', { dir: 'ltr', title: part ? cost(part, detailMoney) : value, className: part === basis ? 'cm-bill-sum' : '' }, value),
        el('small', { title: hint }, hint))
      const cost = (part, format = money) => kit.unknownOnly(top) ? '—' : kit.noRecordedPrice(top, missingRate)
        ? text('未定价', 'Unpriced') : format(recordedAmount(top, part))
      const share = (n, total) => total ? kit.feeShare(n, total) : '—'
      return el('section', { className: 'cm-bill-summary' },
        metric(basisTitle('api', text), cost('api'), top.cost ? text('占合计 ', 'Of total · ') + share(top.apiCost, top.cost) : text('已入账估算', 'Recorded estimate'), 'api'),
        metric(basisTitle('plan', text), cost('plan'), top.cost ? text('占合计 ', 'Of total · ') + share(recordedAmount(top, 'plan'), top.cost) : text('按 API 单价折算', 'At API rates'), 'plan'),
        metric(text('合计', 'Total'), cost('total'), text('API + Plan 等值', 'API + Plan equivalent'), 'total'),
        metric(text('调用次数', 'Calls'), top.calls.toLocaleString(), text('全部计费口径', 'All cost bases')),
        metric(text('Token 用量', 'Tokens'), formatTokens(tokenTotal(top)), text('输入 ', 'In ') + formatTokens(input) + text(' · 输出 ', ' · out ') + formatTokens(top.output)),
        metric(text('缓存命中率', 'Cache hit rate'), share(top.cacheRead, input), text('缓存读取 / 总输入', 'Read / all input')))
    }

    function LedgerBreakdown({ data, basis, text, money, detailMoney, formatTokens, kit, chooseModel, filtered }) {
      const top = data.totals, tokens = tokenTotal(top)
      const selected = recordedAmount(top, basis)
      const parts = [['input', text('非缓存输入', 'Uncached input')], ['cacheRead', text('缓存读取', 'Cache read')],
        ['cacheWrite', text('缓存写入', 'Cache write')], ['output', text('输出', 'Output')]]
      const share = (n, total) => total ? kit.feeShare(n, total) : '—'
      return el('div', { className: 'cm-bill-overview' },
        el('section', { className: 'cm-bill-card cm-bill-models' },
          el('div', { className: 'cm-bill-head' }, heading('cube', text('模型费用排行', 'Cost by model')),
            el('small', null, basisTitle(basis, text) + ' · ' + (filtered ? text('点选取消筛选', 'Select to clear') : text('点选筛选', 'Select to filter')))),
          data.models.length ? el('div', { className: 'cm-bill-model-list' }, ...data.models.map(row => {
            const value = recordedAmount(row, basis), unknown = kit.unknownOnly(row)
            const missingPrice = kit.noRecordedPrice(row)
            const split = []
            if (row.apiCost && basis !== 'api') split.push('API ' + money(row.apiCost))
            const plan = recordedAmount(row, 'plan')
            if (plan && basis !== 'plan') split.push(text('Plan 等值 ', 'Plan equiv. ') + money(plan))
            if (!row.priced && !missingPrice) split.push(text('当前缺少单价', 'No current rate'))
            if ((row.attempts?.unknown || kit.unpricedAttempts(row)) && !unknown && !missingPrice) split.push(text('仅已知费用', 'Known cost only'))
            return action({ key: row.key, className: 'cm-bill-model', title: row.key, 'aria-pressed': filtered,
              onClick: () => chooseModel(filtered ? null : row) },
              modelMark(row.provider),
              el('span', { className: 'cm-bill-model-name' }, el('span', { className: 'cm-bill-cut' }, row.model || row.key),
                el('small', { className: 'cm-bill-cut' }, row.provider)),
              el('strong', { dir: 'ltr', title: unknown || missingPrice ? undefined : detailMoney(value) }, unknown ? text('费用未知', 'Unknown cost')
                : missingPrice ? text('未定价', 'Unpriced') : money(value)),
              el('small', null, unknown || missingPrice ? '—' : share(value, selected)),
              el('small', { className: 'cm-bill-model-info' },
                el('span', null, row.calls.toLocaleString() + text(' 次调用', ' calls') + ' · ' + formatTokens(tokenTotal(row)) + ' Token'),
                split.length ? el('span', null, split.join(' · ')) : null),
              el(Meter, { value, total: selected }))
          })) : el('p', { className: 'cm-bill-caption' }, text('暂无可用记录', 'No records available')),
          data.unmodeledCost > 1e-8 && el('p', { className: 'cm-bill-caption' },
            text('未关联模型', 'No model') + ' · ' + money(data.unmodeledCost))),
        el('section', { className: 'cm-bill-card cm-bill-tokens' },
          el('div', { className: 'cm-bill-head' }, heading('tokens', text('Token 构成', 'Token composition')),
            el('small', null, text('占全部 Token', 'Share of all tokens'))),
          el('div', { className: 'cm-bill-bar', 'aria-hidden': true }, ...parts.map(([key]) =>
            el('i', { key, 'data-part': key, style: { width: (tokens ? top[key] / tokens * 100 : 0) + '%' } }))),
          ...parts.map(([key, label]) => el('div', { key, className: 'cm-bill-token-row' },
            el('i', { className: 'cm-bill-dot', 'data-part': key }), label, el('strong', { title: top[key].toLocaleString() }, formatTokens(top[key])),
            el('small', null, share(top[key], tokens)))),
          top.reasoning > 0 && el('small', { className: 'cm-bill-reasoning' },
            text('单列推理 Token ', 'Reasoning tokens · ') + formatTokens(top.reasoning) + text('（不重复计入总量）', ' (not added to the total)'))))
    }

    function LedgerSessions({ data, query, kit, text, money, detailMoney, formatTokens, setOffset, revision, grouped, missingRate, updating }) {
      const [session, inspect] = useState(null)
      const { basis } = query
      const title = text('对话费用排行', 'Cost by conversation')
      const total = recordedAmount(data.totals, basis)
      const ranking = el('section', { className: 'cm-bill-card cm-bill-ranking' },
        el('div', { className: 'cm-bill-head' }, heading('agents', title),
          updating && el('small', { role: 'status' }, text('更新中', 'Updating')),
          el('small', null, data.sessionCount.toLocaleString() + text(' 项', ' entries') + ' · ' +
            (grouped ? text('子代理计入主会话', 'Subagents grouped') : text('普通子代理分列', 'Regular subagents listed separately'))),
          data.sessionCount > 25 && el(kit.Pager, { count: data.sessionCount, offset: data.offset, size: 25, onChange: setOffset, text })),
        el('table', { className: 'cm-bill-table' },
          el('thead', null, el('tr', null, ...[text('对话', 'Conversation'), text('全部调用次数', 'All calls'), 'Token',
            text('缓存命中率', 'Cache hit rate'), basisTitle(basis, text), text('费用占比', 'Cost share')].map(label => el('th', { key: label }, label)))),
          el('tbody', null, ...data.sessions.map((row, i) => {
            const value = recordedAmount(row, basis), inputs = turnInputs(row)
            const missing = kit.unknownOnly(row) || kit.noRecordedPrice(row, missingRate)
            return el('tr', { key: row.id },
              el('td', null, el('div', null, el('small', null, data.offset + i + 1), kit.sessionLink(row, inspect, text, money, missingRate))),
              el('td', null, row.calls.toLocaleString()), el('td', null, formatTokens(inputs + row.output)),
              el('td', null, inputs ? kit.feeShare(row.cacheRead, inputs) : '—'),
              el('td', null, el('strong', { dir: 'ltr', title: missing ? undefined : detailMoney(value) }, missing ? '—' : money(value)),
                total && !missing ? el('small', { className: 'cm-bill-mobile-share' }, kit.feeShare(value, total)) : null),
              el('td', null, el('div', { className: 'cm-bill-share' }, el(Meter, { value, total }),
                total && !missing ? kit.feeShare(value, total) : '—')))
          }))),
        data.unassignedCost > 1e-8 && el('p', { className: 'cm-bill-caption' },
          text('未关联对话', 'No conversation') + ' · ' + money(data.unassignedCost)))
      return el(Fragment, null, ranking,
        session && el(kit.FeeDialog, { title: session.title, text, onClose: () => inspect(null) },
          el(kit.SessionDetail, { api: kit.api, query: { ...query, from: data.from, to: data.to, sessionId: session.id, offset: 0 },
            revision, text, money: detailMoney, formatTokens })))
    }

    // Dates come from the host's ledger clock. An empty start means all retained
    // days. The RPC ranks by basis but only monetary columns split API and Plan.
    function Overview({ state, kit, text, preference, scope, chooseScope, formatTokens, helpers, api, ledgerFailed, locale }) {
      const [page, setPage] = useState(null), [revision, refresh] = useState(0)
      const [model, setModel] = useState(null), [range, setRange] = useState(null)
      const [metric, setMetric] = useState('cost')
      const [detected, detect] = useState(preference.basis)
      const auto = preference.selection === 'auto'
      const basis = auto ? detected : preference.selection
      const today = state.meta.dayKey
      const offset = page?.basis === basis ? page.offset : 0
      const setOffset = offset => setPage({ basis, offset })
      useEffect(() => { setPage(null) }, [basis])
      const money = kit.statisticsMoney(state.config, 'summary')
      const detailMoney = kit.statisticsMoney(state.config)
      const chooseModel = row => { setModel(row); setOffset(0) }
      const backButton = useRef(null), restore = useRef(null), focusBack = useRef(false)
      const chooseRange = row => { restore.current = null; setRange(row); setOffset(0) }
      // Bar ranges get strictly smaller. Record only their parent selection,
      // never the response body. Quick periods always start a fresh selection.
      const inspectRange = row => {
        focusBack.current = true
        chooseRange({ ...row, previous: { range, offset, basis, modelKey: model?.key } })
      }
      const previous = range?.previous
      const goBack = () => {
        if (!previous) return chooseRange(null)
        restore.current = { from: range.from, to: range.to }
        setRange(previous.range)
        setOffset(previous.basis === basis && previous.modelKey === model?.key ? previous.offset : 0)
      }
      useEffect(() => {
        if (focusBack.current) backButton.current?.focus()
        focusBack.current = false
      }, [range])
      const parentRange = previous?.range
      const backLabel = !parentRange ? text('返回全部记录', 'All retained') + ' ×' : text('返回', 'Back') + ' · '
        + (parentRange.n === 7 ? text('近 7 天', '7 days') : parentRange.n === 30 ? text('近 30 天', '30 days')
          : dateSpan(parentRange.from, parentRange.to))
      const query = { sessionId: '', from: scope === 'today' ? today : range?.from ?? '', to: range?.to ?? today,
        provider: model?.provider ?? '', model: model?.model ?? '', basis, offset }
      const key = kit.refreshKeyOf(state, revision)
      const daily = scope === 'today'
      const result = kit.useRequest(kit.api, 'getBillingStatistics', daily ? { ...query, includePreviousWeek: true } : query, key, revision)
      const data = result.value
      // The report returns both amounts and all models, regardless of its
      // sort order. Detect on this exact selection, then re-rank if needed.
      // Report totals already have the query's filters; don't apply the
      // independent sidebar "today" model exclusions to these rows.
      const report = React.useMemo(() => data && ({ ...data.totals, date: data.to,
        byProviderModel: Object.fromEntries(data.models.map(row => [row.key, row])) }), [data])
      useEffect(() => {
        if (!auto || !report || result.loading || result.failed) return
        detect(helpers.todayRate(report, { ...state.config, modelStatistics: undefined }).basis)
      }, [auto, report, result.loading, result.failed, state.config, helpers])
      // Keep the strip and charts on one RPC snapshot. The reporting API
      // includes hidden models, so suppress the strip if scopes differ.
      const showDay = daily && !model && report?.date === today && !state.config.hideTodayCost &&
        !data.models.some(row => state.config.modelStatistics?.[row.key]?.today === false)
      const retry = () => { if (daily) void api.reload(); refresh(n => n + 1) }
      useEffect(() => { if (data && data.pending !== 'directory' && offset && offset >= data.sessionCount) setOffset(0) }, [data, offset])
      const dates = data ? dateSpan(data.from, data.to) : ''
      const empty = data && !hasUsage(data.totals)
      // Only an explicit model filter identifies the rate for comparison days.
      const missingRate = !!model && (data?.models.find(row => row.key === model.key) ?? model).priced === false
      const shared = { data, kit, basis, money, detailMoney, formatTokens, text, missingRate }
      const recent = n => ({ from: new Date(Date.parse(today) - (n - 1) * 86400000).toISOString().slice(0, 10), to: today, n })
      return el(Fragment, null,
        showDay && el(DailySummary, { state: { ...state, today: report }, text, locale, helpers, kit,
          stale: ledgerFailed || result.failed, selected: auto ? '' : basis }),
        el(PageHeader, { kit, text, scope, chooseScope, preference: { ...preference, basis }, query, retry, busy: result.loading }),
        el('div', { className: 'cm-bill-notices' },
          el('span', { className: 'cm-bill-time' }, icon('calendar', 14), dates || query.to),
          el('span', null, scope === 'today' || range ? text('全部对话', 'All conversations') : text('账本保留范围', 'Retained ledger'),
            !model && text(' · 全部模型', ' · all models')),
          model && action({ className: 'cm-bill-clear', title: text('清除筛选', 'Clear filter'), onClick: () => chooseModel(null) }, model.key + ' ×'),
          range && action({ className: 'cm-bill-clear cm-bill-back', onClick: goBack, ref: backButton }, backLabel),
          !daily && data && data.retainedFrom && data.retainedFrom < recent(7).from && el('div', { className: 'cm-bill-period' },
            segment(text('日期范围', 'Date range'), [[0, text('全部', 'All')], [7, text('近 7 天', '7 days')],
              ...(data.retainedFrom < recent(30).from ? [[30, text('近 30 天', '30 days')]] : [])],
            range ? range.n : 0, n => chooseRange(n ? recent(n) : null))),
          preference.error && el('span', { role: 'alert' }, preference.error),
          result.failed && el('div', { className: 'cm-bill-note', role: 'alert' }, result.error, action({ className: 'cm-bill-link', onClick: retry }, text('重试', 'Retry'))),
          data && kit.attemptSummary(data.totals, basis, detailMoney, text)),
        !data ? !result.failed && el('div', { className: 'cm-bill-empty', role: 'status' }, text('加载统计…', 'Loading statistics…'))
          : el(Fragment, null,
            (!empty || daily) && el(LedgerOverview, shared),
            el(LedgerTrend, { ...shared, today: daily, chooseRange: inspectRange, metric, setMetric, restore }),
            empty ? el('div', { className: 'cm-bill-empty' }, icon('calendar', 28), text('所选范围没有已记录的用量。', 'No recorded usage in this range.'))
              : el(Fragment, null,
                el(LedgerBreakdown, { ...shared, chooseModel, filtered: !!model }),
                data.pending === 'directory' ? !result.failed && el('div', { className: 'cm-bill-empty', role: 'status' }, text('对话费用排行', 'Cost by conversation'), ' · ', text('加载中…', 'Loading…'))
                  : el(LedgerSessions, { ...shared, query, setOffset, revision: key, grouped: state.config.includeSubagentCost,
                    updating: data.pending === 'titles' && !result.failed }))))
    }

    async function mount(ctx, store, resolveLocale, helpers) {
      const { loadStatistics, todayRate } = helpers
      const kit = (await loadStatistics()).billing
      const { api, useRequest, refreshKeyOf, statisticsMoney, compressionBillingNotice,
        attemptSummary, feeShare, requestNames, styles, SubagentCostSwitch } = kit

      function Statement({ state, ledgerFailed, dayChoice, api: client, sessionId, formatTokens, locale, text, preference, scope: currentScope, chooseScope }) {
        const { config } = state
        const { basis } = preference
        const [revision, setRevision] = useState(0), [popup, open] = useState(null)
        const [metric, setMetric] = useState('cost'), [group, setGroup] = useState('steps')
        const [page, setPage] = useState({ offset: 0, turnOffset: 0 })
        const { offset, turnOffset, knownTrend } = page
        const [stepQuery, setStepQuery] = useState({ offset: 0, order: 'time', filter: {}, label: '' })
        const table = useRef(null), scope = useRef(null), lastPage = useRef(null), pageTarget = useRef(null)
        const money = statisticsMoney(config, 'summary')
        const detailMoney = statisticsMoney(config)
        const refreshKey = refreshKeyOf(state, revision)
        const read = { background: true, generation: String(refreshKey).slice(0, 96) }
        // Legacy requests rank by basis but retain all calls. Opt into the
        // same pre-pagination filter as trajectory. Exports retain both columns.
        const query = { sessionId, from: '', to: '', provider: '', model: '', basis, basisOnly: basis !== 'total', offset: 0 }
        const result = useRequest(api, 'getSessionBilling', { ...query, offset, turnOffset, includeTrend: true, knownTrend, ...read }, refreshKey)
        const { filter, order } = stepQuery
        const stepResult = useRequest(api, 'getSessionTrajectory', {
          sessionId, basis, offset: stepQuery.offset, order, ...filter, ...read,
        }, refreshKey)
        // Preserve the last *displayed* page and its true offsets while
        // loading another. Statement remounts on scope and currency changes.
        // The request carries the ID of the series we can reuse on this page.
        // An updated snapshot returns a replacement series in the same response.
        const loaded = React.useMemo(() => {
          const data = result.value
          return data && !data.trend && knownTrend && knownTrend === data.snapshotId
            ? { ...data, trend: page.trend } : data
        }, [result.value, page])
        useEffect(() => { if (loaded) lastPage.current = loaded }, [loaded])
        const detail = loaded ?? lastPage.current
        const navigate = (offset, turnOffset) => setPage({ offset, turnOffset,
          ...(detail.trend && detail.snapshotId && { knownTrend: detail.snapshotId, trend: detail.trend }) })
        const returnToPage = () => {
          navigate(detail.offset, detail.turnOffset)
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
        const go = (n, turns) => {
          pageTarget.current = 'table'
          navigate(turns ? offset : n, turns ? n : turnOffset)
        }
        const catalog = React.useMemo(() => categoryCatalog(history, sessionId, text, kit, basis),
          [history, sessionId, text, kit, basis])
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
          table.current?.scrollIntoView({ block: 'start' })
        }
        useEffect(() => {
          if (!result.value) return
          if ((offset && detail.totalCalls <= offset) || (turnOffset && detail.totalTurns <= turnOffset))
            navigate(offset < detail.totalCalls ? offset : 0, turnOffset < detail.totalTurns ? turnOffset : 0)
          if (pageTarget.current) {
            table.current?.focus({ preventScroll: true })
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
        const attempts = detail?.attempts
        const enabled = config.includeSubagentCost === true
        const ledgerMembers = unmatchedMembers(detail, history, sessionId, basis)
        const view = { detail, basis, automatic: preference.selection === 'auto', query, ledgerMembers, history, stepResult, kit, catalog, text, money: detailMoney, formatTokens, inspect: open, open,
          go, sessionId, missing, feeShare, names, enabled, revision: refreshKey, stepQuery, setStepQuery,
          filter: group === 'steps' ? filter : {}, filterBy, group, setGroup, table, retry, parts: hasCalls ? partsOf(detail.rows, names) : [] }
        const referenceDetail = failed || result.loading || detail?.refreshing ? null : detail
        // Older servers have no preferredBasis. A pure Plan ledger still
        // identifies the only useful choice, even if the API page is empty.
        const suggested = referenceDetail && (referenceDetail.preferredBasis ||
          (referenceDetail.recorded.cost > 0 && referenceDetail.recorded.apiCost === 0 ? 'plan' : 'api'))
        useEffect(() => {
          if (suggested && !popup) preference.detect(suggested)
        }, [suggested, popup, preference.detect])
        const reference = text('上下文费用参考', 'Context cost reference')
        const different = detail && history && (detail.totalCalls !== history.totalCalls || changed(detail.cost, history.cost))
        return el(Fragment, null,
            state.today && !config.hideTodayCost && el(DailySummary, { key: state.meta.dayKey,
              state, text, locale, helpers, kit, stale: ledgerFailed, detail: referenceDetail, ...dayChoice }),
            el(PageHeader, { kit, text, preference, scope: currentScope, chooseScope, query, busy, retry, time: sessionTime(detail, locale) },
              el(SubagentCostSwitch, { api, enabled, text }),
              action({ className: 'cm-stat-btn', onClick: () => open({ type: 'context', title: reference }), 'aria-haspopup': 'dialog' }, reference)),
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
              different ? el('span', null, text('步骤与调用统计有差异，归属和分类按步骤记录显示。', 'Step totals differ. Categories and ownership use step data.')) : null,
              detail?.rows.some(row => row.plan) ? el('span', null,
                text('含套餐 API 等值，不等于账户扣款。', 'Includes the plan’s API equivalent, not an account charge.')) : null,
              attempts && attemptSummary(hasCalls ? { attempts: { ...attempts, unknown: 0 } } : detail, basis, detailMoney, text),
              detail?.kinds.some(row => row.unpriced) ? el('span', null, text('存在未定价调用', 'Some calls are unpriced')) : null),
            detail ? hasCalls ? el(Fragment, null,
              el(Reports, { view: { ...view, money, detailMoney },
                trace: el(Trace, { ...view, rate: Number(config.exchangeRate), currency: config.currency, metric, setMetric }) }),
              el(Records, view))
              : el('div', { className: 'cm-bill-empty' }, icon('receipt', 28),
                text('当前口径没有可回放的调用。缺少明细不代表零费用。', 'No calls available for this selection. Missing details do not mean zero cost.'),
                recordedAmount(detail.recorded, basis) > 0 && el('span', null,
                  text('账本', 'Ledger') + ' · ' + money(recordedAmount(detail.recorded, basis))),
                ledgerMembers.length > 0 && el(LedgerMembers, { ...view, money }),
                !view.automatic && otherLedgerCost(detail, basis, money, text),
                basis !== 'total' && action({ className: 'cm-bill-link', onClick: () => preference.choose('total') },
                  text('切换至 API + Plan 等值', 'Show API + Plan equivalent')))
            : !failed ? el('div', { role: 'status', className: 'cm-bill-empty' }, text('正在读取本对话的用量明细…', 'Loading usage records…')) : null,
            popup ? el(DetailDialog, { ...view, popup }) : null)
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
        const [scope, chooseScope] = useState('session')
        const legacy = styles(), today = props.state.meta.dayKey
        const automatic = scope === 'session' ? detected : scope === 'today' ? todayRate(props.state.today, config).basis : 'api'
        const preference = { ...saved, selection: saved.basis, detect, basis: saved.basis === 'auto' ? automatic : saved.basis }
        const common = { kit, text, preference, locale, scope, chooseScope, dayChoice, helpers }
        const key = JSON.stringify([scope, scope === 'session' ? props.sessionId : today, config.currency,
          config.exchangeRate, config.includeSubagentCost, scope === 'session' ? preference.basis : null])
        return el('div', { className: 'cm-stat cm-bill', lang: locale?.id || locale, dir: locale?.dir || 'ltr',
          'data-session-id': props.sessionId, 'data-scope': scope, key },
          legacy && el('style', null, legacy), !sheet?.managed && el('style', null, css),
          el('div', { className: 'cm-bill-shell' },
            scope === 'session' ? el(Statement, { ...props, ...common })
              : today ? el(Overview, { ...props, ...common }) : el(Fragment, null,
                el(PageHeader, { ...common, busy: true }),
                el('div', { className: 'cm-bill-empty', role: 'status' }, text('加载统计…', 'Loading statistics…')))))
      }
    }
    return { mount }
  },
})
