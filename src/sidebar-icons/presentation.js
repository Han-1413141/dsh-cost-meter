// Pure presentation only; the host's peak/calendar and billing helpers own the facts.
// Explicit initials are identifiers, not third-party brand logos. Coverage is checked against CODING_PLAN_ROWS.
export const PLAN_ICON_MARKS = { opendesign: 'OD', anthropic: 'CL', zai: 'GL', minimax: 'MM', kimi: 'KI',
  openrouter: 'OR', siliconflow: 'SF', commandcode: 'CC', 'ollama-cloud': 'OL', openkodo: 'OK', modelgo: 'MG', 'modelgo-cn': 'CN', clinepass: 'CP', scnet: 'SC',
  volcengine: 'VA', 'volcengine-agent': 'AG', qwen: 'QW', tokenplus: 'TP', mimo: 'MI', 'baidu-coding': 'BD', workbuddy: 'WB', trae: 'TR', factory: 'FD' }
export function iconMark(kind, id, title) {
  if (kind === 'plan') return PLAN_ICON_MARKS[id] ?? (String(id || title).replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'PL')
  if (kind === 'gateway') return Array.from(String(title).trim()).slice(0, 2).join('').toUpperCase() || 'GW'
  return null
}
// Verified provider identities only. Unknown/custom gateways must not inherit a brand from their label.
export const PLAN_ICON_LOGOS = { anthropic: 'claude', zai: 'zai', minimax: 'minimax', kimi: 'kimi', openrouter: 'openrouter',
  siliconflow: 'siliconcloud', commandcode: 'commandcode', clinepass: 'cline', volcengine: 'volcengine', 'volcengine-agent': 'volcengine',
  qwen: 'qwen', mimo: 'xiaomimimo', 'baidu-coding': 'baiducloud', workbuddy: 'workbuddy' }
// Built-in balance adapters own a brand mark. Custom HTTP entries never do: their adapter is the
// literal 'custom' string, so a user-supplied label can never pick a provider's logo.
export const CUSTOM_BALANCE_ICON_LOGOS = { tokenrhythm: 'tokenrhythm' }
/** Brand mark for one custom balance card, or null when the card is user-defined. */
export function customBalanceLogo(adapter) {
  return Object.hasOwn(CUSTOM_BALANCE_ICON_LOGOS, adapter) ? CUSTOM_BALANCE_ICON_LOGOS[adapter] : null
}
export function sidebarIconLogo(kind, id) {
  if (kind === 'plan') return Object.hasOwn(PLAN_ICON_LOGOS, id) ? PLAN_ICON_LOGOS[id] : null
  return kind === 'balance' ? 'deepseek' : kind === 'codex' ? 'openai' : kind === 'claude' ? 'claude' : kind === 'go' ? 'opencode' : null
}
// Only Icons pins the value group last; other entries retain their saved relative order.
export function sidebarIconOrder(entries) {
  return [...entries.filter(entry => entry.kind !== 'today'), ...entries.filter(entry => entry.kind === 'today')]
}
export const COUNTDOWN_WINDOW_MS = 8 * 3600000
export function countdownWindow(nextAtMs, now) {
  if (!Number.isFinite(nextAtMs) || !Number.isFinite(now)) return null
  const remaining = Math.max(0, nextAtMs - now)
  return { percent: Math.min(100, remaining / COUNTDOWN_WINDOW_MS * 100), countdown: remaining <= COUNTDOWN_WINDOW_MS }
}

export function claudeShare(today, config, displayCostOf, basis) {
  const api = { ...config, showTotalWithPlan: false }
  const full = { ...config, showTotalWithPlan: true }
  const value = row => basis === 'plan' ? Math.max(0, displayCostOf(row, full) - displayCostOf(row, api))
    : displayCostOf(row, basis === 'total' ? full : api)
  let amount = 0
  for (const [key, bucket] of Object.entries(today?.byProviderModel ?? {})) {
    if (!bucket || config.modelStatistics?.[key]?.today === false || !key.slice(key.indexOf(':') + 1).toLowerCase().includes('claude')) continue
    amount += value(bucket)
  }
  const total = value(today)
  return amount > 0 && total > 0 ? { amount, percent: Math.min(100, amount / total * 100) } : null
}

// Normalized quota snapshots store *used* percent. Never interpret a text-only
// amount, an unlimited allowance or a missing reading as a full allowance.
function creditRemaining(remaining, used, limit) {
  if (!Number.isFinite(limit) || limit <= 0) return null
  if (Number.isFinite(remaining)) return remaining / limit * 100
  return Number.isFinite(used) ? 100 - used / limit * 100 : null
}

export function remainingRing(value, t) {
  if (!Number.isFinite(value)) return null
  const percent = Math.round(Math.max(0, Math.min(100, value)) * 10) / 10
  return { percent, detail: t('quotaRemaining', { pct: percent }) }
}

export function quotaRing(rows, t) {
  const readings = []
  for (const { name, label, win } of rows) {
    if (!win || win.unlimited || win.missingReading) continue
    const left = Number.isFinite(win.percent) ? 100 - win.percent
      : creditRemaining(win.creditRemaining, win.creditUsed, win.creditLimit)
    const ring = remainingRing(left, t)
    if (!ring) continue
    const period = String(name ?? '').toLowerCase().replace(/^core_/, '').replace(/[_-]/g, '').replace(/credits$/, '')
    const weekly = /^(week|weekly|7d|sevenday)$/.test(period) || win.periodHours === 168
    const monthly = /^(month|monthly|30d)$/.test(period) || win.periodHours === 720
    const rank = weekly ? 0 : monthly ? 1 : /^(daily|day|1d)$/.test(period) || win.periodHours === 24 ? 2 : 3
    readings.push({ rank, percent: ring.percent, text: [label, ring.detail].filter(Boolean).join(' ') })
  }
  // First line identifies the ring. Stable ties preserve the card's pool order.
  readings.sort((a, b) => a.rank - b.rank)
  return readings.length ? { percent: readings[0].percent, detail: readings.map(row => row.text).join(' · ') } : null
}

export function sidebarQuota(host, state, codex, helpers, t) {
  const { kind, id, node } = host
  const config = state.config
  if (kind === 'gateway') {
    const props = node.props, source = props.snapshot
    if (props.routePending || !['ok', 'partial'].includes(source?.status) || !source.accounts?.length) return null
    const { activeIdx } = helpers.gatewaySelection(props)
    const account = source.accounts[activeIdx]
    if (!['ok', 'partial'].includes(account?.status)) return null
    const rows = account.windows.map(win => ({ name: win.id, win,
      label: helpers.quotaLabel(win.label, t, config.translateGatewayQuotaLabels, config.activeLocale) || helpers.windowLabel(win.id ?? '', t) }))
    // Match the card: account credits are a fallback only for an empty window list.
    const credits = rows.length ? null : account.credits
    const ring = quotaRing(rows, t) ?? (credits && quotaRing([{ name: 'credits', label: t('credits'),
      win: { creditRemaining: credits.remaining, creditUsed: credits.used, creditLimit: credits.limit } }], t))
    if (ring && source.accounts.length > 1) ring.detail = `${activeIdx + 1}/${source.accounts.length} · ${ring.detail}`
    return ring
  }
  if (kind !== 'plan' && kind !== 'codex' && kind !== 'go') return null
  const main = kind === 'codex' ? codex : kind === 'go' ? state.goQuota : state.codingPlans?.[id]
  // Prefer the selected account. Never add percentages from independent pools.
  const accounts = [main, ...(main?.accountQuotas ?? [])]
  for (const [index, account] of accounts.entries()) {
    if (account?.status !== 'ok') continue
    const windows = kind === 'go' && account === main
      ? { rolling: main.rolling, weekly: main.weekly, monthly: main.monthly } : account.windows
    const rows = helpers.windows(windows, id, config).map(([name, win]) => ({ name, win,
      label: helpers.windowLabel((kind === 'codex' && name === 'five') || (kind === 'go' && name === 'rolling') ? '5h' : name, t) }))
    const ring = quotaRing(rows, t)
    if (!ring) continue
    if (accounts.length > 1) ring.detail = `${index + 1}/${accounts.length} · ${ring.detail}`
    return ring
  }
  return null
}

export function sidebarIconUnavailable(kind, id, state, codex) {
  const snapshots = kind === 'codex' ? [codex] : kind === 'plan' ? [state.codingPlans?.[id]]
    : kind === 'gateway' ? (Array.isArray(state.gatewayQuotas) ? state.gatewayQuotas : []).filter(row => row.id === id)
      : kind === 'balance' ? state.balanceAccounts?.length > 1 ? state.balanceAccounts : [state.balance]
        : kind === 'customBalance' ? id === undefined ? [state.customBalance, ...(state.customBalances ?? [])]
          : (state.customBalances ?? []).filter(snapshot => snapshot?.index === Number(id))
          : kind === 'go' ? [state.goQuota] : kind === 'localSavings' ? [state.localSavings] : []
  return snapshots.some(snapshot => snapshot?.status && !['ok', 'off'].includes(snapshot.status))
}

/**
 * Merge per-component icon entries into per-account icons.
 * Only a displayed DeepSeek peak calendar folds into the official DeepSeek balance button.
 * Every other entry keeps its own icon; global metrics (today/budget/models/localSavings)
 * are never merged into a provider. Entries keep their upstream node and order.
 */
export function sidebarIconSlots(entries, calendarSource) {
  const balance = calendarSource === 'deepseek' && entries.find(entry => entry.kind === 'balance')
  const peak = balance && entries.find(entry => entry.kind === 'peak')
  // Use the earlier position of the two icons in the user's sidebar order.
  const first = peak && entries.find(entry => entry === balance || entry === peak)
  return entries.flatMap(entry => {
    if (entry === first) return [{ ...balance, host: balance, members: [peak], entries: [balance, peak] }]
    if (peak && (entry === balance || entry === peak)) return []
    return [{ ...entry, host: entry, members: [], entries: [entry] }]
  })
}

/** Phase of the CURRENT pricing period, never the direction of the next switch. */
export function phaseTone(view) {
  if (!view) return null
  if (view.holiday) return 'holiday'
  if (view.weekend) return 'weekend'
  return view.inPeak ? 'peak' : 'off'
}

/** Custom balance card addressed by its position in the configuration, or null for the legacy key. */
export function customBalanceIconRow(state, kind, id) {
  if (kind !== 'customBalance' || id === undefined) return null
  const rows = state.config?.customBalances
  return Array.isArray(rows) ? rows[Number(id)] ?? null : null
}

export function sidebarIconEntries(nodes, state, t, planRows, text) {
  const titles = { balance: 'officialBalance', customBalance: 'customBalanceTitle', budget: 'budget',
    today: state.config.sidebarTodayMetric === 'tokens' ? 'todayTokensTitle' : 'todayCostTitle',
    codex: 'codexQuotaTitle', go: 'goQuotaTitle', models: 'modelsTitle' }
  return nodes.map(node => {
    const key = String(node.key), separator = key.indexOf(':')
    const kind = separator < 0 ? key : key.slice(0, separator), id = separator < 0 ? undefined : key.slice(separator + 1)
    const custom = customBalanceIconRow(state, kind, id)
    const title = kind === 'plan' ? t(planRows.find(row => row.id === id)?.labelKey ?? 'codingPlanNotQueried')
      : kind === 'gateway' ? state.config.gatewayQuotas?.sources?.find(row => row.id === id)?.label || t('gatewayQuotaTitle')
        : kind === 'peak' ? text('峰谷时段', 'Peak / off-peak')
          : kind === 'localSavings' ? text('本地节省', 'Local savings')
            : custom ? String(custom.label || custom.labelEn || '') || t('customBalanceTitle') : t(titles[kind] ?? 'balance')
    // The adapter, not the user-written label, decides whether a brand mark may be shown.
    return { key, kind, id, title, adapter: custom?.adapter ?? null, node }
  })
}
