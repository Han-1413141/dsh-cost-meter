/** Map the native SuperGrok owner into the existing public gateway-quota shape. */
import { parseSubscriptionsWindows } from './subscriptions-quota.js'

const clean = (value, max = 160) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)
  : ''

export function hasNativeSuperGrokSource(sources) {
  return Array.isArray(sources) && sources.some(source => source?.type === 'supergrok'
    && source.enabled !== false && source.display !== 'off')
}

/** Convert normalized coding-plan-style samples for the distinct Plan family. */
export function superGrokSampleWindows(accounts) {
  const account = Array.isArray(accounts) ? accounts.find(row => row?.status === 'ok') : null
  if (!account) return null
  const windows = {}
  for (const row of account.windows ?? []) {
    if (!row || typeof row.percent !== 'number' || !Number.isFinite(row.percent)) continue
    const label = String(row.label ?? row.id ?? '').toLowerCase()
    const name = label.includes('week') ? 'weekly'
      : label.includes('month') ? 'monthly'
        : label.includes('day') ? 'daily'
          : label.includes('5h') || label.includes('5 hour') || label.includes('session') ? 'fiveHour'
            : String(row.id ?? 'quota').replace(/[^a-z0-9_:-]/gi, '_').slice(0, 64) || 'quota'
    windows[name] = { percent: row.percent, resetsAt: typeof row.resetsAt === 'string' ? row.resetsAt : '' }
  }
  return Object.keys(windows).length ? windows : null
}

export async function querySuperGrokGatewayQuota(auth, base, {
  signal, locale = 'zh', previousAccounts = [],
} = {}) {
  const attemptedAt = Date.now()
  const result = await auth.readQuota({ signal })
  const message = clean(result.message, 500)
  if (result.status === 'off') {
    // Logout, unavailable storage and disposal never retain an authenticated LKG.
    // The sign-in panel renders the localized connection state itself.
    return {
      ...base,
      status: 'off',
      message: '',
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      unsupportedProviders: [],
    }
  }
  if (result.status === 'error') {
    return {
      ...base,
      status: 'error',
      message,
      code: result.code,
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      ...(Number.isFinite(result.retryAt) ? { retryAt: result.retryAt } : {}),
      unsupportedProviders: [],
    }
  }
  const previous = Array.isArray(previousAccounts) ? previousAccounts.find(row => row?.windows?.length > 0) : null
  if (result.status === 'unknown' && previous) {
    // Let the shared gateway cache retain its last good account as stale.
    return {
      ...base,
      status: 'error',
      message,
      code: result.code,
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      unsupportedProviders: [],
    }
  }
  const account = {
    id: 'supergrok:default',
    provider: 'xai',
    label: clean(result.account, 160) || 'SuperGrok',
    status: result.status === 'unknown' ? 'unknown' : 'ok',
    message,
    plan: clean(result.plan, 80) || undefined,
    // Host locale and browser locale can differ under language "auto". Windows
    // without an upstream label carry only a kind id, so the client localizes
    // them exactly like the built-in plan cards (Wk / 周).
    windows: parseSubscriptionsWindows(result.windows, locale).map((row, index) => {
      const raw = result.windows[index] ?? {}
      if (raw.label) return row
      const hours = row.periodHours
      const id = raw.kind === 'weekly' ? 'weekly'
        : raw.kind === 'session' ? 'fiveHour'
          : typeof hours === 'number' && hours >= 27 * 24 && hours <= 32 * 24 ? 'monthly' : 'quota'
      return { ...row, id, label: '' }
    }),
  }
  return {
    ...base,
    status: 'ok',
    message,
    code: result.code,
    accounts: [account],
    fetchedAt: Number.isFinite(result.fetchedAt) ? result.fetchedAt : attemptedAt,
    attemptedAt,
    unsupportedProviders: [],
  }
}
