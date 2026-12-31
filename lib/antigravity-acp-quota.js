import { quotaPercent } from './quota-percent.js'
/**
 * Read-only quota adapter for `dsh-bundle-antigravity-acp`.
 *
 * Reads exclusively from the sibling Host Cordis service (`ctx.get('antigravity')`,
 * backed by official `agy usage --json` with Host-side caching). Never touches
 * credentials or makes direct Google HTTP requests.
 */
import { createHash } from 'node:crypto'

const MAX_ACCOUNTS = 16
const CONCURRENCY = 2

const clean = (value, max = 160) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)
  : ''

export function maskAccountLabel(raw, fallback) {
  const text = clean(raw, 120)
  if (!text) return fallback
  const at = text.indexOf('@')
  if (at > 0) {
    const local = text.slice(0, at)
    const domain = text.slice(at + 1)
    if (domain && !domain.includes('@')) {
      return `${local[0]}***@${domain}`.slice(0, 80)
    }
    return fallback
  }
  return text.slice(0, 80)
}

function hashAccountId(row) {
  // A different sign-in can reuse the same system account slot.
  const identity = JSON.stringify([row.id, clean(row.email, 320).toLowerCase(), row.createdAt])
  return createHash('sha256').update('antigravity-acp:' + identity).digest('hex').slice(0, 16)
}

function isoTime(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const ms = Date.parse(value)
  // Unstarted quota windows from `agy usage --json` carry the protobuf epoch-zero placeholder.
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null
}

function groupScope(group) {
  const name = clean(group?.name, 80).toLowerCase()
  const models = Array.isArray(group?.models) ? group.models.map(m => String(m ?? '').toLowerCase()).join(' ') : ''
  const combined = `${name} ${models}`
  if (combined.includes('gemini')) return 'gemini'
  if (combined.includes('claude')) return 'claude'
  if (combined.includes('gpt') || combined.includes('openai')) return 'gpt'
  return name.replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'antigravity'
}

function isGeminiGroup(group) {
  const name = clean(group?.name, 80).toLowerCase()
  if (name.includes('gemini')) return true
  if (Array.isArray(group?.models) && group.models.some(m => typeof m === 'string' && m.toLowerCase().includes('gemini'))) {
    return true
  }
  return false
}

function bucketPeriodHours(bucket) {
  const win = clean(bucket?.window, 32).toLowerCase()
  const name = clean(bucket?.name, 64).toLowerCase()
  if (win === '5h' || /five\s*hour|5\s*h/.test(name)) return 5
  if (win === 'weekly' || win === '7d' || /week|7\s*d/.test(name)) return 168
  if (win === 'daily' || win === '24h' || /daily|24\s*h|\bday\b/.test(name)) return 24
  return null
}

function compactGroupName(rawName) {
  const raw = clean(rawName, 80)
  if (!raw) return 'Antigravity'
  const stripped = raw.replace(/\s+models?$/i, '').trim() || raw
  const lower = stripped.toLowerCase()
  if (lower.includes('claude') && lower.includes('gpt')) return 'Claude/GPT'
  return stripped
}

function bucketWindowSuffix(bucket, periodHours) {
  if (periodHours === 5) return '5h'
  if (periodHours === 168) return '7d'
  if (periodHours === 24) return '24h'
  const raw = clean(bucket?.name || bucket?.window, 48)
  return raw || ''
}

function remainingFractionOf(bucket) {
  if (typeof bucket?.remainingFraction === 'number' && Number.isFinite(bucket.remainingFraction)
    && bucket.remainingFraction >= 0 && bucket.remainingFraction <= 1) {
    return bucket.remainingFraction
  }
  if (typeof bucket?.remainingPct === 'number' && Number.isFinite(bucket.remainingPct)
    && bucket.remainingPct >= 0 && bucket.remainingPct <= 100) {
    return bucket.remainingPct / 100
  }
  return null
}

function formatAmount(amount) {
  return Number.isInteger(amount) ? String(amount) : String(Math.round(amount * 100) / 100)
}

export function parseAntigravityAcpGroups(groups, { geminiOnly = false, locale = 'zh' } = {}) {
  const zh = locale !== 'en'
  const windows = []
  if (!Array.isArray(groups)) return windows
  for (let gIdx = 0; gIdx < groups.length; gIdx++) {
    const group = groups[gIdx]
    if (!group || typeof group !== 'object' || Array.isArray(group)) continue
    if (geminiOnly && !isGeminiGroup(group)) continue
    const groupName = compactGroupName(group.name)
    const scope = groupScope(group)
    const buckets = Array.isArray(group.buckets) ? group.buckets : []
    for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
      const bucket = buckets[bIdx]
      if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue
      if (bucket.disabled === true) continue
      const periodHours = bucketPeriodHours(bucket)
      const suffix = bucketWindowSuffix(bucket, periodHours)
      const label = suffix && suffix.toLowerCase() !== groupName.toLowerCase()
        ? `${groupName} · ${suffix}`.slice(0, 160)
        : groupName.slice(0, 160)
      const resetsAt = isoTime(bucket.resetTime)
      const fraction = remainingFractionOf(bucket)
      const id = `${scope}:${gIdx}:${bIdx}:${periodHours ?? 'custom'}`.slice(0, 96)
      if (fraction !== null) {
        const percent = quotaPercent((1 - fraction) * 100)
        windows.push({ id, label, percent, resetsAt, periodHours, scope })
        continue
      }
      if (typeof bucket.remainingAmount === 'number' && Number.isFinite(bucket.remainingAmount) && bucket.remainingAmount >= 0) {
        const reading = zh ? `剩余 ${formatAmount(bucket.remainingAmount)}` : `${formatAmount(bucket.remainingAmount)} remaining`
        windows.push({ id, label, reading: reading.slice(0, 80), resetsAt, periodHours, scope })
      }
    }
  }
  return windows
}

function orderAccounts(accounts, activeAccountId) {
  const list = accounts.filter(row => row && typeof row === 'object' && typeof row.id === 'string' && row.id.trim().length > 0)
  const active = []
  const others = []
  for (const row of list) {
    if (row.active === true || (typeof activeAccountId === 'string' && row.id === activeAccountId)) active.push(row)
    else others.push(row)
  }
  return [...active, ...others].slice(0, MAX_ACCOUNTS)
}

function summarizeAccountsStatus(accounts) {
  const okCount = accounts.filter(a => a.status === 'ok').length
  const staleCount = accounts.filter(a => a.status === 'stale').length
  const unknownCount = accounts.filter(a => a.status === 'unknown').length
  if (okCount === accounts.length) return 'ok'
  if (okCount > 0) return 'partial'
  if (staleCount > 0) return 'stale'
  if (unknownCount > 0) return 'partial'
  return 'error'
}

export async function queryAntigravityAcpQuota(ctx, base, {
  source = {},
  force = false,
  locale = 'zh',
  signal,
  previousAccounts = [],
  previousFetchedAt = 0,
  deferGeminiFilter = false,
  now = Date.now,
} = {}) {
  const zh = locale !== 'en'
  const attemptedAt = Number(now()) || Date.now()
  if (base.status === 'off') return base
  signal?.throwIfAborted?.()

  const service = ctx?.get?.('antigravity')
  if (!service || typeof service.listAccounts !== 'function' || typeof service.readQuota !== 'function') {
    return {
      ...base,
      status: 'error',
      message: zh ? '请安装并启用 dsh-bundle-antigravity-acp' : 'Install and enable dsh-bundle-antigravity-acp',
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      unsupportedProviders: [],
    }
  }

  const missingCli = zh ? '未找到官方 agy CLI，请在 Antigravity ACP 设置中安装或配置路径' : 'Official agy CLI not found. Install or configure it in Antigravity ACP settings.'
  const signIn = zh ? '请在 Antigravity ACP 设置中登录' : 'Sign in under Antigravity ACP settings'
  const readFailed = zh ? '读取 Antigravity ACP 额度失败' : 'Failed to read Antigravity ACP quota'
  let listed
  try {
    listed = await service.listAccounts()
  } catch {
    signal?.throwIfAborted?.()
    return {
      ...base,
      status: 'error',
      message: zh ? '读取 Antigravity ACP 账号失败' : 'Failed to list Antigravity ACP accounts',
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      unsupportedProviders: [],
    }
  }
  signal?.throwIfAborted?.()

  if (listed?.cliInstalled === false) {
    return {
      ...base,
      status: 'error',
      message: missingCli,
      accounts: [],
      fetchedAt: 0,
      attemptedAt,
      unsupportedProviders: [],
    }
  }

  const rawAccounts = Array.isArray(listed?.accounts) ? listed.accounts : []
  const ordered = orderAccounts(rawAccounts, listed?.activeAccountId)
  if (ordered.length === 0) {
    return {
      ...base,
      status: 'ok',
      message: zh ? '请在 Antigravity ACP 设置中登录账号' : 'Sign in under Antigravity ACP settings',
      accounts: [],
      fetchedAt: attemptedAt,
      attemptedAt,
      unsupportedProviders: [],
    }
  }

  const prevById = new Map()
  for (const prev of Array.isArray(previousAccounts) ? previousAccounts : []) {
    if (prev && typeof prev.id === 'string') prevById.set(prev.id, prev)
  }

  const results = new Array(ordered.length)
  const timestamps = []
  let cursor = 0
  const workers = Math.min(CONCURRENCY, ordered.length)

  const readOne = async idx => {
    const row = ordered[idx]
    const id = hashAccountId(row)
    const fallbackLabel = (zh ? '账号 ' : 'Account ') + (idx + 1)
    const alias = row.alias === row.id ? '' : row.alias
    const label = maskAccountLabel(alias || row.email, fallbackLabel)
    const prev = prevById.get(id)
    const account = { id, provider: 'antigravity', label }
    const failed = message => ({ ...account, status: 'error', message, windows: [] })
    if (row.ready !== true) {
      results[idx] = failed(signIn)
      return
    }

    let snap
    try {
      snap = await service.readQuota({ accountId: row.id, force: force === true })
    } catch {
      signal?.throwIfAborted?.()
      // The host throws if this account disappeared during the read.
      results[idx] = failed(readFailed)
      return
    }
    signal?.throwIfAborted?.()

    if (snap?.status !== 'ok') {
      // CLI diagnostics can contain account identifiers, paths and verification URLs.
      const code = snap?.error?.code
      if ((code === 'request-failed' || code === 'bad-response') && prev?.windows?.length) {
        results[idx] = {
          ...prev,
          ...account,
          status: 'stale',
          message: zh ? '临时查询失败，保留上次额度。' : 'Temporary query failure. Showing last known quota.',
        }
      } else if (code === 'token-missing') {
        results[idx] = failed(signIn)
      } else if (code === 'verification-required') {
        results[idx] = failed(zh ? '请在 Antigravity ACP 中完成账号验证' : 'Verify this account in Antigravity ACP')
      } else {
        results[idx] = failed(code === 'cli-missing' ? missingCli : readFailed)
      }
      return
    }

    const plan = clean(snap.plan, 64)
    const windows = parseAntigravityAcpGroups(snap.groups, {
      geminiOnly: deferGeminiFilter !== true && source.antigravityOnlyGemini === true,
      locale,
    })
    const status = windows.length > 0 ? 'ok' : 'unknown'
    const updatedMs = typeof snap.updatedAt === 'string' ? Date.parse(snap.updatedAt) : NaN
    if (status === 'ok' && Number.isFinite(updatedMs) && updatedMs > 0) timestamps.push(updatedMs)
    const message = status === 'unknown'
      ? (zh ? '上游暂未返回额度' : 'No quota reported yet')
      : ''
    results[idx] = {
      ...account,
      status,
      message,
      ...(plan ? { plan } : {}),
      windows,
    }
  }

  await Promise.all(Array.from({ length: workers }, async () => {
    for (;;) {
      signal?.throwIfAborted?.()
      const idx = cursor++
      if (idx >= ordered.length) break
      await readOne(idx)
    }
  }))

  const accounts = results.filter(Boolean)
  const okCount = accounts.filter(a => a.status === 'ok').length
  const staleCount = accounts.filter(a => a.status === 'stale').length
  const status = summarizeAccountsStatus(accounts)

  const latestUpdated = timestamps.length > 0 ? Math.max(...timestamps) : 0
  return {
    ...base,
    status,
    message: status === 'stale'
      ? (zh ? '保留上次成功读取的 Antigravity ACP 额度。' : 'Showing last known Antigravity ACP quotas.')
      : status === 'error'
        ? (accounts[0]?.message || (zh ? '未能读取 Antigravity ACP 额度。' : 'Could not read Antigravity ACP quotas.'))
        : '',
    accounts,
    fetchedAt: okCount > 0 ? (latestUpdated || attemptedAt) : staleCount > 0 ? previousFetchedAt : 0,
    attemptedAt,
    unsupportedProviders: [],
  }
}

// The host caches all parsed groups so toggling `antigravityOnlyGemini` takes effect
// immediately without invalidating the cache or re-running `agy usage --json`.
export function visibleAntigravityAcpQuota(snapshot, source, locale = 'zh') {
  if (!snapshot || typeof snapshot !== 'object' || source?.antigravityOnlyGemini !== true) return snapshot
  if (!['ok', 'partial', 'stale'].includes(snapshot.status) || !Array.isArray(snapshot.accounts)) return snapshot
  if (snapshot.accounts.length === 0) return snapshot
  const zh = locale !== 'en'
  const accounts = snapshot.accounts.map(account => {
    if (!account || typeof account !== 'object') return account
    if (account.status !== 'ok' && account.status !== 'stale') return account
    const windows = Array.isArray(account.windows)
      ? account.windows.filter(win => win?.scope === 'gemini')
      : []
    if (windows.length > 0) return { ...account, windows }
    return {
      ...account,
      status: 'unknown',
      message: zh ? '上游暂未返回额度' : 'No quota reported yet',
      windows: [],
    }
  })
  const status = summarizeAccountsStatus(accounts)
  return {
    ...snapshot,
    status,
    message: status === 'stale'
      ? (snapshot.message || (zh ? '保留上次成功读取的 Antigravity ACP 额度。' : 'Showing last known Antigravity ACP quotas.'))
      : status === 'error'
        ? (accounts[0]?.message || snapshot.message)
        : '',
    accounts,
  }
}
