# 功能与界面截图

[English](features.en.md) · [返回首页](../README.zh-CN.md)

截图使用示例数据，点击可查看大图。

## 会话与调用明细

查看「费用」中的「本会话」「今日汇总」或「累计汇总」时，底部消息输入区自动隐藏，图表和明细可用到窗口底部。切回对话即可继续编辑原草稿。待审批、待确认的计划和待回答的问题仍会显示。

输入区、标题栏和每轮费用可独立开关。点击费用进入当前会话的明细，可切换归类占比、矩形分布、父子归属和步骤热力图四种视图；选择调用可展开单价、Token、输入与工具结果。

支持会话页签的宿主可直接打开「费用」。页面同时显示会话用量、费用类型、输入与输出、调用趋势、成员归属和明细。「费用类型构成」可在卡片内切换归类占比、父子归属和步骤热力图。点热力图色块可在卡片内查看步骤详情，按 Esc 返回。「逐次调用」中可查看模型和供应商。「矩形分布」与费用明细共用图表，默认按用途展示各类已知费用的占比。点分组标题可放大该组，点彩色矩形可筛选下方的逐步费用。切到「按代理」后，点成员标题可查看该成员的用途分布。右上角可放大整张图。「费用归属」只计各自的费用。有调用记录的成员达到 4 个时，面板自动占满一行，主会话和成员合计并列显示。成员按自身费用从高到低分栏排列，点名称可筛选该成员的步骤。「父子归属」包含下级。顶部「计入子代理」与输入框下方的会话费用共用设置，已入账金额不变。

「本会话」与原费用明细共用计费口径。可选择 API 费用、Plan 等值或合计。调用趋势一次显示所选口径下的全部调用，切换费用、Token 或命中率可查看对应曲线。聚焦图表后用方向键、Home 和 End 定位，按 Enter 打开详情。少数峰值过高时可在线性与平方根刻度之间切换。向下滚动可连续浏览多行明细，翻页不改变曲线。点步骤或调用先看用量与单价，点「查看调用内容」再加载内容。图表按可回放的调用日志统计，缺价时标注已知费用或未定价，费用占比按已知金额计算。导出保留两种费用。

**今日汇总**展示今天截至目前的用量，旁边列出与昨日全天的差额、昨日值和前 7 个自然日的均值。查看对比柱不会改变今天的排行和导出范围。

**累计汇总**默认覆盖账本保留的全部日期。记录较长时可切到近 7 天或近 30 天。图旁列出单日最高值和日期、日均值及有调用的天数。点柱子可查看对应日期或区间。

两页都能切换费用、调用次数和 Token 趋势。点模型筛选，再点对话查看明细。切换计费口径时保留筛选。API 费用和按 API 单价折算的 Plan 等值单独列出，合计包含两者。调用次数和 Token 涵盖全部计费口径。

在「费用归属」下方可切换「逐步费用」「逐次调用」「按轮次」和「按类型」。点击成员名称只筛选逐步费用。

[本会话与按轮次明细](screenshots/billing-tab-zh.png) · [今日汇总](screenshots/billing-today-zh.png) · [累计汇总](screenshots/billing-summary-zh.png) · [计费统计与调用明细](billing-statistics.md#简体中文) · [上下文费用](context-costs-design.md)

[![DeepSeek Harness 桌面端会话，显示账户余额、本轮费用与 Codex 套餐额度](images/conversation-light.png)](images/conversation-light.png)

| 会话费用分布 | 父子代理费用归属 |
| --- | --- |
| [![会话费用分布](images/treemap.png)](images/treemap.png) | [![父子代理费用归属](images/agents.png)](images/agents.png) |

| 步骤费用热力图 | 调用单价与 Token |
| --- | --- |
| [![步骤费用热力图](images/step-costs.png)](images/step-costs.png) | [![调用单价与 Token](images/call-details.png)](images/call-details.png) |

## 统计、预算与导出

今日会话与排行优先展示当前会话名。开启「本会话费用包含子代理」后，两处都会把普通子代理费用归到父会话。Mnemon 空闲复盘按类型汇总，展开可逐次核对。在显示设置的「后台任务的父会话 ID 前缀」中可为其他插件添加规则，每行填写 `前缀=显示名称`，例如 `daily-review-owner-=每日复盘`。

「本会话费用包含子代理」在新安装和首次升级时统一开启，即使原来已关闭。此后会保留你的选择。「本轮费用」合计主对话和本轮起止时间内的子代理调用，含多级子代理。在会话「费用」页点击「已含子代理」即可关闭，本轮金额随即只显示主对话费用，展开仍可查看另计的子代理明细。切换开关不会重复记账。

后台自治任务只在展开后单列，始终不计入本轮费用。任务按启动时间归入同一工作区最近开始的主对话轮次，可能并非由该轮触发。最新一轮展开时约每 8 秒更新一次。

按日期、渠道和模型筛选费用，查看 API 费用、Plan 等值、缓存命中率、Token 构成及模型排行。预算支持今日、本月、累计和自定义日期，达到阈值时提示。CSV 汇总、CSV 调用明细和 JSON 导出支持单个或全部保留会话的费用记录。

[统计与导出](billing-statistics.md#简体中文) · [计费规则](billing.md)

| 费用概览与预算 | 费用趋势与排行 |
| --- | --- |
| [![费用概览与预算](images/overview.png)](images/overview.png) | [![费用趋势与排行](images/statistics.png)](images/statistics.png) |

| 缓存命中率与模型统计 | 单个会话导出 |
| --- | --- |
| [![缓存命中率与模型统计](images/efficiency.png)](images/efficiency.png) | [![单个会话导出](images/export.png)](images/export.png) |

## 订阅额度与账户余额

在「设置 → 费用 → 额度」开启「额度查询」，对应的[额度卡片](images/quota-cards-zh.png)会自动展开，关闭时自动收起。点击蓝色箭头或渠道名称也能展开或收起设置，不会改变查询开关。

套餐卡片显示可用窗口、用量百分比和重置时间；已启用的套餐缺少凭据或查询失败时保留状态及重试入口。支持 Codex / ChatGPT 订阅来源、OpenCode Go、Coding Plan 厂商和 WorkBuddy 积分。CLIProxyAPI 和 Antigravity-Manager 按账号展示额度，自定义余额可配置 HTTP 端点、凭据引用、响应提取规则和控制台链接。

Codex 侧栏的 5h、7d 窗口独立预警。选择紧凑布局时，灰色表示已用额度，右侧彩色表示剩余，竖线表示窗口已过时间。灰色超过竖线表示消耗快于时间进度。没有有效重置时间时不显示时间刻度；悬停可查看详情。数据源提供重置券时，卡片显示可用次数，紧凑布局用 ▽ 标出已知到期位置，悬停可查看香港时间（HKT）和各窗口可提前重置的时长。

### Codex 重置提醒与用券建议

在「设置 → 费用 → 显示 → 侧栏 / 输入区 → Codex 额度」管理两处共用的开关。Codex 额度查询仍需手动启用。启用后，新装和升级用户的**全局重置和发券提醒默认开启**。首次弹窗可保留或关闭提醒，也可点「详细设置」直接修改以下三项。

| 选项 | 默认 | 何时显示 |
| --- | --- | --- |
| 全局重置和发券提醒 | 开 | 有明确时间且多处信息一致的高可信预告、近两小时内的全局重置记录或可靠发券消息。概率上升不会触发弹窗。 |
| 第三方重置预告与预测 | 关 | 紫色 ◆ 标出落在当前窗口内的预告截止时间。▽ 仍指券到期。窄栏、纯文字和输入区可悬停看详情。 |
| 重置券到期前 24 小时提醒 | 关 | 已知最早到期时间，且剩余不超过 24 小时。只用本地额度数据。 |

**什么时候用券**　先看哪个窗口会用尽。比如 5 小时额度已过 2 小时、用了 80%，按本期均速约半小时后会受限。如果届时仍要继续，可考虑优先用最早到期的券。如果很快自然恢复，或者有高可信的全局重置预告，能等就先留券。余量充足时可提前做计划内的任务。全局重置只恢复适用的额度，余量不会累加。发券本身不恢复额度。能否用券、覆盖哪些窗口和实际到账情况以账户为准，详见 [OpenAI 的重置规则](https://help.openai.com/en/articles/20001498-how-resets-work-in-codex)。

建议只用当前窗口和内存中最近最多六次读数。连续消耗加快时，另按最近 10 至 30 分钟的变化估算未来 90 分钟内的短缺风险。切换来源、换期、用量回落或长时间中断会丢弃旧趋势。样本不足时不推算具体耗尽时间。插件不会自动用券或改动计费。

**如何看预告**　[第三方跟踪站 codex-reset.com](https://codex-reset.com/) 可能延迟或误报。只有时间、类型等字段可核对，且公告信号分至少 85，才会弹出带截止时间的预告。这个分数与未来 24 / 48 小时的预测概率分开。悬停按可用数据分别列出「全局重置或新发券」和「仅全局重置」，每组独立校验。点击 ◆ 或来源可访问网站。

**查询与隐私**　仅当前台显示有效的 Codex 额度，且前两项至少开启一项时，宿主才向固定的[预测接口](https://codex-reset.com/api/forecast)匿名查询。提醒打开时约每分钟检查一次，每约 10 分钟用一次[公告流](https://codex-reset.com/api/feed)核对发券等记录，替代当次预测查询。只开预测时通常每 10 分钟查一次，网站指定更短有效期时会提前刷新，最快每分钟一次。所有位置共享请求和缓存，限流时退避。网络请求超时为 12 秒，以网站指定的失效时间为准，最长保留 30 分钟。关闭前两项即停止外部查询。弹窗只在应用内出现，关闭应用后不在后台运行。

网站可见请求 IP、插件名、版本和项目链接。请求不携带账号、Cookie、密钥、实际额度、会话或账本，也不跟随重定向。浏览器仅保存最近 24 个提醒的类型和时间用于去重。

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
