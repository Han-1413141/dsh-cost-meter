# 功能与界面截图

[English](features.en.md) · [返回首页](../README.zh-CN.md)

截图使用示例数据，点击可查看大图。

## 会话与调用明细

输入区、标题栏和每轮费用可独立开关。点击费用进入当前会话的明细，可切换归类占比、矩形分布、父子归属和步骤热力图四种视图；选择调用可展开单价、Token、输入与工具结果。

[计费统计与调用明细](billing-statistics.md#简体中文) · [上下文费用](context-costs-design.md)

[![DeepSeek Harness 桌面端会话，显示账户余额、本轮费用与 Codex 套餐额度](images/conversation-light.png)](images/conversation-light.png)

| 会话费用分布 | 父子代理费用归属 |
| --- | --- |
| [![会话费用分布](images/treemap.png)](images/treemap.png) | [![父子代理费用归属](images/agents.png)](images/agents.png) |

| 步骤费用热力图 | 调用单价与 Token |
| --- | --- |
| [![步骤费用热力图](images/step-costs.png)](images/step-costs.png) | [![调用单价与 Token](images/call-details.png)](images/call-details.png) |

## 统计、预算与导出

今日会话与排行优先展示当前会话名。开启「本会话费用包含子代理」后，两处都会把普通子代理费用归到父会话。Mnemon 空闲复盘按类型汇总，展开可逐次核对。在显示设置的「后台任务的父会话 ID 前缀」中可为其他插件添加规则，每行填写 `前缀=显示名称`，例如 `daily-review-owner-=每日复盘`。

展开「本轮费用」可单独查看本轮子代理的调用和后台任务。后台任务按启动时间归入同一工作区最近开始的主对话轮次，可能并非由该轮触发。最新一轮展开时约每 8 秒更新一次。附加金额只用于面板内的合计，不会重复写入账本。

按日期、渠道和模型筛选费用，查看 API 费用、Plan 等值、缓存命中率、Token 构成及模型排行。预算支持今日、本月、累计和自定义日期，达到阈值时提示。CSV 汇总、CSV 调用明细和 JSON 导出支持单个或全部保留会话的费用记录。

[统计与导出](billing-statistics.md#简体中文) · [计费规则](billing.md)

| 费用概览与预算 | 费用趋势与排行 |
| --- | --- |
| [![费用概览与预算](images/overview.png)](images/overview.png) | [![费用趋势与排行](images/statistics.png)](images/statistics.png) |

| 缓存命中率与模型统计 | 单个会话导出 |
| --- | --- |
| [![缓存命中率与模型统计](images/efficiency.png)](images/efficiency.png) | [![单个会话导出](images/export.png)](images/export.png) |

## 订阅额度与账户余额

套餐卡片显示可用窗口、用量百分比和重置时间；已启用的套餐缺少凭据或查询失败时保留状态及重试入口。支持 Codex / ChatGPT 订阅来源、OpenCode Go、Coding Plan 厂商和 WorkBuddy 积分。CLIProxyAPI 和 Antigravity-Manager 按账号展示额度，自定义余额可配置 HTTP 端点、凭据引用、响应提取规则和控制台链接。

Codex 侧栏的 5h、7d 窗口独立预警。选择紧凑布局时，灰色表示已用额度，右侧彩色表示剩余，竖线表示窗口已过时间。灰色超过竖线表示消耗快于时间进度。没有有效重置时间时不显示时间刻度；悬停可查看详情。数据源提供重置券时，卡片显示可用次数，紧凑布局用 ▽ 标出已知到期位置，悬停可查看香港时间（HKT）和各窗口可提前重置的时长。

**第三方重置预告与预测**（默认关闭，升级后也需手动开启）。在「设置 → 费用 → 显示 → 侧栏 / 输入区 → Codex 额度」开启，两处共用同一个开关。紫色 ◆ 标出 [codex-reset.com](https://codex-reset.com/) 根据有效公告整理的预计截止时间，只出现在覆盖该时间的额度条内。橙色 ▽ 仍表示重置券到期。窄栏、纯文字和输入区仅在悬停时显示详情。点击 ◆ 或提示中的来源可打开网站。

悬停可查看更新时间和未来 24 / 48 小时的预测。优先展示「全局重置或新发重置券」的联合概率。若这组数据缺失或无效，两项一起改用「全局重置」概率。公告信号评分不参与计算。没有有效公告时仍可查看概率。预测由第三方提供，可能延迟或误报，不保证个人账号重置，请以账户实际额度为准。参见[预测方法](https://codex-reset.com/forecast-method)。

仅在开启预告并显示 Codex 额度时，宿主才会匿名 GET [预测接口](https://codex-reset.com/api/forecast)，不跟随重定向。网站能看到请求 IP 和插件名称、版本、上游链接，不会收到账号、Cookie、密钥、额度或账本。两个位置共享缓存，约每 10 分钟检查一次，限流时延后重试。请求超过 8 秒、数据异常或距更新已满 30 分钟时隐藏预告。

智谱 GLM Coding Plan 的默认账号可直接使用 DSH 为 `zai-coding-cn` 保存的 `ZAI_CODING_CN_API_KEY`，该密钥仅用于 `open.bigmodel.cn`。已有的 `ZAI_API_KEY` 优先。若各接口均拒绝该密钥，插件会尝试国内凭据并在成功后注明来源。单独添加的查询账号只使用自己的密钥。

[厂商与凭据要求](model-and-plan-adaptation.md) · [余额凭据](balance-credentials.md) · [自定义余额](custom-balance-sources.md) · [网关配置](cliproxyapi-quota.md) · [SuperGrok](supergrok-quota.md)

| 套餐额度窗口 | Codex / ChatGPT 来源 |
| --- | --- |
| [![套餐额度窗口](images/quotas.png)](images/quotas.png) | [![Codex / ChatGPT 来源](images/codex-quota.png)](images/codex-quota.png) |

| 网关多账号额度 | 自定义余额配置 |
| --- | --- |
| [![网关多账号额度](images/gateway.png)](images/gateway.png) | [![自定义余额配置](images/custom-balance.png)](images/custom-balance.png) |

## 模型价格与峰谷提醒

模型目录按厂商分类，支持自动匹配、手动映射和自定义价格。基础价、峰价、谷价分别设置单价与倍率；渠道可自定义峰时段和假日。时段条显示当前价格档位与倒计时，切换前可弹窗并发送系统通知。DeepSeek 官方同步和 OpenRouter 目录更新保留各自的来源。

[自定义价格](custom-model-prices.md) · [渠道峰谷时段](provider-peak-schedules.md) · [峰谷提醒](peak-alert.md) · [OpenRouter 目录](openrouter-prices.md)

| 模型匹配与价格入口 | 峰谷规则与提醒设置 |
| --- | --- |
| [![模型匹配与价格入口](images/model-pricing.png)](images/model-pricing.png) | [![峰谷规则与提醒设置](images/peak-pricing.png)](images/peak-pricing.png) |

## 历史用量与存储

用量页提供 Token 热图、历史日账单、模型统计和套餐每 1% 额度及整个额度窗口对应的 Token 数与等值金额估算。可导入安装前的会话记录，配置保留天数并预览清理范围。支持 JSONL 与 better-session 的 SQLite 会话后端，以及外部工具的只读用量快照。修改价格保留原历史金额，主动重定价需要确认并保存备份。

[套餐统计](token-plan-stats.md) · [保留与清理](pricing-history-storage.md) · [历史重定价](model-history-repricing.md) · [SQLite 会话](better-session.md) · [外部用量](external-usage.md)

| Token 热图与历史 | 套餐用量估算 |
| --- | --- |
| [![Token 热图与历史](images/usage.png)](images/usage.png) | [![套餐用量估算](images/plan-statistics.png)](images/plan-statistics.png) |

## 本地模型费用折算

可选“本地节省”卡片按渠道前缀筛选模型，用当前参考 API 单价展示今日、本周、本月和累计金额。展开可查看各模型的 Token 与折算金额；参考模型和价格档位在显示页设置。[配置说明](local-savings.md)

## 显示、主题与手机端

显示页提供交互预览，可点击调整侧栏、输入区、每轮费用、额度横条及右下角浮层，并在侧栏预览中拖动排序。可选择标准、合并、紧凑或简洁布局，分别隐藏金额组件，调整币种、汇率和语言。支持浅色、深色及手机窄屏布局。

[显示设置](display-settings.md) · [侧栏布局](sidebar-simple.md) · [汇率](exchange-rates.md)

| 交互预览与侧栏设置 | 深色费用概览 |
| --- | --- |
| [![交互预览与侧栏设置](images/display.png)](images/display.png) | [![深色费用概览](images/overview-dark.png)](images/overview-dark.png) |

| 英文界面 |
| --- |
| [![英文界面](images/overview-en.png)](images/overview-en.png) |

<p align="center">
  <img src="images/mobile-overview.png" width="260" alt="Mobile overview">
  <img src="images/mobile-details.png" width="260" alt="Mobile cost details">
</p>
