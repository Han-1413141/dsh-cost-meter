    function ModelSidebarSettings({ draft, setDraft, t, visibilityControl = true, numInput }) {
      const cfg = { enabled: false, period: 'today', topN: 5, summary: 'total', position: 'last', defaultOpen: false, remember: true, tokens: false, shares: true, refreshSeconds: 60, dock: false, ...draft?.sidebarModels }
      const set = (key, value) => { if (draft) setDraft({ ...draft, ...(key === 'position' && Object.hasOwn(draft, 'sidebarOrder') ? { sidebarOrder: [] } : {}), sidebarModels: { ...cfg, [key]: value } }) }
      const select = (key, choices) => el('div', { className: 'cm-field', key, 'data-model-field': key }, el('label', null, t('models_' + key)), el('select', { className: 'cm-input', value: cfg[key], onChange: e => set(key, e.target.value) }, choices.map(([value, label]) => el('option', { key: value, value }, t(label)))))
      return el('div', { className: 'cm-grid' },
        visibilityControl ? el('div', { className: 'cm-grid-group' }, t('modelsTitle')) : null,
        ['enabled', 'defaultOpen', 'remember', 'tokens', 'shares', 'dock'].filter(key => visibilityControl || key !== 'enabled').map(key => el('label', { key, className: 'cm-check', 'data-model-field': key }, el('input', { type: 'checkbox', role: visibilityControl ? undefined : 'switch', checked: cfg[key], onChange: e => set(key, e.target.checked) }), t('models_' + key))),
        select('period', [['today', 'modelStatsToday'], ['history', 'modelStatsHistory']]),
        select('position', [['first', 'modelsFirst'], ['afterBalance', 'modelsAfter'], ['last', 'modelsLast']]),
        select('summary', [['total', 'modelsTotal'], ['top', 'modelsTop']]),
        ['topN', 'refreshSeconds'].map(key => el('div', { key, className: 'cm-field' }, el('label', null, t('models_' + key)), numInput({ value: cfg[key] }, v => set(key, Math.max(key === 'topN' ? 1 : 10, Math.min(key === 'topN' ? 10 : 60, Math.floor(v))))))))
    }

// Real footer markup, clipped and scaled only in the small style selector.
// The editable scene itself always stays at its normal size.
function SidebarStyleSample({ render, config, mode, data, examples }) {
  const sample = React.useMemo(() => render({ ...config, sidebarSimple: mode === 'simple', sidebarStyle: mode === 'simple' ? 'standard' : mode }, data, examples), [render, config, mode, data, examples])
  return el('div', { className: 'cm-style-thumbnail', 'aria-hidden': true, inert: '' },
    el('div', { className: 'cm-style-thumbnail-content' }, sample))
}

// Reuse the real footer renderer with only its peak component enabled. These
// presentation-only configs never reach setDraft, RPC or account-query hooks.
function PeakStyleSample({ render, config, data, style }) {
  const preview = React.useMemo(() => ({ ...config, peakStyle: style, sidebarTextOnly: false, peakEnabled: true, peakNotice: true, peakEffectiveAt: '',
    sidebar: false, hideTodayCost: true, hideOfficialBalance: true, hideBudget: true, codexQuotaEnabled: false,
    budget: { ...config.budget, enabled: false }, balance: { ...config.balance, display: 'off' },
    goQuota: { ...config.goQuota, enabled: false }, sidebarModels: { ...config.sidebarModels, enabled: false },
    localSavings: { ...config.localSavings, enabled: false },
    codingPlans: {}, gatewayQuotas: { sources: [] }, customBalances: [], customBalance: { enabled: false },
  }), [config, style])
  const sample = React.useMemo(() => render(preview, data), [render, preview, data])
  return el('span', { className: 'cm-peak-choice-sample', 'aria-hidden': true, inert: '' }, sample)
}

function turnCostPosition(text, config, change) {
  const label = text('本轮费用位置', 'Turn cost position')
  return el('label', { className: 'cm-field' }, el('span', null, label),
    el('select', { className: 'cm-input', 'aria-label': label, value: config?.turnCostPlacement ?? 'turnTail',
      disabled: config?.hideTurnCost === true, onChange: event => change(event.target.value) },
      el('option', { value: 'turnTail' }, text('回复下方单独一行', 'Separate row below the reply')),
      el('option', { value: 'actions' }, text('回复操作栏（紧凑）', 'Reply action bar (compact)'))))
}

// Older hosts only know cost, tokens and both. Keep their closest preset in
// sync, while the preview and both editors use the exact same selection.
function todayFieldOptions(config, text) {
  const keys = ['api', 'plan', 'tokens', 'rate']
  const explicit = keys.filter(key => Array.isArray(config.sidebarTodayFields) && config.sidebarTodayFields.includes(key))
  const fields = explicit.length ? explicit : config.sidebarTodayMetric === 'tokens' ? ['tokens']
    : config.sidebarTodayMetric === 'cost' ? ['api', 'plan'] : ['api', 'plan', 'tokens']
  const labels = {
    api: text('API 费用', 'API cost'), plan: text('Plan 等值', 'Plan equivalent'),
    tokens: text('Token 用量', 'Token usage'),
    rate: text('综合单价', 'Blended rate'),
  }
  return keys.map(key => {
    const checked = fields.includes(key), disabled = checked && fields.length === 1
    const option = 'today-' + (key === 'api' ? 'cost' : key)
    const selector = key === 'rate' ? '[data-cm-unit-price]' : key === 'tokens' ? '[data-cm-today=tokens]' : '[data-cm-amount=' + key + ']'
    const patch = enabled => {
      const next = keys.filter(item => item === key ? enabled : fields.includes(item))
      return { sidebarTodayFields: next, sidebarTodayMetric: !next.includes('tokens') ? 'cost' : next.length === 1 ? 'tokens' : 'both' }
    }
    return { option, label: labels[key], selector, checked, disabled, patch }
  })
}

function sidebarTokenUnitControl(config, text, change) {
  const label = text('Token 单位', 'Token units')
  return el('label', { key: 'today-unit', className: 'cm-field', 'data-inspector-wide': true },
    el('span', null, label),
    el('select', { className: 'cm-input', 'aria-label': label, 'data-display-option': 'today-unit',
      value: config.sidebarTokenUnit ?? 'compact', onChange: event => change(event.target.value) },
      el('option', { value: 'compact' }, text('英文 K / M / B', 'K / M / B')),
      el('option', { value: 'chinese' }, text('中文 万 / 亿', 'Chinese 万 / 亿'))))
}

function DisplayInspector({ props, config, set, selected, selectedPlan, selectPlan, openQuota, openBalance, select, labels, registry, text, region, general = false, examples, previewData, stylesOpen = false, setStylesOpen, currencyChoices, balanceCurrencies = currencyChoices, currencyPatch }) {
  const { t, numInput, displayOptions, quotaPlacementValue, quotaPlacementPatch, quotaPlacementOptions, USAGE_POSITION_SWITCHABLE } = props
  const nested = (key, patch) => set({ [key]: { ...config[key], ...patch } })
  const check = (label, value, change, extra = {}) => el('label', { className: 'cm-check cm-display-switch', key: label, tabIndex: extra.disabled ? -1 : undefined },
    el('span', null, label), el('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: value, onChange: e => change(e.target.checked), ...extra }))
  const field = (label, control) => el('label', { className: 'cm-field', key: label }, el('span', null, label), React.cloneElement(control, { 'aria-label': label }))
  const choice = (label, value, options, change) => field(label, el('select', { className: 'cm-input', value, onChange: e => change(e.target.value) },
    ...options.map(([value, label]) => el('option', { key: value, value }, label))))
  const number = (label, value, change, min = 0, max = 1440) => field(label, numInput({ value, emptyMode: 'ignore' }, v => change(Math.max(min, Math.min(max, v)))))
  const direction = (kind, label = t('barDirectionsTitle')) => React.cloneElement(choice(label, config.barDirections?.[kind] ?? (kind === 'balance' ? 'remaining' : 'used'),
    [['used', t('barDirectionUsed')], ['remaining', t('barDirectionRemaining')]], value => nested('barDirections', { [kind]: value })), { 'data-inspector-wide': true })
  const display = key => field(text('显示位置', 'Placement'), el('select', { className: 'cm-input', value: config[key]?.display === 'off' ? 'sidebar' : config[key]?.display ?? 'both', onChange: e => set({ [key]: { ...config[key], display: e.target.value }, ...(key === 'balance' ? { hideOfficialBalance: false } : {}) }) }, ...displayOptions(t).filter(option => option.props.value !== 'off')))
  const todayPreset = mode => config.sidebarTodayFields?.length ? {} : { sidebarTodayMetric: mode }
  const sessionUnit = () => choice(text('会话与每轮消耗单位', 'Session and turn unit'), config.sessionCostUnit ?? 'money',
    [['money', text('金额', 'Money')], ['credits', text('千问 Credits（估算）', 'Qwen Credits (estimated)')]], value => set({ sessionCostUnit: value }))
  const qwenQuotaUnit = () => choice(text('千问套餐显示口径', 'Qwen quota display'), config.qwenQuotaUnit ?? 'both',
    [['percent', text('百分比', 'Percentage')], ['credits', 'Credits'], ['both', text('两者', 'Both')]], value => set({ qwenQuotaUnit: value }))
  const precision = (label, value, save) => React.cloneElement(choice(label, value ?? 2,
    [['configured', text('跟随货币设置', 'Currency setting')], ...Array.from({ length: 11 }, (_, i) => [i, String(i)])],
    v => save(v === 'configured' ? v : Number(v))), { 'data-inspector-wide': true })
  const balanceOptions = () => [['auto', text('自动 · 人民币', 'Automatic (CNY in Chinese)')], ['native', text('原币种', 'Native currency')],
    ['display', text('跟随显示币种', 'Follow display currency')], ...(balanceCurrencies ?? [])]
  const walletControls = () => [
    React.cloneElement(choice(text('余额显示币种', 'Balance currency'), config.balance?.currency ?? 'auto',
      balanceOptions(),
      value => nested('balance', { currency: value })),
    { 'data-inspector-wide': true }),
    precision(text('余额小数位', 'Balance decimal places'), config.balance?.decimals, decimals => nested('balance', { decimals })),
  ]
  const planBalanceControls = () => [
    React.cloneElement(choice(text('套餐余额币种', 'Plan balance currency'), config.planBalanceCurrency ?? 'auto',
      [['balance', text('跟随余额显示币种', 'Follow balance currency')], ...balanceOptions()],
      value => set({ planBalanceCurrency: value })), { 'data-inspector-wide': true }),
    precision(text('套餐余额小数位', 'Plan balance decimal places'), config.planBalanceDecimals, value => set({ planBalanceDecimals: value })),
    el('p', { className: 'cm-inspector-note cm-inspector-help' }, text('套餐和网关共用，仅换算货币金额，积分和用量不变。', 'Applies to plans and gateways. Only money is converted. Credits and usage stay unchanged.')),
  ]
  const sessionControls = () => [
    sessionUnit(),
    choice(text('会话金额小数位', 'Session amount precision'), config.sessionMoneyPrecision ?? 'configured',
      [['configured', text('跟随货币设置', 'Currency setting')], ['two', text('两位', 'Two decimals')]], value => set({ sessionMoneyPrecision: value })),
    choice(t('positionLabel'), config.position === 'off' ? (region === 'conversation' ? 'header' : 'dock') : config.position ?? 'dock', [['dock', t('positionDock')], ['header', t('positionHeader')]], value => set({ position: value })),
    check(t('sessionCostCompact'), config.sessionCostCompact === true, value => set({ sessionCostCompact: value })),
    el('p', { className: 'cm-inspector-note cm-inspector-help' }, text('悬停查看费用分项。', 'Hover to see the cost breakdown.')),
    check(text('会话列表附显会话 ID', 'Show session IDs in session lists'), config.showSessionId === true, value => set({ showSessionId: value })),
    check(t('includeSubagentCost'), config.includeSubagentCost === true, value => set({ includeSubagentCost: value }))]
  let controls = []
  if (selected === 'budget') controls = [
    config.budget?.enabled !== true && !examples ? el('p', { className: 'cm-inspector-note' }, text('先在“概览”中设置预算，启用后会在这里显示。', 'Set up a budget in Overview to show it here.')) : null,
    check(t('budgetDetailLabel'), config.budget?.detail !== false, value => nested('budget', { detail: value }), { 'data-display-option': 'budget-detail' }), direction('budget')]
  if (selected === 'today') controls = [
    ...todayFieldOptions(config, text).map(({ option, label, checked, disabled, patch }) =>
      check(label, checked, enabled => set(patch(enabled)), { 'data-display-option': option, disabled })),
    sidebarTokenUnitControl(config, text, sidebarTokenUnit => set({ sidebarTokenUnit })),
  ]
  if (selected === 'localSavings') {
    const cfg = { providerPrefix: 'local', referenceModel: 'deepseek-flash', priceTier: 'offPeak', ...config.localSavings }
    const models = [...new Set([cfg.referenceModel, ...Object.keys(config.prices?.models ?? {})])].sort()
    controls = [
      field(text('渠道 ID 前缀', 'Provider ID prefix'), el('input', { className: 'cm-input', key: cfg.providerPrefix, defaultValue: cfg.providerPrefix, maxLength: 128,
        onBlur: event => { const value = event.target.value.trim(); if (value && value !== cfg.providerPrefix) nested('localSavings', { providerPrefix: value }); else event.target.value = cfg.providerPrefix },
        onKeyDown: event => { if (event.key === 'Enter') event.currentTarget.blur() } })),
      choice(text('参考模型', 'Reference model'), cfg.referenceModel, models.map(id => [id, id]), value => nested('localSavings', { referenceModel: value })),
      choice(text('参考档位', 'Reference tier'), cfg.priceTier, [['offPeak', text('谷时价', 'Off-peak')], ['peak', text('峰时价', 'Peak')], ['base', text('基础价', 'Base')]], value => nested('localSavings', { priceTier: value })),
      el('p', { className: 'cm-inspector-note' }, text('按匹配渠道的 Token 用量折算 API 费用，默认匹配 local 开头的渠道。日、周、月和累计使用同一参考价；累计范围随历史保留设置。', 'Converts token usage from matching providers to API-equivalent costs; the default prefix is local. All periods use one reference rate. Total follows history retention.')),
    ]
  }
  const quickHide = () => check(text('点击名称快速隐藏余额', 'Click name to hide balance'), config.balance?.quickHide === true, value => nested('balance', { quickHide: value }), { 'data-display-option': 'balance-quick-hide', title: text('点击名称隐藏或显示，点击金额刷新。', 'Click the name to hide/show; click the amount to refresh.') })
  if (selected === 'balance') controls = [display('balance'),
    React.cloneElement(choice(t('balanceSourceChoice'), config.balance?.source ?? 'auto',
      [['auto', t('balanceSourceAuto')], ['account', t('balanceSourceAccount')]],
      value => nested('balance', { source: value })),
    { 'data-inspector-wide': true, 'data-display-option': 'balance-source-choice' }),
    el('p', { className: 'cm-inspector-note cm-inspector-help' }, t('balanceSourceHint')),
    quickHide(),
    // 控件区在面板够宽时是两列;这一项跨满整行(与上方「调整组件」同宽),
    // 保留完整的币种名称也不会被半宽列截断。
    ...walletControls(),
    check(text('仅官方渠道显示', 'Show only on official channels'), config.balance?.officialChannelOnly === true, value => nested('balance', { officialChannelOnly: value }), { 'data-display-option': 'balance-official-only', title: text('仅影响侧栏余额。', 'Applies to sidebar balances.') }),
    check(text('显示余额来源（DeepSeek）', 'Show balance source (DeepSeek)'), config.balance?.showSource === true, value => nested('balance', { showSource: value }), { 'data-display-option': 'balance-source' }),
    check(text('余额进度条 (蓝=余额,橙=当日,灰=已用)', 'Balance progress bar (blue=balance, orange=today, gray=spent)'), config.balance?.showProgressBar === true, value => nested('balance', { showProgressBar: value }), { 'data-display-option': 'balance-progress' }),
    config.balance?.showProgressBar === true ? field(t('balanceBudgetCapLabel'), numInput({ value: config.balance?.budgetCap ?? '', emptyMode: 'clear' },
      value => nested('balance', { budgetCap: value > 0 ? Math.min(1e12, value) : null }))) : null,
    number(t('refreshIntervalLabel'), config.balance?.refreshMinutes ?? 5, value => nested('balance', { refreshMinutes: Math.floor(value) }), 1),
    config.balance?.showProgressBar === true && !config.balance?.budgetCap
      ? el('p', { className: 'cm-inspector-note' }, t('balanceNoCap')) : null,
    direction('balance'),
    openBalance && config.hideOfficialBalance !== true ? el('button', { type: 'button', className: 'cm-btn small', 'data-display-action': 'open-balance', onClick: openBalance }, text('官方账户余额设置 →', 'Account balance settings →')) : null]
  if (selected === 'go') controls = [
    props.state.goQuota?.status !== 'ok' && !examples ? el('p', { className: 'cm-inspector-note' }, text('配置并获取 Go 额度后显示；这里只调整外观。', 'Shown after Go quota is configured and available.')) : null,
    field(text('显示位置', 'Placement'), el('select', { className: 'cm-input', value: quotaPlacementValue(config.goQuota, config.quotaStrip, 'go'), onChange: e => nested('goQuota', quotaPlacementPatch(e.target.value)) }, ...quotaPlacementOptions(t).filter(option => option.props.value !== 'off'))), choice(text('主进度条', 'Primary window'), config.goQuota?.main ?? 'rolling', [['rolling', '5h'], ['weekly', text('周', 'Week')], ['monthly', text('月', 'Month')]], value => nested('goQuota', { main: value })),
    check(t('goDetailLabel'), config.goQuota?.detail !== false, value => nested('goQuota', { detail: value }), { 'data-display-option': 'go-detail' }),
    config.sidebarTextOnly ? React.cloneElement(choice(text('纯文字窗口排列', 'Text-only window layout'), config.goQuota?.textLayout ?? 'horizontal',
      [['horizontal', text('横向', 'Horizontal')], ['vertical', text('纵向', 'Vertical')]],
      value => nested('goQuota', { textLayout: value })), { 'data-inspector-wide': true }) : null,
    direction('go'),
    number(t('refreshIntervalLabel'), config.goQuota?.refreshMinutes ?? 15, value => nested('goQuota', { refreshMinutes: Math.floor(value) }), 1)]
  if (selected === 'peak') controls = [el(PeakTimeZoneControl, { config, locale: props.locale, onChange: value => set({ peakTimeZone: value }) }),el('div', { className: 'cm-peak-control' },
    el('div', { className: 'cm-peak-control-heading' }, text('样式', 'Style')),
    config.sidebarTextOnly ? el('p', { className: 'cm-inspector-note' }, text('侧栏纯文字模式已隐藏进度条。选择下方样式可恢复侧栏进度条。', 'Sidebar text-only mode hides progress bars. Choose a style below to restore sidebar bars.')) : null,
    el('div', { className: 'cm-peak-style-choices', role: 'group', 'aria-label': text('峰谷条样式', 'Peak bar style') },
      ...[['progress', text('进度条', 'Progress'), text('时间进度 · 倒计时与切换时刻', 'Time progress, countdown and switch time')],
        ['compact', text('细条', 'Slim'), text('橙蓝细条 · 单行显示', 'Orange and blue strip in one line')],
        ['classic', text('分段', 'Segmented'), text('分段轨道 · 标记与胶囊提示', 'Segments, a marker and a status pill')]].map(([value, label, description]) => {
        const active = (config.peakStyle ?? 'compact') === value
        return el('button', { key: value, type: 'button', className: 'cm-peak-style-choice', title: description, 'aria-label': label, 'aria-pressed': active, onClick: () => set({ peakStyle: value, sidebarTextOnly: false }) },
          el('span', { className: 'cm-peak-choice-heading' }, el('strong', null, label),
            el('span', { className: 'cm-peak-choice-status', 'aria-hidden': true }, active ? text('已选', 'Selected') : el('i'))),
          el(PeakStyleSample, { render: props.renderSidebar, config: previewData.config, data: previewData.state, style: value }))
      }))),
    config.peakStyle === 'progress' || config.sidebarTextOnly ? React.cloneElement(choice(text('显示时间', 'Time display'), config.peakTimeDisplay ?? 'both',
      [['both', text('倒计时 + 切换时间', 'Countdown + switch time')], ['countdown', text('只看倒计时', 'Countdown')], ['switch', text('只看切换时间', 'Switch time')]], value => set({ peakTimeDisplay: value })), { 'data-display-option': 'peak-time' }) : null]
  if (selected === 'models') {
    const names = { models_remember: text('记住展开', 'Remember'), models_tokens: 'Token', models_shares: text('费用占比', 'Cost share') }
    controls = [el(ModelSidebarSettings, { ...props, visibilityControl: false, t: key => names[key] ?? t(key) })]
    if (region === 'composer') controls = [choice(text('统计周期', 'Period'), config.sidebarModels?.period ?? 'today',
      [['today', t('modelStatsToday')], ['history', t('modelStatsHistory')]], value => nested('sidebarModels', { period: value })),
      el('p', { className: 'cm-inspector-note' }, text('显示花费最高的模型。侧栏明细在“侧栏”页调整。', 'Shows the highest-cost model. Customize sidebar details in Sidebar.'))]
  }
  if (selected === 'dock-cost' || selected === 'badge') controls = sessionControls()
  if (selected === 'turn') controls.push(
    React.cloneElement(turnCostPosition(text, config, value => set({ turnCostPlacement: value })), { 'data-inspector-wide': true }),
    React.cloneElement(sessionUnit(), { 'data-inspector-wide': true }))
  if (selected === 'sessionList') controls = [choice(text('统计周期', 'Period'), config.sessionListCostPeriod ?? 'total',
    [['total', text('累计', 'Total')], ['today', text('今日', 'Today')]], value => set({ sessionListCostPeriod: value })),
    el('p', { className: 'cm-inspector-note' }, text('只读取可见会话的账本费用，沿用金额口径。窄栏不显示。', 'Reads ledger amounts for visible sessions using the current cost basis. Hidden in the narrow rail.'))]
  if (selected === 'corner') controls = [['goRolling', 'cornerGoRolling'], ['goWeekly', 'cornerGoWeekly'], ['goMonthly', 'cornerGoMonthly'], ['budget', 'cornerBudget']]
    .map(([key, label]) => check(t(label), config.corner?.[key] !== false, value => nested('corner', { [key]: value })))
  if (selected?.startsWith('strip-')) controls = [direction(selected === 'strip-plans' ? 'plan' : selected.slice(6))]
  if (selected === 'strip-plans') controls.push(qwenQuotaUnit(), check(text('显示套餐余额', 'Show plan balance'), config.quotaStrip?.planAmounts !== false, value => nested('quotaStrip', { planAmounts: value }), { 'data-display-option': 'plan-amounts' }),
    ...planBalanceControls(),
    // 横条跟随当前会话(issue #661):只显示当前对话所用套餐的额度,预算横条不受影响。
    check(text('侧栏和输入框上方只显示当前对话所用套餐的额度', 'Only show the current session’s plan in the sidebar and above the composer'), config.quotaStrip?.followSession === true, value => nested('quotaStrip', { followSession: value }), { 'data-display-option': 'plan-follow-session' }))
  const customKeys = Object.keys(registry ?? {}).filter(key => key.startsWith('customBalance'))
  if (customKeys.includes(selected)) controls = [quickHide(), ...walletControls(),
    check(text('余额进度条（与官方余额共用）', 'Progress bar (shared with official balance)'), config.balance?.showProgressBar === true, value => nested('balance', { showProgressBar: value }), { 'data-display-option': 'balance-progress' }), direction('balance'),
    el('button', { type: 'button', className: 'cm-btn small', onClick: openQuota }, text('在额度页设置各来源 →', 'Configure sources in Quotas →'))]
  if (selected === 'plan') {
    const entry = config.codingPlans?.[selectedPlan] ?? {}
    const setPlanDisplay = value => set({ codingPlans: { ...config.codingPlans, [selectedPlan]: { ...entry, sidebarAfterSuccess: false, ...quotaPlacementPatch(value) } } })
    controls = [
      choice(text('套餐', 'Plan'), selectedPlan, props.planOptions, selectPlan),
      selectedPlan === 'qwen' ? qwenQuotaUnit() : null,
      field(text('显示位置', 'Placement'), el('select', { className: 'cm-input', value: quotaPlacementValue(entry, config.quotaStrip, 'plans'), onChange: e => setPlanDisplay(e.target.value) }, ...quotaPlacementOptions(t).filter(option => option.props.value !== 'off'))),
      ...planBalanceControls(),
      ...(config.gatewayQuotas?.sources ?? []).flatMap((source, index) => source.enabled ? [check(source.label || source.id,
        ['both', 'sidebar'].includes(source.display), visible => nested('gatewayQuotas', { sources: config.gatewayQuotas.sources.map((item, i) =>
          i === index ? { ...item, display: visible ? 'both' : 'settings' } : item) }))] : []),
      direction('plan', text('所有套餐的进度条方向', 'Bar direction for all plans')),
      choice(text('套餐额度样式', 'Plan quota style'), config.planQuotaStyle ?? 'bars', [['bars', text('横向进度条', 'Bars')], ['gauge', text('开口圆环', 'Open rings')]], value => set({ planQuotaStyle: value })),
      el('button', { type: 'button', className: 'cm-btn small', onClick: openQuota }, text('账户与额度设置 →', 'Account and quota settings →')),
    ]
  }
  if (selected === 'codex' || selected === 'strip-codex') controls = [
    check(t('codexQuotaEnabled'), config.codexQuotaEnabled === true, value => set({ codexQuotaEnabled: value }), { 'data-display-option': 'codex-enabled' }),
    check(text('全局重置和发券提醒', 'Global reset and grant alerts'), config.codexResetAlerts !== false,
      value => set({ codexResetAlerts: value }), { 'data-display-option': 'codex-alerts' }),
    el('p', { className: 'cm-inspector-note' }, text(
      '默认开启。仅在有明确时间的高可信预告或近期重置、发券记录出现时弹窗。一般概率变化不提醒。',
      'On by default. Alerts require a strong dated announcement or a recent reset or grant report. Odds alone never trigger a popup.')),
    check(text('第三方重置预告与预测', 'Third-party reset forecast'), config.codexResetForecast === true,
      value => set({ codexResetForecast: value }), { 'data-display-option': 'codex-forecast' }),
    el('p', { className: 'cm-inspector-note' }, text(
      '默认关闭。开启后，◆ 标记预告截止时间，悬停可看 24h / 48h 概率。前两项任一开启时，显示额度会匿名查询 codex-reset.com，网站可见 IP 和插件标识，不发送账号、凭据或额度。关闭两项即停查。第三方消息可能延迟或误报，以账户为准。',
      'Off by default. ◆ marks deadlines. Hover for 24h / 48h odds. Either option queries codex-reset.com while quota is displayed. The site sees your IP and plugin identifier, never your account, credentials or quota. Turn both off to stop. Unofficial data may be late or incorrect. Check your account.')),
    check(text('重置券到期前 24 小时提醒', 'Alert 24h before reset credit expiry'), config.codexResetExpiryAlerts === true,
      value => set({ codexResetExpiryAlerts: value }), { 'data-display-option': 'codex-expiry-alerts' }),
    el('p', { className: 'cm-inspector-note' }, text('仅在已知有效期时提醒。用券建议和到期提醒在本地计算，不会自动使用券。', 'Only for known expiries. Advice and expiry alerts run locally. Credits are never redeemed automatically.')),
    choice(text('数据源', 'Data source'), config.codexQuotaSource ?? 'auto',
      [['auto', text('自动检测', 'Auto-detect')], ['pi-ai', text('DSH pi-ai 登录', 'DSH pi-ai login')], ['chatgpt-sub', 'dsh-chatgpt-sub'], ['connect', 'dsh-codex-connect'], ['subscription', 'dsh-codex-subscription'], ['chatgpt', '@eddyskywalker/dsh-chatgpt-subscription'], ['subscriptions', 'dsh-plugin-subscriptions']],
      value => set({ codexQuotaSource: value })),
    el('p', { className: 'cm-inspector-note cm-inspector-help' }, text('自动检测依次尝试 Codex 订阅插件、DSH pi-ai 登录、dsh-chatgpt-sub、ChatGPT 订阅插件、Codex Connect 与 dsh-plugin-subscriptions。指定数据源只显示该来源当前账号的额度。', 'Auto tries Codex Subscription, DSH pi-ai, dsh-chatgpt-sub, ChatGPT Subscription, Codex Connect, then dsh-plugin-subscriptions. Selecting a source shows only that source’s current account.')),
    config.codexQuotaEnabled !== true ? el('p', { className: 'cm-inspector-note' }, text('额度查询未开启。打开上方开关后，可在侧栏和输入区显示。', 'Quota queries are disabled. Enable the switch above to show quota in the sidebar and composer.')) : null,
    el('button', { type: 'button', className: 'cm-btn small', onClick: openQuota }, text('账户与额度设置 →', 'Account and quota settings →'))]
  if (selected === 'general') controls = [
    // 语言与币种是长文本下拉框:和余额显示币种一样各占一整行,避免被两列网格截断。
    React.cloneElement(choice(t('languageLabel'), config.locale ?? 'auto', [['auto', t('localeAuto')], .../* UI_LANGUAGE_CHOICES */ [['zh', '简体中文'], ['en', 'English']]], value => set({ locale: value })), { 'data-inspector-wide': true }),
    React.cloneElement(check(t('translateGatewayQuotaLabels'), config.translateGatewayQuotaLabels !== false,
      value => set({ translateGatewayQuotaLabels: value }), { 'data-display-option': 'translate-quota-labels' }),
      { 'data-inspector-wide': true, title: t('translateGatewayQuotaLabelsHint') }),
    React.cloneElement(choice(t('currencyLabel'), config.currency ?? 'CNY', currencyChoices, value => { const patch = currencyPatch(value, config); if (patch !== null) set(patch) }), { 'data-inspector-wide': true }),
    check(text('每日自动更新汇率', 'Update exchange rates daily'), config.exchangeRateAuto !== false, value => set({ exchangeRateAuto: value })),
    config.exchangeRateAuto !== false ? el('p', { className: 'cm-inspector-note' }, text('参考汇率每日更新；人民币和欧元保留记录时的汇率，其他币种按最新参考汇率折算。', 'Daily reference rates; CNY and EUR keep their recorded rates, other currencies use the latest rate.'), config.exchangeRateDate ? ' · ' + config.exchangeRateDate : '') : null,
    number(t('rateLabel'), config.exchangeRate ?? 1, value => set({ exchangeRate: value, exchangeRateAuto: false }), 0.000001, 1e9),
    number(t('decimalsLabel'), config.decimals ?? 2, value => set({ decimals: Math.floor(value) }), 0, 10),
    USAGE_POSITION_SWITCHABLE ? choice(t('usagePositionLabel'), config.usage?.position ?? 'cost', [['cost', t('usagePositionCost')], ['general', t('usagePositionGeneral')], ['section', t('usagePositionSection')]], value => nested('usage', { position: value })) : null]
  if (general) return el('details', { className: 'cm-display-general cm-display-inspector' },
    el('summary', null, text('通用设置 · 外观、金额与语言', 'General · appearance, currency and language')),
    el('div', { className: 'cm-display-preferences' }, el(SkinTransparency, { config, set, text })),
    el('div', { className: 'cm-general-grid' }, ...controls))
  const mode = config.sidebarSimple ? 'simple' : config.sidebarStyle === 'entry' ? 'entry' : config.sidebarStyle === 'icons' ? 'icons' : config.sidebarStyle === 'summary' ? 'summary' : config.sidebarStyle === 'compact' ? 'compact' : 'standard'
  const showStyles = region === 'sidebar' && stylesOpen
  const selection = registry[selected]
  const scope = region === 'sidebar' ? text('在侧栏显示', 'Show in sidebar') : region === 'composer' ? text('在输入区显示', 'Show in composer') : text('在会话内容显示', 'Show in conversation')
  const state = props.state
  const waitingForData = {
    budget: config.budget?.enabled !== true,
    balance: state.balance?.status !== 'ok' && !state.balanceAccounts?.some(account => account.status === 'ok'),
    go: config.goQuota?.enabled === false || state.goQuota?.status !== 'ok',
    plan: config.codingPlans?.[selectedPlan]?.enabled !== true || state.codingPlans?.[selectedPlan]?.status !== 'ok',
    ...Object.fromEntries(customKeys.map(key => [key, !state.customBalances?.some(snapshot =>
      snapshot.index === Number(key.split(':')[1] ?? 0) && snapshot.status === 'ok')])),
    codex: state.displayPreviewCodex?.status !== 'ok',
  }
  let status = null
  if (selection && !selection.on) status = text('当前已关闭显示', 'Display is off')
  else if (region === 'sidebar' && config.sidebarSimple && ['budget', 'go', 'models'].includes(selected) && !waitingForData[selected]) {
    status = text('简洁布局中只显示摘要', 'Simple layout shows a summary')
  } else if (region === 'sidebar' && waitingForData[selected]) {
    if (selected === 'balance') {
      const detail = typeof state.balance?.message === 'string' ? state.balance.message.trim() : ''
      status = detail
        ? text('允许显示，暂无可用数据：' + detail, 'Display is on, awaiting data: ' + detail)
        : text('允许显示，暂无可用数据：若已登录 DSH DeepSeek 账号，可将下方「余额来源」切为「DSH 登录钱包」，或在「概览 → 官方账户余额」配置开放平台 API Key 后刷新。', 'Display is on, awaiting data: if signed in to a DSH DeepSeek account, switch Balance source below to "DSH account wallet", or configure an Open Platform API key in Overview → Account balance and refresh.')
    } else status = text('允许显示，暂无可用数据', 'Display is on, awaiting data')
  }
  return el('aside', { className: 'cm-display-inspector cm-inspector-unified', 'data-component': selected ?? '', 'aria-label': text('外观与组件设置', 'Appearance and component settings') },
    field(text('调整组件', 'Customize'), el('select', { className: 'cm-input', value: selected ?? '', onChange: event => select(event.target.value) },
      ...(region === 'sidebar' ? ['sessionList','budget','balance','today','peak','models','go','plan',...customKeys,'codex','localSavings'] : region === 'composer' ? ['strip-budget','strip-go','strip-plans','strip-codex','dock-cost','corner','models'] : ['session-header','badge','turn']).map(key => el('option', { key, value: key }, labels[key])))),
    selection ? el('div', { className: 'cm-inspector-visibility', title: scope }, check(text('显示此组件', 'Show this component'), selection.on, () => set(selection.patch), { 'data-display-toggle': selected })) : null,
    selected ? el('div', { className: 'cm-inspector-controls', key: selected, 'data-inspector': selected },
      status ? el('p', { className: 'cm-inspector-note cm-inspector-state' }, status) : null, ...controls) : null,
    region === 'sidebar' ? el('div', { className: 'cm-inspector-global' },
      el('h3', null, text('侧栏全局设置', 'Sidebar-wide settings')),
      check(text('今日消费与余额同行', 'Today and balance on one line'), config.sidebarTodayBalanceInline === true, value => set({ sidebarTodayBalanceInline: value, ...(value ? todayPreset('cost') : {}) }), { 'data-display-option': 'today-balance-inline' }),
      check(text('额度卡跟随当前会话供应商', 'Quota card follows the session provider'), config.sidebarFocusProvider !== false, value => set({ sidebarFocusProvider: value }), { 'data-display-option': 'sidebar-focus-provider' }),
      check(text('入口浮层显示全部 Magpie 供应商', 'Show all Magpie providers in the entry popover'), config.sidebarMagpieOverview === true, value => set({ sidebarMagpieOverview: value }), { 'data-display-option': 'sidebar-magpie-overview' }),
      check(text('隐藏进度条，仅显示紧凑文本', 'Hide progress bars, show compact text'), config.sidebarTextOnly === true, value => set({ sidebarTextOnly: value }), { 'data-display-option': 'sidebar-text-only' }),
      check(text('隐藏侧栏卡片边框和分隔线', 'Hide sidebar card borders and dividers'), config.sidebarHideBorders === true, value => set({ sidebarHideBorders: value }), { 'data-display-option': 'sidebar-hide-borders' }),
      el('button', { type: 'button', className: 'cm-inspector-layout', 'aria-expanded': stylesOpen, onClick: () => setStylesOpen?.(!stylesOpen) }, text('侧栏布局', 'Sidebar layout'), el('span', null, text(mode === 'entry' ? '入口' : mode === 'icons' ? '图标' : mode === 'summary' ? '合并卡片' : mode === 'simple' ? '简洁' : mode === 'compact' ? '紧凑' : '标准', mode === 'entry' ? 'Button' : mode === 'icons' ? 'Icons' : mode === 'summary' ? 'Combined card' : mode === 'simple' ? 'Simple' : mode === 'compact' ? 'Compact' : 'Standard'), stylesOpen ? ' ▴' : ' ▾'))) : null,
    showStyles ? el('div', { className: 'cm-preview-style-options', role: 'group', 'aria-label': text('侧栏布局', 'Sidebar layout') },
      ...[['icons', text('图标', 'Icons')], ['entry', text('入口', 'Button')], ['summary', text('合并卡片', 'Combined card')], ['simple', text('简洁', 'Simple')], ['standard', text('标准', 'Standard')], ['compact', text('紧凑', 'Compact')]].map(([value, label]) =>
        el('div', { key: value, role: 'button', tabIndex: 0, 'aria-pressed': mode === value,
          onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.currentTarget.click() } },
          onClick: () => set({ sidebarSimple: value === 'simple', sidebarSimplePromptSeen: true, ...(value === 'simple' ? {} : { sidebarStyle: value }), ...(value === 'summary' ? { ...(Object.hasOwn(config, 'sidebarSummaryPromptSeen') ? { sidebarSummaryPromptSeen: true } : {}), ...todayPreset('both'), peakStyle: 'progress', ...(Object.hasOwn(config, 'sidebarOrder') ? { sidebarOrder: ['today', 'balance', 'peak', ...(config.sidebarOrder ?? []).filter(key => !['today', 'balance', 'peak'].includes(key))] } : {}) } : {}) }) },
          el(SidebarStyleSample, { render: props.renderStyleSample, config: previewData.config, data: previewData.state, examples, mode: value }), el('span', { className: 'cm-style-caption' }, label)))) : null,
    el(DisplayInspector, { props, config, set, selected: 'general', text, general: true, currencyChoices, currencyPatch }))
}
