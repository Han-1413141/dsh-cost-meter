// Magpie identifies cards by provider and account, and reports credit counts as used / limit.
export const MAX_MAGPIE_CHOICES = 256

export function magpieDisplayOptions(source) {
  if (source.type !== 'magpie') return {}
  const ids = Array.isArray(source.hiddenAccountIds) ? source.hiddenAccountIds : []
  return {
    hiddenAccountIds: [...new Set(ids.filter(id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)))].slice(0, MAX_MAGPIE_CHOICES),
    ...Object.fromEntries(['windowOrder', 'hiddenWindows', 'accountOrder'].map(key => [key, [...new Set(
      (Array.isArray(source[key]) ? source[key] : []).filter(id => typeof id === 'string' && id.length > 0 && id.length <= 160)
    )].slice(0, MAX_MAGPIE_CHOICES)])),
    countDisplay: ['remaining', 'used', 'percent', 'totalRemaining'].includes(source.countDisplay) ? source.countDisplay : 'auto',
    mergeProviderAccounts: source.mergeProviderAccounts === true,
    mergeWorkBuddyAccounts: source.mergeWorkBuddyAccounts === true,
  }
}

const isMagpieWorkBuddy = provider => /^workbuddy(?:$|[-_](?:cn|ai|global)$)/i.test(provider)
const creditUnit = unit => /^(credits?|积分)$/i.test(unit)
const nonnegative = value => Number.isFinite(value) && value >= 0
const totalName = name => /^(?:total credits?|总积分|积分总计|总计积分|积分合计)(?:\s*[(·（]|$)/i.test(String(name ?? '').trim())
const creditName = name => totalName(name) || /^(?:(?:plan|extra|bonus|monthly|add-on|prepaid) )?credits?$|积分/i.test(name)
const creditWindow = w => w && (w.unit ? creditUnit(w.unit) : creditName(w.name) || creditName(w.label))
const round = value => Number(value.toFixed(8))

// Keep the unit distinction after normalization: tokens and currency also use amount/limit.
export const magpieWindowScope = window => creditWindow(window) ? 'credits' : 'quota'

export function magpieWindowKey(window) {
  const label = String(window.label || window.id).trim()
  if (totalName(label)) return 'total-credits'
  if (/^(?:extra|bonus|add-on) credits?|额外积分|附加积分/i.test(label)) return 'extra-credits'
  if (/^(?:(?:plan|monthly) )?credits?$|^(?:套餐)?积分$/i.test(label)) return 'plan-credits'
  return label
}

export function orderMagpieRows(rows, order, keyOf) {
  const ranks = new Map((order ?? []).map((key, index) => [key, index]))
  return rows.slice().sort((a, b) => (ranks.get(keyOf(a)) ?? Infinity) - (ranks.get(keyOf(b)) ?? Infinity))
}

export function magpieCount(window) {
  if (window.notReadSince || window.unlimited || window.text) return null
  if (nonnegative(window.balance)) return { remaining: window.balance, ...(nonnegative(window.limit) && window.limit >= window.balance ? { limit: window.limit, used: round(window.limit - window.balance) } : {}) }
  if (nonnegative(window.limit) && (nonnegative(window.amount) || window.amount == null && window.used === 0)) {
    const used = window.amount ?? 0
    return { used, limit: window.limit, remaining: round(Math.max(0, window.limit - used)) }
  }
  return null
}

export function magpieCreditCount(window) {
  if (window.notReadSince || window.unlimited || window.text) return null
  if (!creditWindow(window)) return null
  const count = magpieCount(window)
  if (count) return count
  // Older cards only include the vendor's formatted count.
  const pair = /^\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)\s*$/.exec(window.display ?? '')
  if (!pair) return null
  const used = Number(pair[1].replaceAll(',', '')), limit = Number(pair[2].replaceAll(',', ''))
  return nonnegative(used) && nonnegative(limit) ? { used, limit, remaining: round(Math.max(0, limit - used)) } : null
}

function sumCredits(rows) {
  if (!rows.length || rows.some(row => !row || !nonnegative(row.remaining))) return null
  const sum = key => rows.every(row => nonnegative(row[key])) ? round(rows.reduce((value, row) => value + row[key], 0)) : null
  const used = sum('used'), limit = sum('limit'), remaining = sum('remaining')
  if ([used, limit, remaining].some(value => value != null && !Number.isFinite(value))) return null
  return { used, limit, remaining, unit: 'credits', fetchedAt: null, packages: [] }
}

export function magpieTotal(windows) {
  const credits = windows.filter(creditWindow)
  const totals = credits.filter(w => totalName(w.name) || totalName(w.label))
  // Never add an upstream total to its components, or overlapping time windows to each other.
  if (totals.length) return totals.length === 1 ? sumCredits([magpieCreditCount(totals[0])]) : null
  if (credits.length > 1) {
    const keys = new Set(credits.map(w => magpieWindowKey({ label: w.name || w.label })))
    if (credits.length !== 2 || !keys.has('plan-credits') || !keys.has('extra-credits')) return null
  }
  return sumCredits(credits.map(magpieCreditCount))
}

function accountCredits(account) {
  const c = account.credits
  if (account.status !== 'ok' || !creditUnit(c?.unit)) return null
  if (nonnegative(c.remaining)) return c
  if (c.remaining == null && nonnegative(c.used) && nonnegative(c.limit)) {
    return { ...c, remaining: round(Math.max(0, c.limit - c.used)) }
  }
  return null
}

function summaryWindow(credits, remainingOnly, id = 'total-credits', label = 'Total credits') {
  const window = { id, label, scope: 'credits', resetsAt: null, periodHours: null,
    creditRemaining: credits.remaining }
  if (!remainingOnly && credits.limit != null && credits.used != null) {
    window.creditUsed = credits.used
    window.creditLimit = credits.limit
    if (credits.limit > 0) window.percent = Math.min(100, credits.used / credits.limit * 100)
  }
  return window
}

export function projectMagpieCards(accounts, source) {
  const remainingOnly = source.countDisplay === 'totalRemaining'
  const hiddenWindows = new Set(source.hiddenWindows)
  const pools = new Map()
  for (const row of accounts) {
    if (!source.mergeProviderAccounts && !(source.mergeWorkBuddyAccounts && isMagpieWorkBuddy(row.provider))) continue
    if (!row.provider || row.provider === 'unknown') continue
    const pool = pools.get(row.provider) ?? []
    pool.push(row)
    pools.set(row.provider, pool)
  }
  const merged = new Map()
  for (const [provider, pool] of pools) {
    if (pool.length < 2) continue
    const credits = sumCredits(pool.map(accountCredits))
    if (!credits) continue
    const windows = [summaryWindow(credits, remainingOnly)]
    // A single "Credits" row (Trae) already represents the full balance.
    const creditRows = pool.map(account => account.windows.filter(row => row.scope === 'credits'))
    const hasBreakdown = !remainingOnly && creditRows.every(rows => {
      const keys = new Set(rows.map(magpieWindowKey))
      return keys.has('total-credits') || keys.has('plan-credits') && keys.has('extra-credits')
    })
    for (const key of hasBreakdown ? ['plan-credits', 'extra-credits'] : []) {
      const counts = creditRows.map(rows => {
        const matches = rows.filter(row => magpieWindowKey(row) === key)
        const row = matches.length === 1 && matches[0]
        return row && { used: row.creditUsed, limit: row.creditLimit, remaining: row.creditRemaining }
      })
      const sum = sumCredits(counts)
      if (sum) windows.push(summaryWindow(sum, false, key, creditRows[0].find(row => magpieWindowKey(row) === key).label))
    }
    const name = /^workbuddy$/i.test(provider) ? 'WorkBuddy' : /^trae$/i.test(provider) ? 'Trae' : provider
    const id = 'merged:' + (provider.length <= 57 ? provider : pool[0].id)
    merged.set(provider, { ...pool[0], id, label: name + ' × ' + pool.length, plan: undefined, credits, windows })
  }
  return accounts.flatMap(row => {
    const combined = merged.get(row.provider)
    if (combined) {
      const cards = row === pools.get(row.provider)[0] ? [combined] : []
      // Only the credits are shared. Retain the account's own money, tokens and time windows.
      if (source.mergeProviderAccounts && !remainingOnly) {
        const windows = row.windows.filter(window => window.scope !== 'credits')
        if (windows.some(window => !hiddenWindows.has(magpieWindowKey(window)))) {
          const { credits, ...account } = row
          cards.push({ ...account, windows })
        }
      }
      return cards
    }
    const credits = remainingOnly && accountCredits(row)
    return credits ? [{ ...row, windows: [summaryWindow(credits, true)] }] : [row]
  })
}
