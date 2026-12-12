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

function hashAccountId(id) {
  return createHash('sha256').update(`antigravity-acp:${id}`).digest('hex').slice(0, 16)
}

function isoTime(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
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

function bucketWindowSuffix(bucket, periodHours, zh) {
  if (periodHours === 5) return zh ? '5 小时' : '5h'
  if (periodHours === 168) return zh ? '7 天' : '7d'
  if (periodHours === 24) return zh ? '24 小时' : '24h'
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
    const groupName = clean(group.name, 80) || (zh ? 'Antigravity 额度' : 'Antigravity')
    const scope = groupScope(group)
    const buckets = Array.isArray(group.buckets) ? group.buckets : []
    for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
      const bucket = buckets[bIdx]
      if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue
      if (bucket.disabled === true) continue
      const periodHours = bucketPeriodHours(bucket)
      const suffix = bucketWindowSuffix(bucket, periodHours, zh)
      const label = suffix && suffix.toLowerCase() !== groupName.toLowerCase()
        ? `${groupName} · ${suffix}`.slice(0, 160)
        : groupName.slice(0, 160)
      const resetsAt = isoTime(bucket.resetTime)
      const fraction = remainingFractionOf(bucket)
      const id = `${scope}:${gIdx}:${bIdx}:${periodHours ?? 'custom'}`.slice(0, 96)
      if (fraction !== null) {
        const percent = Math.round(Math.max(0, Math.min(100, (1 - fraction) * 100)) * 10) / 10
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

export async function queryAntigravityAcpQuota(ctx, base, {
  source = {},
  force = false,
  locale = 'zh',
  signal,
  previousAccounts = [],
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

  let listed
  try {
    listed = await service.listAccounts()
  } catch (error) {
    signal?.throwIfAborted?.()
    return {
      ...base,
      status: 'error',
      message: clean(error instanceof Error ? error.message : String(error), 200)
        || (zh ? '读取 Antigravity ACP 账号失败' : 'Failed to list Antigravity ACP accounts'),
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
      message: zh ? '未找到官方 agy CLI，请在 Antigravity ACP 设置中安装或配置路径' : 'Official agy CLI not found; install or configure it in Antigravity ACP settings',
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
    const id = hashAccountId(row.id)
    const fallbackLabel = (zh ? '账号 ' : 'Account ') + (idx + 1)
    const label = maskAccountLabel(row.alias || row.email, fallbackLabel)
    const prev = prevById.get(id)

    if (row.ready === false) {
      results[idx] = {
        id,
        provider: 'antigravity',
        label,
        status: 'error',
        message: zh ? '请在 Antigravity ACP 设置中登录' : 'Sign in under Antigravity ACP settings',
        windows: [],
      }
      return
    }

    let snap
    try {
      snap = await service.readQuota({ accountId: row.id, force: force === true })
    } catch (error) {
      signal?.throwIfAborted?.()
      if (prev && Array.isArray(prev.windows) && prev.windows.length > 0) {
        results[idx] = {
          ...prev,
          id,
          provider: 'antigravity',
          label,
          status: 'stale',
          message: zh ? '临时查询失败，保留上次额度。' : 'Temporary query failure; showing last known quota.',
        }
        return
      }
      results[idx] = {
        id,
        provider: 'antigravity',
        label,
        status: 'error',
        message: clean(error instanceof Error ? error.message : String(error), 200)
          || (zh ? '读取 Antigravity ACP 额度失败' : 'Failed to read Antigravity ACP quota'),
        windows: [],
      }
      return
    }
    signal?.throwIfAborted?.()

    const updatedMs = typeof snap?.updatedAt === 'string' ? Date.parse(snap.updatedAt) : NaN
    if (Number.isFinite(updatedMs) && updatedMs > 0) timestamps.push(updatedMs)
    const plan = clean(snap?.plan, 64)

    if (!snap || typeof snap !== 'object' || snap.status === 'error') {
      const errMsg = clean(snap?.error?.message, 200)
        || (zh ? '读取 Antigravity ACP 额度失败' : 'Failed to read Antigravity ACP quota')
      if (prev && Array.isArray(prev.windows) && prev.windows.length > 0) {
        results[idx] = {
          ...prev,
          id,
          provider: 'antigravity',
          label,
          status: 'stale',
          message: errMsg,
          ...(plan ? { plan } : {}),
        }
        return
      }
      results[idx] = {
        id,
        provider: 'antigravity',
        label,
        status: 'error',
        message: errMsg,
        ...(plan ? { plan } : {}),
        windows: [],
      }
      return
    }

    const windows = parseAntigravityAcpGroups(snap.groups, {
      geminiOnly: source.antigravityOnlyGemini === true,
      locale,
    })
    const status = windows.length > 0 ? 'ok' : 'unknown'
    const message = status === 'unknown'
      ? (zh ? '上游暂未返回额度' : 'No quota reported yet')
      : ''
    results[idx] = {
      id,
      provider: 'antigravity',
      label,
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
  const unknownCount = accounts.filter(a => a.status === 'unknown').length
  let status = 'error'
  if (okCount === accounts.length) status = 'ok'
  else if (okCount > 0) status = 'partial'
  else if (staleCount > 0) status = 'stale'
  else if (unknownCount > 0) status = 'partial'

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
    fetchedAt: okCount > 0 ? (latestUpdated || attemptedAt) : (base.fetchedAt ?? 0),
    attemptedAt,
    unsupportedProviders: [],
  }
}
