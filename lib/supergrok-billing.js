// Billing mapping adapted from V1ki/dsh-plugin-subscriptions, src/providers/grok.ts
// (grokTierName and fetchGrokUsage). JWT claims are unverified and display-only.

export const GROK_BILLING_URL = 'https://cli-chat-proxy.grok.com/v1/billing?format=credits'

const GROK_TIER_NAMES = [
  'Free',
  'SuperGrok',
  'X Basic',
  'X Premium',
  'X Premium+',
  'SuperGrok Heavy',
  'SuperGrok Lite',
  'SuperGrok Plus',
]
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g
const MAX_PLAN_LENGTH = 80
const MAX_LABEL_LENGTH = 80

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Return bounded display text without copying arbitrary objects into output. */
function displayText(value, maxLength) {
  if (typeof value !== 'string') return undefined
  const text = value.replace(CONTROL_CHARACTERS, '').trim()
  return text ? text.slice(0, maxLength).trimEnd() : undefined
}

/** Read only the numeric tier claim; never authenticate or authorize with it. */
export function grokTierName(accessToken) {
  if (typeof accessToken !== 'string' || !accessToken) return undefined
  try {
    const parts = accessToken.split('.')
    if (parts.length !== 3 || parts.some(part => !part)) return undefined
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    if (!isRecord(claims)) return undefined
    const tier = claims.tier
    if (typeof tier !== 'number' || !Number.isInteger(tier)) return undefined
    return tier >= 0 && tier < GROK_TIER_NAMES.length ? GROK_TIER_NAMES[tier] : String(tier)
  } catch {
    return undefined
  }
}

/** RFC3339 timestamp to epoch milliseconds, matching the reference adapter. */
function timestampMs(value) {
  if (typeof value !== 'string' || !value) return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function modernWindow(config) {
  const usedPercent = config.creditUsagePercent
  if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent) || usedPercent < 0) return undefined

  const period = isRecord(config.currentPeriod) ? config.currentPeriod : undefined
  const resetsAt = timestampMs(period?.end)
  const start = timestampMs(period?.start)
  const label = displayText(period?.label, MAX_LABEL_LENGTH)
    ?? displayText(period?.name, MAX_LABEL_LENGTH)
  return {
    kind: period?.type === 'USAGE_PERIOD_TYPE_WEEKLY' ? 'weekly' : 'other',
    ...label === undefined ? {} : { label },
    usedPercent: usedPercent === 0 ? 0 : usedPercent,
    ...start !== undefined && resetsAt !== undefined && resetsAt > start
      ? { durationMs: resetsAt - start }
      : {},
    ...resetsAt === undefined ? {} : { resetsAt },
  }
}

function legacyWindow(config) {
  const limit = isRecord(config.monthlyLimit) ? config.monthlyLimit.val : undefined
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return undefined

  const rawUsed = isRecord(config.used) ? config.used.val : undefined
  // A missing usage counter is unknown, never "0% used".
  const used = rawUsed
  if (typeof used !== 'number' || !Number.isFinite(used) || used < 0) return undefined

  const usedPercent = (used / limit) * 100
  if (!Number.isFinite(usedPercent) || usedPercent < 0) return undefined
  const resetsAt = timestampMs(config.billingPeriodEnd)
  return {
    kind: 'other',
    label: 'monthly',
    usedPercent: usedPercent === 0 ? 0 : usedPercent,
    ...resetsAt === undefined ? {} : { resetsAt },
  }
}

/**
 * Parse either SuperGrok credits-config shape without I/O or display clamping.
 * A current period selects the modern shape even when its percentage is bad;
 * in particular, a missing percentage is unknown rather than zero usage.
 */
export function parseSuperGrokBilling(payload, accessToken = '') {
  const source = isRecord(payload) ? payload : {}
  const config = isRecord(source.config) ? source.config : {}
  const windows = []
  const percent = config.creditUsagePercent
  const hasPeriod = config.currentPeriod !== undefined && config.currentPeriod !== null
  const hasFinitePercent = typeof percent === 'number' && Number.isFinite(percent)

  if (hasPeriod || hasFinitePercent) {
    const window = modernWindow(config)
    if (window) windows.push(window)
  } else {
    const window = legacyWindow(config)
    if (window) windows.push(window)
  }

  const plan = displayText(source.subscriptionTier, MAX_PLAN_LENGTH) ?? grokTierName(accessToken)
  return {
    windows,
    unknown: windows.length === 0,
    ...plan === undefined ? {} : { plan },
  }
}
