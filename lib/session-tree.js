/**
 * 会话费用展示聚合。父子会话仍分别入账;这里只读取账本,不把子代理费用再次写入父账。
 * 宿主的 parentSession 也用于普通 fork,只有 origin=subagent 的连续链才属于子代理。
 */

import { addAttempts } from './attempt-totals.js'
import { FX_FIELDS } from './exchange-rates.js'
import { taskDirectory } from './background-tasks.js'
import { readDsBotRooms, dsBotUsageView } from './ds-bot-history.js'
import { sessionProjectionValues } from './session-projections.js'
const FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning', 'calls', 'cost', 'apiCost']
const amount = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 512
// Frozen FX amounts stay absent until a contributing row recorded them: defaulting
// them to 0 would make the client trust a finite「¥0」for a real USD cost (issue #300).
const emptyBuckets = () => Object.fromEntries(FIELDS.map(key => [key, 0]))
const headerReads = new WeakMap()
// The title projection is keyed to the exact log lifecycle. Keep the extra
// fields off the public header (also used for billing cache fingerprints).
const projectionHeaders = new WeakMap()
const serviceIdentity = service => service?.[Symbol.for('cordis.original')] ?? service
// Match the interactive client's deadline. An explicit retry may replace a
// stalled host request, but automatic updates must not keep opening more logs.
const READ_TIMEOUT = 15_000

function empty(id) {
  return { id, ...emptyBuckets(), byProviderModel: {} }
}

function add(target, source) {
  addAttempts(target, source)
  for (const key of FIELDS) target[key] += amount(key === 'apiCost' ? (source.apiCost ?? source.cost) : source[key])
  for (const key of FX_FIELDS) if (Number.isFinite(source?.[key])) target[key] = (target[key] ?? 0) + source[key]
}

/** Frozen amounts are additive only across rows that all recorded them. */
const frozenComplete = row => FX_FIELDS.every(key => Number.isFinite(row?.[key]))
function dropIncompleteFrozen(target, rows) {
  if (rows.every(frozenComplete)) return target
  for (const key of FX_FIELDS) delete target[key]
  for (const bucket of Object.values(target.byProviderModel)) for (const key of FX_FIELDS) delete bucket[key]
  return target
}

function addSession(target, source) {
  add(target, source)
  for (const [key, bucket] of Object.entries(source.byProviderModel ?? {})) {
    if (bucket === null || typeof bucket !== 'object' || Array.isArray(bucket)) continue
    // defineProperty 避免来源中的 __proto__ 等键改写普通对象原型。
    if (!Object.hasOwn(target.byProviderModel, key)) {
      Object.defineProperty(target.byProviderModel, key, { value: emptyBuckets(), enumerable: true })
    }
    add(target.byProviderModel[key], bucket)
  }
}

function cleanHeader(value) {
  if (value === null || typeof value !== 'object' || !validId(value.id)) return null
  const row = { id: value.id }
  if (value.origin === 'subagent') {
    row.origin = 'subagent'
    if (validId(value.parentSession)) row.parentSession = value.parentSession
  }
  if (typeof value.cwd === 'string') row.cwd = value.cwd
  if (Number.isFinite(value.createdAt)) row.createdAt = value.createdAt
  if (typeof value.title === 'string') row.title = value.title.trim().slice(0, 200)
  return row
}

/** 只取宿主公开目录的身份字段;不读取会话正文、工具结果或请求凭据。 */
export async function readSessionHeaders(ctx, defer = false, retry = false, targets) {
  const get = name => { try { return ctx?.get?.(name) } catch { return undefined } }
  const query = get('sessionQuery'), persistence = get('sessionPersistence')
  // Cordis wraps a service in a fresh proxy on every ctx.get(). Compare its
  // underlying identity so concurrent UI requests share the same directory.
  const queryId = serviceIdentity(query), persistenceId = serviceIdentity(persistence)
  let cached = ctx && typeof ctx === 'object' ? headerReads.get(ctx) : null
  if (retry && cached?.pending && Date.now() - cached.started >= READ_TIMEOUT) {
    // Detach the old request. A late list must not replace the retry's rows.
    cached.retired = true
    cached = null
  }
  if (!cached || cached.query !== queryId || cached.persistence !== persistenceId) {
    cached = { query: queryId, persistence: persistenceId, nextRead: 0, rows: new Map(), pending: null }
    if (ctx && typeof ctx === 'object') headerReads.set(ctx, cached)
  }
  if (!cached.pending && Date.now() >= cached.nextRead) cached.pending = (async () => {
    cached.started = Date.now()
    let listed = false
    const persisted = new Map(), collect = records => {
      if (!Array.isArray(records)) return
      for (const record of records) {
        const raw = record?.header ?? record, header = cleanHeader(raw)
        if (!header) continue
        if (Number.isFinite(raw.version) && Number.isFinite(raw.createdAt) && typeof raw.isSeeded === 'boolean') {
          const prev = projectionHeaders.get(cached.rows.get(header.id))
          const same = prev && prev.version === raw.version && prev.createdAt === raw.createdAt
            && prev.cwd === header.cwd && prev.isSeeded === raw.isSeeded
          projectionHeaders.set(header, same ? prev : { id: header.id, version: raw.version,
            createdAt: raw.createdAt, cwd: header.cwd, isSeeded: raw.isSeeded })
        }
        persisted.set(header.id, header)
      }
    }
    if (typeof query?.listSessions === 'function') {
      try {
        const records = await query.listSessions()
        if (Array.isArray(records)) { collect(records); listed = true }
      } catch { /* 单次目录故障不影响主会话费用;尝试旧版持久化接口。 */ }
    }
    if (!listed) {
      if (typeof persistence?.list === 'function') {
        try { const records = await persistence.list(); if (Array.isArray(records)) { collect(records); listed = true } } catch { /* 无持久化目录时仍可使用 live 会话。 */ }
      }
    }
    if (listed) cached.rows = persisted
    // Listing reads compressed headers on JSONL hosts. Reconcile large
    // directories at most once per five minutes; see live changes below.
    const refreshInterval = cached.rows.size >= 256 ? 300_000 : 5_000
    cached.nextRead = Date.now() + refreshInterval
  })().finally(() => { cached.pending = null })
  if (cached.pending && defer && (query?.listSessions || persistence?.list)) return null
  if (cached.pending) await cached.pending
  if (cached.retired) return readSessionHeaders(ctx, false, false, targets)
  // A scoped read keeps only the live overlay. Never add live rows to the persisted cache.
  const headers = targets ? new Map() : new Map(cached.rows)
  // Cordis throws on direct property access when the service is not injected.
  let sessions = get('sessions')
  if (!sessions) { try { sessions = ctx?.sessions } catch {} }
  if (typeof sessions?.list === 'function') {
    try {
      for (const record of sessions.list() ?? []) {
        const header = cleanHeader(record?.header ?? record)
        if (header) {
          const previous = headers.get(header.id) ?? cached.rows.get(header.id)
          headers.set(header.id, { ...previous, ...header })
        }
      }
    } catch { /* 兼容没有会话目录服务的旧宿主。 */ }
  }
  if (!targets) return [...headers.values()]
  // Today's attribution only follows parent links. Keep the full chain for nested
  // tasks, missing parents and cycles, using the same live overlay at every step.
  const selected = [], pending = new Set(targets)
  for (const id of pending) {
    const header = headers.get(id) ?? cached.rows.get(id)
    if (!header) continue
    selected.push(header)
    if (header.parentSession) pending.add(header.parentSession)
  }
  return selected
}

// Build once per request, after applying the live overlay. A page can contain
// up to 100 conversations; each should visit only its own subtree.
function indexSubagents(headers) {
  const byId = new Map()
  for (const raw of Array.isArray(headers) ? headers : []) {
    const header = cleanHeader(raw?.header ?? raw)
    if (header !== null) byId.set(header.id, header)
  }
  const children = new Map()
  let order = 0
  for (const { id, parentSession } of byId.values()) {
    if (!parentSession) continue
    if (!children.has(parentSession)) children.set(parentSession, [])
    children.get(parentSession).push({ id, order: order++ })
  }
  function descendants(sessionId, directMembers) {
    const direct = children.get(sessionId)
    if (!direct) return []
    // Each child has one parent. If the root reaches a cycle, all its
    // descendants do too. Otherwise the downward walk cannot revisit a node.
    const seen = new Set()
    for (let id = sessionId; id; id = byId.get(id)?.parentSession) {
      if (seen.has(id)) return []
      seen.add(id)
    }
    const rows = directMembers ? direct.filter(row => directMembers.has(row.id)) : direct.slice()
    const count = rows.length
    for (const row of rows) for (const child of children.get(row.id) ?? []) rows.push(child)
    // Nested runs may have been listed before their parents. Preserve the
    // original directory order used by log replay and cache fingerprints.
    if (rows.length > count) rows.sort((a, b) => a.order - b.order)
    return rows.map(row => row.id)
  }
  return { byId, descendants }
}

/** 只沿子代理关系汇总。指定 directMembers 时，仅保留这些直属队友及其后代。 */
export function subagentIds(sessionId, headers, directMembers) {
  return new Set(indexSubagents(headers).descendants(sessionId, directMembers))
}

/** own 与 subagents 分开返回,让客户端先选定主会话的完整费用口径后只加一次后代。 */
export function aggregateSessionCost(days, sessionId, headers = [], includeSubagents = false, includedIds) {
  if (!validId(sessionId)) throw new Error('invalid session id')
  const descendants = includeSubagents ? includedIds ?? subagentIds(sessionId, headers) : new Set()
  const own = empty(sessionId), subagents = empty(sessionId)
  const ownRows = [], subagentRows = []
  let found = false
  const counted = new Set()
  for (const day of Object.values(days ?? {})) {
    if (!Array.isArray(day?.sessions)) continue
    for (const row of day.sessions) {
      if (row === null || typeof row !== 'object') continue
      if (row.id === sessionId) { ownRows.push(row); addSession(own, row); found = true }
      else if (descendants.has(row.id)) { subagentRows.push(row); addSession(subagents, row); counted.add(row.id) }
    }
  }
  dropIncompleteFrozen(own, ownRows)
  dropIncompleteFrozen(subagents, subagentRows)
  return { own, subagents, subagentCount: counted.size, found }
}

/** 按需读取一个会话,避免 getState 广播全部历史会话明细。 */
export async function getSessionCost(ledger, ctx, sessionId) {
  if (!validId(sessionId)) throw new Error('invalid session id')
  const view = await sessionCostView(ledger, ctx, [sessionId]), ids = view.scopes.get(sessionId)
  return aggregateSessionCost(view.days, sessionId, [], ids.size > 1, ids)
}

/** Aggregate a visible page in one pass over the ledger; never read conversation bodies. */
export async function getSessionListCosts(ledger, ctx, query) {
  if (!Array.isArray(query?.sessionIds) || query.sessionIds.length > 100 || !query.sessionIds.every(validId)
    || !['today', 'total'].includes(query.period)) throw Error('invalid session list query')
  if (!query.sessionIds.length) return []
  const ids = [...new Set(query.sessionIds)], view = await sessionCostView(ledger, ctx, ids)
  const targets = new Map(), rows = new Map(ids.map(id => [id, empty(id)])), contributors = new Map(ids.map(id => [id, []]))
  for (const id of ids) for (const source of view.scopes.get(id)) {
    if (!targets.has(source)) targets.set(source, [])
    targets.get(source).push(id)
  }
  const now = new Date(), dayKey = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  const days = query.period === 'today' ? [view.days?.[dayKey]] : Object.values(view.days ?? {})
  for (const day of days) {
    for (const source of day?.sessions ?? []) for (const id of targets.get(source.id) ?? []) {
      // List rows never expose byProviderModel. Only aggregate the summary.
      add(rows.get(id), source); contributors.get(id).push(source)
    }
  }
  return ids.map(id => {
    const sources = contributors.get(id), row = dropIncompleteFrozen(rows.get(id), sources)
    const { byProviderModel, ...summary } = row
    return { ...summary, found: sources.length > 0 }
  })
}

/** One scope shared by the badge, selected-conversation statistics and log details. */
export function teamMemberIds(ctx, sessionId) {
  try {
    const session = ctx?.get?.('sessions')?.get?.(sessionId)
    if (!session) return new Set()
    const team = sessionProjectionValues(ctx, session, ['agentTeam']).agentTeam
    const members = team?.members
    if (!Array.isArray(members)) {
      // Current Team views hold the mode and task board. Only a live Team root
      // uses its own continuable children as teammates. Ordinary chats stay separate.
      if (team?.enabled !== true || session.header?.origin === 'subagent') return new Set()
      const { subagentCatalog } = sessionProjectionValues(ctx, session, ['subagentCatalog'])
      if (!Array.isArray(subagentCatalog)) return new Set()
      return new Set(subagentCatalog.filter(row => row?.mode === 'continuable'
        && validId(row.id) && row.id !== sessionId).map(row => row.id))
    }
    // Older hosts expose a durable roster or a view with explicit lead/teammate roles.
    const durable = team.id === sessionId
    if (!durable && (team.id != null || !members.some(row => row?.id === sessionId && row.role === 'lead'))) return new Set()
    return new Set(members.filter(row => validId(row?.id) && row.id !== sessionId
      && (durable || row.role === 'teammate')).map(row => row.id))
  } catch { return new Set() }
}

function resolvedSessionCostIds(sessionId, index, team, includeSubagents) {
  // A named roster belongs to this Lead only. Never turn an ordinary fork into a child.
  if (team.size) {
    team = new Set([...team].filter(id => { const row = index.byId.get(id); return !row || (row.origin === 'subagent' && row.parentSession === sessionId) }))
  }
  if (!includeSubagents && !team.size) return new Set([sessionId])
  return new Set([sessionId, ...index.descendants(sessionId, includeSubagents ? undefined : team), ...team])
}

// DSH 0.3 publishes children on the live parent before they necessarily
// appear in the session directory. Never replace a persisted fork or owner.
export function withLiveChildren(ctx, targets, headers) {
  const rows = new Map(headers.map(row => [row.id, row]))
  const pending = new Set(targets)
  for (const id of pending) {
    let catalog
    try {
      const session = ctx?.get?.('sessions')?.get?.(id)
      if (!session) continue
      catalog = sessionProjectionValues(ctx, session, ['subagentCatalog']).subagentCatalog
    } catch { continue }
    if (!Array.isArray(catalog)) continue
    for (const child of catalog) {
      if (!validId(child?.id) || child.id === id) continue
      const known = rows.get(child.id)
      if (known && (known.origin !== 'subagent' || known.parentSession !== id)) continue
      if (!known) rows.set(child.id, { id: child.id, origin: 'subagent', parentSession: id })
      pending.add(child.id)
    }
  }
  return [...rows.values()]
}

export async function sessionCostScopes(ledger, ctx, targets, roster, groupRuns = false, retry = false) {
  if (!targets.every(validId)) throw new Error('invalid session id')
  roster ??= await readDsBotRooms(ctx)
  const include = ledger.config?.includeSubagentCost === true
  const teams = new Map(targets.map(id => [id, teamMemberIds(ctx, id)]))
  // Only run drill-downs need this exception. Badges and sidebar lists keep
  // their cheap disabled path, as do known ordinary live conversations.
  const checkRuns = groupRuns && !include && targets.some(id => {
    try {
      const header = ctx?.get?.('sessions')?.get?.(id)?.header
      return !header || header.origin === 'subagent'
    } catch { return true }
  })
  const directory = include || checkRuns || [...teams.values()].some(team => team.size)
    ? await readSessionHeaders(ctx, false, retry) : []
  const headers = include || checkRuns ? withLiveChildren(ctx, targets, directory) : directory
  const tasks = checkRuns && headers.some(row => row.origin === 'subagent' && teams.has(row.id))
    ? taskDirectory(headers, ledger.config, billedSessionIds(ledger.days)).tasks : null
  const scopes = new Map(), dsIds = new Set()
  const index = targets.length ? indexSubagents(headers) : null
  for (const id of targets) {
    const ids = resolvedSessionCostIds(id, index, teams.get(id), include || tasks?.get(id)?.id === id)
    const room = roster.rooms.get(roster.roots.get(id))
    if (room) {
      for (const member of room) {
        ids.add(member)
        if (include && member !== id) for (const child of index.descendants(member)) ids.add(child)
      }
    }
    if (room || roster.participants.has(id)) for (const participant of ids) dsIds.add(participant)
    scopes.set(id, ids)
  }
  return { scopes, roster, dsIds, headers }
}

export async function sessionCostIds(ledger, ctx, sessionId) {
  return (await sessionCostScopes(ledger, ctx, [sessionId])).scopes.get(sessionId)
}

export async function sessionCostView(ledger, ctx, targets, groupRuns = false, { deferDirectory = false, retry = false, from, to } = {}) {
  const roster = await readDsBotRooms(ctx)
  // A global query with no DS Bot rooms can render exact ledger aggregates
  // independently of the directory. Scoped and augmented totals must wait.
  if (!targets && !roster.rooms.size) {
    // Nothing to attribute on an empty period. A newly opened week should
    // not enumerate a user's entire session history just to show an empty state.
    const skip = (from || to) && !Object.keys(ledger.days).some(date =>
      (!from || date >= from) && (!to || date <= to) && ledger.days[date]?.sessions?.length)
    const headers = skip ? [] : await readSessionHeaders(ctx, deferDirectory, retry)
    return { days: ledger.days, samples: new Map(), scopes: new Map(), dsIds: new Set(), headers, roomOwners: new Map() }
  }
  const selected = targets ?? [...roster.rooms.keys()]
  const scope = await sessionCostScopes(ledger, ctx, selected, roster, groupRuns, retry)
  const view = await dsBotUsageView(ledger, roster, scope.dsIds)
  const roomOwners = new Map()
  for (const [id, members] of scope.scopes) {
    const root = roster.roots.get(id)
    if (!root) continue
    for (const member of members) {
      if (!roomOwners.has(member)) roomOwners.set(member, root)
      else if (roomOwners.get(member) !== root) roomOwners.set(member, member)
    }
  }
  const headers = !targets && !scope.headers.length ? await readSessionHeaders(ctx, false, retry) : scope.headers
  return { ...view, scopes: scope.scopes, dsIds: scope.dsIds, headers, roomOwners }
}

/** Assign each agent to one top-level conversation; forks and broken/cyclic chains stay separate. */
export function conversationOwners(headers, ids = []) {
  const byId = new Map((headers ?? []).map(raw => cleanHeader(raw?.header ?? raw)).filter(Boolean).map(row => [row.id, row]))
  const known = new Set([...ids, ...byId.keys()]), owners = new Map()
  for (const id of known) {
    let current = id
    const seen = new Set([id])
    for (;;) {
      const row = byId.get(current)
      if (row?.origin !== 'subagent' || !known.has(row.parentSession)) break
      if (seen.has(row.parentSession)) { current = id; break }
      current = row.parentSession
      seen.add(current)
    }
    owners.set(id, current)
  }
  return owners
}

/** One row per conversation across all dates, with each agent included exactly once. */
export function conversationRows(days, headers = [], include = false, roomOwners = new Map(), config = {}, billedIds, ctx) {
  const source = Object.entries(days ?? {}).sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, day]) =>
    (day.sessions ?? []).filter(row => validId(row?.id)).map(row => ({ ...row, date })))
  const directory = presentationDirectory(headers, billedIds ?? source.map(row => row.id), { ...config, includeSubagentCost: include }, ctx)
  const owners = directory.owners
  const rows = new Map()
  const contributors = new Map()
  let recent = 0
  for (const raw of source) {
    const id = roomOwners.get(raw.id) ?? owners.get(raw.id) ?? raw.id
    let row = rows.get(id)
    if (!row) { row = { ...empty(id), date: raw.date }; rows.set(id, row) }
    addSession(row, raw)
    const seen = contributors.get(id)
    if (seen) seen.push(raw)
    else contributors.set(id, [raw])
    if (raw.id === id) {
      if (raw.title) row.title = raw.title
      if (amount(raw.at)) row.at = row.at ? Math.min(row.at, raw.at) : raw.at
    }
    row.recent = recent++
  }
  for (const row of rows.values()) dropIncompleteFrozen(row, contributors.get(row.id) ?? [])
  return groupTaskRows([...rows.values()], directory)
}

export function billedSessionIds(days, wanted) {
  const ids = new Set()
  if (wanted?.size === 0) return ids
  for (const day of Object.values(days ?? {})) for (const row of day.sessions ?? []) {
    if (wanted && !wanted.has(row.id)) continue
    ids.add(row.id)
    if (ids.size === wanted?.size) return ids
  }
  return ids
}

export function presentationDirectory(headers, ids, config, ctx) {
  const directory = taskDirectory(headers, config, new Set(ids), ctx)
  const owners = config?.includeSubagentCost ? conversationOwners(headers, ids) : new Map()
  for (const [id, task] of directory.tasks) owners.set(id, task.id)
  return { ...directory, owners }
}

export function groupTaskRows(rows, { byId, tasks }) {
  const groups = new Map(), ordinary = []
  const ids = new Set(rows.map(row => row.id))
  for (const row of rows) {
    const task = tasks.get(row.id)
    if (!task) {
      const header = byId.get(row.id)
      if (header?.origin === 'subagent') {
        row.agent = true
        if (!byId.has(header.parentSession) && !ids.has(header.parentSession)) row.unclassified = true
      }
      if (!row.at && header?.createdAt) row.at = header.createdAt
      ordinary.push(row)
      continue
    }
    let group = groups.get(task.prefix)
    if (!group) {
      let id = 'background:' + task.prefix
      while (ids.has(id)) id += '-'
      group = { ...empty(id), title: task.label, runs: [], recent: 0 }
      groups.set(task.prefix, group)
    }
    addSession(group, row)
    const at = task.at || row.at || 0
    const run = { id: task.id, at, workspace: task.workspace, calls: row.calls, cost: row.cost, apiCost: row.apiCost }
    if (row.unpriced !== undefined) {
      run.unpriced = row.unpriced
      group.unpriced ||= row.unpriced
    }
    for (const key of FX_FIELDS) if (Number.isFinite(row[key])) run[key] = row[key]
    addAttempts(run, row)
    group.runs.push(run)
    if (!group.at || at > group.at) {
      group.at = at
      if (row.date) group.date = row.date
    }
    group.recent = Math.max(group.recent, row.recent ?? 0)
  }
  for (const group of groups.values()) {
    group.runs.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
    dropIncompleteFrozen(group, group.runs)
  }
  return [...ordinary, ...groups.values()]
}

const titleCaches = new WeakMap()
function titleText(value, id) {
  const title = typeof value === 'string' ? value : value?.title
  return typeof title === 'string' && title.trim() !== id ? title.trim().slice(0, 200) : ''
}

// DSH 0.3 returns a SessionTitleSnapshot, not the raw text. One batch shares
// the persisted directory listing and isolates missing or unreadable sessions.
async function readTitles(query, ids) {
  const titles = new Map()
  if (typeof query?.readTitleSnapshots === 'function') {
    try {
      const results = await query.readTitleSnapshots(ids)
      for (const result of results) {
        if (result.status === 'fulfilled') titles.set(result.sessionId, titleText(result.value?.title, result.sessionId))
      }
      return titles
    } catch { /* Older query services may only implement readTitle. */ }
  }
  if (typeof query?.readTitle === 'function') {
    let next = 0
    const read = async () => {
      while (next < ids.length) {
        const id = ids[next++]
        try { titles.set(id, titleText(await query.readTitle(id), id)) } catch {}
      }
    }
    await Promise.all(Array.from({ length: Math.min(ids.length, 8) }, read))
  }
  return titles
}

function projectedTitle(registry, header, id) {
  const identity = projectionHeaders.get(header)
  if (!identity || typeof registry?.getProjectionsFromCache !== 'function') return ''
  try {
    const hit = registry.getProjectionsFromCache(identity, ['title'], { acceptLowerFormatVersion: true })
    if (hit?.meta?.title?.error !== true) return titleText(hit?.values?.title, id)
  } catch { /* Fall back to the log-backed query on older hosts. */ }
  return ''
}

export async function refreshSessionTitles(rows, ctx, headers = [], { defer = false, verify = false } = {}) {
  if (!ctx || !rows.length) return rows
  const byId = new Map(headers.map(header => [header.id, header]))
  let sessions, query, registry, persistence
  try { sessions = ctx.get?.('sessions') ?? ctx.sessions } catch {}
  try { query = ctx.get?.('sessionQuery') } catch {}
  try { registry = ctx.get?.('sessionProjections') } catch {}
  try { persistence = ctx.get?.('sessionPersistence') } catch {}
  const queryId = serviceIdentity(query), storageId = serviceIdentity(persistence)
  const projectionId = typeof registry?.getProjectionsFromCache === 'function' ? serviceIdentity(registry) : null
  let cache = titleCaches.get(ctx)
  if (!cache || cache.query !== queryId || cache.storage !== storageId || cache.projection !== projectionId) {
    cache = { query: queryId, storage: storageId, projection: projectionId, entries: new Map() }
    titleCaches.set(ctx, cache)
  }
  const missing = new Map(), pending = [], entries = cache.entries
  for (const row of rows) {
    if (row.runs) continue
    let live, title
    try { live = sessions?.get?.(row.id) } catch {}
    if (live) {
      try { title = titleText(sessionProjectionValues(ctx, live, ['title']).title, row.id) } catch {}
      title ||= titleText(live.header?.title, row.id)
    }
    if (title) { row.title = title; continue }
    const header = byId.get(row.id)
    const fallback = titleText(header?.title, row.id)
    if (fallback) row.title = fallback
    const hit = entries.get(row.id), identity = projectionHeaders.get(header)
    const projected = live ? '' : projectedTitle(registry, header, row.id)
    // A manual log read may be newer than the host's list projection. Keep
    // that correction until the projection, log identity or deadline changes.
    const same = hit && hit.header === identity && hit.projected === projected
    if (projected) row.title = projected
    if (same && !hit.pending && hit.until > Date.now()) {
      if (hit.title) row.title = hit.title
      if (!verify) continue
    }
    if (projected && !verify && !(same && hit?.title)) continue
    if (!query?.readTitleSnapshots && !query?.readTitle) continue
    if (!same || !hit.pending || (verify && Date.now() - hit.started >= READ_TIMEOUT)) {
      missing.set(row.id, { header: identity, projected, started: Date.now() })
    }
    pending.push(row)
  }
  // Only a mounted view requests the final read. A prefetch or a discarded
  // view need not open logs.
  if (defer && pending.length) return null
  if (missing.size) {
    const batch = readTitles(query, [...missing.keys()])
    for (const [id, entry] of missing) {
      entry.pending = batch.then(titles => {
        entry.title = titles.get(id)
        const verified = entry.header && entry.title && projectionId
        // Some historical IDs have no log in the host directory. Reopening
        // settings shouldn't rescan every compressed header for each orphan.
        const absent = projectionId && !byId.has(id) && headerReads.get(ctx)?.rows.size
        entry.until = Date.now() + (verified ? 300_000 : absent ? 30_000 : 4000)
        entry.pending = null
        return entry.title
      })
      entries.set(id, entry)
    }
  }
  await Promise.all(pending.map(async row => {
    const title = await entries.get(row.id)?.pending
    if (title) row.title = title
  }))
  while (entries.size > 2000) entries.delete(entries.keys().next().value)
  return rows
}

export async function todaySessionRows(day, config, ctx, allDays) {
  if (!day.sessions.length) return []
  const headers = await readSessionHeaders(ctx, false, false, day.sessions.map(row => row?.id))
  // Only parent IDs are checked against prior bills, including parents missing
  // from the directory. Their earlier amounts must not enter today's totals.
  const parents = new Set()
  for (const header of headers) if (header.parentSession) parents.add(header.parentSession)
  const billed = allDays && billedSessionIds(allDays, parents)
  const rows = conversationRows({ [day.date]: day }, headers, config.includeSubagentCost, new Map(), config, billed, ctx)
  const missing = new Map()
  for (const row of rows) {
    delete row.recent
    delete row.date
    if (!row.runs && !titleText(row.title, row.id)) missing.set(row.id, row)
  }
  for (const date of Object.keys(allDays ?? {}).sort().reverse()) {
    if (!missing.size) break
    for (const saved of allDays[date].sessions ?? []) {
      const row = missing.get(saved.id)
      if (row && titleText(saved.title, saved.id)) {
        row.title = saved.title
        missing.delete(row.id)
      }
    }
  }
  rows.sort((a, b) => b.cost - a.cost)
  return refreshSessionTitles(rows, ctx, headers)
}
