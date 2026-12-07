// Published rates per million tokens. Each group uses the serving provider's own source.
const checkedAt = '2026-12-07'
export const DECEMBER_PROVIDER_PRICES = {}

function catalog(provider, sourceUrl, models) {
  const table = DECEMBER_PROVIDER_PRICES[provider] ??= { models: {} }
  for (const [id, price] of Object.entries(models)) {
    table.models[id] = { ...price, billingMode: 'flat', sourceUrl, checkedAt }
  }
}

catalog("minimax", "https://platform.minimax.io/docs/pricing/overview", {
  "minimax-m3": {
    input: 0.3, cachedInput: 0.06, output: 1.2,
    longContext: { aboveInputTokens: 512000, cacheMiss: 0.6, cacheHit: 0.12, output: 2.4 },
    cny: { cacheMiss: 2.1, cacheHit: 0.42, output: 8.4, longContext: { aboveInputTokens: 512000, cacheMiss: 4.2, cacheHit: 0.84, output: 16.8 } },
    notes: "Standard service. The entire request uses the higher tier above 512k input tokens. Mainland CNY: https://platform.minimax.cn/docs/pricing/overview",
  },
  "minimax-h3-image": {
    unpriced: true,
    notes: "Text input/image input/image output per MTok: $2.30/1.50/3.80 or CNY 15/10/25. 50% off the request at 16.6M or more delivered pixels. Requires modality counts and image dimensions. Mainland CNY: https://platform.minimax.cn/docs/pricing/overview",
  },
  "minimax-h3-image-highspeed": {
    unpriced: true,
    notes: "Text input/image input/image output per MTok: $2.30/3.00/7.60 or CNY 15/20/50. 50% off the request at 16.6M or more delivered pixels. Requires modality counts and image dimensions. Mainland CNY: https://platform.minimax.cn/docs/pricing/overview",
  },
  "asr-1.0": {
    unpriced: true,
    notes: "Speech recognition costs $0.38 or CNY 2.50 per audio hour. Mainland CNY: https://platform.minimax.cn/docs/pricing/overview",
  },
})

catalog("stepfun", "https://platform.stepfun.ai/docs/en/guides/pricing/details", {
  "step-5": {
    input: 1, cachedInput: 0.1, output: 2.7,
    cny: { cacheMiss: 7, cacheHit: 0.7, output: 20 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
  "step-5-preview": {
    input: 1, cachedInput: 0.1, output: 2.7,
    cny: { cacheMiss: 7, cacheHit: 0.7, output: 20 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
  "step-3.7-flash": {
    input: 0.2, cachedInput: 0.04, output: 1.15,
    cny: { cacheMiss: 1.35, cacheHit: 0.27, output: 8.1 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
  "step-3.5-flash": {
    input: 0.1, cachedInput: 0.02, output: 0.3,
    cny: { cacheMiss: 0.7, cacheHit: 0.14, output: 2.1 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
  "step-3.5-flash-2603": {
    input: 0.1, cachedInput: 0.02, output: 0.3,
    cny: { cacheMiss: 0.7, cacheHit: 0.14, output: 2.1 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
  "step-1o-turbo-vision": {
    input: 0.36, cachedInput: 0.07, output: 1.15,
    cny: { cacheMiss: 2.5, cacheHit: 0.5, output: 8 },
    notes: "Mainland CNY: https://platform.stepfun.com/docs/zh/guides/pricing/details",
  },
})

catalog("z-ai", "https://docs.z.ai/guides/overview/pricing", {
  "glm-5.4": {
    input: 1.4, cachedInput: 0.26, output: 4.4,
    cny: { cacheMiss: 8, cacheHit: 2, output: 28 },
    notes: "Mainland CNY: https://docs.bigmodel.cn/cn/guide/start/pricing . Cached storage is temporarily free.",
  },
})

catalog("openai", "https://developers.openai.com/api/docs/pricing", {
  "gpt-5.6-sol": {
    input: 5, cachedInput: 0.5, output: 30, cacheWrite: 6.25,
    longContext: { aboveInputTokens: 272000, cacheMiss: 10, cacheHit: 1, output: 45, cacheWrite: 12.5 },
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 4, cacheHit: 0.4, output: 20, cacheWrite: 5, longContext: { aboveInputTokens: 272000, cacheMiss: 8, cacheHit: 0.8, output: 30, cacheWrite: 10 } }],
    notes: "Standard, 30-minute cache writes. Promotional prices through November 30.",
  },
  "gpt-6-astra-healthcare": {
    input: 10, cachedInput: 1, output: 50,
    longContext: { aboveInputTokens: 272000, cacheMiss: 20, cacheHit: 2, output: 75 },
    notes: "Standard global healthcare configuration. Promotional pricing guaranteed through at least December 31.",
  },
  "gpt-6.1-sol-healthcare": {
    input: 2, cachedInput: 0.1, output: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4, cacheHit: 0.2, output: 15 },
    notes: "Standard global healthcare configuration. Promotional pricing guaranteed through at least December 31.",
  },
  "gpt-6-cyber": {
    input: 20, cachedInput: 2, output: 100, cacheWrite: 25,
    longContext: { aboveInputTokens: 272000, cacheMiss: 40, cacheHit: 4, output: 150, cacheWrite: 50 },
    notes: "Standard global tier, 30-minute cache writes. The 12-hour writes cost $50 or $100/MTok.",
  },
  "gpt-image-2.6-sunburst": {
    unpriced: true,
    notes: "Per MTok: text/image input $5/$8, cached text/image $1.25/$2, image output $30. Requires modality-specific token counts.",
  },
  "gpt-image-2.6-flare": {
    unpriced: true,
    notes: "Per MTok: text/image input $5/$8, cached text/image $1.25/$2, image output $30. Requires modality-specific token counts.",
  },
  "gpt-image-2.5-sunburst": {
    unpriced: true,
    notes: "Per MTok: text/image input $5/$8, cached text/image $1.25/$2, image output $30. Requires modality-specific token counts.",
  },
  "gpt-image-2.5-flare": {
    unpriced: true,
    notes: "Per MTok: text/image input $5/$8, cached text/image $1.25/$2, image output $30. Requires modality-specific token counts.",
  },
  "gpt-image-2": {
    unpriced: true,
    notes: "Per MTok: text/image input $5/$8, cached text/image $1.25/$2, image output $30. Requires modality-specific token counts.",
  },
  "gpt-live-1": { unpriced: true, notes: "$0.05 per active minute and $0.02 per idle minute." },
  "gpt-transcribe": { unpriced: true, notes: "$0.0045 per audio minute." },
  "gpt-live-transcribe": { unpriced: true, notes: "$0.017 per audio minute." },
  "text-embedding-3-small": { input: 0.02, output: 0, notes: "Embedding: input tokens only." },
  "text-embedding-3-large": { input: 0.13, output: 0, notes: "Embedding: input tokens only." },
  "text-embedding-ada-002": { input: 0.1, output: 0, notes: "Embedding: input tokens only." },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-4-argon", {
  "gemini-4-argon": {
    input: 4, cachedInput: 0.2, output: 20,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 2, cacheHit: 0.1, output: 10 }],
    notes: "Introductory rates ended November 30. Argon routes to Carbon at the Carbon rate from December 15.",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-3.6-flash", {
  "gemini-3.6-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
    notes: "Standard pricing doubles on January 1, 2027. Date-only boundaries use UTC.",
  },
  "gemini-3.5-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2026-10-08T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.15, output: 9 }, { before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
    notes: "API requests route to Gemini 3.6 Flash from October 8, 2026. https://ai.google.dev/gemini-api/docs/changelog",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash", {
  "gemini-3.7-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
    notes: "Standard pricing doubles on January 1, 2027. Date-only boundaries use UTC.",
  },
  "gemini-3.8-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
    notes: "Standard pricing doubles on January 1, 2027. Date-only boundaries use UTC.",
  },
  "gemini-2.5-pro": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 1.25, cacheHit: 0.125, output: 10, longContext: { aboveInputTokens: 200000, cacheMiss: 2.5, cacheHit: 0.25, output: 15 } }, { before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
    notes: "Requests route to Gemini 3.8 Flash from December 1, 2026. https://ai.google.dev/gemini-api/docs/changelog",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-4-live", {
  "gemini-4-live": {
    unpriced: true,
    notes: "Per MTok: text/audio/video input $0.75/$3/$1, text/audio output $4.50/$12. Requires separate modality counts.",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-4-live-translate", {
  "gemini-4-live-translate": {
    input: 3.5, output: 21,
    notes: "Audio-only Live Translate: $3.50 per million input audio tokens and $21 per million output audio tokens.",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-omni-1.2-flash", {
  "gemini-omni-1.1-flash": {
    unpriced: true,
    notes: "Routes to Omni 1.2 from December 3. Input $1.50/MTok, text output $9 and video output $12/MTok. Requires text/video output counts.",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash-tts", {
  "gemini-3.8-flash-tts": {
    input: 1, output: 18,
    rateHistory: [{ before: "2027-01-01T00:00:00Z", cacheMiss: 0.5, cacheHit: 0.5, output: 9 }],
    notes: "Text input, audio output. The published introductory token rates end December 31.",
  },
})

catalog("google", "https://ai.google.dev/gemini-api/docs/pricing#gemini-3.8-flash-lite-tts", {
  "gemini-3.8-flash-lite-tts": {
    input: 1, output: 12,
    rateHistory: [{ before: "2027-01-01T00:00:00Z", cacheMiss: 0.5, cacheHit: 0.5, output: 6 }],
    notes: "Text input, audio output. The published introductory token rates end December 31.",
  },
})

catalog("alibaba", "https://docs.qwencloud.com/models/qwen4-35b-a3b", {
  "qwen4-35b-a3b": {
    input: 0.06, cachedInput: 0.003, output: 0.36, cacheWrite: 0.075,
    cny: { cacheMiss: 0.4, cacheHit: 0.02, output: 2.4, cacheWrite: 0.5 },
    notes: "Singapore International USD, mainland CNY, 5-minute explicit cache writes. Mainland source: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
})

catalog("alibaba", "https://www.alibabacloud.com/help/en/model-studio/model-pricing", {
  "qwen-audio-3.1-asr-flash": {
    input: 0.15, output: 0.47,
    cny: { cacheMiss: 0.8, cacheHit: 0.8, output: 2.7 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-asr-flash-filetrans": {
    input: 0.15, output: 0.47,
    cny: { cacheMiss: 0.8, cacheHit: 0.8, output: 2.7 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-asr-flash-streaming": {
    input: 0.93, output: 0.7,
    cny: { cacheMiss: 6, cacheHit: 6, output: 4.5 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-asr-flash-message": {
    input: 0.93, output: 0.7,
    cny: { cacheMiss: 6, cacheHit: 6, output: 4.5 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-tts-flash": {
    input: 0.23, output: 1.87,
    cny: { cacheMiss: 1.5, cacheHit: 1.5, output: 12 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-tts-next": {
    input: 0.93, output: 1.87,
    cny: { cacheMiss: 6, cacheHit: 6, output: 12 },
    notes: "Single input and output token rates. Mainland CNY: https://help.aliyun.com/zh/model-studio/model-pricing",
  },
  "qwen-audio-3.1-tts-plus": { unpriced: true, notes: "International $0.30 or mainland CNY 1.40 per 10,000 characters." },
  "qwen-audio-3.1-realtime-plus": { unpriced: true, notes: "International text/audio input $0.80/$6.40 and text/audio output $6.40/$24 per MTok." },
  "qwen-audio-3.1-realtime-flash": { unpriced: true, notes: "International text/audio input $0.23/$0.93 and text/audio output $0.70/$1.87 per MTok." },
  "qwen3.7-plus": {
    input: 0.32, cachedInput: 0.08, output: 1.28, cacheWrite: 0.5,
    longContext: { aboveInputTokens: 256000, cacheMiss: 0.96, cacheHit: 0.24, output: 3.84, cacheWrite: 1.5 },
    cny: { cacheMiss: 1.6, cacheHit: 0.4, output: 6.4, cacheWrite: 2.5, longContext: { aboveInputTokens: 256000, cacheMiss: 4.8, cacheHit: 1.2, output: 19.2, cacheWrite: 7.5 } },
    notes: "Input and output have a published 20% promotion with no announced end date. Implicit cache rates shown. Explicit reads cost $0.04/$0.12 or CNY 0.20/0.60 at the two context tiers. https://docs.qwencloud.com/models/qwen3-7-plus and https://help.aliyun.com/zh/model-studio/qwen3-7-plus",
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.4, cacheHit: 0.04, output: 1.6 }],
  },
})

catalog("alibaba", "https://help.aliyun.com/zh/model-studio/model-pricing", {
  "ZHIPU/GLM-5.4": {
    input: 8, cachedInput: 2, output: 28, currency: "CNY",
    notes: "Mainland Model Studio vendor-direct Zhipu route. https://help.aliyun.com/zh/model-studio/glm-5-4-by-zhipu",
  },
  "MiniMax/MiniMax-M4": { input: 5, cachedInput: 0.3, output: 20, currency: "CNY", notes: "Mainland Model Studio vendor-direct MiniMax route." },
  "stepfun/step-5": { input: 7, cachedInput: 0.7, output: 20, currency: "CNY", notes: "Mainland Model Studio vendor-direct StepFun route." },
})

catalog("alibaba", "https://www.alibabacloud.com/help/en/model-studio/glm-5-4", {
  "glm-5.4": {
    input: 1.4, cachedInput: 0.28, output: 4.4,
    cny: { cacheMiss: 8, cacheHit: 2, output: 28 },
    notes: "International USD, mainland CNY. Model Studio quotes its own cache-read price.",
  },
})

catalog("mistral", "https://docs.mistral.ai/inference/pricing", {
  "zai-glm-5-4": { input: 1.4, cachedInput: 0.14, output: 4.4 },
  "mistral-large-4": {
    input: 0.7, cachedInput: 0.07, output: 2.1,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.68, cacheHit: 0.07, output: 2.09 }],
  },
  "mistral-large-latest": {
    input: 0.7, cachedInput: 0.07, output: 2.1,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.5, cacheHit: 0.05, output: 1.5 }],
  },
  "mistral-large-4-0": { input: 0.7, cachedInput: 0.07, output: 2.1 },
  "mistral-large": { input: 0.7, cachedInput: 0.07, output: 2.1 },
  "voxtral-small-latest": { unpriced: true, notes: "Audio input $0.004/minute and text output $0.30/MTok. Requires audio duration." },
})

catalog("amazon-bedrock", "https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html", {
  "global.amazon.ergo-1.0": {
    input: 1, cachedInput: 0.03, output: 3, cacheWrite: 1.25,
    notes: "Bedrock cross-region inference profile. Cache creation uses the 30-minute TTL.",
  },
  "us.amazon.ergo-1.0": {
    input: 1.1, cachedInput: 0.033, output: 3.3, cacheWrite: 1.375,
    notes: "Bedrock cross-region inference profile. Cache creation uses the 30-minute TTL.",
  },
})

catalog("subq", "https://docs.subq.ai/using-the-api/models/", {
  "subq-savant-1.4": {
    input: 0.1, cachedInput: 0.01, output: 0.5,
    notes: "Same rates at all prompt lengths. Reasoning tokens are included in output.",
  },
  "subq-snap-1.3": { unpriced: true, notes: "Text input $0.04 and image input $0.08/MTok. Output is free. Requires separate text/image input counts." },
})

catalog("thinkingmachines", "https://tinker-docs.thinkingmachines.ai/tinker/models/models_and_pricing/", {
  "thinkingmachines/Inkling-2-Mini:peft:65536:free": { input: 0, cachedInput: 0, output: 0 },
})

catalog("tencent-tokenhub", "https://intl.cloud.tencent.com/document/product/1300/78937", {
  "minimax-m4": {
    input: 0.8, cachedInput: 0.05, output: 3.1,
    cny: { cacheMiss: 5, cacheHit: 0.3, output: 20 },
    notes: "Singapore USD, mainland CNY. https://cloud.tencent.com/document/product/1823/130055",
  },
  "step-5": {
    input: 1, cachedInput: 0.1, output: 2.7,
    cny: { cacheMiss: 7, cacheHit: 0.7, output: 20 },
    notes: "Singapore USD, mainland CNY. https://cloud.tencent.com/document/product/1823/130055",
  },
  "glm-5.4": {
    input: 1.4, cachedInput: 0.26, output: 4.4,
    cny: { cacheMiss: 8, cacheHit: 2, output: 28 },
    notes: "Singapore USD, mainland CNY. https://cloud.tencent.com/document/product/1823/130055",
  },
})

catalog("volcengine", "https://www.volcengine.com/docs/82379/1544106", {
  "glm-5-4-261123": {
    input: 8, cachedInput: 2, output: 28, currency: "CNY",
    notes: "Ark pay-as-you-go in Beijing. Cache storage is billed separately by time.",
  },
})

catalog("alibaba", "https://docs.qwencloud.com/models/qwen3-5-plus", {
  "qwen3.5-plus": {
    input: 0.4, cachedInput: 0.04, output: 2.4, cacheWrite: 0.5,
    longContext: { aboveInputTokens: 256000, cacheMiss: 0.5, cacheHit: 0.05, output: 3, cacheWrite: 0.625 },
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.2, cacheHit: 0.02, output: 1.2 }],
    notes: "International endpoint, explicit cache reads and writes.",
  },
})

catalog("xiaomi", "https://platform.xiaomimimo.com/docs/zh-CN/price/pay-as-you-go", {
  "mimo-v2.6-flash-mopd": {
    unpriced: true,
    notes: "Xiaomi lists MOPD as available but does not publish a separate direct token rate under this ID. OpenRouter has its own quote. https://huggingface.co/XiaomiMiMo/MiMo-V2.6-Flash-MOPD",
  },
})

catalog("opendesign", "https://amr-api.open-design.ai/api/v1/public/model-prices", {
  "claude-fable-5.2": { cacheMiss: 8, cacheHit: 0.2, output: 40, cacheWrite: 10 },
  "deepseek-v4.1-flash-eco": { cacheMiss: 0.3, cacheHit: 0.006, output: 1.2 },
  "gemini-3.7-flash": { cacheMiss: 1.5, cacheHit: 0.15, output: 7.5, cacheWrite: 0.083333333333 },
  "gemini-3.8-flash": { cacheMiss: 1.5, cacheHit: 0.15, output: 7.5, cacheWrite: 0.083333333333 },
  "gemini-4-argon": { cacheMiss: 4, cacheHit: 0.2, output: 20 },
  "gemini-4-carbon": { cacheMiss: 4, cacheHit: 0.2, output: 20 },
  "gemini-4-hydrogen": { cacheMiss: 1.5, cacheHit: 0.075, output: 7.5 },
  "gemini-4-neon": { cacheMiss: 3, cacheHit: 0.15, output: 15 },
  "glm-5.4": { cacheMiss: 1.4, cacheHit: 0.26, output: 4.4 },
  "gpt-6.1-terra": {
    cacheMiss: 1, cacheHit: 0.05, output: 5, cacheWrite: 1.25,
    longContext: { aboveInputTokens: 272000, cacheMiss: 2, cacheHit: 0.1, output: 7.5, cacheWrite: 2.5 },
  },
  "gpt-6.2-astra": { cacheMiss: 8, cacheHit: 0.4, output: 40, cacheWrite: 10 },
  "gpt-6.2-sol": { cacheMiss: 2, cacheHit: 0.1, output: 10, cacheWrite: 2.5 },
  "hy4": { cacheMiss: 0.834, cacheHit: 0.042, output: 2.501 },
  "hy4-flash": { cacheMiss: 0.07, cacheHit: 0.003, output: 0.281 },
  "kimi-k3.1-pro": { cacheMiss: 2, cacheHit: 0.2, output: 10 },
  "minimax-m3.1-flash": { cacheMiss: 0.15, cacheHit: 0.015, output: 0.6 },
  "minimax-m4": { cacheMiss: 0.8, cacheHit: 0.05, output: 3.1 },
  "muse-ember-1.0": { cacheMiss: 0.1, cacheHit: 0.004, output: 0.5, cacheWrite: 0.125 },
  "qwen4-max": { cacheMiss: 1.5, cacheHit: 0.075, output: 4.5, cacheWrite: 1.875 },
})

catalog("xai", "https://docs.x.ai/developers/pricing", {
  "grok-imagine-image": { unpriced: true, notes: "Image generation starts at $0.02/image. Requires usage in the published units." },
  "grok-imagine-image-2.0": { unpriced: true, notes: "Image generation starts at $0.04/image. Requires usage in the published units." },
  "grok-imagine-video": { unpriced: true, notes: "Video generation starts at $0.050/second. Requires usage in the published units." },
  "grok-imagine-video-1.5": { unpriced: true, notes: "Video generation starts at $0.080/second. Requires usage in the published units." },
  "grok-imagine-video-1.5-lite": { unpriced: true, notes: "Video generation starts at $0.020/second. Requires usage in the published units." },
  "grok-voice-3.0": { unpriced: true, notes: "Speech to speech costs $0.08/minute and $0.004 per text input. Requires usage in the published units." },
  "grok-voice-2.0": {
    unpriced: true,
    notes: "Deprecated. Speech to speech costs $0.08/minute and $0.004 per text input. Requires usage in the published units.",
  },
})

catalog("opencode-zen", "https://opencode.ai/zen/v1/models", {
  "big-pickle": {
    input: 0, cachedInput: 0, output: 0, cacheWrite: 0,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0, cacheHit: 0, output: 0 }],
  },
  "claude-sonnet-5-5": {
    input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 2, cacheHit: 0.2, output: 10, cacheWrite: 2.5 }],
  },
  "deepseek-v4.1-flash": {
    input: 0.12, cachedInput: 0.0024, output: 0.48,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.3, cacheHit: 0.006, output: 1.2 }],
  },
  "gemini-3.6-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.15, output: 7.5 }, { before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
  },
  "gemini-3.7-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.15, output: 7.5 }, { before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
  },
  "gemini-3.8-flash": {
    input: 1.5, cachedInput: 0.15, output: 7.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.15, output: 7.5 }, { before: "2027-01-01T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75 }],
  },
  "gemini-4-argon": {
    input: 4, cachedInput: 0.2, output: 20,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 2.0, cacheHit: 0.1, output: 10.0 }],
  },
  "glm-5.3": {
    input: 0.56, cachedInput: 0.104, output: 1.76,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.4, cacheHit: 0.26, output: 4.4 }],
  },
  "gpt-image-2.5-sunburst": {
    unpriced: true,
    notes: "text input $8/MTok, text output $30/MTok, image input $8/MTok, image output $1/image. Requires the corresponding usage units.",
  },
  "gpt-live-1": { unpriced: true, notes: "audio input $0.05/minute. Requires the corresponding usage units." },
  "gemini-nano-banana-2.1": {
    unpriced: true,
    notes: "text input $1.5/MTok, text output $7.5/MTok, image output $30/MTok. Requires the corresponding usage units.",
  },
  "grok-imagine-image-2.0": { unpriced: true, notes: "image input $0.01/image, image output $0.04/image. Requires the corresponding usage units." },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "text-embedding-3-large": { input: 0.13, output: 0 },
  "gemini-embedding-001": { input: 0.15, output: 0 },
  "gemini-embedding-2": { input: 0.2, output: 0 },
  "codestral-embed": { input: 0.15, output: 0 },
  "mistral-embed": { input: 0.1, output: 0 },
  "qwen3-embedding-8b": { input: 0.01, output: 0 },
  "bge-m3": { input: 0.01, output: 0 },
  "cohere-embed-v5-fast": { input: 0.08, output: 0 },
  "cohere-embed-v5-pro": { input: 0.12, output: 0 },
  "voyage-4": { input: 0.06, output: 0 },
  "voyage-code-4": { input: 0.12, output: 0 },
  "grok-imagine-video-1.5": { unpriced: true, notes: "image input $0.01/image, video output $0.08/second. Requires the corresponding usage units." },
  "grok-imagine-video-1.5-lite": {
    unpriced: true,
    notes: "image input $0.01/image, video output $0.02/second. Requires the corresponding usage units.",
  },
  "gpt-transcribe": { unpriced: true, notes: "audio input $0.0045/minute. Requires the corresponding usage units." },
  "grok-voice-transcribe-2.0": { unpriced: true, notes: "audio input $0.0016667/minute. Requires the corresponding usage units." },
  "seaglass-alpha-free": { input: 0, cachedInput: 0, output: 0 },
  "subq-savant-1.4-free": { input: 0, cachedInput: 0, output: 0 },
  "tinsel-alpha-free": { input: 0, cachedInput: 0, output: 0 },
})

catalog("opencode-go", "https://opencode.ai/zen/go/v1/models", {
  "minimax-m3": {
    input: 0.3, cachedInput: 0.06, output: 1.2,
    longContext: { aboveInputTokens: 512000, cacheMiss: 0.6, cacheHit: 0.12, output: 2.4 },
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.3, cacheHit: 0.06, output: 1.2 }],
  },
  "gemini-4-argon": {
    input: 4, cachedInput: 0.2, output: 20,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 2, cacheHit: 0.1, output: 10 }],
  },
  "step-5": { input: 1, cachedInput: 0.1, output: 2.7 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "qwen3-embedding-8b": { input: 0.01, output: 0 },
  "gemini-embedding-2": { input: 0.2, output: 0 },
  "hy4-flash": { input: 0.07, cachedInput: 0.003, output: 0.281 },
  "beam-contributor": { input: 0, cachedInput: 0, output: 0 },
  "glm-5.4": { input: 1.4, cachedInput: 0.26, output: 4.4 },
  "minimax-m4": { input: 0.8, cachedInput: 0.05, output: 3.1 },
  "subq-savant-1.4-free": { input: 0, cachedInput: 0, output: 0 },
})

catalog("openrouter", "https://openrouter.ai/api/v1/models", {
  "stealth/tinsel-alpha": { input: 0.0, output: 0.0 },
  "qwen/qwen4-35b-a3b": { input: 0.06, cachedInput: 0.003, output: 0.36 },
  "minimax/minimax-m4": { input: 0.8, cachedInput: 0.05, output: 3.1 },
  "~recursive/flint-latest:free": { input: 0.0, output: 0.0 },
  "recursive/flint-v1.1:free": { input: 0.0, output: 0.0 },
  "z-ai/glm-5.4": { input: 1.4, cachedInput: 0.26, output: 4.4 },
  "amazon/ergo-1.0": { input: 1.0, cachedInput: 0.03, output: 3.0 },
  "scaledown/toolcall:free": { input: 0.0, output: 0.0 },
  "~google/gemini-hydrogen-latest": { input: 1.5, cachedInput: 0.075, output: 7.5, cacheWrite: 0.083333 },
  "~google/gemini-carbon-latest": {
    input: 4.0, cachedInput: 0.2, output: 20.0, cacheWrite: 0.375,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 2, cacheHit: 0.1, output: 10, cacheWrite: 0.1875 }],
  },
  "~google/gemini-neon-latest": { input: 3.0, cachedInput: 0.15, output: 15.0, cacheWrite: 0.083333 },
  "~moonshotai/kimi-pro-latest": { input: 0.2403, cachedInput: 0.2, output: 8.1523 },
  "stepfun/step-5": { input: 1.0, cachedInput: 0.1, output: 2.7 },
  "inclusionai/lingsante-3.1-air-vl": { input: 0.06, cachedInput: 0.012, output: 0.18 },
  "inclusionai/ling-3.2-air": { input: 0.5, cachedInput: 0.05, output: 1.0 },
  "xiaomi/mimo-v2.6-flash-mopd": {
    input: 0.25, cachedInput: 0.025, output: 0.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.15, cacheHit: 0.02, output: 0.42 }],
  },
  "thinkingmachines/inkling-2-mini": {
    input: 0.06, cachedInput: 0.012, output: 0.24,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.075, cacheHit: 0.015, output: 0.3 }],
  },
  "google/gemini-4-neon": {
    input: 3.0, cachedInput: 0.15, output: 15.0, cacheWrite: 0.083333,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 3, cacheHit: 0.15, output: 15, cacheWrite: 0.0833333333333333 }],
  },
  "google/gemini-4-neon:batch": {
    input: 1.5, cachedInput: 0.075, output: 7.5, cacheWrite: 0.083333,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.075, output: 7.5, cacheWrite: 0.0833333333333333 }],
  },
  "tencent/hy4-flash": {
    input: 0.07, cachedInput: 0.003, output: 0.281,
    rateHistory: [{ before: "2026-11-30T12:00:00+08:00", cacheMiss: 0.035, cacheHit: 0.0015, output: 0.1405 }],
  },
  "google/gemini-4-hydrogen": {
    input: 1.5, cachedInput: 0.075, output: 7.5, cacheWrite: 0.083333,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 1.5, cacheHit: 0.075, output: 7.5, cacheWrite: 0.0833333333333333 }],
  },
  "google/gemini-4-hydrogen:batch": {
    input: 0.75, cachedInput: 0.0375, output: 3.75, cacheWrite: 0.083333,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.0375, output: 3.75, cacheWrite: 0.0833333333333333 }],
  },
  "google/gemini-4-carbon": {
    input: 4.0, cachedInput: 0.2, output: 20.0, cacheWrite: 0.375,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 2, cacheHit: 0.1, output: 10, cacheWrite: 0.1875 }],
  },
  "google/gemini-4-carbon:batch": {
    input: 2.0, cachedInput: 0.1, output: 10.0, cacheWrite: 0.375,
    rateHistory: [{ before: "2026-12-01T00:00:00Z", cacheMiss: 1, cacheHit: 0.05, output: 5, cacheWrite: 0.1875 }],
  },
  "thinkingmachines/inkling-2-small": {
    input: 0.15, cachedInput: 0.03, output: 0.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.3, cacheHit: 0.03, output: 1 }],
  },
  "meta/muse-ember": {
    input: 0.1, cachedInput: 0.004, output: 0.5,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.1, cacheHit: 0.004, output: 0.5, cacheWrite: 0.125 }],
  },
  "ricursiveai/ripple-65b-preview": {
    input: 0.2, cachedInput: 0.02, output: 0.6,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.1, cacheHit: 0.025, output: 0.3 }],
  },
  "tencent/hy4": {
    input: 0.834, cachedInput: 0.042, output: 2.501,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.417, cacheHit: 0.021, output: 1.2505 }],
  },
  "moonshotai/kimi-k3.1-pro": {
    input: 0.253, cachedInput: 0.18, output: 8.1,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 2, cacheHit: 0.2, output: 10 }],
  },
  "nvidia/nemotron-3.5-super-vl": {
    input: 0.15, cachedInput: 0.02, output: 0.47,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.15, cacheHit: 0.02, output: 0.5 }],
  },
  "google/gemini-3.8-flash": {
    input: 0.825, cachedInput: 0.0825, output: 4.125, cacheWrite: 0.041667,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.75, cacheHit: 0.075, output: 3.75, cacheWrite: 0.041667 }],
  },
  "qwen/qwen3.8-flash": {
    input: 0.15, cachedInput: 0.016, output: 0.47,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.15, cacheHit: 0.016, output: 0.47, cacheWrite: 0.2 }],
  },
  "z-ai/glm-5.3-flash": {
    input: 0.0356, cachedInput: 0.03, output: 0.0815,
    rateHistory: [{ before: "2026-12-07T00:00:00Z", cacheMiss: 0.09, cacheHit: 0.018, output: 0.3 }],
  },
})
