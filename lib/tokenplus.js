// Only the host sees the login cookie and account ID. Keep portal responses out of snapshots.
import { fetchWithRetry, readJsonBounded } from './net.js'

const portal = 'https://www.tokenplus.cn/portal/api/v1'
export const TOKENPLUS_SESSION = portal + '/auth/session'
const accountId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function normalizeTokenPlusCookie(raw) {
  if (typeof raw !== 'string' || raw.length > 16384) return null
  const unwrap = s => s.replace(/^(["'])(.*)\1$/s, '$2').trim()
  const header = unwrap(unwrap(raw.trim()).replace(/^cookie\s*:\s*/i, ''))
  const parts = header.split(';').map(s => s.trim()).filter(Boolean)
  if (parts.some(s => !/^[!#$%&'*+.^_~|0-9A-Za-z-]+=[\x20-\x3a\x3c-\x7e]*$/.test(s))) return null
  const sessions = parts.filter(s => s.startsWith('tokflow_session='))
  if (sessions.length !== 1 || !unwrap(sessions[0].slice('tokflow_session='.length).trim())) return null
  return sessions[0]
}

const amount = raw => {
  if (typeof raw !== 'number' && !(typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw))) return null
  const value = Number(raw)
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null
}

async function vouchers(get, prefix, now) {
  let redeemed = 0, available = 0, count = 0
  const seen = new Set()
  for (let page = 1; page <= 100; page++) {
    const data = await get(prefix + '/vouchers?page=' + page + '&page_size=100')
    const { items, total } = data
    if (!Array.isArray(items) || items.length > 100 || (data.page != null && Number(data.page) !== page)) throw Error()
    if (!items.length) {
      if (Number.isSafeInteger(total) && count < total) throw Error()
      return { redeemed, available }
    }
    for (const item of items) {
      if (item.id != null && seen.has(item.id)) throw Error()
      if (item.id != null) seen.add(item.id)
      if (item.reclaimed_at || item.status === 'void') continue
      const used = amount(item.redeemed_amount)
      if (used === null) throw Error()
      redeemed += used
      if (item.status === 'expired' || item.status === 'exhausted') continue
      if (item.expires_at) {
        const until = Date.parse(item.expires_at)
        if (!Number.isFinite(until)) throw Error()
        if (until <= now) continue
      }
      const remaining = amount(item.remaining_amount)
      if (remaining === null || remaining < 0) throw Error()
      available += remaining
    }
    count += items.length
    if (Number.isSafeInteger(total) && total === count) return { redeemed, available }
    if (Number.isSafeInteger(total) && total < count) throw Error()
  }
  throw Error()
}

export async function queryTokenPlus(raw, locale, { signal } = {}) {
  const text = (zh, en) => locale === 'en' ? en : zh
  const cookie = normalizeTokenPlusCookie(raw)
  if (!cookie) throw Object.assign(Error(text('请粘贴 TokenPlus 完整 Cookie，需含 tokflow_session。', 'Paste the full TokenPlus cookie including tokflow_session.')), { soft: true })
  const expired = Object.assign(Error(text('TokenPlus 网页登录已失效，请登录 www.tokenplus.cn 重新复制 Cookie。', 'Sign in again at www.tokenplus.cn and copy a fresh TokenPlus cookie.')), { soft: true })
  const invalid = Error(text('无法读取 TokenPlus 账户余额，请稍后重试。', 'Could not read the TokenPlus balance. Try again later.'))
  const deadline = AbortSignal.timeout(20000)
  const combined = signal ? AbortSignal.any([deadline, signal]) : deadline
  const get = async url => {
    try {
      combined.throwIfAborted()
      const response = await fetchWithRetry(url, {
        method: 'GET', headers: { cookie, accept: 'application/json' }, redirect: 'manual', signal: combined,
      }, { timeoutMs: 10000, attempts: 1 })
      if (!response.ok) {
        try { await response.body?.cancel?.() } catch {}
        if ([401, 403].includes(response.status) || (response.status >= 300 && response.status < 400)) throw expired
        throw invalid
      }
      const body = await readJsonBounded(response, 524288, { signal: combined })
      if (body?.error?.code === 'unauthorized') throw expired
      if (body?.status !== 'ok' || !body.data || typeof body.data !== 'object') throw invalid
      return body.data
    } catch (error) {
      signal?.throwIfAborted()
      throw error === expired ? expired : invalid
    }
  }

  const session = await get(TOKENPLUS_SESSION)
  if (session.authenticated !== true) throw expired
  const id = session.current_account?.id
  if (typeof id !== 'string' || !accountId.test(id)) throw invalid
  const prefix = portal + '/accounts/' + id
  const fund = await get(prefix + '/fund')
  if (fund.account_id !== id || typeof fund.currency_code !== 'string' || !/^[A-Z]{3}$/.test(fund.currency_code)) throw invalid
  const balance = amount(fund.balance_amount), cash = amount(fund.cash_balance_amount)
  const recharge = amount(fund.recharge_summary?.total_amount)
  if (balance === null) throw invalid
  const money = value => fund.currency_code + ' ' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 12 })
  const row = text => ({ text, resetsAt: '' })
  const basic = { endpoint: TOKENPLUS_SESSION, windows: { balance: row(money(balance)) } }
  let coupons
  try { coupons = await vouchers(get, prefix, Date.now()) }
  catch (error) {
    signal?.throwIfAborted()
    if (error === expired) throw expired
    return { ...basic, message: text('代金券明细不可用，仅显示资金接口余额。', 'Vouchers unavailable. Showing the fund balance only.') }
  }
  const windows = {}
  if (cash !== null) {
    const effective = balance > 0 ? Math.max(balance, Math.max(0, cash) + coupons.available) : balance
    let summary = money(effective)
    if (recharge !== null) {
      const used = Math.max(0, recharge - cash) + Math.max(0, coupons.redeemed)
      const total = effective + used
      summary += ' / ' + money(total)
      if (total > 0) summary += text(' · 剩余 ', ' · remaining ') + (100 * effective / total).toFixed(1) + '%'
      windows.usage = row(money(used))
    }
    windows.tokenPlusEstimate = row(summary)
    windows.tokenPlusCash = row(money(cash))
  } else windows.balance = basic.windows.balance
  windows.tokenPlusVouchers = row(money(coupons.available))
  const { usage, ...rest } = windows
  return { endpoint: TOKENPLUS_SESSION, windows: usage ? { ...rest, usage } : rest,
    message: cash === null || recharge === null ? text('部分资金字段缺失，未估算总额度。', 'Missing fund fields. Total not estimated.') : '' }
}
