# 模型接入与额度凭据

在接入面板选择服务商、地区和套餐，核对页面显示的地址。勾选预设模型，或从服务商控制台复制完整的模型 ID 手动添加。保留大小写、斜杠、版本号和服务商前缀，例如 `cline-pass/glm-5.3`。同一品牌的不同入口可能分别扣套餐额度和账户余额。接入后，在 DSH 对话中选择对应服务商下的模型。

设置保存成功只表示模型已写入 DSH。实际可用范围由账号、地区、密钥权限和套餐决定。部分服务不提供模型清单，部分返回的是全站目录。获取列表失败时仍可用预设或手动填写。接入不会改变已有账单和计费分类，需要核对统计时请查看[套餐计费说明](https://github.com/Han-1413141/dsh-cost-meter/blob/master/docs/token-plan-stats.md)。

## 额度和模型能否使用同一把密钥

仅下列入口可复用当前额度账号的指定 API Key。插件不会通过额度页面的登录状态推断推理权限。额度账号的环境变量、默认账号与命名账号规则见[多账号说明](https://github.com/Han-1413141/dsh-cost-meter/blob/master/docs/query-accounts.md)。

| 接入入口 | 默认额度凭据 | 使用条件与服务商说明 |
| --- | --- | --- |
| [DeepSeek](https://api-docs.deepseek.com/quick_start/pricing/) | `DEEPSEEK_BALANCE_API_KEY` | 使用开放平台 API Key。[余额接口](https://api-docs.deepseek.com/api/get-user-balance)与模型接口均指向 `api.deepseek.com`。 |
| [OpenCode Go](https://opencode.ai/docs/console/go/) | `OPENCODE_GO_API_KEY` | 使用个人 API Key。Go 要求按对话发送会话标识，需使用支持该行为的 DSH 内置提供商。[模型清单](https://opencode.ai/inference/go/v1/models)与[推理地址](https://opencode.ai/docs/console/gateways)不同。 |
| [Kimi Code 中国站](https://www.kimi.com/code/docs/en/kimi-code/models.html) | `KIMI_CODING_API_KEY` | 使用 `sk-kimi-` 订阅密钥。国际站、[Moonshot 按量 API](https://www.kimi.ai/zh-hans/resources/model-api)分别填写对应站点的密钥。 |
| [硅基流动中国站](https://docs.siliconflow.cn/docs/api/chat-completions-post) | `SILICONFLOW_API_KEY` | 模型 ID 带厂商前缀。国际站另填密钥，参见[国际站接入示例](https://www.siliconflow.com/blog/deepseek-v4-pro-0813-now-live-on-siliconflow-enhanced-agent-capabilities-for-production-workflows)。 |
| [Ollama Cloud](https://docs.ollama.com/quickstart) | `OLLAMA_API_KEY` | 使用 [Ollama 云端模型名](https://ollama.com/v1/models)，如 `gemma4:31b`。 |
| [OpenKodo](https://github.com/OpenKodo/openkodo/blob/main/README.md) | `OPENKODO_API_KEY` | 使用厂商仓库公布的 `api.openkodo.dev` 域名，与本插件额度查询一致。按套餐选择 [Responses 模型](https://api.openkodo.dev/v1/models)。 |
| [ClinePass](https://docs.cline.bot/getting-started/clinepass) | `CLINE_PASS_API_KEY` | 选择带 `cline-pass/` 前缀的套餐模型。普通 Cline 模型可能按量收费。 |

## 需要独立模型密钥的入口

**ModelGo 是项目赞助商。** [余额查询](https://modelgo.ai/docs/public-api/balance)使用 `mgpat_` 个人访问令牌。接入时请在目标租户的 [ModelGo 控制台](https://console.modelgo.ai/)另建模型 API Key。用[模型广场](https://modelgo.ai/models)列出的逻辑模型名，例如 `deepseek-flash`、`gpt-6.3-astra`、`claude-sonnet-5.6`。本预设使用 [Chat Completions](https://modelgo.ai/docs/models/text/chat-completions)，地址为 `https://api.modelgo.ai/v1`。可用模型随密钥权限变化，详见[首次调用](https://modelgo.ai/docs/quickstart/quickstart)。

| 服务商 | 如何选择 |
| --- | --- |
| [OpenDesign Router](https://router.open-design.ai/models/deepseek-v4-1-flash/) | 使用工作区的模型 API Key。Control Key 和登录 Cookie 仅用于额度功能。 |
| [OpenRouter](https://openrouter.ai/docs/api_reference/limits) | 额度查询可能使用管理密钥。模型接入单独填写普通推理密钥，模型名见[官方目录](https://openrouter.ai/api/v1/models)。 |
| 智谱、Z.ai | 先选[中国站](https://zcode.z.ai/cn/docs/configuration)或[国际站](https://docs.z.ai/api-reference/introduction)，再选 Coding Plan 或[通用 API](https://docs.z.ai/guides/overview/quick-start)。订阅地址含 `/coding/`。 |
| MiniMax | 使用[中国站](https://platform.minimax.cn/docs/guides/text-generation)或[国际站](https://platform.minimax.io/docs/guides/text-generation)对应的密钥。套餐入口使用 Messages，按量入口使用 Chat Completions。实际扣费取决于密钥和模型权限。 |
| 千问、阿里云百炼 | [千问北京](https://platform.qianwenai.com/docs/developer-guides/clients-and-developer-tools/deepseek-harness)与 [QwenCloud 新加坡](https://docs.qwencloud.com/token-plan/best-practices/integration-overview)各有个人版、团队版和按量入口。[百炼 Token Plan](https://help.aliyun.com/zh/model-studio/use-chat-client-or-development-tool/)使用 `sk-sp-` 密钥。[百炼按量 API](https://help.aliyun.com/zh/model-studio/get-api-key)使用北京地域 API Key。RAM AccessKey 和 CLI 登录信息不能用于这里。 |
| [SCNet](https://www2.scnet.cn/ac/openapi/doc/2.0/moduleapi/plans/token-plan.html) | 仅用 `sk-tp-` 开头的 Token Plan 密钥。通用密钥可能产生按量费用。 |
| 火山方舟 | [Coding Plan](https://docs.volcengine.com/docs/ark/coding-plan-personal-ai-codex?lang=zh)、[Agent Plan](https://docs.volcengine.com/docs/ark/agent-plan-personal-other-tools?lang=zh)、[按量 API](https://docs.volcengine.com/docs/ark/text-generation)分别使用对应 API Key。按量调用可填写推理接入点 ID。不要填写云账号 AK/SK。 |
| 百度千帆 | [Token Plan 个人版](https://cloud.baidu.com/doc/qianfan/s/jmrad57oj)和[按量 API](https://cloud.baidu.com/doc/qianfan-api/s/wmwbl48n4)地址不同。控制台 Cookie 仅用于额度查询。 |
| 小米 MiMo | [Token Plan](https://mimo.mi.com/platform/docs/zh-CN/tokenplan/subscription)按密钥所属集群选择中国、新加坡或欧洲。[通用 API](https://mimo.mi.com/models/en-US/mimo-v2.6-flash)使用按量密钥。 |
| 腾讯混元 | 按[腾讯云迁移说明](https://cloud.tencent.com/document/product/1823/131382)使用 TokenHub API Key。订阅选择 [Token Plan](https://cloud.tencent.com/document/product/1823/130119)，并按[套餐模型表](https://cloud.tencent.com/document/product/1823/133811)填写小写 ID。 |
| 阶跃星辰 | [中国站 API](https://platform.stepfun.com/docs/zh/api-reference/chat/chat-completion-create)、[国际站 API](https://platform.stepfun.ai/docs/en/api-reference/chat/chat-completion-create)与[中国站 Step Plan](https://platform.stepfun.com/docs/zh/step-plan/overview)分别选择。 |
| [TokenPlus](https://www.tokenplus.cn/docs/usercases/use-tokenplus-in-dsh)、[基元律动](https://tokenrhythm.studio/docs/api-integration)、[Fireworks AI](https://docs.fireworks.ai/getting-started/quickstart) | 使用各平台模型 API Key。插件不复用网页登录、账号密码或自定义余额请求头。 |

## 其他通用 API

下表列出预设使用的协议。账号已有的聊天订阅、组织管理密钥和云服务账号凭据不能代替模型 API Key。

| 协议 | 官方资料 |
| --- | --- |
| OpenAI Responses | [OpenAI API](https://developers.openai.com/api/docs/models/gpt-6.3-astra)、[xAI](https://docs.x.ai/developers/rest-api-reference/inference/responses) |
| Anthropic Messages | [Claude API](https://platform.claude.com/docs/en/models/sonnet-5-6/overview)，独立于 Claude Pro/Max 订阅 |
| Gemini API | [Google AI Studio](https://aistudio.google.com/apikey) 签发的 Gemini API Key。填写[模型代码](https://ai.google.dev/gemini-api/docs/models)，省略 `models/`。 |
| OpenAI Chat Completions | [Groq](https://console.groq.com/docs/openai)、[Mistral](https://docs.mistral.ai/api/endpoint/chat)、[Together AI](https://docs.together.ai/docs/serverless/models)、[Cerebras](https://inference-docs.cerebras.ai/api-reference/models/list-models)、[NVIDIA NIM](https://build.nvidia.com/moonshotai/kimi-k3_1-pro/apireference) |

[CommandCode](https://github.com/Han-1413141/dsh-cost-meter/blob/master/docs/commandcode-provider.md) 需使用费用插件的专用接入页面。Factory、WorkBuddy、Trae 等的额度卡仍用于查询。自定义余额地址、网关管理地址和登录凭据不会自动变成模型配置。

预设地址、协议和模型 ID 见[内置目录](lib/index.js)。2026-12-27 依据厂商文档、公开模型清单和 DSH 内置目录核对，未使用付费账号逐个调用推理接口。
