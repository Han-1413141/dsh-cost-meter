// qoder2api-hub 网关适配（issue: 支持 qoder 的费用查询）。纯解析模块，
// 不依赖 gateway-quotas.js（脱敏 / 稳定 id 由其调用方完成），与
// magpie-credits.js 的单向依赖模式一致。
//
// 数据源是本地 qoder_proxy（默认 http://127.0.0.1:8790），只读一个端点：
//   GET /accounts?realm=all → 账号列表（nickname / realm / enabled / credits 快照）
// 不请求 /usage：请求数、累计积分消耗与参考费用不再展示，只保留积分构成。
// 鉴权：面板路由（/accounts）要 POST /panel/login 换会话 token，再以
// X-Panel-Token 下发（见 gateway-quotas.js 的 qoderPanelToken）；凭据即 hub 的
// 面板密码。Authorization: Bearer <password> 仅保留兼容只认 QODER_PROXY_KEYS
// 的旧 hub（新 hub 忽略该头）。绝不调用 /accounts/credits（会触发上游强刷），
// 只用 hub 已缓存的 credits 快照。

function num(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value)
    if (Number.isFinite(n)) return n
  }
  return null
}

function str(value, max = 160) {
  if (typeof value !== 'string') return ''
  return value.slice(0, max)
}

/** expires_at 可能是 epoch 秒/毫秒或 ISO 字符串，统一成 host 要的字符串。 */
export function qoderResetsAt(value) {
  if (value === null || value === undefined || value === '') return ''
  const n = num(value)
  if (n !== null && n >= 1_000_000_000 && n <= 4_102_444_800) return new Date(n * 1000).toISOString()
  if (n !== null && n >= 1_000_000_000_000 && n <= 4_102_444_800_000) return new Date(n).toISOString()
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    const iso = new Date(Date.parse(value)).toISOString()
    return iso.slice(0, 19) + 'Z'
  }
  return str(value, 40)
}

const POOL_KIND_LABELS = { plan: '基础额度', pack: '资源包', sota: 'SOTA' }

/** 积分池短标签：已知 kind 用固定名称（基础额度 / 资源包 / SOTA），其余去掉「Credits / 积分 / 额度 / 专属」等尾巴。 */
function poolLabel(item, fallback) {
  const kind = str(item?.kind, 16).trim().toLowerCase()
  if (POOL_KIND_LABELS[kind]) return POOL_KIND_LABELS[kind]
  let label = str(item?.name, 40).trim().replace(/\s+credits$/i, '').trim()
  if (label.length > 4) for (let i = 0; i < 2; i++) label = label.replace(/(积分|额度|专属)$/, '').trim()
  if (!label) label = POOL_KIND_LABELS[kind] || fallback
  return label.slice(0, 12)
}

/**
 * 单账号 credits 快照 → 额度窗口（合计额度 + 积分池明细 + 共享池）。
 * hub 结构：{remain, remain_effective, used, size, usage_pct, expires_at, shared:{...},
 *            composition:[{name, kind, remain, used, size, available, expires_at}], packages:[...]}
 * composition 的 size 之和等于总 size（完整构成），优先用它；旧 hub 没有 composition
 * 时退回 packages。单账号最多 1 个总量 + 4 个积分池（侧栏卡片行数上限 4，其余在设置页可见）。
 */
export function qoderWindows(credits) {
  const record = credits && typeof credits === 'object' ? credits : null
  if (!record) return []
  const rows = []
  const pushPool = (pool, id, label) => {
    if (!pool || typeof pool !== 'object') return
    const limit = num(pool.size)
    if (limit === null || limit <= 0) return
    const rawUsed = num(pool.used)
    const remain = num(pool.remain)
    const used = Math.max(0, rawUsed ?? (remain !== null ? Math.max(0, limit - remain) : 0))
    const fallback = Math.max(0, limit - used)
    const remaining = Math.max(0, num(pool.remain_effective ?? pool.remain) ?? fallback)
    // 不用 usage_pct：上游 totalUsagePercentage 量纲不稳定（实测 0.55 与 1.0/100.0
    // 并存），used/limit 才与展示的 creditUsed/creditLimit 自洽。
    const percent = Math.min(100, Math.max(0, (used / limit) * 100))
    rows.push({
      id,
      label,
      unit: 'credits',
      reading: `${Math.round(remaining)} / ${Math.round(limit)}`,
      creditUsed: used,
      creditLimit: limit,
      creditRemaining: remaining,
      percent: Math.round(percent * 10) / 10,
      resetsAt: qoderResetsAt(pool.expires_at),
      periodHours: null,
      scope: '',
    })
  }
  pushPool(record, 'qoder-credits', '合计额度')
  const composition = Array.isArray(record.composition) && record.composition.length
    ? record.composition
    : Array.isArray(record.packages) ? record.packages : []
  let count = 0
  const labelCounts = new Map()
  for (const item of composition) {
    if (!item || typeof item !== 'object' || item.available === false) continue
    if (++count > 4) break
    const kind = str(item.kind, 16).trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'item'
    const baseLabel = poolLabel(item, `积分包${count}`)
    const seen = (labelCounts.get(baseLabel) || 0) + 1
    labelCounts.set(baseLabel, seen)
    pushPool(item, `qoder-pool-${kind}-${count}`, seen > 1 ? `${baseLabel} ${seen}` : baseLabel)
  }
  pushPool(record.shared && typeof record.shared === 'object' ? record.shared : null, 'qoder-shared', '共享池')
  return rows
}

/**
 * /accounts 响应 → 归一化账号行（未脱敏，调用方负责 mask）。
 * 返回 null 表示响应形状不合法（没有 accounts 数组）。
 */
export function qoderAccountRows(payload) {
  const list = payload && Array.isArray(payload.accounts) ? payload.accounts : null
  if (!list) return null
  const rows = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const uid = str(item.uid, 64)
    const nickname = str(item.nickname, 80)
    if (!uid && !nickname) continue
    rows.push({
      uid,
      nickname,
      realm: str(item.realm, 12),
      enabled: item.enabled !== false,
      plan: str(item.plan || item.plan_type || '', 40),
      windows: item.enabled === false ? [] : qoderWindows(item.credits),
    })
  }
  return rows
}
