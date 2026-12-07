// Magpie identifies cards by provider and account, and reports credit counts as used / limit.
export const MAX_MAGPIE_CHOICES = 256

export function magpieDisplayOptions(source) {
  if (source.type !== 'magpie') return {}
  const ids = Array.isArray(source.hiddenAccountIds) ? source.hiddenAccountIds : []
  return {
    hiddenAccountIds: [...new Set(ids.filter(id => typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)))].slice(0, MAX_MAGPIE_CHOICES),
    mergeWorkBuddyAccounts: source.mergeWorkBuddyAccounts === true,
  }
}

export const isMagpieWorkBuddy = provider => /^workbuddy(?:$|[-_](?:cn|ai|global)$)/i.test(provider)
const nonnegative = value => Number.isFinite(value) && value >= 0
const totalName = name => /^(?:total credits?|总积分|积分总计|总计积分|积分合计)(?:\s*[(·（]|$)/i.test(String(name ?? '').trim())
const creditName = name => totalName(name) || /^(?:(?:plan|extra|bonus|monthly) )?credits?$|积分/i.test(name)
const round = value => Number(value.toFixed(8))

export function workBuddyCreditCount(window) {
  if (window.notReadSince || window.unlimited || window.text) return null
  const name = String(window.name ?? '').trim()
  if (window.unit ? !/^(credits?|积分)$/i.test(window.unit) : !creditName(name)) return null
  if (nonnegative(window.balance)) return { remaining: window.balance }
  if (nonnegative(window.limit) && (nonnegative(window.amount) || window.amount == null && window.used === 0)) {
    const used = window.amount ?? 0
    return { used, limit: window.limit, remaining: round(Math.max(0, window.limit - used)) }
  }
  // Older cards only include the vendor's formatted count.
  const pair = /^\s*([\d,]+(?:\.\d+)?)\s*\/\s*([\d,]+(?:\.\d+)?)\s*$/.exec(window.display ?? '')
  if (!pair) return null
  const used = Number(pair[1].replaceAll(',', '')), limit = Number(pair[2].replaceAll(',', ''))
  return nonnegative(used) && nonnegative(limit) ? { used, limit, remaining: round(Math.max(0, limit - used)) } : null
}

function sumCredits(rows) {
  if (!rows.length || rows.some(row => !row || !nonnegative(row.remaining))) return null
  const sum = key => rows.every(row => nonnegative(row[key])) ? round(rows.reduce((value, row) => value + row[key], 0)) : null
  return { used: sum('used'), limit: sum('limit'), remaining: sum('remaining'), unit: 'credits', fetchedAt: null, packages: [] }
}

export function workBuddyTotal(windows) {
  const credits = windows.filter(w => w && (w.unit ? /^(credits?|积分)$/i.test(w.unit) : creditName(w.name)))
  // The total already includes plan and extra credits. Never add it to its components.
  const total = credits.find(w => totalName(w.name))
  return sumCredits((total ? [total] : credits).map(workBuddyCreditCount))
}

export function mergeWorkBuddyCards(accounts) {
  const pools = new Map()
  for (const row of accounts) {
    if (!isMagpieWorkBuddy(row.provider)) continue
    const pool = pools.get(row.provider) ?? []
    pool.push(row)
    pools.set(row.provider, pool)
  }
  const merged = new Map()
  for (const [provider, pool] of pools) {
    if (pool.length < 2 || pool.some(row => row.status !== 'ok' || !/^(credits?|积分)$/i.test(row.credits?.unit ?? ''))) continue
    const credits = sumCredits(pool.map(row => row.credits))
    if (!credits) continue
    const window = { id: 'total-credits', label: 'Total credits', scope: 'quota', resetsAt: null, periodHours: null,
      creditRemaining: credits.remaining, ...(credits.limit != null && credits.used != null ? { creditUsed: credits.used, creditLimit: credits.limit } : {}) }
    if (credits.limit > 0 && credits.used != null) window.percent = Math.min(100, credits.used / credits.limit * 100)
    merged.set(provider, { ...pool[0], id: 'merged:' + provider, label: 'WorkBuddy × ' + pool.length, plan: undefined, credits, windows: [window] })
  }
  return accounts.flatMap(row => {
    const combined = merged.get(row.provider)
    if (!combined) return [row]
    return row === pools.get(row.provider)[0] ? [combined] : []
  })
}
