// Offline DSH fixture. It registers the actual built client and only supplies
// React, a minimal slot owner and synthetic, internally consistent RPC receipts.
import React from 'react'
import * as ReactDOM from 'react-dom'
import { createRoot } from 'react-dom/client'
import { getSessionTrajectory } from '../../lib/trajectory.js'
import { billingTrend } from '../../lib/billing-trend.js'

const id = value => document.getElementById(value)
const result = value => ({ ok: true, value })
const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0)
const models = [
  ['deepseek-official', 'DeepSeek V4 Flash', 1, .08, 2, 3],
  ['deepseek-official', 'DeepSeek V4 Pro', 3, .15, 6, 8],
  ['anthropic', 'Claude Sonnet 4.6', 6, .5, 7.5, 18],
  ['openai', 'GPT-5.4', 5, .4, 6, 15],
]
const levels = [3, 5, 4, 7, 4, 6, 12, 9, 6, 8, 5, 3, 6, 8, 10, 6, 9, 7, 11, 15, 12, 19, 27, 16, 10, 8, 12, 7, 5, 8, 13, 17, 11, 8, 10, 6, 4, 8, 6, 9]
const empty = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, calls: 0, cost: 0, apiCost: 0 }
const rate = 7
const usageTokens = call => sum(call.rows.filter(row => row.bucket !== 'reasoning'), 'tokens')
const planMode = name => ['mix', 'missing', 'splitOnly'].includes(name)
const actors = [
  { id: 'agents', title: '主会话', parentSession: '' },
  { id: 'review', title: '代码审查', parentSession: 'agents', indices: [4, 5, 7, 9, 13, 14, 18, 23] },
  { id: 'deps', title: '依赖分析', parentSession: 'review', indices: [12, 15, 17, 21] },
  { id: 'tests', title: '测试验证', parentSession: 'agents', indices: [24, 26, 28, 30, 32, 35] },
]
const actorByIndex = new Map(actors.flatMap(actor => (actor.indices ?? []).map(i => [i, actor.id])))
// Some tasks have their own descendants. An ownership ranking must not
// charge those descendants again in their parent task's row.
const roster = Array.from({ length: 18 }, (_, i) => ({
  id: i ? 'worker-' + i : 'roster',
  title: !i ? '主会话' : i === 1 ? '依赖核对' : i === 2 ? 'Task: 核对全部模块的依赖与调用情况，检查多层任务的费用明细' : '项目任务 ' + i,
  parentSession: !i ? '' : i === 2 || i === 3 ? 'worker-1' : 'roster',
}))
const toolSequence = {
  agents: ['read_file', 'rg', 'spawn_agent', 'read_file', 'rg', 'apply_patch', 'read_file', 'exec_command',
    'apply_patch', 'exec_command', 'wait_agent', 'spawn_agent', 'read_file', 'rg', 'apply_patch', 'exec_command',
    'read_file', ''],
  review: ['read_file', 'rg', 'read_file', 'spawn_agent', 'read_file', 'rg', 'wait_agent', ''],
  deps: ['rg', 'read_file', 'exec_command', ''],
  tests: ['read_file', 'exec_command', 'rg', 'exec_command', 'exec_command', ''],
}
function allCalls(name) {
  const sample = summaries.find(row => row.id === name)
  if (sample) return summaryCalls(sample)
  if (name === 'rounding') {
    return allCalls('roster').slice(0, 5).map((call, i) => {
      const cost = (i ? 9.985 : 60.06) / rate
      const rows = [{ ...call.rows[0], tokens: 1e6, cost, rate: cost }]
      return { ...call, sessionId: i ? call.sessionId : name, cost, apiCost: cost, rows }
    })
  }
  const size = ({ scale: 2259, empty: 0, long: 123, dense: 148, single: 1, lostMember: 1, onlyChild: 1, missing: 5, unknown: 0, quote: 1, free: 3, team: 2, extra: 2, sharedName: 2, reasoning: 1, ledgerOnly: 1, noRates: 4, largeQuote: 60 })[name] ?? levels.length
  const localIndex = new Map()
  return Array.from({ length: size }, (_, i) => {
    const k = i % levels.length
    const level = levels[k]
    const which = [5, 15, 21, 22, 29, 34].includes(k) ? 2 : [4, 9, 18, 20, 27, 31, 37].includes(k) ? 3
      : [1, 3, 7, 8, 13, 16, 19, 23, 25, 26, 30, 39].includes(k) ? 1 : 0
    const [defaultProvider, defaultModel, ...rates] = models[which]
    const provider = name === 'sharedName' ? (i ? 'blue' : 'jade') : defaultProvider
    const model = name === 'sharedName' ? 'shared-model' : defaultModel
    const plan = name === 'planOnly' || planMode(name) && (which === 3 || i === 1)
    const priced = name !== 'onlyChild' && name !== 'noRates' && (name !== 'missing' || i !== 2)
    const target = level * .0145
    const share = .12 + (k * 17 % 10) * .014
    const tokens = [.46 - share, share, .06, .48].map((part, j) => Math.round(target * part * 1e6 / rates[j]))
    const rows = ['input', 'cacheRead', 'cacheWrite', 'output'].map((bucket, j) => {
      const usd = priced && name !== 'free' ? rates[j] / rate : 0
      return { provider, model, plan, priced, bucket, tokens: tokens[j], rate: usd, cost: tokens[j] * usd / 1e6 }
    })
    if (name === 'reasoning') {
      const prices = [2, .5, 3, 8, 1], amounts = [100, 50, 10, 20, 5]
      rows.push({ ...rows[3], bucket: 'reasoning' })
      rows.forEach((row, j) => {
        row.tokens = amounts[j]
        row.rate = prices[j] / rate
        row.cost = row.tokens * row.rate / 1e6
      })
    }
    if (name === 'extra') {
      if (i === 0) rows.push({ ...rows[3], bucket: 'reasoning', tokens: 500, cost: 0, rate: 0 })
      else rows.splice(0, rows.length, { ...rows[0], bucket: 'searchRequests', requests: 2, tokens: 0, cost: .2 / rate, rate: .1 / rate })
    }
    const cost = sum(rows, 'cost')
    if (name === 'quote' || name === 'largeQuote') for (const row of rows) {
      row.priced = false; row.cost = 0; row.rate = 0
    }
    const sessionId = name === 'roster' && i > 0 && i <= 34 ? roster[(i - 1) % 17 + 1].id
      : name === 'agents' ? actorByIndex.get(i) ?? name : name === 'onlyChild' || (name === 'team' && i === 1) ? 'member' : name
    const callIndex = name === 'agents' ? localIndex.get(sessionId) ?? 0 : i
    localIndex.set(sessionId, callIndex + 1)
    // Four main-session steps each make two calls. This exercises step
    // drill-down without changing actor costs or fabricating extra calls.
    const index = name === 'scale' ? i - Math.min(13, Math.floor(i / 2)) : sessionId === 'agents' ? callIndex - [3, 8, 14, 17].filter(n => n <= callIndex).length : callIndex
    const width = name === 'long' ? 3 : 4
    return { sessionId, kind: name === 'extra' && i === 1 ? 'search' : name === 'kinds' && i === 0 ? 'compaction' : 'model',
      turn: name === 'team' && i === 1 ? null : Math.floor(index / width) + 1, logSeq: 100 + i, step: index % width + 1,
      atMs: new Date(2026, 11, name === 'planOnly' ? 28 : 29, name === 'mix' ? 23 : 14, name === 'mix' ? 48 : 8, i * 34 + 11).getTime(),
      model, provider, plan, priced,
      longContext: false, cost, apiCost: plan ? 0 : cost, rows,
      ...(name === 'scale' && i % 5 === 0 ? { retry: true } : {}),
      ...(name === 'missing' ? { failed: i === 0, retry: i === 1 } : {}) }
  }).filter(call => !['agents', 'roster'].includes(name) || state.config.includeSubagentCost || call.sessionId === name)
}

function makeDetail(name, offset = 0, turnOffset = 0, basis = 'total', filter = {}) {
  const calls = allCalls(name).filter(call => matches(call, filter) && (basis === 'total' || call.plan === (basis === 'plan')))
  const rows = calls.flatMap(row => row.rows)
  const totals = { ...empty, calls: calls.length, cost: sum(calls, 'cost'), apiCost: sum(calls, 'apiCost') }
  for (const row of rows) if (row.bucket in empty) totals[row.bucket] += row.tokens
  function grouped(by) {
    const groups = new Map()
    for (const call of calls) {
      const identity = by === 'turn' ? { sessionId: call.sessionId, turn: call.turn } : by === 'agent' ? { id: call.sessionId } : { kind: call.kind }
      const key = JSON.stringify(identity)
      const group = groups.get(key) ?? { ...empty, unpriced: false, ...identity }
      group.calls++
      group.cost += call.cost
      group.apiCost += call.apiCost
      group.unpriced ||= !call.priced
      for (const row of call.rows) if (row.bucket in empty) group[row.bucket] += row.tokens
      groups.set(key, group)
    }
    return [...groups.values()]
  }
  const turns = grouped('turn')
  const callShares = calls.map((call, index) => ({ index, call, other: false, calls: 1, tokens: usageTokens(call),
    apiCost: call.apiCost, cost: call.cost, unpriced: !call.priced })).sort((a, b) => b.cost - a.cost)
  if (callShares.length > 7) {
    const rest = callShares.splice(7)
    callShares.push({ index: -1, call: null, other: true, calls: rest.length, tokens: sum(rest, 'tokens'),
      apiCost: sum(rest, 'apiCost'), cost: sum(rest, 'cost'), unpriced: rest.some(row => row.unpriced) })
  }
  // Ledger rows cover both components, even when the view selects only one.
  const full = basis === 'total' ? null : makeDetail(name, 0, 0, 'total', filter)
  const recorded = full?.recorded ?? { ...totals }
  const preferredBasis = full?.preferredBasis ?? (calls.reduce((n, row) =>
    n + (row.plan ? 1 : -1) * usageTokens(row), 0) > 0 ? 'plan' : 'api')
  if (name === 'ledgerOnly') recorded.attempts = { unknown: 1 }
  if (name === 'missing') recorded.attempts = { unknown: 2 }
  if (!full && ['missing', 'empty', 'lostMember'].includes(name)) { recorded.cost += 1; recorded.apiCost += 1; recorded.calls++ }
  if (!full && name === 'splitOnly') recorded.apiCost -= 1 / rate
  const attempts = { unknown: 2 }
  if (name === 'missing') {
    for (const [field, key] of [['failed', 'failed'], ['retry', 'retried']]) {
      const rows = calls.filter(c => c[field] && (field !== 'retry' || !c.failed))
      if (rows.length) attempts[key] = { cost: sum(rows, 'cost'), apiCost: sum(rows, 'apiCost'), calls: rows.length }
    }
  }
  const agents = full?.agents ?? grouped('agent').map(row => ({ ...row,
    title: name === 'agents' ? actors.find(actor => actor.id === row.id).title
      : name === 'roster' ? roster.find(actor => actor.id === row.id).title : row.id,
  }))
  if (!full && name === 'lostMember') agents.push({ ...empty, id: 'missing-agent', title: '日志归档', calls: 1, cost: 1, apiCost: 1 })
  return { found: calls.length > 0 || name === 'unknown', preferredBasis, rows, totalCalls: calls.length, cost: totals.cost, apiCost: totals.apiCost, recorded,
    calls: calls.slice(offset, offset + 50), offset, kinds: grouped('kind'), trend: billingTrend(calls), generatedAt: 1,
    turns: turns.slice(turnOffset, turnOffset + 25), totalTurns: turns.length, turnOffset, callShares,
    agents,
    stepShares: { cost: [], calls: [] }, ...(['missing', 'unknown'].includes(name) ? { attempts } : {}) }
}

// Deterministic multi-day ledger for the two aggregate views. It contains no
// real ledger or conversation contents. Opening a row uses its own calls.
const examples = ['整理项目依赖', '前端交互回归', '数据清洗与检查', '单元测试补充', '分析调用链路', '核对模型配置', '生成周报']
const summaries = Array.from({ length: 41 }, (_, i) => ({
  id: 'demo-' + i, title: examples[i % examples.length] + (i < examples.length ? '' : ' · ' + (i + 1)),
  date: new Date(Date.UTC(2026, 11, 30 - (i < 7 ? 0 : i - 6))).toISOString().slice(0, 10),
  size: 18 + (i * 97 + 53) % 192,
}))
const demoCalls = new Map()
function summaryCalls(row) {
  if (!demoCalls.has(row.id)) {
    const mix = allCalls('mix')
    demoCalls.set(row.id, Array.from({ length: row.size }, (_, i) => ({
      ...mix[i % mix.length], sessionId: row.id, turn: Math.floor(i / 4) + 1, step: i % 4 + 1,
      logSeq: 100 + i, atMs: Date.parse(row.date + 'T10:00:00') + i * 30000,
    })))
  }
  return demoCalls.get(row.id)
}
const matches = (call, q) => (!q.model || call.model === q.model) && (!q.provider || call.provider === q.provider)
function sampleStatistics(q) {
  const totals = { ...empty }, models = new Map(), sessions = [], days = new Map()
  const from = q.from || summaries.at(-1).date
  for (const sample of summaries) {
    if (sample.date < from || sample.date > q.to) continue
    const session = { ...empty, ...sample }
    if (!days.has(sample.date)) days.set(sample.date, { ...empty, date: sample.date })
    for (const call of summaryCalls(sample)) {
      if (!matches(call, q)) continue
      const key = call.provider + ':' + call.model
      if (!models.has(key)) models.set(key, { ...empty, key, model: call.model, provider: call.provider, priced: true })
      for (const row of [session, models.get(key), totals, days.get(sample.date)]) {
        row.cost += call.cost
        row.apiCost += call.apiCost
        row.calls++
        for (const part of call.rows) row[part.bucket] += part.tokens
      }
    }
    if (session.calls) sessions.push(session)
  }
  const value = r => q.basis === 'total' ? r.cost : q.basis === 'plan' ? Math.max(0, r.cost - r.apiCost) : r.apiCost
  const sort = (a, b) => value(b) - value(a) || b.calls - a.calls
  const previousDays = q.includePreviousWeek ? sampleStatistics({ ...q, includePreviousWeek: false,
    from: new Date(Date.parse(from) - 7 * 86400000).toISOString().slice(0, 10),
    to: new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10) }).days : undefined
  return { from, to: q.to, retainedFrom: summaries.at(-1).date, retainedTo: summaries[0].date,
    previousDays,
    sessions: sessions.sort(sort).slice(q.offset, q.offset + 25), sessionCount: sessions.length, offset: q.offset,
    models: [...models.values()].sort(sort), totals, days: [...days.values()].reverse(), providers: [], modelOptions: [], unassignedCost: 0, unmodeledCost: 0 }
}

function sampleTrajectory(query) {
  const { sessionId } = query
  const detail = makeDetail(sessionId)
  const calls = allCalls(sessionId)
  const headers = sessionId === 'agents' ? actors : sessionId === 'roster' ? roster :
    detail.agents.map(({ id, title }) => ({ id, title, parentSession: id === sessionId ? '' : sessionId }))
  const toolBySeq = new Map()
  for (const call of calls) {
    const sequence = sessionId === 'agents' ? toolSequence[call.sessionId] : ['read_file', 'rg', 'exec_command', '']
    const index = sessionId === 'agents' ? (call.turn - 1) * 4 + call.step - 1 : call.step - 1
    toolBySeq.set(call.logSeq, sessionId === 'scale' ? [['pwsh', 'run_code', 'write'], ['read', 'edit'], ['run_code', 'grep'], ['job_output']][index] : sequence[index])
  }
  return getSessionTrajectory({}, { calls, headers, toolBySeq }, query)
}

function sampleContext(sessionId) {
  const lastCall = allCalls(sessionId).findLast(call => call.sessionId === sessionId && call.kind === 'model') ?? null
  const components = lastCall ? [{ key: 'system', tokens: 1200 }, { key: 'user', tokens: 800 }, { key: 'assistant', tokens: 6200 }, { key: 'tool', tokens: 4200 }] : []
  const rates = lastCall?.priced ? { reasoning: 0, ...Object.fromEntries(lastCall.rows.map(row => [row.bucket, row.rate])) } : null
  return { sessionId, status: lastCall ? 'ready' : 'route-unavailable', generatedAt: Date.now(), revision: 1,
    provider: lastCall?.provider ?? '', model: lastCall?.model ?? '', basis: lastCall?.plan ? 'plan' : 'api',
    priced: !!rates, source: 'estimate', linked: false, contextTokens: sum(components, 'tokens'), components, rates, longContext: null, lastCall }
}

// Match the plugin export paging contract, including cleanup, using sample
// amounts only. A desktop preview cannot read the visitor's storage or RPCs.
const downloads = new Map()
let job = 0
function exportSample(q) {
  if (q.cancel) { downloads.delete(q.id); return result({}) }
  if (q.format) {
    const detail = q.sessionId ? makeDetail(q.sessionId) : { recorded: sampleStatistics({ ...q, offset: 0 }).totals }
    const calls = q.sessionId ? allCalls(q.sessionId) : summaries.filter(s => (!q.from || s.date >= q.from) && (!q.to || s.date <= q.to))
      .flatMap(summaryCalls).filter(c => matches(c, q))
    const json = q.format === 'json'
    const csv = q.format === 'csv-summary'
      ? 'sample,calls,API_CNY,Plan_equivalent_CNY\n' + [q.sessionId, detail.recorded.calls, detail.recorded.apiCost * rate, (detail.recorded.cost - detail.recorded.apiCost) * rate].join(',')
      : ['sample,call,provider,model,at,API_CNY,Plan_equivalent_CNY,priced,tokens', ...calls.map((c, i) =>
        [q.sessionId, i + 1, c.provider, c.model, new Date(c.atMs).toISOString(), c.priced ? c.apiCost * rate : '', c.priced ? (c.cost - c.apiCost) * rate : '', c.priced, usageTokens(c)].join(','))].join('\n')
    const data = json ? JSON.stringify({ sample: true, currency: 'USD', recorded: detail.recorded, calls }, null, 2) : csv
    const bytes = new TextEncoder().encode(data)
    const packet = { status: 'ready', id: 'demo-' + ++job, filename: 'dsh-sample.' + (json ? 'json' : 'csv'),
      mime: json ? 'application/json' : 'text/csv', offset: 0, nextOffset: 0, data: '', totalBytes: bytes.length, completedSessions: 1, totalSessions: 1, rows: calls.length, message: '示例数据' }
    downloads.set(packet.id, { bytes, packet })
    q = { id: packet.id, offset: 0 }
  }
  const { packet, bytes } = downloads.get(q.id)
  const chunk = bytes.subarray(q.offset, q.offset + 16384)
  return result({ ...packet, offset: q.offset, nextOffset: q.offset + chunk.length, data: btoa(String.fromCharCode(...chunk)) })
}

const loaded = new Map(), slots = new Map(), cleanup = []
const external = key => key === 'react' ? React : key === 'react-dom' ? ReactDOM : { Tooltip: ({ children }) => children }
external.async = async path => {
  if (!loaded.has(path)) {
    const registration = window.registrations.get(path)
    if (!registration) throw Error('Missing ' + path)
    const module = registration.factory(external)
    loaded.set(path, module)
    if (location.hash === '#managed') {
      for (const sheet of Object.values(registration.meta?.().stylesheets || {})) {
        const tag = document.createElement('style')
        tag.textContent = sheet.text()
        document.head.appendChild(tag)
      }
    }
  }
  return loaded.get(path)
}

const config = { locale: 'zh', currency: 'CNY', symbol: '¥', exchangeRate: rate, decimals: 4, sidebar: true, hideOfficialBalance: true,
  sidebarStyle: 'summary', sidebarTodayMetric: 'both', peakEnabled: false,
  position: 'dock', prices: {}, codingPlans: {}, contextCostsPromptSeen: true, includeSubagentCost: true }
// A full local ledger day is independent of the conversation selected below.
const day = { ...empty, date: '2026-12-30', calls: 714, cost: 21.36 / rate, apiCost: 21.36 / rate,
  input: 15000000, cacheRead: 101000000, cacheWrite: 4000000, output: 8000000, reasoning: 1100000 }
const month = { ...day, cost: day.cost + 96 / rate, byProviderModel: {
  'qwen:coder': { ...empty, cost: 64 / rate, input: 80000000 },
  'tokenplus:assistant': { ...empty, cost: 32 / rate, output: 10000000 },
}, input: 95000000, output: 18000000 }
function previewDay(mode) {
  if (mode === 'api') return day
  const plan = { ...empty, calls: 55, cost: 12.8 / rate, output: 4000000 }
  const byProviderModel = { 'qwen-token-plan-individual-cn:qwen3.7-plus': plan }
  if (mode === 'plan') return { ...plan, date: day.date, byProviderModel: { 'zai:glm-5.2': plan } }
  if (mode === 'qwen') return { ...plan, date: day.date, byProviderModel }
  if (mode === 'plain-plan') return { ...plan, date: day.date, byProviderModel: { 'tokenplus:assistant': plan } }
  // In more-plan the smaller API token count actually costs more.
  const api = mode === 'more-api' ? day : { ...empty, calls: 20, cost: day.cost, apiCost: day.apiCost, input: 2000000 }
  byProviderModel['deepseek-official:flash'] = api
  return { ...api, date: day.date, calls: api.calls + plan.calls, cost: api.cost + plan.cost, output: api.output + plan.output, byProviderModel }
}
function previewQuota(mode) {
  if (mode !== 'plan') return { codingPlans: {}, planStats: null, gatewayQuotas: [] }
  const now = Date.now(), resetsAt = new Date(now + 3600000).toISOString()
  const window = { percent: 16, resetsAt }
  return {
    codingPlans: { zai: { enabled: true, display: 'both', refreshMinutes: 15, status: 'ok',
      fetchedAt: now, windows: { fiveHour: { ...window, creditUsed: 320 } } } },
    planStats: { generatedAt: now, providers: { zai: { windows: { fiveHour: {
      ...window, matchedCredits: 320, localCost: 12.8 / rate, localTokens: 4000000, method: 'live',
    } } } } },
    gatewayQuotas: [],
  }
}
// The first asynchronous state read must already see the requested example.
const initialDay = location.hash === '#plan' || (!location.hash && !location.search) ? 'plan' : 'api'
let state = { config, meta: { dayKey: day.date, locale: 'zh' }, today: previewDay(initialDay), month, total: month, ...previewQuota(initialDay) }
const requests = [], trajectoryRequests = []
function patchState(patch) {
  state = { ...state, config: { ...state.config, ...patch } }
  return state
}
// Like DSH, the header and body share one selection per session, even when
// the visible tabs change order. Only the main header mounts its actions.
const billing = 'cost-meter-billing'
const headerStore = {}
const sessionHeader = { store: headerStore, inject: (id, actions) => ({ selectView: view => actions.setView(view) }) }
const sessions = { listeners: new Set(), list: {
  getSnapshot: () => sessions.snapshot,
  subscribe(fn) { sessions.listeners.add(fn); return () => sessions.listeners.delete(fn) },
} }
const switching = location.hash === '#switch'
const services = {
  sessions: switching ? sessions : undefined,
  remote: { $mount: async () => () => {} },
  'remote.costMeter': {
    getLocalState: async () => result(state), getState: async () => result(state),
    updateConfig: async patch => result(patchState(patch)),
    getBillingStatistics: async q => {
      requests.push(q)
      if (window.offline) throw Error('示例连接中断')
      return result(sampleStatistics(q))
    },
    getSessionBilling: async q => {
      requests.push(q)
      await new Promise(resolve => setTimeout(resolve, 65))
      if (window.offline) throw Error('示例连接中断')
      const detail = makeDetail(q.sessionId, q.offset, q.turnOffset, q.basisOnly ? q.basis : 'total', q)
      if (!window.legacyBilling && (q.includeTrend || q.knownTrend)) detail.snapshotId = 'demo-v1'
      if (window.legacyBilling || !q.includeTrend || q.knownTrend === detail.snapshotId) delete detail.trend
      if (q.knownTrend) detail.generatedAt++
      return result(detail)
    },
    getSessionTrajectory: async q => {
      trajectoryRequests.push(q)
      if (window.offline) throw Error('示例连接中断')
      return result(await sampleTrajectory(q))
    },
    getContextCosts: async q => result(sampleContext(q.sessionId)),
    getCallInspection: async q => {
      requests.push('inspection')
      const scenario = actors.some(actor => actor.id === q.sessionId) ? 'agents' : roster.some(actor => actor.id === q.sessionId) ? 'roster'
        : q.sessionId === 'member' ? 'team' : q.sessionId
      const call = allCalls(scenario).find(row => row.sessionId === q.sessionId && row.logSeq === q.seq && row.atMs === q.atMs)
      return result({ found: !!call, kind: call?.kind ?? '', input: '示例 · 核对本次调用的用量。', injected: '', skills: '', precedingTools: '',
        output: call ? '示例 · ' + call.model + ' 共使用 ' + usageTokens(call).toLocaleString() + ' tokens。' : '',
        reasoning: '', truncated: false, totalTools: 0, offset: 0, tools: [] })
    },
    getBillingExport: async q => exportSample(q),
  },
  slots: {
    entriesOfSlot: name => name === 'conversation.session.header' && switching ? [sessionHeader]
      : [...slots.values()].filter(entry => entry.options.name === name),
    entries: name => services.slots.entriesOfSlot(name),
    inject: (name, install) => { const remove = install(); if (remove) cleanup.push(remove); return remove },
    register(options, component) {
      const key = options.name + '/' + (options.id || options.key)
      if (slots.has(key)) throw Error('Duplicate ' + key)
      slots.set(key, { options, component })
      return () => slots.delete(key)
    },
  },
}
const ctx = { remote: services.remote, get: key => services[key],
  effect(fn) { const dispose = fn(); if (dispose) cleanup.push(dispose) },
  inject(keys, fn) { if (keys.every(key => services[key])) fn(ctx) }, on: () => () => {} }
const root = createRoot(id('root'))
async function start() {
  const plugin = await external.async('./client.js')
  await plugin.apply(ctx)
  const slot = 'conversation.view/cost-meter-billing'
  const store = slots.get(slot).options.inject().hooks.cost
  const useCost = pick => pick(React.useSyncExternalStore(store.subscribe, store.getSnapshot))
  // Keep the real header action and dialog outside the demo toolbar's CSS.
  const header = slots.get('conversation.session.header.actions/cost-meter-statistics')
  const legacy = id('legacy')
  const host = document.createElement('div')
  if (legacy) {
    document.body.appendChild(host)
    legacy.onclick = () => host.querySelector('[data-cm-display="session-header"]')?.click()
    cleanup.push(() => { legacy.onclick = null; host.remove() })
  }
  const show = (name = 'standard') => {
    const entry = slots.get(slot)
    id('scenario').value = name
    root.render(React.createElement(React.Fragment, null,
      React.createElement(entry.component, { ...entry.options.inject(), sessionId: name, useCost }),
      legacy && ReactDOM.createPortal(React.createElement(React.Fragment, null,
        React.createElement('style', null, '[data-cm-display="session-header"]{display:none!important}'),
        React.createElement(header.component, { ...header.options.inject(), sessionId: name, useCost })), host)))
  }
  const configure = patch => {
    const previous = store.getSnapshot()
    patchState(patch)
    store.set({ ...previous, state: { ...previous.state, config: { ...previous.state.config, ...patch } } })
  }
  // Use the same injected store as BillingView, without a second usage feed.
  const sidebar = createRoot(id('side-root'))
  id('side-preview').ontoggle = event => {
    const slot = slots.get('sidebar.footer.action/cost-meter')
    sidebar.render(event.newState === 'open' && slot ? React.createElement(slot.component, {
      ...slot.options.inject(), useCost, wide: true, useMediaQuery: () => false,
    }) : null)
  }
  cleanup.push(() => { id('side-preview').ontoggle = null; sidebar.unmount() })
  id('side-style').onchange = ({ target }) => configure({ sidebarStyle: target.value === 'simple' ? 'standard' : target.value, sidebarSimple: target.value === 'simple' })
  id('side-metric').onchange = ({ target }) => configure({ sidebarTodayMetric: target.value })
  id('scenario').onchange = event => show(event.target.value)
  id('theme').onclick = () => {
    const dark = document.documentElement.dataset.theme !== 'dark'
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    id('theme').setAttribute('aria-pressed', String(dark))
  }
  id('locale').onclick = () => {
    const english = id('locale').textContent === 'EN'
    id('locale').textContent = english ? '中' : 'EN'
    configure({ locale: english ? 'en' : 'zh' })
  }
  const ledger = (today = day, quota) => {
    state = { ...state, ...previewQuota('api'), ...quota, today, meta: { ...state.meta, dayKey: today.date } }
    store.set({ ...store.getSnapshot(), state })
  }
  id('plan-day').value = initialDay
  id('plan-day').onchange = ({ target }) => ledger(previewDay(target.value), previewQuota(target.value))
  window.fixture = { show, ledger, remote: services['remote.costMeter'], requests, trajectoryRequests, configure, loaded, slots, makeDetail,
    hideView() { root.render(null) },
    unmount() { root.unmount(); cleanup.reverse().forEach(fn => fn()) } }
  if (switching) return setupSwitching(useCost)
  if (initialDay === 'plan') show('planOnly')
  else if (location.hash !== '#deferred') show(location.hash === '#managed' ? 'standard' : 'agents')
}
function setupSwitching(useCost) {
  const h = React.createElement
  const names = { chat: '对话', trajectory: '轨迹', context: '上下文', team: '编队', stats: '统计' }
  const tabs = document.querySelector('.preview-tabs')
  tabs.removeAttribute('aria-hidden')
  const choices = new Map()
  const automatic = []
  function Header({ sessionId, ids, blank, request }) {
    const [view, setView] = React.useState(choices.get(sessionId) ?? 'chat')
    const select = next => { choices.set(sessionId, next); setView(next) }
    const actions = { setView(next) { automatic.push([sessionId, next]); select(next) } }
    if (blank) return null
    const slot = slots.get('conversation.view/' + billing)
    const active = view === billing ? slot : null
    return h(React.Fragment, null,
      ReactDOM.createPortal(ids.map(id => h('button', { key: id, type: 'button', role: 'tab',
        'aria-selected': view === id, onClick: () => select(id) }, names[id] ?? slot.options.label)), tabs),
      ...services.slots.entriesOfSlot('conversation.session.header.actions').map(({ options, component }) =>
        h(component, { key: options.id, sessionId, useCost, ...options.inject?.(sessionId, actions),
          ...(options.store === headerStore ? { actions, useStore: pick => pick({ view, viewRequest: request }) } : {}) })),
      active && h(active.component, { sessionId, useCost, ...active.options.inject() }))
  }
  tabs.replaceChildren()
  fixture.automatic = automatic
  fixture.navigate = (sessionId, ids, saved, blank = false, request = null) => {
    if (saved) choices.set(sessionId, saved)
    sessions.snapshot = { current: sessionId, byId: { [sessionId]: { id: sessionId, blank, retainedBy: { mainView: 1 } } } }
    for (const update of sessions.listeners) update()
    root.render(h(Header, { key: sessionId, sessionId, ids, blank, request }))
  }
}
start()
