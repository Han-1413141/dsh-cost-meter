import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const ZAI_CODING_CN_REF = 'ZAI_CODING_CN_API_KEY'

// DSH's zai-coding-cn key belongs to the mainland service. Never try it
// against the international endpoints, even when the first request fails.
export function zaiChinaCredential(apiKey) {
  return { apiKey, origin: 'https://open.bigmodel.cn' }
}

export function zaiAuthRejected(error) {
  if (error?.code !== 'QUOTA_CANDIDATES_FAILED' || !Array.isArray(error.attempts)) return false
  const attempts = error.attempts.filter(attempt => attempt.status !== 404)
  return attempts.length > 0 && attempts.every(attempt =>
    attempt.code === 'UNAUTHORIZED' || attempt.code === 'API_CODE_401' || attempt.code === 'API_CODE_403')
}

// These exact origins and path are written by Z.ai Coding Tool Helper.
export function zaiClaudeCredential(env) {
  const url = typeof env?.ANTHROPIC_BASE_URL === 'string' ? env.ANTHROPIC_BASE_URL.trim().replace(/\/$/, '') : ''
  if (url !== 'https://open.bigmodel.cn/api/anthropic' && url !== 'https://api.z.ai/api/anthropic') return null
  const apiKey = env.ANTHROPIC_AUTH_TOKEN
  if (typeof apiKey !== 'string' || !apiKey.trim() || /[\r\n\u0000]/.test(apiKey)) return null
  return { apiKey: apiKey.trim(), origin: new URL(url).origin }
}

export function discoverZaiClaudeCredential() {
  const fromEnv = zaiClaudeCredential(process.env)
  if (fromEnv) return { ...fromEnv, source: 'env' }
  try {
    const path = join(homedir(), '.claude', 'settings.json')
    const stat = statSync(path)
    if (!stat.isFile() || stat.size > 262144) return null
    const config = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    const credential = zaiClaudeCredential(config?.env)
    return credential && { ...credential, source: 'file' }
  } catch { return null }
}
