import { MODELGO_SITES } from './modelgo-balance.js'

/**
 * 密钥目标 → DSH 凭据库引用名。
 * 与 coding-plans.js 各家 credentialEnvs 的**首选名**保持一致:凭据库写的是这一个名字,
 * 而 resolve 侧仍按整张 credentialEnvs 列表依次尝试,两者因此自然对齐。
 * scnet 的 credentialEnvs 为空数组(纯本地 Credits 估算,不需要凭据),故不在此表中——
 * 其遗留 apiKey 字段由 stripSecrets 直接清空。
 */
const SECRET_REF_MAP = {
  balance: 'DEEPSEEK_BALANCE_API_KEY',
  goQuota: 'OPENCODE_GO_API_KEY',
  'codingPlans.opendesign': 'OPENDESIGN_CONTROL_KEY',
  'codingPlans.anthropic': 'ANTHROPIC_OAUTH_TOKEN',
  'codingPlans.zai': 'ZAI_API_KEY',
  'codingPlans.minimax': 'MINIMAX_API_KEY',
  'codingPlans.kimi': 'KIMI_CODING_API_KEY',
  'codingPlans.openrouter': 'OPENROUTER_API_KEY',
  'codingPlans.siliconflow': 'SILICONFLOW_API_KEY',
  'codingPlans.commandcode': 'COMMANDCODE_API_KEY',
  'codingPlans.ollama-cloud': 'OLLAMA_API_KEY',
  'codingPlans.openkodo': 'OPENKODO_API_KEY',
  'codingPlans.clinepass': 'CLINE_PASS_API_KEY',
  'codingPlans.volcengine.ak': 'VOLC_ACCESSKEY',
  'codingPlans.volcengine.sk': 'VOLC_SECRETKEY',
  'codingPlans.tokenplus': 'TOKENPLUS_COOKIE',
  'codingPlans.modelgo': MODELGO_SITES.modelgo.tokenRef,
  'codingPlans.modelgo-cn': MODELGO_SITES['modelgo-cn'].tokenRef,
  'codingPlans.mimo': 'MIMO_COOKIE',
  'codingPlans.baidu-coding': 'BAIDU_QIANFAN_COOKIE',
  'codingPlans.factory': 'FACTORY_API_KEY',
}

/** 可由凭据库托管的密钥目标清单(顺序即 UI 展示与迁移处理顺序)。 */
export const SECRET_TARGETS = Object.keys(SECRET_REF_MAP)

/**
 * 目标 → 凭据库引用名;未知目标返回 null。
 * @param {string} target
 * @returns {string | null}
 */
export function secretRefOf(target) {
  return typeof target === 'string' && Object.hasOwn(SECRET_REF_MAP, target) ? SECRET_REF_MAP[target] : null
}
