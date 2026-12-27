# 2026 年 12 月模型价格核对

## 12 月 27 日新增 TokenRiver 参考价

[TokenRiver（词元之河）](https://tokenriver.cn/) 是第三方 API 网关。此次新增 `deepseek-v4.1-flash-1214`，价格表共覆盖 46 个渠道、1,064 个渠道与模型组合。折扣采用[团队成员在 #746 披露的费率](https://github.com/Han-1413141/dsh-cost-meter/issues/746)，实际扣费以网关账单和账号协议为准。

| 每百万 Token，人民币 | 未命中输入 | 缓存读取 | 输出 |
| --- | ---: | ---: | ---: |
| 零售 3.5 折 · 空闲 | 0.35 | 0.007 | 1.40 |
| 零售 3.5 折 · 高峰 | 0.70 | 0.014 | 2.80 |
| 协议 3.2 折 · 空闲 | 0.32 | 0.0064 | 1.28 |
| 协议 3.2 折 · 高峰 | 0.64 | 0.0128 | 2.56 |

默认按零售价估算。已获 3.2 折的用户可在「设置 → 费用 → 价格 → 参考价格表」搜索「词元之河」，点开该模型，选择「协议 3.2 折」。按钮会将各档统一倍率从 0.35 改为 0.32。启用独立倍率时，沿用各项自定倍率。导出价表中的原价须乘一次 `multiplier`，界面汇总已包含折扣。

DSH 上报渠道 ID 为 `tokenriver`、`llm-tokenriver` 或主机名 `api.tokenriver.cn` 时可直接匹配。使用其他渠道 ID 时，在「价格 → 模型定价」找到对应模型，点击「设置价格 → 价格表」，指定 `tokenriver · deepseek-v4.1-flash-1214`。升级时，如果 TokenRiver 表中已手填该模型的报价，或自动匹配已能命中手填的不带日期的 Flash 报价，插件会保留该报价。只有内置预设提供折扣按钮和主机名别名。已有的自定义价格和历史金额保持不变。

默认沿用 [DeepSeek 峰谷时段](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。北京时间周一至周五 09:00–12:00、14:00–18:00 按高峰价，周末和中国公众假期全天按空闲价。默认日历已按[国务院办公厅公布的 2027 年安排](https://gaj.wuhan.gov.cn/jmzx/gwyxx/202611/t20261106_2875651.html)补齐。升级时只扩展原有默认表，手动清空或另行指定的假期表保持不变。

## 12 月 23 日价格快照

截至 2026 年 12 月 23 日，[第三方价格表](provider-pricing.json) 覆盖 45 个渠道的 1,063 个「渠道＋模型 ID」组合，不含 DeepSeek 官方主表。与 v1.9.121 相比，新增 486 条，更新 7 条。新增条目中，342 条可以自动计费（含渠道明确标为免费的 20 条），另有 144 条在价格卡片中列出计费单位、适用条件或缺少报价的原因。

## Kimi K3.2 Flash

在「设置 → 价格 → 参考价格表」中搜索 `Kimi K3.2Flash` 或 `kimi-k3.2-flash`。Moonshot 官方 API 每百万 Token 单价如下。

| 币种 | 未命中输入 | 缓存读取 | 写入 5 分钟 | 写入 1 小时 | 输出 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [人民币](https://www.kimi.com/resources/kimi-k3-2-flash-pricing) | 2 | 0.04 | 2 | 4 | 8 |
| [美元](https://platform.kimi.ai/docs/pricing/chat) | 0.30 | 0.006 | 0.30 | 0.60 | 1.20 |

默认采用 5 分钟写入费率。使用一小时缓存时，可在价格卡中修改缓存写入单价。按官方页面，API 开通需联系销售。[Kimi Code](https://www.kimi.com/code/docs/kimi-code/models.html) 的 `k3.2-flash` 按官方价估算等值用量，订阅额度单列。OpenCode Go、OpenDesign 采用各自的报价。

## 对照范围

从上游目录独立摘取 [ID 清单](../test/fixtures/model-ids-2026-12-23.json)。渠道之间有重叠，表内各行不能直接相加作为新增数量。核对结果仅覆盖下列目录、时间和各厂商公开发布页。私有部署、按合同议价的渠道和来源未公布的模型无法据此核实。

| 目录 | 核对范围 | 收录 / 应有 | 可直接计费 |
| --- | --- | ---: | ---: |
| [Pi AI 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-ai/v/1.11.0) | 相对 1.10.0 新增的渠道与模型组合 | 142 / 142 | 138 |
| [Pi 在线目录](https://pi.dev/api/models) | 相对 1.11.0 的补充 | 22 / 22 | 21 |
| [OpenCode Go](https://opencode.ai/zen/go/v1/models) | 全部在线条目 | 41 / 41 | 41 |
| [OpenCode Zen](https://opencode.ai/zen/v1/models) | 全部在线条目 | 146 / 146 | 113 |
| [OpenDesign](https://amr-api.open-design.ai/api/v1/public/model-prices) | 全部公开报价 | 62 / 62 | 62 |
| [OpenRouter](https://openrouter.ai/api/v1/models?output_modalities=all) | 12 月 1 日起创建，含音视频、图像和变体 | 91 / 91 | 51 |
| [Vercel AI Gateway](https://ai-gateway.vercel.sh/v1/models) | 12 月 1 日起发布 | 68 / 68 | 36 |
| [阿里云百炼](https://help.aliyun.com/zh/model-studio/model-pricing) | 12 月模型更新清单 | 36 / 36 | 19 |
| [火山方舟](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh) | 12 月带日期的新增版本 | 7 / 7 | 4 |

直接渠道优先用厂商标准价。部分渠道提供参考价或等值费用，实际费用取决于路由、区域、折扣和套餐。各条目的 `sourceUrl`、`checkedAt` 和 `notes` 记录报价来源、核验日期与适用范围。

## 需要额外计量或报价的条目

- 音视频、图片、按次计费和多种输出单价并存的模型按原始计费单位显示说明。只有文本 Token 数时，保留未定价状态。例如 [Lyria 4](https://openrouter.ai/google/lyria-4) 按完整歌曲计费，[Flux General 英文版](https://vercel.com/ai-gateway/models/deepgram/flux-general-en) 按音频小时计费。
- [Hugging Face 路由](https://router.huggingface.co/v1/models) 的 `CohereLabs/c4ai-command-r-08-2024` 缺少活跃报价，`deepseek-ai/DeepSeek-V4.1-Flash-1214` 有多个服务商价格。后者在说明中列出不同服务商的单价示例。已知实际服务商时可手动指定价格。
- [LongCat-2.6-Flash-Preview](https://longcat.ai/platform/docs/api-pay-as-you-go) 缺少独立的按量付费单价。[豆包 Seed World 预览版](https://console.volcengine.com/ark/region%3Acn-beijing/docs/model-release-announcement) 处于邀测阶段，公开目录未给出可供计费的单价。两项都保留在目录中。

## 回归检查

在仓库根目录运行 `node test/december-23-pricing.mjs`，按精确和自动两种匹配方式对照前后端，检查美元、人民币、峰谷价、已有路由、用户改价和旧账本迁移。测试使用离线清单，覆盖当日快照。重新抓取上游价格时须复核按时间、地区、服务商和输入长度区分的档位。

存量账本仅在升级时补入新条目。保留用户自定单价、手动移除的原有条目与历史金额。OpenRouter 和 OpenDesign 自动同步保留历史档位，重新计算历史费用仍需显式触发。
