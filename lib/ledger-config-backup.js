import { readFileSync } from 'node:fs'

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function readLedgerConfigBackup(path) {
  let text
  try { text = readFileSync(`${path}.config-bak`, 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  const value = JSON.parse(text)
  if (!object(value) || value.version !== 1 || !object(value.config) || !Array.isArray(value.migrations)) {
    throw new Error('Unsupported ledger config backup format')
  }
  return { version: 1, config: value.config, migrations: value.migrations.filter(item => typeof item === 'string'),
    ...(object(value.quotaRecovery) ? { quotaRecovery: value.quotaRecovery } : {}) }
}
