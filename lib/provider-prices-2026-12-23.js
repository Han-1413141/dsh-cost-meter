// Snapshot of public, standard-service rates per million tokens. Keep channels
// separate even when they currently quote identical numbers.
export const DECEMBER_23_PROVIDER_PRICES = {}

// These are channel quotes, often just for the latest additions in a larger
// catalog. Do not offer them to another provider, or disable that channel's
// existing vendor fallback for older models absent from this snapshot.
const channelRates = new Set([
  'opencode-go', 'opencode', 'tencent-tokenhub', 'amazon-bedrock', 'baseten',
  'cloudflare-workers-ai', 'cloudflare-ai-gateway', 'vercel-ai-gateway', 'radius',
  'huggingface', 'fireworks', 'together', 'deepinfra', 'cerebras', 'prime-intellect', 'azure',
])

function catalog(provider, sourceUrl, models) {
  const table = DECEMBER_23_PROVIDER_PRICES[provider] ??= { models: {} }
  for (const [id, price] of Object.entries(models)) {
    if (Object.hasOwn(table.models, id)) throw new Error('Duplicate price for ' + provider + '/' + id)
    table.models[id] = { billingMode: 'flat', sourceUrl, checkedAt: '2026-12-23', ...price }
    if (channelRates.has(provider)) table.models[id].providerOnly = true
  }
}

const kimiFlash = {
  input: 0.3, cachedInput: 0.006, cacheWrite: 0.3, output: 1.2,
  cny: { cacheMiss: 2, cacheHit: 0.04, cacheWrite: 2, output: 8 },
}
const kimiTerms = 'Default 5-minute cache write. One-hour writes cost USD 0.60 or CNY 4 per MTok. China prices: https://platform.kimi.com/docs/pricing/chat'
catalog('moonshot', 'https://platform.kimi.ai/docs/pricing/chat', {
  'kimi-k3.2-flash': {
    ...kimiFlash,
    notes: 'Published Kimi API reference price. Access currently requires contacting sales. ' + kimiTerms,
  },
  'k3.2-flash': {
    ...kimiFlash,
    sourceUrl: 'https://www.kimi.com/code/docs/kimi-code/models.html',
    notes: 'Kimi Code token-equivalent estimate using https://platform.kimi.ai/docs/pricing/chat. Subscription usage is reported separately. ' + kimiTerms,
  },
})

catalog("opencode-go", "https://opencode.ai/zen/go/v1/models", {
  "deepseek-v4.1-flash-fast": { input: 0.3, cachedInput: 0.006, output: 1.2, billingMode: "utc-peak", offPeak: { cacheMiss: 0.3, cacheHit: 0.006, output: 1.2 }, peak: { cacheMiss: 0.6, cacheHit: 0.012, output: 2.4 }, notes: "Go weekday peak windows in UTC: 01:00–04:00 and 06:00–10:00." },
  "gemini-decision-2": { input: 0.1, output: 0 },
  "glm-5.3-fast": { input: 2.8, cachedInput: 0.52, output: 8.8 },
  "jev-1.16": { input: 0.021, output: 0 },
  "kimi-k3.1-pro-fast": { input: 4, cachedInput: 0.4, output: 20, cacheWrite: 4 },
  "kimi-k3.2-flash": { input: 0.3, cachedInput: 0.006, output: 1.2, cacheWrite: 0.3 },
  "muse-ember-1.1": { input: 0.07, cachedInput: 0.002, output: 0.35 },
})

catalog("opencode-zen", "https://opencode.ai/zen/v1/models", {
  "amazon-ergo-1.0": { input: 1.1, cachedInput: 0.033, output: 3.3, cacheWrite: 1.375 },
  "claude-opus-5-6": { input: 4, cachedInput: 0.2, output: 20, cacheWrite: 5 },
  "claude-sonnet-5-6": { input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  "deepseek-v4.1-flash-fast": { input: 0.6, cachedInput: 0.012, output: 2.4 },
  "deepseek-v4.1-flash-ultra-fast": { input: 1.2, cachedInput: 0.024, output: 4.8 },
  "flint-v1.1-free": { input: 0, cachedInput: 0, output: 0 },
  "gemini-3.8-flash-lite-tts": { unpriced: true, notes: "Per MTok: text input $0.50 and audio output $6. Both double from 2027-01-01." },
  "gemini-3.8-flash-tts": { unpriced: true, notes: "Per MTok: text input $0.50 and audio output $9. Both double from 2027-01-01." },
  "gemini-decision-2": { input: 0.1, output: 0 },
  "gemini-helium": { input: 1.5, cachedInput: 0.075, output: 7.5 },
  "gemini-nano-banana-3": { unpriced: true, notes: "Per MTok: text input $1.50, text output $7.50, image output $30. Batch 50%." },
  "gemini-transcribe-1": { unpriced: true, notes: "Per MTok: text or audio input $1.25, text output $7.50." },
  "glm-5.3-fast": { input: 2.8, cachedInput: 0.52, output: 8.8 },
  "gpt-6.3-astra": { input: 8, cachedInput: 0.4, output: 40, cacheWrite: 10, longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, cacheWrite: 20, output: 60 }, notes: "Standard, 30-minute cache writes. Excludes Priority and Batch." },
  "grok-voice-tts-1.0": { unpriced: true, notes: "$15 per million input characters." },
  "hy4": { input: 0.834, cachedInput: 0.042, output: 2.501 },
  "jev-1.16": { input: 0.021, output: 0 },
  "kimi-k3.1-pro-fast": { input: 4, cachedInput: 0.4, output: 20, cacheWrite: 4 },
  "kokoro-82m": { unpriced: true, notes: "$0.99 per million input characters." },
  "minimax-h3-highspeed": { unpriced: true, notes: "Image input $0.03/image. Video input and output $0.06/s, or $0.04/s at 480P." },
  "minimax-h3-image": { unpriced: true, notes: "Per MTok: text input $2.30, image input $1.50, output $3.80." },
  "minimax-h3-lite": { unpriced: true, notes: "Image input $0.02/image. Video input and output $0.04/s, or $0.025/s at 480P." },
  "minimax-h3-video": { unpriced: true, notes: "Image input $0.04/image. Video input and output $0.13/s, or $0.08/s at 768P." },
  "minimax-m3.1-flash": { input: 0.15, cachedInput: 0.015, output: 0.6, cacheWrite: 0.15 },
  "muse-ember-1.1": { input: 0.07, cachedInput: 0.002, output: 0.35 },
  "muse-ember-1.1-free": { input: 0, cachedInput: 0, output: 0 },
  "muse-image-2.0": { unpriced: true, notes: "$0.01 per generated image." },
  "muse-video-2.0": { unpriced: true, notes: "Video input and output each cost $0.08/s." },
  "nemotron-3.5-super-vl": { input: 0.15, cachedInput: 0.02, output: 0.5 },
  "qwen3.8-omni-flash": { input: 0.113, cachedInput: 0.014, output: 0.382, cacheWrite: 0.113 },
  "seedance-2.5": { unpriced: true, notes: "Per million video output tokens: $10.70 or $11.70 at 1080p. With video input: $6.40 or $7 at 1080p." },
  "seedance-2.5-flash": { unpriced: true, notes: "Per million video output tokens: $7, or $4.30 with video input." },
  "seedream-5.5": { unpriced: true, notes: "Per image: $0.008 input, $0.02 output or $0.035 at 2K." },
  "sonic-3": { unpriced: true, notes: "$65 per million input characters." },
  "veo-3.1": { unpriced: true, notes: "Video output $0.40/s, or $0.60/s at 4K." },
  "veo-3.1-fast": { unpriced: true, notes: "Video output $0.10/s, $0.12/s at 1080p, $0.30/s at 4K." },
  "voxtral-mini-transcribe-3": { unpriced: true, notes: "$0.0035 per minute of audio." },
  "voxtral-small-transcribe-3": { unpriced: true, notes: "$0.004 per minute of audio." },
  "voxtral-tts-3": { unpriced: true, notes: "$13 per million input characters." },
  "whisper-large-v3": { unpriced: true, notes: "$0.00045 per minute of audio." },
  "whisper-large-v3-turbo": { unpriced: true, notes: "$0.0002 per minute of audio." },
})

catalog("opendesign", "https://amr-api.open-design.ai/api/v1/public/model-prices", {
  "claude-opus-5.6": { cacheMiss: 4, output: 20, cacheHit: 0.2, cacheWrite: 5 },
  "claude-sonnet-5.6": { cacheMiss: 2, output: 10, cacheHit: 0.1, cacheWrite: 2.5 },
  "deepseek-v4.1-flash-1214": { cacheMiss: 0.3, output: 1.2, cacheHit: 0.006 },
  "deepseek-v4.1-flash-eco-1214": { cacheMiss: 0.3, output: 1.2, cacheHit: 0.006 },
  "gpt-5.6-sol": { cacheMiss: 5, output: 30, cacheHit: 0.5, cacheWrite: 6.25, longContext: { aboveInputTokens: 272000, cacheMiss: 10, output: 45, cacheHit: 1, cacheWrite: 12.5 }, rateHistory: [{ before: "2026-12-23T00:00:00Z", cacheMiss: 4, output: 20, cacheHit: 0.4, cacheWrite: 5, longContext: { aboveInputTokens: 272000, cacheMiss: 8, output: 30, cacheHit: 0.8, cacheWrite: 10 } }] },
  "gpt-6.2-astra": { cacheMiss: 8, output: 40, cacheHit: 0.4, cacheWrite: 10, longContext: { aboveInputTokens: 272000, cacheMiss: 16, output: 60, cacheHit: 0.8, cacheWrite: 20 }, rateHistory: [{ before: "2026-12-23T00:00:00Z", cacheMiss: 8, cacheHit: 0.4, output: 40, cacheWrite: 10 }] },
  "gpt-6.2-sol": { cacheMiss: 2, output: 10, cacheHit: 0.1, cacheWrite: 2.5, longContext: { aboveInputTokens: 272000, cacheMiss: 4, output: 15, cacheHit: 0.2, cacheWrite: 5 }, rateHistory: [{ before: "2026-12-23T00:00:00Z", cacheMiss: 2, cacheHit: 0.1, output: 10, cacheWrite: 2.5 }] },
  "gpt-6.3-astra": { cacheMiss: 8, output: 40, cacheHit: 0.4, cacheWrite: 10, longContext: { aboveInputTokens: 272000, cacheMiss: 16, output: 60, cacheHit: 0.8, cacheWrite: 20 } },
  "kimi-k3.2-flash": { cacheMiss: 0.3, output: 1.2, cacheHit: 0.006 },
  "muse-ember-1.1": { cacheMiss: 0.1, output: 0.5, cacheHit: 0.004, cacheWrite: 0.125 },
  "seed-2.1-lite": { cacheMiss: 0.11977, output: 0.40423, cacheHit: 0.02395 },
  "seed-2.1-pro": { cacheMiss: 0.8983, output: 4.49149, cacheHit: 0.17966 },
  "seed-2.1-turbo": { cacheMiss: 0.5, output: 2.5, cacheHit: 0.1 },
  "seed-2.2-turbo": { cacheMiss: 0.44765, output: 2.23823, cacheHit: 0.02238 },
})

catalog("openrouter", "https://openrouter.ai/api/v1/models?output_modalities=all", {
  "amazon/ergo-1.0:batch": { input: 0.448, output: 1.357, cachedInput: 0.015 },
  "amazon/ergo-1.0:tee": { input: 0.85, output: 2.65, cachedInput: 0.028475 },
  "anthropic/claude-opus-5.6": { input: 4, output: 20, cachedInput: 0.2, cacheWrite: 5 },
  "anthropic/claude-opus-5.6:batch": { input: 2, output: 10, cachedInput: 0.1, cacheWrite: 2.5 },
  "anthropic/claude-sonnet-5.6": { input: 2, output: 10, cachedInput: 0.1, cacheWrite: 2.5 },
  "anthropic/claude-sonnet-5.6:batch": { input: 1, output: 5, cachedInput: 0.05, cacheWrite: 1.25 },
  "celeris/celeris-1.1-decision": { input: 0.004, output: 0 },
  "cloudflare/clef-2": { input: 0.24, output: 0 },
  "deepseek/deepseek-v4.1-flash-1214": { input: 0.019, output: 0.13, cachedInput: 0.0006 },
  "deepseek/deepseek-v4.1-flash-1214:batch": { input: 0.032, output: 0.122, cachedInput: 0.001 },
  "deepseek/deepseek-v4.1-flash-1214:tee": { input: 0.55, output: 1.4, cachedInput: 0.077 },
  "google/gemini-decision-2": { input: 0.1, output: 0 },
  "google/gemini-helium": { input: 1.5, output: 7.5, cachedInput: 0.075 },
  "google/gemini-helium:batch": { input: 0.75, output: 3.75, cachedInput: 0.0375 },
  "juice/juice-1": { input: 3.2, output: 17.6 },
  "langchain/raven-1:free": { input: 0, output: 0 },
  "levanto/sage2": { input: 0.1, output: 1 },
  "liquid/d1.3": { input: 0.02, output: 0 },
  "meta/muse-ember-1.1": { input: 0.07, output: 0.35, cachedInput: 0.002 },
  "meta/muse-glimmer-1.5": { input: 0.3, output: 1.2, cachedInput: 0.04 },
  "mistralai/mistral-5-flash": { input: 0.084, output: 0.24, cachedInput: 0.01 },
  "mistralai/mistral-5-nano": { input: 0.042, output: 0.12, cachedInput: 0.005 },
  "morph/prism": { input: 0.042, output: 0 },
  "nace-ai/drex-max-v2": { input: 0.06, output: 0, cachedInput: 0.06 },
  "nex-agi/nex-ic": { input: 0.6, output: 2.4, cachedInput: 0.012 },
  "nvidia/nemotron-3.5-decision-8b": { input: 0.042, output: 0 },
  "nvidia/nemotron-3.5-decision-8b:free": { input: 0, output: 0 },
  "openai/gpt-6.2-cyber": { input: 40, output: 200, cachedInput: 2, cacheWrite: 50, longContext: { aboveInputTokens: 272000, cacheMiss: 80, cacheHit: 4, output: 300, cacheWrite: 100 } },
  "openai/gpt-6.3-astra": { input: 8, output: 40, cachedInput: 0.4, cacheWrite: 10, longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 } },
  "openai/gpt-6.3-astra:batch": { input: 4, output: 20, cachedInput: 0.2, cacheWrite: 5, longContext: { aboveInputTokens: 272000, cacheMiss: 8, cacheHit: 0.4, output: 30, cacheWrite: 10 } },
  "perplexity/guardian-1-decider": { input: 0.02, output: 0 },
  "prime-intellect/intellect-4": { input: 0.1, output: 0.4, cachedInput: 0.01 },
  "prime-intellect/intellect-4:free": { input: 0, output: 0 },
  "qwen/qwen4-35b-a3b": { input: 0.02, output: 0.15, rateHistory: [{ before: "2026-12-23T00:00:00Z", cacheMiss: 0.06, cacheHit: 0.003, output: 0.36 }] },
  "qwen/qwen4-35b-a3b:batch": { input: 0.03, output: 0.18, cachedInput: 0.002 },
  "qwen/qwen4-35b-a3b:tee": { input: 0.029, output: 0.175, cachedInput: 0.00145 },
  "subquadratic/subq-savant-1.5": { input: 0.05, output: 0.25, cachedInput: 0.005 },
  "subquadratic/subq-snap-1.3": { input: 0.02, output: 0, cachedInput: 0.02, notes: "Text input. Image tokens cost $0.04 per MTok." },
  "typesafe/jev-1.16": { input: 0.021, output: 0 },
  "~google/gemini-decision-latest": { input: 0.1, output: 0 },
  "~google/gemini-helium-latest": { input: 1.5, output: 7.5, cachedInput: 0.075 },
  "~perplexity/guardian-decider-latest": { input: 0.02, output: 0 },
})

catalog("openrouter", "https://openrouter.ai/api/v1/models?output_modalities=all", {
  "alibaba/happywan": { unpriced: true, notes: "Video input and output each cost $0.05/$0.10/$0.20 per second at 480p/720p/1080p.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "alibaba/happywan-prime": { unpriced: true, notes: "Video output costs $0.068/$0.14/$0.28/$0.51 per second at 480p/720p/1080p/4K, or $0.59 at 4K HDR. Video input costs $0.0408/$0.084/$0.168/$0.31 per second at those four resolutions.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "amazon/rerank-v1": { unpriced: true, notes: "$0.001 per reranking search. Documents use 512-token chunks.", sourceUrl: "https://openrouter.ai/amazon/rerank-v1" },
  "assemblyai/assemblyai-tts-1-1": { unpriced: true, notes: "$15 per million input characters.", sourceUrl: "https://openrouter.ai/assemblyai/assemblyai-tts-1-1" },
  "black-forest-labs/flux-3-1-image": { unpriced: true, notes: "USD per output image at 1K/1.5K/2K/2.5K/3.5K/4K. Low quality costs 0.01125/0.018/0.03/0.0495/0.06675/0.0825. High (default) costs 0.0225/0.0315/0.045/0.0975/0.15225/0.21.", sourceUrl: "https://openrouter.ai/api/v1/images/models/black-forest-labs/flux-3-1-image/endpoints" },
  "black-forest-labs/flux-3-1-video": { unpriced: true, notes: "USD per second at 720p/1080p/2K/4K. Output costs 0.10/0.20/0.26/0.39 on low or 0.12/0.22/0.28/0.41 on high. Reference rates are 0.11/0.21/0.28/0.42 on low or 0.13/0.23/0.30/0.44 on high.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "black-forest-labs/flux-video-upscale": { unpriced: true, notes: "Per megapixel-second, $0.035 in Precise mode or $0.05 in Creative mode.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "bytedance-seed/seed-audio-1-5": { unpriced: true, notes: "Per minute of audio output, $0.15 for standard generation, $0.90 with a video reference or $0.05 for track separation.", sourceUrl: "https://openrouter.ai/bytedance-seed/seed-audio-1-5" },
  "bytedance/seedance-2.6": { unpriced: true, notes: "Per million video tokens at 720p/1080p/4K, $11.70/$12.80/$5.20 without video input or $7.00/$7.70/$3.20 with video input.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "bytedance/seedance-2.6-flash": { unpriced: true, notes: "Per million video tokens at 720p/1080p, $4.70/$4.20 without video input or $2.80/$2.50 with video input.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "cohere/embed-english-v3.0": { notes: "$0.10 per million input tokens for embeddings.", sourceUrl: "https://openrouter.ai/cohere/embed-english-v3.0", input: 0.1, output: 0 },
  "cohere/embed-multilingual-v3.0": { notes: "$0.10 per million input tokens for embeddings.", sourceUrl: "https://openrouter.ai/cohere/embed-multilingual-v3.0", input: 0.1, output: 0 },
  "cohere/transcribe-2": { unpriced: true, notes: "$0.000025 per second of input audio.", sourceUrl: "https://openrouter.ai/cohere/transcribe-2" },
  "cohere/transcribe-2-nano": { unpriced: true, notes: "$0.00000833 per second of input audio.", sourceUrl: "https://openrouter.ai/cohere/transcribe-2-nano" },
  "fish-audio/transcribe-2-pro:free": { notes: "OpenRouter explicitly lists this transcription route as free ($0).", sourceUrl: "https://openrouter.ai/fish-audio/transcribe-2-pro:free", input: 0, output: 0 },
  "google/gemini-nano-banana-3": { unpriced: true, notes: "Per million tokens, $1.5 for input, $7.5 for text output and $30 for image output. Web search costs $0.014 per call.", sourceUrl: "https://openrouter.ai/google/gemini-nano-banana-3" },
  "google/gemini-nano-banana-3:batch": { unpriced: true, notes: "Batch pricing. Per million tokens, $0.75 for input, $3.75 for text output and $15 for image output. Cached input costs $0.075 per million tokens. Web search costs $0.014 per call.", sourceUrl: "https://openrouter.ai/google/gemini-nano-banana-3:batch" },
  "google/lyria-4": { unpriced: true, notes: "$0.10 per full-length song.", sourceUrl: "https://openrouter.ai/google/lyria-4" },
  "inworld/inworld-stt-1.5": { unpriced: true, notes: "$0.0000277778 per second of input audio.", sourceUrl: "https://openrouter.ai/inworld/inworld-stt-1.5" },
  "inworld/inworld-tts-2": { unpriced: true, notes: "$20 per million input characters.", sourceUrl: "https://openrouter.ai/inworld/inworld-tts-2" },
  "inworld/inworld-tts-2-flash": { unpriced: true, notes: "$15 per million input characters.", sourceUrl: "https://openrouter.ai/inworld/inworld-tts-2-flash" },
  "meta/muse-image-2": { unpriced: true, notes: "$0.01 per generated image.", sourceUrl: "https://openrouter.ai/api/v1/images/models/meta/muse-image-2/endpoints" },
  "meta/muse-video-2": { unpriced: true, notes: "$0.08 per second of video input and $0.08 per second of 720p video output.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
  "microsoft/azure-llm-speech": { unpriced: true, notes: "$0.36 per hour of input audio.", sourceUrl: "https://openrouter.ai/microsoft/azure-llm-speech" },
  "microsoft/mai-transcribe-2.5": { unpriced: true, notes: "$0.10 per hour of input audio.", sourceUrl: "https://openrouter.ai/microsoft/mai-transcribe-2.5" },
  "mistralai/voxtral-mini-transcribe-3-1": { unpriced: true, notes: "$0.0000583333 per second of input audio.", sourceUrl: "https://openrouter.ai/mistralai/voxtral-mini-transcribe-3-1" },
  "mistralai/voxtral-mini-transcribe-3-1:batch": { unpriced: true, notes: "Batch pricing. $0.0000291667 per second of input audio.", sourceUrl: "https://openrouter.ai/mistralai/voxtral-mini-transcribe-3-1:batch" },
  "mistralai/voxtral-mini-tts-3-1": { unpriced: true, notes: "$13 per million input characters.", sourceUrl: "https://openrouter.ai/mistralai/voxtral-mini-tts-3-1" },
  "mistralai/voxtral-small-transcribe-3-1": { unpriced: true, notes: "$0.0000666667 per second of input audio.", sourceUrl: "https://openrouter.ai/mistralai/voxtral-small-transcribe-3-1" },
  "mistralai/voxtral-small-transcribe-3-1:batch": { unpriced: true, notes: "Batch pricing. $0.0000333333 per second of input audio.", sourceUrl: "https://openrouter.ai/mistralai/voxtral-small-transcribe-3-1:batch" },
  "qwen/qwen-audio-3.1-asr-flash": { unpriced: true, notes: "$0.15 per million audio input tokens and $0.47 per million text output tokens.", sourceUrl: "https://openrouter.ai/qwen/qwen-audio-3.1-asr-flash" },
  "qwen/qwen-audio-3.1-asr-flash-filetrans": { unpriced: true, notes: "$0.15 per million audio input tokens and $0.47 per million text output tokens.", sourceUrl: "https://openrouter.ai/qwen/qwen-audio-3.1-asr-flash-filetrans" },
  "qwen/qwen-audio-3.1-tts-flash": { unpriced: true, notes: "$0.23 per million text input tokens and $1.87 per million audio output tokens.", sourceUrl: "https://openrouter.ai/qwen/qwen-audio-3.1-tts-flash" },
  "qwen/qwen-audio-3.1-tts-next": { unpriced: true, notes: "$0.93 per million text input tokens and $1.87 per million audio output tokens.", sourceUrl: "https://openrouter.ai/qwen/qwen-audio-3.1-tts-next" },
  "qwen/qwen-audio-3.1-tts-plus": { unpriced: true, notes: "$30 per million input characters.", sourceUrl: "https://openrouter.ai/qwen/qwen-audio-3.1-tts-plus" },
  "recraft/recraft-v2": { unpriced: true, notes: "$0.022 per generated image.", sourceUrl: "https://openrouter.ai/api/v1/images/models/recraft/recraft-v2/endpoints" },
  "recraft/remove-background": { unpriced: true, notes: "$0.01 per output image.", sourceUrl: "https://openrouter.ai/api/v1/images/models/recraft/remove-background/endpoints" },
  "resembleai/chatterbox-multilingual": { unpriced: true, notes: "$1 per million input characters.", sourceUrl: "https://openrouter.ai/resembleai/chatterbox-multilingual" },
  "resembleai/chatterbox-turbo": { unpriced: true, notes: "$1 per million input characters.", sourceUrl: "https://openrouter.ai/resembleai/chatterbox-turbo" },
  "sourceful/riverflow-v2.7-pro": { unpriced: true, notes: "$0.13/$0.15/$0.17 per generated image at 1K/2K/4K.", sourceUrl: "https://openrouter.ai/api/v1/images/models/sourceful/riverflow-v2.7-pro/endpoints" },
  "stepfun/stepaudio-3-asr-max": { unpriced: true, notes: "$0.0001667 per second of input audio.", sourceUrl: "https://openrouter.ai/stepfun/stepaudio-3-asr-max" },
  "stepfun/stepaudio-3-tts": { unpriced: true, notes: "$14 per million input characters.", sourceUrl: "https://openrouter.ai/stepfun/stepaudio-3-tts" },
  "tbc/mischief-2": { unpriced: true, notes: "$0.02 per second of 768p video output.", sourceUrl: "https://openrouter.ai/api/v1/videos/models" },
})

// Provider-specific offers. A shared price is used only for routes whose published
// schedules and token rates agree. Every call returns a separate mutable row.
function flash1214Cny() {
  const offPeak = { cacheMiss: 1, cacheHit: 0.02, output: 4 }
  return { ...offPeak, offPeak, peak: { cacheMiss: 2, cacheHit: 0.04, output: 8 } }
}
function flash1214Regional() {
  return {
    input: 0.15, cachedInput: 0.003, output: 0.60, billingMode: 'deepseek-peak',
    offPeak: { cacheMiss: 0.15, cacheHit: 0.003, output: 0.60 },
    peak: { cacheMiss: 0.30, cacheHit: 0.006, output: 1.20 },
    cny: flash1214Cny(),
  }
}

catalog('minimax', 'https://platform.minimax.io/docs/pricing/overview', {
  'MiniMax-M4-Highspeed': {
    input: 1.6, cachedInput: 0.1, output: 6.2,
    cny: { cacheMiss: 10, cacheHit: 0.6, output: 40 },
    notes: 'Standard API, excluding US partner hosting. Mainland CNY at https://platform.minimax.cn/docs/pricing/overview',
  },
  'DeepSeek-Flash': {
    ...flash1214Regional(), providerOnly: true,
    notes: 'DeepSeek V4.1 Flash 1214 with the DeepSeek peak calendar. Mainland CNY at https://platform.minimax.cn/docs/pricing/overview',
  },
})

catalog('stepfun', 'https://platform.stepfun.ai/docs/en/guides/pricing/details', {
  'stepaudio-3-chat': {
    input: 0.5, cachedInput: 0.10, output: 3.5,
    cny: { cacheMiss: 2.7, cacheHit: 0.7, output: 22 },
    notes: 'General availability on December 18. Mainland CNY at https://platform.stepfun.com/docs/zh/announcements/stepaudio-3-release',
  },
  'stepaudio-3-realtime': { unpriced: true, notes: 'Per session minute, $0.125 or CNY 0.65. Both speakers count.' },
  'stepaudio-3-tts': { unpriced: true, notes: 'Per million weighted input characters, $14 or CNY 95. Voice cloning or design costs $1.50 or CNY 10 per voice.' },
  'stepaudio-3-gen': { unpriced: true, notes: 'Per million weighted input characters, $14 or CNY 95.' },
  'stepaudio-3-music': { unpriced: true, notes: 'Per output audio hour without/with audio input, $2.40/$4.80 or CNY 16/32.' },
})
catalog('stepfun', 'https://platform.stepfun.com/docs/zh/guides/pricing/details', {
  'deepseek-v4.1-flash': { ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak' },
  'stepaudio-3-asr': { unpriced: true, notes: 'CNY 0.35 per hour of input audio.' },
  'stepaudio-3-asr-max': { unpriced: true, notes: '$0.60 or CNY 7.50 per hour of input audio. https://platform.stepfun.ai/docs/en/guides/pricing/details' },
})

catalog('tencent-tokenhub', 'https://www.tencentcloud.com/document/product/1300/78937', {
  'minimax-m4-highspeed': {
    input: 1.6, cachedInput: 0.1, output: 6.2,
    cny: { cacheMiss: 10, cacheHit: 0.6, output: 40 },
    notes: 'Singapore USD, Guangzhou CNY. https://cloud.tencent.com/document/product/1823/130055',
  },
  'deepseek-v4.1-flash-1214': {
    ...flash1214Regional(), peakHolidays: null,
    notes: 'Weekdays 09:00–12:00 and 14:00–18:00 Beijing time. Singapore USD, Guangzhou CNY. https://cloud.tencent.com/document/product/1823/130055',
  },
  'deepseek/deepseek-flash': {
    ...flash1214Regional(), peakHolidays: null,
    notes: 'Vendor Direct. Peak applies on weekdays, including weekday holidays. Guangzhou CNY at https://cloud.tencent.com/document/product/1823/130055',
  },
})
catalog('tencent-tokenhub', 'https://cloud.tencent.com/document/product/1823/130055', {
  'deepseek-v4.1-flash-economy': {
    currency: 'CNY', input: 0.8, cachedInput: 0.016, output: 3.2, billingMode: 'deepseek-peak', peakHolidays: null,
    offPeak: { cacheMiss: 0.8, cacheHit: 0.016, output: 3.2 },
    peak: { cacheMiss: 1.6, cacheHit: 0.032, output: 6.4 },
    notes: 'Guangzhou CNY only.',
  },
})

catalog('baidu', 'https://cloud.baidu.com/doc/qianfan/s/wmh4sv6ya', {
  'deepseek-v4.1-flash-1214': {
    ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak',
    notes: 'The 1214 snapshot uses weekday split peak hours, unlike the 1017 snapshot.',
  },
  'deepseek-v4.1-flash-1017': {
    ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak',
    peakSchedule: 'daily', peakWindows: [{ start: 0, end: 14 }],
  },
  'deepseek-v4.1-flash': {
    ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak',
    peakSchedule: 'daily', peakWindows: [{ start: 0, end: 14 }],
  },
  'minimax-m4': { providerOnly: true, currency: 'CNY', input: 5, cachedInput: 0.3, output: 20 },
})

catalog('volcengine', 'https://docs.volcengine.com/docs/ark/model-pricing?lang=zh', {
  'deepseek-v4-1-flash-261214': {
    ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak',
    notes: 'Standard online inference. Cache storage CNY 0.017/MTok/hour excluded.',
  },
  'deepseek-v4-1-flash-economy-261214': {
    providerOnly: true, currency: 'CNY', input: 0.8, cachedInput: 0.016, output: 3.2, billingMode: 'deepseek-peak',
    offPeak: { cacheMiss: 0.8, cacheHit: 0.016, output: 3.2 },
    peak: { cacheMiss: 1.6, cacheHit: 0.032, output: 6.4 },
    notes: 'Standard online inference. Cache storage CNY 0.017/MTok/hour excluded.',
  },
  ...Object.fromEntries(['doubao-seed-2-2-turbo-261215', 'coze-2-2-turbo-261215', 'doubao-seed-evolving'].map(id => [id, {
    currency: 'CNY', input: 3, cachedInput: 0.15, output: 15,
    notes: 'Standard online inference for non-audio input. Audio input/cache read costs CNY 45/2.25 per MTok and requires separate usage counts. Storage excluded.',
  }])),
  'doubao-seedance-2-6-261215': {
    unpriced: true,
    notes: 'Video output CNY/MTok without/with video input, 720p 70/42, 1080p 77/46, 4K 31/19.',
  },
  'doubao-seedance-2-6-flash-261215': {
    unpriced: true,
    notes: 'Video output CNY/MTok without/with video input, 480p 31/19, 720p 28/17, 1080p 25/15. Account-dependent 20% discount from December 22.',
  },
  'doubao-seed-world-1-0-preview-261215': {
    unpriced: true, notes: 'Invitation only. No public price for world initialization or interactive use.',
  },
})

catalog('meituan', 'https://longcat.ai/platform/docs/api-pay-as-you-go', {
  'LongCat-2.6-Flash-Preview': {
    unpriced: true,
    notes: 'Announced December 18 at https://longcat.ai/platform/docs/change-log. The pay-as-you-go table only quotes LongCat-2.5.',
  },
})

const bailianRegional = 'Singapore International USD and Beijing CNY. https://help.aliyun.com/zh/model-studio/model-pricing'
catalog('alibaba', 'https://www.alibabacloud.com/help/en/model-studio/model-pricing', {
  'qwen-audio-3.1-understanding': {
    input: 0.90, output: 0.41,
    cny: { cacheMiss: 6, cacheHit: 6, output: 2.7 },
    notes: bailianRegional,
  },
  'qwen3.8-omni-flash': {
    input: 0.15, cachedInput: 0.016, output: 0.47,
    cny: { cacheMiss: 0.8, cacheHit: 0.1, output: 2.7 },
    notes: bailianRegional,
  },
  'qwen3.7-text-embedding': {
    input: 0.07, output: 0,
    cny: { cacheMiss: 0.5, cacheHit: 0.5, output: 0 },
    notes: 'Input only. ' + bailianRegional,
  },
  'text-embedding-v4': {
    input: 0.07, output: 0,
    cny: { cacheMiss: 0.5, cacheHit: 0.5, output: 0 },
    notes: 'Input only. ' + bailianRegional,
  },
  'kimi-k3.1-pro': {
    providerOnly: true, input: 2, cachedInput: 0.2, cacheWrite: 2, output: 10,
    cny: { cacheMiss: 13, cacheHit: 1.3, cacheWrite: 13, output: 68 },
    notes: '5-minute cache writes. One-hour writes cost twice the input price. https://help.aliyun.com/zh/model-studio/context-cache . ' + bailianRegional,
  },
  ...Object.fromEntries(['deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash'].map(id => [id, {
    ...flash1214Regional(), providerOnly: true,
    notes: 'Implicit cache reads at 2% of input. https://help.aliyun.com/zh/model-studio/context-cache . ' + bailianRegional,
  }])),
  'deepseek-v4-pro-0813': {
    providerOnly: true, input: 0.66, cachedInput: 0.066, output: 1.98, billingMode: 'deepseek-peak',
    offPeak: { cacheMiss: 0.66, cacheHit: 0.066, output: 1.98 },
    peak: { cacheMiss: 1.32, cacheHit: 0.132, output: 3.96 },
    cny: { cacheMiss: 4.5, cacheHit: 0.45, output: 13.5,
      offPeak: { cacheMiss: 4.5, cacheHit: 0.45, output: 13.5 },
      peak: { cacheMiss: 9, cacheHit: 0.9, output: 27 } },
    notes: 'Implicit cache reads at 10% of input. https://help.aliyun.com/zh/model-studio/context-cache . ' + bailianRegional,
  },
  'qwen-image-3.0': {
    unpriced: true, notes: 'Input/output per image $0.003/$0.03 or CNY 0.02/0.18 for 1K or 2K.',
  },
  'qwen-image-3.0-pro': {
    unpriced: true, notes: 'Per input image $0.003 or CNY 0.02. 1K/2K outputs $0.04/$0.075 or CNY 0.25/0.50 per image.',
  },
  'wan3.0-video-prime': {
    unpriced: true, notes: '480p/720p/1080p, $0.068/0.14/0.28 or CNY 0.45/0.90/1.80 per second of video.',
  },
  'wan3.0-video': {
    unpriced: true, notes: '480p/720p/1080p, $0.05/0.10/0.20 or CNY 0.30/0.60/1.20 per second of video.',
  },
  'happywan-prime-us': {
    unpriced: true, notes: 'US region, 480p/720p/1080p, input $0.0408/0.084/0.168, output $0.068/0.14/0.28 per video second.',
  },
})

catalog('alibaba', 'https://help.aliyun.com/zh/model-studio/model-pricing', {
  'vanchin/deepseek-v4.1-flash-1214': {
    input: 2, cachedInput: 0.04, output: 8, currency: 'CNY',
    notes: 'Kuaishou Vanchin fixed rates. Cache reads at 2% of input. https://help.aliyun.com/zh/model-studio/context-cache',
  },
  'antdigital/ling-3.2-air': {
    input: 2, cachedInput: 0.4, output: 6, currency: 'CNY',
    notes: 'Ant Digital. Cache reads at 20% of input. https://help.aliyun.com/zh/model-studio/context-cache',
  },
  'qwen3.7-text-embedding-flash': {
    input: 0.125, output: 0, currency: 'CNY', notes: 'Input only, standard non-batch rate.',
  },
  'happyoyster-1.5-adventure': {
    unpriced: true, notes: 'CNY 0.05 per world creation, plus CNY 0.20/0.30 per second at 480p/720p.',
  },
  ...Object.fromEntries(['t2v', 'it2v', 'r2v'].map(kind => ['pixverse/pixverse-v7-' + kind, {
    unpriced: true, notes: '480p/720p/1080p/2K video, CNY 0.235/0.469/0.939/1.76 per output second.',
  }])),
  'happywan': {
    unpriced: true, notes: '480p/720p/1080p, CNY 0.30/0.60/1.20 per video second.',
  },
  'happywan-prime': {
    unpriced: true, notes: '480p/720p/1080p, input CNY 0.27/0.54/1.08, output CNY 0.45/0.90/1.80 per video second.',
  },
  'kling/kling-v4-image-generation': {
    unpriced: true, notes: '0.8 credits per reference image/subject and 16/24/40 credits per 2K/4K/8K output image.',
  },
  'kling/kling-v4-long-image-generation': {
    unpriced: true, notes: '0.8 credits per reference image and 60–220 credits per output depending on layout, length and resolution.',
  },
  ...Object.fromEntries(['img2video', 'reference2video'].map(kind => ['vidu/viduq4-preview_' + kind, {
    unpriced: true, notes: '540p/720p/1080p/2K video, CNY 0.28125/0.50/0.50/1 per second.',
  }])),
  ...Object.fromEntries(['fos', 'solis'].map(kind => ['vidu/vidu-i2.5-' + kind + '_reference2image', {
    unpriced: true, notes: 'CNY 0.03125 per Vidu credit. Requires the image-generation credit count.',
  }])),
})

catalog('openai', 'https://developers.openai.com/api/docs/pricing', {
  'gpt-6.1-terra': {
    input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 2, cacheHit: 0.1, output: 7.5, cacheWrite: 2.5 },
    notes: 'Standard, 30-minute cache writes. The 12-hour write rates are $2.50 and $5 per MTok.',
  },
  'gpt-6.2-cyber': {
    input: 40, cachedInput: 2, cacheWrite: 50, output: 200,
    longContext: { aboveInputTokens: 272000, cacheMiss: 80, cacheHit: 4, output: 300, cacheWrite: 100 },
    notes: 'Standard, 30-minute cache writes. The 12-hour write rates are $100 and $200 per MTok.',
  },
  'gpt-5.5-cyber-preview': { input: 12.5, cachedInput: 1.25, output: 75 },
  'gpt-6-rosalind': {
    input: 10, cachedInput: 1, cacheWrite: 12.5, output: 50,
    longContext: { aboveInputTokens: 272000, cacheMiss: 20, cacheHit: 2, output: 75, cacheWrite: 25 },
    notes: 'Global Standard with 30-minute cache writes. Promotional prices apply through at least December 31, 2026.',
  },
  'gpt-6-astra-law': {
    input: 10, cachedInput: 1, output: 50,
    longContext: { aboveInputTokens: 272000, cacheMiss: 20, cacheHit: 2, output: 75 },
    notes: 'Global Standard. Promotional prices apply through at least December 31, 2026.',
  },
  'gpt-6.3-astra-law': {
    input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
    notes: 'Global Standard with 30-minute cache writes. Promotional prices apply through March 31, 2027.',
  },
  'gpt-6.3-astra-healthcare': {
    input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
    notes: 'Global Standard with 30-minute cache writes. Promotional prices apply through at least December 31, 2026.',
  },
  'gpt-6.1-terra-healthcare': {
    input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 2, cacheHit: 0.1, output: 7.5, cacheWrite: 2.5 },
    notes: 'Global Standard with 30-minute cache writes. Promotional prices apply through at least December 31, 2026.',
  },
  'gpt-6-luna-healthcare': {
    input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 0.2, cacheHit: 0.02, output: 0.75, cacheWrite: 0.25 },
    notes: 'Global Standard with 30-minute cache writes. Promotional prices apply through at least December 31, 2026.',
  },
  'gpt-live-1.2': {
    unpriced: true,
    notes: 'Billed per second at $0.05/min for audio, $0.07/min for audio with video and $0.02/min on standby.',
  },
  'gpt-realtime-2.1': {
    unpriced: true,
    notes: 'Per MTok, audio input/output $32/$64 and text input/output $4/$24. Both cache reads cost $0.40. Image input/cached input $5/$0.50. Requires modality counts.',
  },
  'gpt-realtime-2.1-mini': {
    unpriced: true,
    notes: 'Per MTok, audio input/cached/output $10/$0.30/$20, text $0.60/$0.06/$2.40 and image input/cached $0.80/$0.08. Requires modality counts.',
  },
})

catalog('anthropic', 'https://platform.claude.com/docs/en/about-claude/pricing', {
  'claude-opus-5-6': {
    input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20,
    notes: 'Standard global Claude API. A 5-minute write costs $5 per MTok and a 1-hour write costs $8.',
  },
  'claude-sonnet-5-6': {
    input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10,
    notes: 'Standard global Claude API. A 5-minute write costs $2.50 per MTok and a 1-hour write costs $4.',
  },
})

catalog('google', 'https://ai.google.dev/gemini-api/docs/pricing', {
  'gemini-helium': {
    input: 1.5, cachedInput: 0.075, output: 7.5,
    notes: 'Standard paid tier. Implicit cache reads. Thinking tokens count toward output.',
  },
  'gemini-decision-2': {
    input: 0.1, output: 0,
    notes: 'All input modalities use the same rate. The Decisions API generates no output tokens.',
  },
  'gemini-transcribe-1': {
    input: 1.25, output: 7.5,
    notes: 'Standard audio input and text output.',
  },
  'gemini-transcribe-live-1': {
    input: 2.5, output: 15,
    notes: 'Standard live audio input and text output.',
  },
  'gemini-nano-banana-3': {
    unpriced: true,
    notes: 'Per MTok, input $1.50, text and thinking output $7.50 and image output $30. Requires separate output counts.',
  },
  'gemini-nano-banana-2.1': {
    unpriced: true,
    notes: 'Per MTok, input $1.50, text and thinking output $7.50 and image output $30. Requires separate output counts.',
  },
  'gemini-live-1': {
    unpriced: true,
    notes: 'Per MTok, text/audio/visual input $0.75/$3/$1, cached input $0.0375/$0.15/$0.05 and text/audio output $4.50/$12. Requires modality counts.',
  },
  'gemini-live-duplex-1': {
    unpriced: true,
    notes: 'Audio $0.09/min, audio with video $0.105/min, standby $0.02/min. Additional input/cache/output charges of $1.50/$0.075/$7.50 per MTok require session time and token details.',
  },
  'lyria-4': {
    unpriced: true,
    notes: 'Music generation and each editing turn cost $0.10 per request.',
  },
})

catalog('mistral', 'https://docs.mistral.ai/inference/pricing', {
  'mistral-5-nano': { input: 0.105, cachedInput: 0.0125, output: 0.3 },
  'mistral-5-0-nano': { input: 0.105, cachedInput: 0.0125, output: 0.3 },
  'mistral-5-flash': { input: 0.21, cachedInput: 0.025, output: 0.6 },
  'mistral-5-0-flash': { input: 0.21, cachedInput: 0.025, output: 0.6 },
})

catalog('meta', 'https://dev.meta.ai/docs/pricing-rate-limits', {
  'muse-wonder-1.0': { input: 4, cachedInput: 0.2, output: 20 },
  'muse-spark-1.1': { input: 1.25, cachedInput: 0.15, output: 4.25 },
  'muse-spark-1.3': { input: 1.25, cachedInput: 0.15, output: 4.25 },
  'muse-ember-1.1': {
    input: 0.07, cachedInput: 0.002, output: 0.35,
    notes: 'Standard mode. Ember 1.1 has a single price at all context lengths.',
  },
  'muse-image-2.0': {
    unpriced: true,
    notes: '$0.01 per generated image.',
  },
  'muse-image-1.0': {
    unpriced: true,
    notes: '$0.01 per generated image.',
  },
  'muse-video-2.0': {
    unpriced: true,
    notes: '$0.08 per second for both input and generated video.',
  },
  'muse-voice-transcribe-1.0': {
    unpriced: true,
    notes: '$0.18 per hour of audio processed, metered in whole seconds.',
  },
  'muse-realtime-voice-1.0': {
    unpriced: true,
    notes: '$0.02 per minute of session time.',
  },
  'sam-3.1': {
    unpriced: true,
    notes: '$2.50 per 1,000 images or $0.20 per 1,000 video frames. Minimum 50 frames for each video request.',
  },
})

catalog('prime-intellect', 'https://www.primeintellect.ai/inference', {
  'prime-intellect/intellect-4': {
    input: 0.4, output: 1.6,
    notes: 'Prime Hosted. No separate cached input rate listed.',
  },
})

catalog('upstage', 'https://www.upstage.ai/pricing/api', {
  'solar-mini-4-5': {
    input: 0.08, cachedInput: 0.008, output: 0.32,
    rateHistory: [{ before: '2026-12-16T00:00:00Z', cacheMiss: 0.01, cacheHit: 0.001, output: 0.04 }, { before: '2027-01-07T00:00:00Z', cacheMiss: 0.03, cacheHit: 0.003, output: 0.12 }],
    notes: 'Standard non-contributor schedule, including the December 16 and January 7 UTC changes. Model ID and alias: https://console.upstage.ai/docs/models/solar-mini-4-5',
  },
  'solar-mini-4-5-261203': {
    input: 0.08, cachedInput: 0.008, output: 0.32,
    rateHistory: [{ before: '2026-12-16T00:00:00Z', cacheMiss: 0.01, cacheHit: 0.001, output: 0.04 }, { before: '2027-01-07T00:00:00Z', cacheMiss: 0.03, cacheHit: 0.003, output: 0.12 }],
    notes: 'Standard non-contributor schedule, including the December 16 and January 7 UTC changes. Model ID and alias: https://console.upstage.ai/docs/models/solar-mini-4-5',
  },
})

catalog('subq', 'https://docs.subq.ai/using-the-api/models/', {
  'subq-savant-1.5': {
    input: 0.1, cachedInput: 0.01, output: 0.5,
    rateHistory: [{ before: '2026-12-28T08:00:00Z', cacheMiss: 0.05, cacheHit: 0.005, output: 0.25 }],
    notes: 'Text rates at all prompt lengths, including the 50% launch discount through December 27 at 11:59 PM PST. Image input costs twice as much as text. See https://subq.ai/subq-savant-1-5',
  },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-3-astra.html', {
  'global.openai.gpt-6.3-astra': {
    input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
    notes: 'Global cross-region Standard, 30-minute cache writes.',
  },
  'us.openai.gpt-6.3-astra': {
    input: 8.8, cachedInput: 0.44, cacheWrite: 11, output: 44,
    longContext: { aboveInputTokens: 272000, cacheMiss: 17.6, cacheHit: 0.88, output: 66, cacheWrite: 22 },
    notes: 'US cross-region Standard, 30-minute cache writes.',
  },
  'openai.gpt-6.3-astra': {
    input: 8.8, cachedInput: 0.44, cacheWrite: 11, output: 44,
    longContext: { aboveInputTokens: 272000, cacheMiss: 17.6, cacheHit: 0.88, output: 66, cacheWrite: 22 },
    notes: 'In-region Standard on bedrock-mantle, 30-minute cache writes.',
  },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-2-cyber.html', {
  'global.openai.gpt-6.2-cyber': {
    input: 40, cachedInput: 2, cacheWrite: 50, output: 200,
    longContext: { aboveInputTokens: 272000, cacheMiss: 80, cacheHit: 4, output: 300, cacheWrite: 100 },
    notes: 'Global cross-region Standard, 30-minute cache writes.',
  },
  'us.openai.gpt-6.2-cyber': {
    input: 44, cachedInput: 2.2, cacheWrite: 55, output: 220,
    longContext: { aboveInputTokens: 272000, cacheMiss: 88, cacheHit: 4.4, output: 330, cacheWrite: 110 },
    notes: 'US cross-region Standard, 30-minute cache writes.',
  },
  'openai.gpt-6.2-cyber': {
    input: 44, cachedInput: 2.2, cacheWrite: 55, output: 220,
    longContext: { aboveInputTokens: 272000, cacheMiss: 88, cacheHit: 4.4, output: 330, cacheWrite: 110 },
    notes: 'In-region Standard on bedrock-mantle, 30-minute cache writes.',
  },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-2-astra.html', {
  'global.openai.gpt-6.2-astra': {
    input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
    notes: 'Global cross-region Standard, 30-minute cache writes.',
  },
  'us.openai.gpt-6.2-astra': {
    input: 8.8, cachedInput: 0.44, cacheWrite: 11, output: 44,
    longContext: { aboveInputTokens: 272000, cacheMiss: 17.6, cacheHit: 0.88, output: 66, cacheWrite: 22 },
    notes: 'US cross-region Standard, 30-minute cache writes.',
  },
  'openai.gpt-6.2-astra': {
    input: 8.8, cachedInput: 0.44, cacheWrite: 11, output: 44,
    longContext: { aboveInputTokens: 272000, cacheMiss: 17.6, cacheHit: 0.88, output: 66, cacheWrite: 22 },
    notes: 'In-region Standard on bedrock-mantle, 30-minute cache writes.',
  },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-6-2-sol.html', {
  'global.openai.gpt-6.2-sol': {
    input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4, cacheHit: 0.2, output: 15, cacheWrite: 5 },
    notes: 'Global cross-region Standard, 30-minute cache writes.',
  },
  'us.openai.gpt-6.2-sol': {
    input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4.4, cacheHit: 0.22, output: 16.5, cacheWrite: 5.5 },
    notes: 'US cross-region Standard, 30-minute cache writes.',
  },
  'openai.gpt-6.2-sol': {
    input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4.4, cacheHit: 0.22, output: 16.5, cacheWrite: 5.5 },
    notes: 'In-region Standard on bedrock-mantle, 30-minute cache writes.',
  },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-zai-glm-5-4.html', {
  'global.zai.glm-5.4': { input: 1.4, cachedInput: 0.26, cacheWrite: 1.75, output: 4.4 },
  'us.zai.glm-5.4': { input: 1.54, cachedInput: 0.286, cacheWrite: 1.925, output: 4.84 },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-xai-grok-4-6.html', {
  'global.xai.grok-4.6': { input: 2, cachedInput: 0.5, output: 6 },
  'us.xai.grok-4.6': {
    input: 2.2, cachedInput: 0.55, output: 6.6,
    notes: 'Commercial US cross-region inference. Excludes GovCloud.',
  },
  'xai.grok-4.6': { input: 2.2, cachedInput: 0.55, output: 6.6 },
})

catalog('amazon-bedrock', 'https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-xai-grok-4-7.html', {
  'global.xai.grok-4.7': { input: 2, cachedInput: 0.5, output: 6 },
  'us.xai.grok-4.7': {
    input: 2.2, cachedInput: 0.55, output: 6.6,
    notes: 'Commercial US cross-region inference. Excludes GovCloud.',
  },
})

catalog('thinkingmachines', 'https://tinker-docs.thinkingmachines.ai/tinker/models/models_and_pricing/', {
  'thinkingmachines/Inkling-2-Mini-Base': { input: 0.15, cachedInput: 0.015, output: 0.5 },
  'thinkingmachines/Inkling-2-Mini-Base:peft:262144': { input: 0.15, cachedInput: 0.015, output: 0.5 },
  'thinkingmachines/Inkling-2-Mini:peft:262144:serving': { input: 0.15, cachedInput: 0.015, output: 0.5 },
  'thinkingmachines/Inkling-2-Small:peft:262144:serving': { input: 0.3, cachedInput: 0.03, output: 1 },
  'Qwen/Qwen4-35B-A3B': { input: 0.12, cachedInput: 0.012, output: 0.96 },
  'Qwen/Qwen4-35B-A3B:peft:262144': { input: 0.12, cachedInput: 0.012, output: 0.96 },
  'Qwen/Qwen4-35B-A3B:peft:262144:serving': { input: 0.12, cachedInput: 0.012, output: 0.96 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214:peft:262144': { input: 0.35, cachedInput: 0.035, output: 1.4 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214:peft:262144:serving': { input: 0.35, cachedInput: 0.035, output: 1.4 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1017:peft:262144': { input: 0.35, cachedInput: 0.035, output: 1.4 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1017:peft:262144:serving': { input: 0.35, cachedInput: 0.035, output: 1.4 },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/us-east-1/index.json', {
  'global.anthropic.claude-opus-5-6': { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20 },
  'global.anthropic.claude-sonnet-5-6': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  'global.anthropic.claude-fable-5-2': { input: 8, cachedInput: 0.2, cacheWrite: 10, output: 40 },
  'global.anthropic.claude-sonnet-5-5': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  'global.anthropic.claude-haiku-5-5': {
    input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.5, cacheHit: 0.05, output: 2.5, cacheWrite: 0.625 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/us-east-1/index.json', {
  'us.anthropic.claude-opus-5-6': { input: 4.4, cachedInput: 0.22, cacheWrite: 5.5, output: 22 },
  'us.anthropic.claude-sonnet-5-6': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'us.anthropic.claude-fable-5-2': { input: 8.8, cachedInput: 0.22, cacheWrite: 11, output: 44 },
  'us.anthropic.claude-sonnet-5-5': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'us.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/ap-south-1/index.json', {
  'in.anthropic.claude-sonnet-5-6': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'in.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/ap-northeast-1/index.json', {
  'jp.anthropic.claude-sonnet-5-5': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'jp.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/eu-central-1/index.json', {
  'eu.anthropic.claude-sonnet-5-5': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'eu.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/ap-southeast-2/index.json', {
  'au.anthropic.claude-sonnet-5-5': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'au.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('amazon-bedrock', 'https://pricing.us-east-1.api.aws/offers/v1.0/aws/AmazonBedrockFoundationModels/current/ca-central-1/index.json', {
  'ca.anthropic.claude-sonnet-5-5': { input: 2.2, cachedInput: 0.11, cacheWrite: 2.75, output: 11 },
  'ca.anthropic.claude-haiku-5-5': {
    input: 0.11, cachedInput: 0.011, cacheWrite: 0.1375, output: 0.55,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.55, cacheHit: 0.055, output: 2.75, cacheWrite: 0.6875 },
  },
})

catalog('mistral', 'https://docs.mistral.ai/resources/release-notes/2026-12-02-zai-glm-5-4-release', {
  'zai-glm-5-4': {
    input: 1.4, cachedInput: 0.18, output: 4.4,
    notes: 'Standard global Mistral inference. The price table also lists $0.18 per MTok of cached input: https://docs.mistral.ai/inference/pricing',
  },
})

catalog('subq', 'https://docs.subq.ai/using-the-api/models/', {
  'subq-savant-1.4': {
    input: 0.1, cachedInput: 0.01, output: 0.5,
    rateHistory: [{ before: '2026-12-21T08:00:00Z', cacheMiss: 0.1, cacheHit: 0.01, output: 0.5 }, { before: '2026-12-28T08:00:00Z', cacheMiss: 0.05, cacheHit: 0.005, output: 0.25 }],
    notes: 'Text rates at all prompt lengths. 50% off through December 27 at 11:59 PM PST. December 21 launch date uses PST. Image input is twice the text rate.',
  },
  'subq-snap-1.3': {
    unpriced: true,
    notes: 'Through December 27 at 11:59 PM PST, text/image input costs $0.02/$0.04 per MTok. Regular rates are $0.04/$0.08. Output is free. Separate input counts are required.',
  },
})

catalog('cerebras', 'https://www.cerebras.ai/blog/inkling-2', {
  'inkling-2-small': {
    input: 0.19, output: 1.5,
    notes: 'Cerebras Inference. No separate cached-input rate is published.',
  },
})

catalog('nvidia', 'https://build.nvidia.com/qwen/qwen4-35b-a3b', {
  'qwen/qwen4-35b-a3b': {
    input: 0, cachedInput: 0, output: 0,
    providerOnly: true, notes: 'Free NVIDIA-hosted NIM prototyping endpoint only. Self-hosted deployments and enterprise licenses are separate.',
  },
})

catalog('nvidia', 'https://build.nvidia.com/thinkingmachines/inkling-2-small', {
  'thinkingmachines/inkling-2-small': {
    input: 0, cachedInput: 0, output: 0,
    providerOnly: true, notes: 'Free NVIDIA-hosted NIM prototyping endpoint only. Self-hosted deployments and enterprise licenses are separate.',
  },
})

catalog('nvidia', 'https://build.nvidia.com/thinkingmachines/inkling-2-mini', {
  'thinkingmachines/inkling-2-mini': {
    input: 0, cachedInput: 0, output: 0,
    providerOnly: true, notes: 'Free NVIDIA-hosted NIM prototyping endpoint only. Self-hosted deployments and enterprise licenses are separate.',
  },
})

catalog('deepinfra', 'https://api.deepinfra.com/models/list', {
  'Qwen/Qwen4-35B-A3B': { input: 0.06, cachedInput: 0.003, output: 0.36 },
  'meta-models/Muse-Glimmer-1.5-30B': { input: 0.3, cachedInput: 0.04, output: 1.2 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214': {
    input: 0.098, cachedInput: 0.00294, output: 0.294,
    notes: 'Current 51% discount on $0.20 input, $0.006 cache read and $0.60 output per MTok. No end date published.',
  },
  'inclusionAI/Ling-3.2-flash': { input: 0.3, cachedInput: 0.06, output: 0.9 },
  'nace-ai/drex-max-v2': { input: 0.06, cachedInput: 0.06, output: 0 },
  'nvidia/NVIDIA-Nemotron-3.5-Decision-8B-NVFP4': { input: 0.042, output: 0 },
  'PrunaAI/p-image-2': {
    unpriced: true,
    notes: 'List price $0.001 to $0.07 per image depending on mode, output size and editing. Requires image usage data.',
  },
  'Lightricks/LTX-Shot-Edit': {
    unpriced: true,
    notes: '$0.12 or $0.17 per input video second up to 720p or 1080p.',
  },
  'Lightricks/LTX-Layout-to-Render': {
    unpriced: true,
    notes: '$0.15, $0.20 or $0.30 per output video second up to 720, 1080 or 1920 pixels on the shorter side.',
  },
  'Lightricks/LTX-Compositing': {
    unpriced: true,
    notes: 'From $0.20 per second, determined by video resolution.',
  },
  'Wan-AI/HappyWan': {
    unpriced: true,
    notes: 'Generated video at 480p/720p/1080p costs $0.068/$0.14/$0.28 per second plus $0.0408/$0.084/$0.168 per second of input video.',
  },
})

catalog('deepinfra', 'https://deepinfra.com/inclusionAI/Ming-Image-0.2-Design', {
  'inclusionAI/Ming-Image-0.2-Design': {
    unpriced: true,
    notes: '$0.01 per 1024 x 1024 image at 12 iterations, scaled by pixel and iteration counts.',
  },
})

catalog('together', 'https://docs.together.ai/docs/serverless/models', {
  'deepseek-ai/DeepSeek-V4.1-Flash-1214': { input: 0.24, cachedInput: 0.0048, output: 0.96 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214-fast': { input: 0.48, cachedInput: 0.0096, output: 1.92 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214-spot': {
    input: 0.06, output: 0.24,
    notes: 'Together lists no separate cached-input price for Spot.',
  },
  'stepfun-ai/Step-5': { input: 1, cachedInput: 0.1, output: 2.7 },
})

catalog('fireworks', 'https://fireworks.ai/pricing', {
  'accounts/fireworks/models/minimax-m4': { input: 0.8, cachedInput: 0.05, output: 3.1 },
  'accounts/fireworks/models/deepseek-v4p1-flash-1214': { input: 0.15, cachedInput: 0.003, output: 0.6 },
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex': { input: 0.075, cachedInput: 0, output: 0.6 },
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-flex-spot': { input: 0.0375, cachedInput: 0, output: 0.3 },
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast': { input: 0.375, cachedInput: 0.0075, output: 1.5 },
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-spot': { input: 0.075, cachedInput: 0.0015, output: 0.3 },
})

catalog('fireworks', 'https://docs.fireworks.ai/serverless/us-only-serverless', {
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-us': {
    input: 0.1875, cachedInput: 0.00375, output: 0.75,
    notes: 'US-only pricing is 1.25 times the Standard price at https://fireworks.ai/pricing.',
  },
  'accounts/fireworks/routers/deepseek-v4p1-flash-1214-us-spot': {
    input: 0.09375, cachedInput: 0.001875, output: 0.375,
    notes: 'US-only Spot is half the US-only Standard rate. See https://docs.fireworks.ai/guides/spot-serverless.',
  },
})

// Pi 1.11 also exposes older aliases and TEE routes not identified by release date.
catalog('openrouter', 'https://openrouter.ai/api/v1/models', {
  'moonshotai/kimi-k3.1-pro:tee': { input: 4, cachedInput: 0.4, output: 20 },
  'moonshotai/kimi-k3:tee': { input: 1.85, cachedInput: 0.140045, output: 9.5 },
  'thinkingmachines/inkling-2-small:tee': { input: 0.3, cachedInput: 0.03, output: 1 },
  'z-ai/glm-5.3:free': { input: 0, output: 0 },
  'z-ai/glm-5.3:tee': { input: 1.8, cachedInput: 0.45, output: 5.75 },
  '~moonshotai/kimi-latest:tee': { input: 1.85, cachedInput: 0.140045, output: 9.5 },
  '~moonshotai/kimi-pro-latest:tee': { input: 4, cachedInput: 0.4, output: 20 },
  '~z-ai/glm-latest:free': { input: 0, output: 0 },
  '~z-ai/glm-latest:tee': { input: 1.8, cachedInput: 0.45, output: 5.75 },
})

const piSource = provider => 'https://unpkg.com/@earendil-works/pi-ai@1.11.0/dist/providers/data/' + provider + '.json'
catalog('openrouter', piSource('openrouter'), {
  'scaledown/toolcall-fast:free': {
    input: 0, output: 0, notes: 'Free route in the Pi 1.11.0 catalog. Availability can change.',
  },
})

// The new IDs under Pi's "opencode" provider use Zen endpoints. The older
// Go aliases still work for models outside this list. The two wallets have
// different prices for several identical IDs (e.g. DeepSeek Flash Fast).
const zenModels = DECEMBER_23_PROVIDER_PRICES['opencode-zen'].models
const piZenIds = [
  'claude-opus-5-6', 'claude-sonnet-5-6', 'deepseek-v4.1-flash-fast', 'gemini-helium',
  'glm-5.3-fast', 'hy4', 'kimi-k3.1-pro-fast', 'minimax-m3.1-flash', 'muse-ember-1.1',
  'nemotron-3.5-super-vl', 'gemini-decision-2', 'jev-1.16',
]
catalog('opencode', 'https://opencode.ai/zen/v1/models',
  Object.fromEntries(piZenIds.map(id => [id, structuredClone(zenModels[id])])))

// Keep reference rates scoped to their provider. Copilot and Token Plan
// subscriptions continue to use the existing quota and membership logic.
const azureReference = 'Pi 1.11.0 reference estimate. Actual Azure rates depend on region and deployment.'
catalog('azure', piSource('azure'), {
  'gpt-6-luna-healthcare': {
    input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 0.2, cacheHit: 0.02, cacheWrite: 0.25, output: 0.75 },
    notes: azureReference,
  },
  'gpt-6.1-terra-healthcare': {
    input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 2, cacheHit: 0.1, cacheWrite: 2.5, output: 7.5 },
    notes: azureReference,
  },
  'gpt-6.3-astra-healthcare': {
    input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, cacheWrite: 20, output: 60 },
    notes: azureReference,
  },
})
catalog('github-copilot', 'https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing', {
  'claude-fable-5.1': { providerOnly: true, input: 10, cachedInput: 0.25, output: 50, cacheWrite: 12.5 },
  'claude-fable-5.2': { providerOnly: true, input: 8, cachedInput: 0.2, output: 40, cacheWrite: 10 },
  'claude-haiku-4.5': { providerOnly: true, input: 1, cachedInput: 0.1, output: 5, cacheWrite: 1.25 },
  'claude-haiku-5.5': {
    providerOnly: true,
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    cacheWrite: 0.125,
    longContext: { aboveInputTokens: 100000, cacheMiss: 0.5, cacheHit: 0.05, output: 2.5, cacheWrite: 0.625 },
  },
  'claude-opus-4.8': { providerOnly: true, input: 5, cachedInput: 0.5, output: 25, cacheWrite: 6.25 },
  'claude-opus-5.5': { providerOnly: true, input: 4, cachedInput: 0.2, output: 20, cacheWrite: 5 },
  'claude-opus-5.6': { providerOnly: true, input: 4, cachedInput: 0.2, output: 20, cacheWrite: 5 },
  'claude-sonnet-4': { providerOnly: true, input: 3, cachedInput: 0.3, output: 15, cacheWrite: 3.75 },
  'claude-sonnet-4.6': { providerOnly: true, input: 3, cachedInput: 0.3, output: 15, cacheWrite: 3.75 },
  'claude-sonnet-5': { providerOnly: true, input: 2, cachedInput: 0.2, output: 10, cacheWrite: 2.5 },
  'claude-sonnet-5.5': { providerOnly: true, input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  'claude-sonnet-5.6': { providerOnly: true, input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  'gemini-4-carbon': { providerOnly: true, input: 4, cachedInput: 0.2, output: 20 },
  'gemini-4-hydrogen': { providerOnly: true, input: 1.5, cachedInput: 0.075, output: 7.5 },
  'gemini-4-neon': { providerOnly: true, input: 3, cachedInput: 0.15, output: 15 },
  'gemini-helium': { providerOnly: true, input: 1.5, cachedInput: 0.075, output: 7.5 },
  'gpt-5.3-codex': { providerOnly: true, input: 1.75, cachedInput: 0.175, output: 14 },
  'gpt-5.4-nano': { providerOnly: true, input: 0.2, cachedInput: 0.02, output: 1.25 },
  'gpt-5.6-luna': {
    providerOnly: true,
    input: 0.2,
    cachedInput: 0.02,
    output: 1.2,
    cacheWrite: 0.25,
    longContext: { aboveInputTokens: 200000, cacheMiss: 0.4, cacheHit: 0.04, output: 1.8, cacheWrite: 0.5 },
  },
  'gpt-5.6-sol': {
    providerOnly: true,
    input: 4,
    cachedInput: 0.4,
    output: 20,
    cacheWrite: 5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 8, cacheHit: 0.8, output: 30, cacheWrite: 10 },
  },
  'gpt-6-astra': {
    providerOnly: true,
    input: 10,
    cachedInput: 1,
    output: 50,
    cacheWrite: 12.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 20, cacheHit: 2, output: 75, cacheWrite: 25 },
  },
  'gpt-6-luna': {
    providerOnly: true,
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    cacheWrite: 0.125,
    longContext: { aboveInputTokens: 272000, cacheMiss: 0.2, cacheHit: 0.02, output: 0.75, cacheWrite: 0.25 },
  },
  'gpt-6-sol': {
    providerOnly: true,
    input: 2,
    cachedInput: 0.2,
    output: 10,
    cacheWrite: 2.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4, cacheHit: 0.4, output: 15, cacheWrite: 5 },
  },
  'gpt-6.1-sol': {
    providerOnly: true,
    input: 2,
    cachedInput: 0.1,
    output: 10,
    cacheWrite: 2.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4, cacheHit: 0.2, output: 15, cacheWrite: 5 },
  },
  'gpt-6.1-terra': {
    providerOnly: true,
    input: 1,
    cachedInput: 0.05,
    output: 5,
    cacheWrite: 1.25,
    longContext: { aboveInputTokens: 272000, cacheMiss: 2, cacheHit: 0.1, output: 7.5, cacheWrite: 2.5 },
  },
  'gpt-6.2-astra': {
    providerOnly: true,
    input: 8,
    cachedInput: 0.4,
    output: 40,
    cacheWrite: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
  },
  'gpt-6.2-sol': {
    providerOnly: true,
    input: 2,
    cachedInput: 0.1,
    output: 10,
    cacheWrite: 2.5,
    longContext: { aboveInputTokens: 272000, cacheMiss: 4, cacheHit: 0.2, output: 15, cacheWrite: 5 },
  },
  'gpt-6.3-astra': {
    providerOnly: true,
    input: 8,
    cachedInput: 0.4,
    output: 40,
    cacheWrite: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
  },
  'grok-4.5': {
    providerOnly: true,
    input: 2,
    cachedInput: 0.5,
    output: 6,
    longContext: { aboveInputTokens: 200000, cacheMiss: 4, cacheHit: 1, output: 12 },
  },
  'grok-4.7': {
    providerOnly: true,
    input: 2,
    cachedInput: 0.5,
    output: 6,
    longContext: { aboveInputTokens: 200000, cacheMiss: 4, cacheHit: 1, output: 12 },
  },
  'kimi-k3.1-pro': { providerOnly: true, input: 2, cachedInput: 0.2, output: 10 },
  'mai-code-2': {
    providerOnly: true,
    input: 1,
    cachedInput: 0.05,
    output: 5,
    rateHistory: [{ before: "2027-05-17T00:00:00Z", cacheMiss: 0.5, cacheHit: 0.025, output: 2.5 }],
    notes: "Promotional pricing until May 17, 2027. Uses UTC because the price notice gives no time zone.",
  },
  'mai-code-2-flash': {
    providerOnly: true,
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    rateHistory: [{ before: "2027-05-17T00:00:00Z", cacheMiss: 0.05, cacheHit: 0.005, output: 0.25 }],
    notes: "Promotional pricing until May 17, 2027. Uses UTC because the price notice gives no time zone.",
  },
})
for (const provider of ['qwen-token-plan', 'qwen-token-plan-cn']) {
  catalog(provider, 'https://www.alibabacloud.com/help/en/model-studio/model-pricing', {
    'deepseek-v4.1-flash-1214': {
      ...flash1214Regional(), providerOnly: true,
      notes: 'API-equivalent reference for Token Plan. ' + bailianRegional,
    },
  })
}
catalog('minimax-cn', 'https://platform.minimax.cn/docs/pricing/overview', {
  'DeepSeek-Flash': { ...flash1214Cny(), providerOnly: true, currency: 'CNY', billingMode: 'deepseek-peak' },
  'MiniMax-M4-Highspeed': { providerOnly: true, currency: 'CNY', input: 10, cachedInput: 0.6, output: 40 },
})

catalog('baseten', 'https://www.baseten.co/pricing/', {
  'deepseek-ai/DeepSeek-V4.1-Flash-1214': { input: 0.25, cachedInput: 0.005, output: 1 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214-Fast': { input: 0.5, cachedInput: 0.01, output: 2 },
})

catalog('cloudflare-workers-ai', 'https://developers.cloudflare.com/workers-ai/platform/pricing/', {
  '@cf/cloudflare/clef-2': { input: 0.24, output: 0 },
  '@cf/deepseek-ai/deepseek-v4.1-flash-1214': { input: 0.3, cachedInput: 0.006, output: 1.2 },
})

catalog('cloudflare-ai-gateway', 'https://developers.cloudflare.com/ai-gateway/reference/pricing/', {
  'claude-opus-5-6': {
    input: 4,
    cachedInput: 0.2,
    output: 20,
    cacheWrite: 5,
    notes: "Provider inference rates pass through. Unified Billing credit purchase fees and optional Gateway services are separate.",
  },
  'claude-sonnet-5-6': {
    input: 2,
    cachedInput: 0.1,
    output: 10,
    cacheWrite: 2.5,
    notes: "Provider inference rates pass through. Unified Billing credit purchase fees and optional Gateway services are separate.",
  },
  'gpt-6.3-astra': {
    input: 8,
    cachedInput: 0.4,
    output: 40,
    cacheWrite: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
    notes: "Provider inference rates pass through. Unified Billing credit purchase fees and optional Gateway services are separate.",
  },
  'workers-ai/@cf/deepseek-ai/deepseek-v4.1-flash-1214': {
    input: 0.3,
    cachedInput: 0.006,
    output: 1.2,
    notes: "Provider inference rates pass through. Unified Billing credit purchase fees and optional Gateway services are separate.",
  },
})

catalog('fireworks', 'https://fireworks.ai/models/fireworks/ultramarine-1-flash', {
  'accounts/fireworks/models/ultramarine-1-flash': { input: 0.15, cachedInput: 0.03, output: 0.5 },
})

catalog('fireworks', 'https://docs.fireworks.ai/guides/spot-serverless', {
  'accounts/fireworks/routers/minimax-m3p1-flash-spot': {
    input: 0.075,
    cachedInput: 0.0075,
    output: 0.3,
    notes: "Spot pricing is 50% of the MiniMax M3.1 Flash standard price at https://fireworks.ai/models/fireworks/minimax-m3p1-flash.",
  },
})

catalog('fireworks', 'https://pi.dev/api/models', {
  'accounts/fireworks/routers/glm-5p3-flash-ultrafast': {
    input: 0.375,
    cachedInput: 0.075,
    output: 1.25,
    notes: "Pi reference price for this Fireworks router. The standard GLM 5.3 Flash endpoint has a separate rate.",
  },
})

catalog('radius', 'https://pi.dev/api/models', {
  'claude-opus-5-6': { input: 4, cachedInput: 0.2, output: 20, cacheWrite: 5 },
  'claude-sonnet-5-6': { input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  'deepseek-v4.1-flash-1214': { input: 0.15, cachedInput: 0.003, output: 0.6 },
  'gemini-helium': { input: 1.5, cachedInput: 0.075, output: 7.5 },
  'gpt-6.3-astra': {
    input: 8,
    cachedInput: 0.4,
    output: 40,
    cacheWrite: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, cacheHit: 0.8, output: 60, cacheWrite: 20 },
  },
  'mistral-5-flash': { input: 0.105, cachedInput: 0.0125, output: 0.3 },
  'mistral-5-nano': { input: 0.0525, cachedInput: 0.00625, output: 0.15 },
})

catalog('radius', 'https://unpkg.com/@earendil-works/pi-ai@1.11.0/dist/providers/data/radius.json', {
  'gemini-decision-2': { input: 0.1, output: 0, notes: "Classifier rate from the Pi 1.11.0 catalog." },
})

catalog('huggingface', 'https://router.huggingface.co/v1/models', {
  'CohereLabs/c4ai-command-a-03-2025': { input: 2.5, output: 10 },
  'CohereLabs/c4ai-command-r-08-2024': { unpriced: true, notes: "No active Inference Provider quote in the Hugging Face router." },
  'CohereLabs/c4ai-command-r-plus-08-2024': { input: 2.5, output: 10 },
  'CohereLabs/c4ai-command-r7b-12-2024': { input: 0.0375, output: 0.15 },
  'Motif-Technologies/Motif-3': { input: 0.3, cachedInput: 0.06, output: 1.2 },
  'PrimeIntellect/INTELLECT-4': { input: 0.1, cachedInput: 0.01, output: 0.4 },
  'deepseek-ai/DeepSeek-V4.1-Flash-1214': {
    unpriced: true,
    notes: "Rates depend on the selected Inference Provider. Per MTok, Baseten charges $0.25 input, $0.005 cached input and $1 output. Cloudflare charges $0.075, $0.0001 and $0.30 on this router.",
  },
  'meta-models/Muse-Glimmer-1.5-30B': { input: 0.3, cachedInput: 0.04, output: 1.2 },
  'mistralai/NemoChonk-Flash-422B-A24B-Preview': { input: 0.105, cachedInput: 0.0125, output: 0.3 },
  'mistralai/NemoChonk-Nano-95B-A7B-Preview': { input: 0.0525, cachedInput: 0.00625, output: 0.15 },
})

catalog('vercel-ai-gateway', 'https://ai-gateway.vercel.sh/v1/models', {
  'alibaba/qwen4-35b-a3b': { input: 0.06, cachedInput: 0.003, output: 0.36 },
  'amazon/ergo-1.0': {
    input: 1,
    cachedInput: 0.03,
    output: 3,
    cacheWrite: 1.25,
    notes: "Default Vercel AI Gateway quote. Underlying providers may charge different rates.",
  },
  'anthropic/claude-opus-5.6': { input: 4, cachedInput: 0.2, output: 20, cacheWrite: 5 },
  'anthropic/claude-opus-5.6-batch': { input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  'anthropic/claude-sonnet-5.6': { input: 2, cachedInput: 0.1, output: 10, cacheWrite: 2.5 },
  'anthropic/claude-sonnet-5.6-batch': { input: 1, cachedInput: 0.05, output: 5, cacheWrite: 1.25 },
  'deepseek/deepseek-v4.1-flash-1214': {
    input: 0.25,
    cachedInput: 0.005,
    output: 1,
    notes: "Default Vercel AI Gateway quote. Underlying providers may charge different rates.",
  },
  'deepseek/deepseek-v4.1-flash-1214-fast': { input: 0.5, cachedInput: 0.01, output: 2 },
  'deepseek/deepseek-v4.1-flash-1214-ultrafast': { input: 0.375, cachedInput: 0.0075, output: 1.5 },
  'google/gemini-decision-2': { input: 0.1, output: 0 },
  'google/gemini-helium': { input: 1.5, cachedInput: 0.075, output: 7.5 },
  'juice/juice-1': { input: 4, output: 22 },
  'langchain/raven-1': { input: 0, output: 0 },
  'liquid/d1.3-ultra': { input: 0.042, output: 0 },
  'meta/muse-ember-1.1': { input: 0.07, cachedInput: 0.002, output: 0.35 },
  'meta/muse-glimmer-1.5': { input: 0.3, cachedInput: 0.04, output: 1.2 },
  'minimax/minimax-m4': { input: 0.8, cachedInput: 0.05, output: 3.1 },
  'mistral/mistral-5-flash': { input: 0.21, cachedInput: 0.025, output: 0.6 },
  'mistral/mistral-5-nano': { input: 0.105, cachedInput: 0.0125, output: 0.3 },
  'nace-ai/drex-max-v2': { input: 0.04, output: 0 },
  'openai/gpt-6.3-astra': {
    input: 8,
    cachedInput: 0.4,
    output: 40,
    cacheWrite: 10,
    longContext: { aboveInputTokens: 272000, cacheMiss: 16, output: 60, cacheHit: 0.8, cacheWrite: 20 },
  },
  'openai/gpt-6.3-astra-fast': {
    input: 16,
    cachedInput: 0.8,
    output: 80,
    cacheWrite: 20,
    longContext: { aboveInputTokens: 272000, cacheMiss: 32, output: 120, cacheHit: 1.6, cacheWrite: 40 },
  },
  'quiverai/arrow-2.5': { input: 4, cachedInput: 0.4, output: 20, cacheWrite: 5 },
  'quiverai/arrow-2.5-telos': { input: 6, cachedInput: 0.6, output: 30, cacheWrite: 7.5 },
  'recursive/flint-v1.1': { input: 0, output: 0 },
  'reflection/beam-contributor': { input: 0, output: 0 },
  'scaledown/toolcall': { input: 0, output: 0 },
  'subquadratic/subq-savant-1.4': { input: 0.05, cachedInput: 0.005, output: 0.25 },
  'subquadratic/subq-savant-1.5': { input: 0.05, cachedInput: 0.005, output: 0.25 },
  'subquadratic/subq-snap-1.3': { input: 0.02, output: 0 },
  'typesafe-ai/jev-1.16.0': { input: 0.021, output: 0 },
  'upstage/solar-mini-4.5': { input: 0.03, cachedInput: 0.003, output: 0.12 },
  'upstage/solar-pro-4': { input: 0.15, cachedInput: 0.03, output: 0.6 },
  'zai/glm-5.4': {
    input: 1.4,
    cachedInput: 0.18,
    output: 4.4,
    notes: "Default Vercel AI Gateway quote. Underlying providers may charge different rates.",
  },
})

catalog('openrouter', 'https://openrouter.ai/api/v1/models', {
  'particle-ai/particle-1': { input: 0.07, cachedInput: 0.03, output: 0.5 },
  'particle-ai/particle-1:free': { input: 0, output: 0 },
})
for (const provider of ['qwen-token-plan', 'qwen-token-plan-cn']) {
  catalog(provider, 'https://docs.qwencloud.com/models/qwen4-35b-a3b', {
    'qwen4-35b-a3b': {
      providerOnly: true, input: 0.06, cachedInput: 0.003, cacheWrite: 0.075, output: 0.36,
      cny: { cacheMiss: 0.4, cacheHit: 0.02, cacheWrite: 0.5, output: 2.4 },
      notes: 'Token Plan API-equivalent reference with 5-minute writes. ' + bailianRegional,
    },
  })
}
catalog('kimi-coding', 'https://www.kimi.com/code/docs/kimi-code/models.html', {
  'k3.2-flash': { ...structuredClone(DECEMBER_23_PROVIDER_PRICES.moonshot.models['k3.2-flash']), providerOnly: true },
})

catalog('google-ai-ultra', 'https://ai.google.dev/gemini-api/docs/pricing', {
  'gemini-helium': {
    providerOnly: true, input: 1.5, cachedInput: 0.075, output: 7.5,
    notes: 'API-equivalent reference. The Google AI Ultra subscription is billed separately.',
  },
})
catalog('vercel-ai-gateway', 'https://ai-gateway.vercel.sh/v1/models', {
  'alibaba/happywan': { unpriced: true, notes: "Per second at 480p/720p/1080p: $0.05/$0.10/$0.20." },
  'alibaba/happywan-prime': { unpriced: true, notes: "Per second at 480p/720p/1080p: $0.068/$0.14/$0.28." },
  'assemblyai/tts-1.1': { unpriced: true, notes: "$15 per million input characters." },
  'bfl/flux-3.1-image': {
    unpriced: true,
    notes: "Square images at 1024/1536/2048/2560/3584/4096 px cost $0.015/$0.021/$0.03/$0.065/$0.1015/$0.14 each, or $0.0075/$0.012/$0.02/$0.033/$0.0445/$0.055 in fast mode.",
  },
  'bfl/flux-3.1-video': {
    unpriced: true,
    notes: "Per second, the catalog lists $0.06–0.065 at 720p, $0.11–0.115 at 1080p, $0.14–0.15 at 2K and $0.205–0.22 at 4K.",
  },
  'bytedance/seedance-2.6': {
    unpriced: true,
    notes: "Per million video tokens at 720p/1080p/4K: $11.70/$12.80/$5.20 without video input or $7/$7.70/$3.20 with it. Includes video input and output, with minimums by duration.",
  },
  'bytedance/seedance-2.6-flash': {
    unpriced: true,
    notes: "Per million video tokens at 480p/720p/1080p: $4.16/$3.76/$3.36 without video input or $2.56/$2.24/$2 with it. Includes video input and output, with minimums by duration.",
  },
  'deepgram/aura-2': { unpriced: true, notes: "$30 per million input characters." },
  'deepgram/flux-general-en': {
    unpriced: true,
    sourceUrl: 'https://vercel.com/ai-gateway/models/deepgram/flux-general-en',
    notes: '$0.39 per hour of audio. The keyterm add-on costs $0.00002167 per second.',
  },
  'deepgram/flux-general-multi': {
    unpriced: true, sourceUrl: 'https://vercel.com/ai-gateway/models/deepgram/flux-general-multi',
    notes: '$0.47 per hour of audio.',
  },
  'deepgram/flux-tts': { unpriced: true, notes: "$45 per million input characters." },
  'deepgram/nova-3': { unpriced: true, notes: "$0.0000716666 per second of audio. Optional features cost extra." },
  'deepgram/nova-3-medical': { unpriced: true, notes: "$0.0000716666 per second of audio. Optional features cost extra." },
  'fish-audio/s3-pro': {
    input: 0, output: 0, sourceUrl: 'https://vercel.com/ai-gateway/models/fish-audio/s3-pro',
    notes: 'Vercel AI Gateway explicitly lists this speech synthesis route as free.',
  },
  'fish-audio/s3-pro-free': { input: 0, cachedInput: 0, output: 0 },
  'fish-audio/transcribe-2-pro': {
    input: 0, output: 0, sourceUrl: 'https://vercel.com/ai-gateway/models/fish-audio/transcribe-2-pro',
    notes: 'Vercel AI Gateway explicitly lists this transcription route as free.',
  },
  'google/gemini-live-1': {
    unpriced: true,
    notes: "Per MTok: text input $0.75, cached input $0.0375, text output $4.50, audio input $3, audio output $12.",
  },
  'google/gemini-live-duplex-1': { unpriced: true, notes: "Per MTok: input $1.50, cached input $0.075, output $7.50. Realtime sessions add $0.0015 per second." },
  'google/gemini-nano-banana-3': {
    unpriced: true,
    notes: "Per MTok: input $1.50, cached input $0.15, text output $7.50. Images cost $0.0336 each at 512 or 1K, $0.0504 at 2K, $0.1134 at 4K.",
  },
  'google/gemini-transcribe-1': { unpriced: true, notes: "Per MTok: audio or text input $1.25, text output $7.50. Audio input counts required." },
  'google/gemini-transcribe-live-1': { unpriced: true, notes: "$0.0001067 per second of audio." },
  'inworld/inworld-stt-1': { unpriced: true, notes: "$0.0000277777 per second of audio." },
  'inworld/inworld-stt-1.5': { unpriced: true, notes: "$0.0000277777 per second of audio." },
  'inworld/inworld-tts-2': { unpriced: true, notes: "$25 per million input characters." },
  'inworld/inworld-tts-2-flash': { unpriced: true, notes: "$15 per million input characters." },
  'klingai/kling-4.5-preview': { unpriced: true, notes: "$0.066 per second at 480p or $0.246 at 1080p." },
  'meta/muse-image-2.0': { unpriced: true, notes: "$0.01 per image." },
  'meta/muse-realtime-voice-1.0': { unpriced: true, notes: "$0.0003334 per second of realtime session." },
  'meta/muse-video-2.0': { unpriced: true, notes: "$0.08 per second at 720p." },
  'microsoft/mai-transcribe-2.5': { unpriced: true, notes: "$0.00002778 per second of audio." },
  'mistral/voxtral-mini-transcribe-3.1': { unpriced: true, notes: "$0.00005834 per second of audio." },
  'mistral/voxtral-mini-transcribe-realtime-3.1': {
    unpriced: true, sourceUrl: 'https://vercel.com/ai-gateway/models/mistral/voxtral-mini-transcribe-realtime-3.1',
    notes: '$0.48 per hour of audio.',
  },
  'mistral/voxtral-mini-tts-3.1': { unpriced: true, notes: "$13 per million input characters." },
  'mistral/voxtral-small-transcribe-3.1': { unpriced: true, notes: "$0.00006667 per second of audio." },
  'openai/gpt-live-1.2': { unpriced: true, notes: "$0.0008334 per second of realtime session." },
})
