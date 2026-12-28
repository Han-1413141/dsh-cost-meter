import { localeOf } from './locale.js'

// Explicit owner prefixes only. A repeated title never makes a conversation a task.
const defaults = [['mnemon-review-owner-v1-', 'Mnemon 空闲复盘', 'Mnemon idle review']]

export function validTaskRules(value) {
  if (typeof value !== 'string' || value.length > 4096) return false
  const lines = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  return lines.length <= 32 && lines.every(line => /^[\w.:-]{3,128}\s*=\s*[^=\x00-\x1f]{1,80}$/.test(line))
}

export function taskDirectory(headers, config, billed = new Set(), ctx) {
  const custom = config?.backgroundTaskRules
  const rules = validTaskRules(custom) ? custom.split(/\r?\n/).filter(line => line.trim()).map(line => line.split('=').map(s => s.trim())) : []
  rules.push(...defaults)
  rules.sort(([a], [b]) => b.length - a.length)
  let language
  const byId = new Map(headers.map(h => [h.id, h]))
  const tasks = new Map()
  for (const header of headers) {
    if (header.origin !== 'subagent' || !header.parentSession) continue
    const owner = byId.get(header.parentSession)
    if (owner?.origin === 'subagent' || billed.has(header.parentSession)) continue
    const rule = rules.find(([prefix]) => header.parentSession.startsWith(prefix))
    if (!rule) continue
    const [prefix, name, english] = rule
    if (english) language ??= localeOf({ locale: config?.activeLocale ?? config?.locale }, ctx, { allowDescribe: false })
    const label = english && language === 'en' ? english : name
    tasks.set(header.id, { id: header.id, prefix, label, at: header.createdAt || 0, workspace: header.cwd || owner?.cwd || '' })
  }
  // Nested calls belong to the same run. Broken chains and loops remain ordinary rows.
  for (const header of headers) {
    if (header.origin !== 'subagent' || tasks.has(header.id)) continue
    const seen = new Set()
    let current = header
    while (current?.origin === 'subagent' && !seen.has(current.id)) {
      seen.add(current.id)
      const task = tasks.get(current.parentSession)
      if (task) { tasks.set(header.id, task); break }
      current = byId.get(current.parentSession)
    }
  }
  return { byId, tasks }
}
