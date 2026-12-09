export function scnetCanonModelId(modelId) {
  return String(modelId ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function scnetModelCredits(tokens, rate) {
  const num = value => {
    const n = Number(value)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const missInput = num(tokens?.input) + num(tokens?.cacheWrite)
  return (missInput * rate.input + num(tokens?.cacheRead) * rate.cachedInput + num(tokens?.output) * rate.output) / 1_000_000
}

// Individual Qwen Token Plan Credits per million tokens. Cache writes count as input.
export const QWEN_CREDIT_RATES = {
  'qwen3.8-max-preview': { input: 60, cachedInput: 6, output: 60 },
  'qwen3.7-max': { input: 60, cachedInput: 6, output: 60 },
  'qwen3.7-plus': { input: 15, cachedInput: 1.5, output: 60 },
  'qwen3.6-flash': { input: 3, cachedInput: 0.3, output: 12 },
  'glm-5.2': { input: 45, cachedInput: 4.5, output: 120 },
  'deepseek-v4-pro': { input: 45, cachedInput: 4.5, output: 90 },
  'deepseek-v4-flash': { input: 3, cachedInput: 0.3, output: 12 },
  'kimi-k2.7-code': { input: 30, cachedInput: 3, output: 60 },
  'kimi-k2.6': { input: 30, cachedInput: 3, output: 60 },
  'minimax-m2.5': { input: 30, cachedInput: 3, output: 60 },
}

const QWEN_CREDIT_RATES_BY_CANON = Object.fromEntries(
  Object.entries(QWEN_CREDIT_RATES).map(([id, rate]) => [scnetCanonModelId(id), rate]),
)

export function qwenCreditRateLookup(entry) {
  const rawOverrides = entry?.rates !== null && typeof entry?.rates === 'object' && !Array.isArray(entry?.rates) ? entry.rates : {}
  const overrides = Object.fromEntries(Object.entries(rawOverrides).map(([model, rate]) => [scnetCanonModelId(model), rate]))
  return canon => {
    if (overrides[canon] !== undefined && overrides[canon] !== null && typeof overrides[canon] === 'object') return overrides[canon]
    return Object.hasOwn(QWEN_CREDIT_RATES_BY_CANON, canon) ? QWEN_CREDIT_RATES_BY_CANON[canon] : undefined
  }
}
