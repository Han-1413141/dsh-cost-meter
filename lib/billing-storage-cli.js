#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { resolve, join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { repairDailyModelRemainder, repairRetryHistory, restoreDailyModelUsage } from './backfill.js'
import { readLedger } from './ledger-persistence.js'
import { Ledger, sanitizeConfig } from './store.js'
import { manageBillionStorage } from './billion-context-storage.js'
import { recordManualSearchFees } from './native-search-manual.js'

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    ledger: { type: 'string' }, 'older-than': { type: 'string', default: '7d' },
    streams: { type: 'boolean' }, groups: { type: 'boolean' }, 'dry-run': { type: 'boolean' },
    apply: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' },
    date: { type: 'string' }, model: { type: 'string' }, sessions: { type: 'string' },
    count: { type: 'string' }, at: { type: 'string' }, id: { type: 'string' }, session: { type: 'string' }, source: { type: 'string' },
  } })
  if (values.help || !positionals.length) {
    console.log('dsh-cost-meter record-search --ledger <ledger.json> --count 3 --at <ISO timestamp with timezone> --id <correction-id> [--session <session-id>] [--source server-tool|search-api] [--apply]\n补记已确认成功且漏记的官方搜索请求费；默认预览，--apply 写入。同一 id 重试不会重复收费，不估算 Token。')
    console.log('dsh-cost-meter repair-retries [--date YYYY-MM-DD] [--session <session-id>] [--ledger <ledger.json>] [--sessions <JSONL目录>] [--apply]\n核对已入账会话的失败与重试。默认只预览，退出 DSH 后加 --apply 备份并补记可核实的漏单。缺少用量或有多种解释时跳过。')
    console.log('dsh-cost-meter restore-day --date YYYY-MM-DD --model provider:model [--ledger <ledger.json>] [--sessions <JSONL目录>] [--apply]\n按会话日志补记指定日期与模型的缺失调用。默认预览，退出 DSH 后加 --apply 备份并写入。')
    console.log('dsh-cost-meter repair-day --date YYYY-MM-DD --model provider:model [--ledger <ledger.json>] [--sessions <JSONL目录>] [--apply]\n核对会话日志并预览该模型在日账中多出的用量；确认差额不含真实后台调用后，使用 --apply 备份并扣减。')
    console.log('dsh-cost-meter clean [--ledger <ledger.json>] [--streams] [--groups] [--older-than 7d|30d|all] [--dry-run | --apply]\n默认预览；--apply 才执行。合并压缩已完成的旧计费流，清理过期请求回执，保留账本、调用记录和历史费用明细。\nPreview by default. --apply compacts completed streams and removes expired receipts; ledger, calls and historical cost details are preserved.')
  } else {
    if (positionals.length !== 1 || !['clean', 'record-search', 'repair-retries', 'repair-day', 'restore-day'].includes(positionals[0])) throw Error('Expected command: clean, record-search, repair-retries, repair-day or restore-day')
    const retentionDays = { '7d': 7, '30d': 30, all: 0 }[values['older-than']]
    if (retentionDays === undefined) throw Error('--older-than must be 7d, 30d or all')
    if (values.apply && values['dry-run']) throw Error('--dry-run and --apply cannot be combined')
    const both = !values.streams && !values.groups
    const ledger = values.ledger ? resolve(values.ledger) : join(resolve(process.env.DSH_HOME || join(homedir(), '.dsh')), 'storages', 'cost-meter', 'ledger.json')
    const sessionsRoot = resolve(values.sessions ?? join(dirname(ledger), '..', '..', 'sessions'))
    if (positionals[0] === 'repair-retries') {
      if (values.session !== undefined && !values.session.trim()) throw Error('请指定有效的 --session')
      if (values.model !== undefined) throw Error('repair-retries 按会话核对所有模型，请用 --date 或 --session 限定范围')
      const raw = readLedger(ledger)
      if (!raw?.days) throw Error('未找到费用账本，请用 --ledger 指定 ledger.json')
      const book = new Ledger(sanitizeConfig(raw.config), structuredClone(raw.days), ledger, raw.migrations, raw)
      console.log(JSON.stringify(await repairRetryHistory(book, sessionsRoot, null, {
        date: values.date, sessionIds: values.session ? [values.session] : null, apply: values.apply,
      }), null, 2))
    } else if (['repair-day', 'restore-day'].includes(positionals[0])) {
      const repair = positionals[0] === 'restore-day' ? restoreDailyModelUsage : repairDailyModelRemainder
      console.log(JSON.stringify(await repair(ledger, sessionsRoot, values), null, 2))
    } else console.log(JSON.stringify(positionals[0] === 'record-search'
      ? recordManualSearchFees(ledger, values)
      : await manageBillionStorage(ledger, { retentionDays, apply: values.apply,
        streams: both || values.streams === true, groups: both || values.groups === true }), null, 2))
  }
} catch (error) { console.error(error.message); process.exitCode = 1 }
