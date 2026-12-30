import { scnetCanonModelId } from './qwen-credit-rates.js'

// SCNet Token Plan 按本地账本估算当期 Credits，实际用量以控制台为准。
// 2026-12-25 核对官方 FAQ 末尾「套餐类模型分项扣减系数」(Credits / 百万 tokens)。
// https://www.scnet.cn/help/docs/mainsite/maas/plans/faq.html
// 官方列顺序为输入、输出、缓存命中。综合抵扣倍率不用于分项计算。
export const SCNET_CREDIT_RATES = {
  'DeepSeek-V4.1-Flash-261214': { input: 1714, cachedInput: 34, output: 6857 },
  'DeepSeek-V4.1-Flash-1017': { input: 1714, cachedInput: 34, output: 6857 },
  'DeepSeek-V4.1-Flash': { input: 1714, cachedInput: 34, output: 6857 },
  'DeepSeek-V4-Flash-0731': { input: 2571, cachedInput: 86, output: 7714 },
  'DeepSeek-V4-Pro-0813': { input: 7714, cachedInput: 257, output: 23143 },
  'Qwen3.8-Max': { input: 15429, cachedInput: 1937, output: 46286 },
  'Qwen3.8-Flash': { input: 1029, cachedInput: 137, output: 3480 },
  'GLM-5.4': { input: 11657, cachedInput: 2914, output: 40800 },
  'GLM-5.3': { input: 8229, cachedInput: 2057, output: 28800 },
  'GLM-5.3-Flash': { input: 686, cachedInput: 206, output: 2400 },
  'GLM-5.2': { input: 6171, cachedInput: 1543, output: 21600 },
  'GLM-5.1': { input: 11657, cachedInput: 703, output: 40800 },
  'GLM-5': { input: 8743, cachedInput: 651, output: 32057 },
  'Kimi-K3.1-Pro': { input: 20726, cachedInput: 2074, output: 108411 },
  'Kimi-K3': { input: 22286, cachedInput: 2229, output: 111429 },
  'Kimi-K2.7-Code': { input: 8366, cachedInput: 497, output: 34714 },
  'Kimi-K2.6': { input: 8366, cachedInput: 497, output: 34714 },
  'Kimi-K2.5': { input: 5143, cachedInput: 309, output: 27000 },
  'MiniMax-M3': { input: 3600, cachedInput: 223, output: 14400 },
  'MiniMax-M2.7': { input: 3600, cachedInput: 223, output: 14400 },
  'MiniMax-M2.5': { input: 2520, cachedInput: 154, output: 10080 },
  'MiniMax-M4': { input: 8571, cachedInput: 514, output: 34286 },
  // 仅兼容旧账本里的无日期 V4 型号，沿用 2026-08-11 旧表，不套用新版同系列价格。
  'DeepSeek-V4-Pro': { input: 10286, cachedInput: 86, output: 20571 },
  'DeepSeek-V4-Flash': { input: 1200, cachedInput: 24, output: 2400 },
}

export const SCNET_RATE_BY_CANON = Object.fromEntries(
  Object.entries(SCNET_CREDIT_RATES).map(([id, rate]) => [scnetCanonModelId(id), rate]),
)
