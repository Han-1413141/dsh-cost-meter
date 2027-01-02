# dsh-cost-meter 版本更新历史

## v1.9.157(2027-01-02)—— 修复部分调用缺少回执或价格时今日综合单价消失的问题

- 只要已知费用和对应的 Token 数都大于零，费用页和概览就能显示今日综合单价。侧栏开启「综合单价」后也会显示。数据可能不全时，单价前会显示「≈」。[更新说明](release-notes/v1.9.157.md)

## v1.9.156(2027-01-01)—— 修复 macOS 进程号复用后账本持续忙碌

- 在 macOS 上，异常退出后即使旧进程号被复用，也能通过启动时间识别残留锁。兼容旧版锁和本机名称末尾的 `.local` 变化。
- Desktop 和 Web 等待账本时异步查询进程。真实写入者继续持锁，无法核实归属时也保留锁。[更新说明](release-notes/v1.9.156.md)

## v1.9.155(2027-01-01)—— 修复并发搜图和网页抓取漏记费用

- 自定义工具中一路请求先失败时，其他请求仍可继续。成功返回非空结果的官方搜索和抓取请求各计一次，费用写入发起会话。
- 修复文本搜索缺少发起人信息时只计入日总额的问题，并改善与其他网络插件的兼容性。[更新说明](release-notes/v1.9.155.md)

## v1.9.154(2027-01-01)—— 适配 DSH 0.4.1-alpha.2 的图片搜索和会话删除

- 直接调用 DSH 图片搜索时，按成功返回非空结果的 Search API 请求次数记账。一条请求返回多张图片只计一次。
- 扫描历史时跳过待清理的会话目录，保留账本中已有的费用。[更新说明](release-notes/v1.9.154.md)

## v1.9.153(2027-01-01)—— Qoder2API 账号积分与共享池

- 在「费用 → 额度」添加 Qoder2API，查看网关缓存的积分。侧栏可用鼠标或键盘切换账号，组织共享池与个人合计分开显示。
- 验证 Codex Subscription 3.7.4 和 Codex Connect 0.2.0-alpha.29。发布时核对 npm 包的 Git 提交号与 SHA-512。[更新说明](release-notes/v1.9.153.md)

## v1.9.152（2027-01-01）—— 费用设置页脚新增 GitHub Star 入口

- 关闭交流群提示后，费用设置页脚会同时显示「交流与反馈」和「点个 Star」。两个链接可用 Tab 键切换，窄屏下自动换行。
- 更新 dshq 工作流，修复代金券样例跨年失效和额度设置测试读取旧界面状态的问题。[更新说明](release-notes/v1.9.152.md)

## v1.9.151（2026-12-31）—— 额度接入简化、Codex 模型接入与费用页体验改进

- 在「费用 → 额度」搜索套餐，复用已有凭据或按提示保存并启用。支持的账号查到额度后可选模型接入，默认模型保持不变。
- Codex 支持 DSH 原生 pi-ai 登录。原生 `openai-codex` 线路默认按订阅统计，保留手动设置。账户管理令牌和 Cookie 仅用于查询。
- 精简套餐和设置说明。合入 [#813](https://github.com/Han-1413141/dsh-cost-meter/pull/813) 的改进，修复窗口恢复时项目金额闪动、嵌套列表滚动受阻等问题，统一展开箭头并减少重复读取。详见[更新说明](release-notes/v1.9.151.md)。

## v1.9.150（2026-12-31）—— 费用趋势交互、设置切页提速与多窗口计费修复

- 计费统计先显示完整汇总和趋势，后补会话排行与标题。可直接在图表上查看金额、调用次数和用量，点「查看明细」再进入对应日期范围。
- 显示页复用预览并释放旧样式，额度和用量明细按需加载。离线 Chrome 对照中，回访显示页的中位耗时从 32.6 降至 15.9 毫秒，当日 1,000 个会话时返回概览从 90.8 降至 9.5 毫秒。
- 原生搜索覆盖计数改为异步写入，减少慢盘阻塞。修复多窗口清账与保存冲突、旧账号额度回流、重试漏计和峰谷价格币种问题。详见[更新说明及测试条件](release-notes/v1.9.150.md)。

## v1.9.149（2026-12-31）—— 额度标签与账本刷新

- 暂停显示额度标签的首次访问红点。账本刷新遇到 HTTP 503 时保留已有数据并自动重试，恢复后清除提示。
- 隐藏窗口跳过用量变化触发的刷新，设置页减少重复处理价格表。详见[更新说明](release-notes/v1.9.149.md)。

## v1.9.148（2026-12-31）—— 切换会话时保持费用页

- 在「费用」页切换会话后按视图标识继续显示目标会话的费用。新建空白会话和手动切换标签不受影响。
- 收紧计费统计的标题、日期、筛选项和汇总区。撤下 dsh-context 联动，保留独立的上下文费用参考。
- 首次安装默认使用简洁侧栏。已有账本或配置备份的用户保留原布局。详见[更新说明](release-notes/v1.9.148.md)。

## v1.9.147（2026-12-31）—— 自定义今日用量、启动与页面加载和多窗口刷新

- 费用汇总、预算、第三方余额、数值型积分和额度百分比默认显示两位小数。已用和剩余比例按原始读数计算。单价、明细和导出保留原有精度。连续开关同一选项时，设置页保存最后的选择。

- 修复 [#804](https://github.com/Han-1413141/dsh-cost-meter/issues/804) 的侧栏对齐问题。今日的 API 费用和 Plan 等值分开显示，未使用 Plan 时隐藏等值。两种金额、Token 用量和单价可分别开关，Token 默认使用 K/M/B，也可选择万/亿。
- 用量页新增模型、近期历史、今日会话与套餐摘要。
- 主要界面只显示已知金额。今日费用缺少用量或价格时，可到「设置 → 费用 → 用量」查看折叠的费用说明。
- 减少首次读取状态时加载的文件，首次刷新复用未变化的价格表。减少统计、会话明细与设置页面重复请求和渲染。
- 修复后台保存回执尚未送达时，费用页首次刷新可能沿用旧账号或旧用量的问题。磁盘内容未变化时，读取无需等待后台保存。详见[更新说明](release-notes/v1.9.147.md)。

## v1.9.146（2026-12-31）—— 账本写入进程隔离与概览项目选择

- 后台写入进程异常退出时，宿主核实落盘回执后再重试。日常保存复用未变的历史价格表，避免反复传输和序列化。升级无需清空账本。
- 「费用 → 概览」记住本机或项目选择。项目顺序变化后仍能恢复同一账号的原项目。详见[更新说明与贡献者](release-notes/v1.9.146.md)。

## v1.9.145（2026-12-31）—— 费用页布局、侧栏余额与 ModelGo 查询状态

- 「本会话」「今日汇总」「累计汇总」隐藏底部消息框、任务栏和预算条，图表与明细可用到窗口底部。切回对话即可继续编辑原草稿。审批、计划确认和待回答的问题仍可处理。
- 侧栏单笔余额与供应商名称同行，可选择隐藏卡片边框和分隔线。重新启用 ModelGo 余额后，首次查询期间显示「刷新中」，结果自动更新。详见[更新说明](release-notes/v1.9.145.md)。

## v1.9.144（2026-12-30）—— 额度搜索、费用汇总与套餐积分换算

- 在「额度」页搜索套餐、筛选配置卡并按引导接入。新增 ModelGo 中国站余额查询，中国站与国际站独立配置。
- 会话「费用」页新增今日汇总与累计汇总，可比较用量、查看调用趋势和成员明细。今日摘要支持查看每百万 Token 综合单价及套餐积分换算。
- 首次升级会开启子代理费用合计，可在会话「费用」页关闭。本轮只汇总对应时段内的调用，后台自治任务单列。
- 支持分别调整钱包与套餐余额的币种和精度，修正部分渠道额度读数、推理 Token 统计及 Command Code Go 套餐请求头兼容问题。详见[更新说明与贡献者](release-notes/v1.9.144.md)。

## v1.9.143（2026-12-30）—— MiniMax 国内站额度查询

- MiniMax 默认账号可直接使用 DSH 国内模型路由的凭据。刷新成功后继续采集 5 小时和每周额度。国际站和自定义地址不会使用国内专用凭据。详见[更新说明与贡献者](release-notes/v1.9.143.md)。

## v1.9.142（2026-12-30）—— Codex 额度查询与 WorkBuddy 积分显示

- 释放 Codex 额度请求失败时未读取的响应体，避免连续轮询占用资源。界面模块加载异常时保留 Connect 额度查询。
- WorkBuddy 侧栏子账号和汇总行统一显示整数积分，保留原始统计值。
- 验证 Codex Subscription 3.7.1 的额度查询、账号切换和认证恢复。详见[更新说明与贡献者](release-notes/v1.9.142.md)。

## v1.9.141（2026-12-30）—— 会话费用页与 DSH 0.4 兼容更新

- 在会话「费用」页查看矩形分布、费用归属和单步明细，可切换 API 费用与 Plan 等值，选择是否计入子代理。
- 核对安装当日较早的调用，新装时按明确的 DeepSeek 余额币种选择初始价表，保留手动选择。修复多宿主同时选价时可能混用不同币种单价的问题。
- 额度卡片跟随查询开关展开和收起，侧栏图标显示剩余额度，TokenPlus 金额显示两位小数。增加 DSH 0.4.0-rc.2 和预发布版 0.4.1-alpha.1 的兼容验证。详见[更新说明与贡献者](release-notes/v1.9.141.md)。

## v1.9.140（2026-12-28）—— 费用界面支持 30 种语言

- 打开「设置 → 费用 → 显示」，展开「通用设置 · 外观、金额与语言」，在「界面语言」中选择「跟随 DSH(自动)」或手动选择语言。新增语言包在本地按需加载。部分服务消息、外部文案及导出内容仍为中文或英文。详见[语言列表和使用说明](display-settings.md#界面语言--interface-language)。
- 感谢 [@VallCrouge](https://github.com/VallCrouge) 在 [讨论 #768](https://github.com/Han-1413141/dsh-cost-meter/discussions/768) 提议支持俄语，并提供 568 条主界面文案、1,591 条内联文案以及插件标题、简介、软件包说明和 DSHHub 摘要的俄语译稿。其他新增语言由项目另行整理。
- Thank you to [@VallCrouge](https://github.com/VallCrouge) for proposing Russian support in [Discussion #768](https://github.com/Han-1413141/dsh-cost-meter/discussions/768) and supplying Russian translations for 568 main UI strings, 1,591 inline strings, the plugin title and description, and the package and registry descriptions. The project prepared the other new languages separately.

## v1.9.139（2026-12-28）—— 在概览中查看全部项目或单个项目的费用

- 登录 DeepSeek 官方账号后，概览默认显示全部项目的今日、本月和累计费用。用右上角的项目选择器切换到单个项目或「本机 DSH」。平台账单包含该账号在其他工具产生的调用，侧栏、会话和预算继续使用本机账本。感谢 [@gaimanjing](https://github.com/gaimanjing) 在 [#764](https://github.com/Han-1413141/dsh-cost-meter/issues/764) 报告自定义项目费用未显示的问题。详见[项目范围说明](balance-credentials.md#概览中的项目范围)。
- 「渠道计费方式」移到「价格 → 同步与规则」，原有设置不变。

## v1.9.137（2026-12-28）—— 降低长会话启动回填的内存占用

- 补齐标题时，插件逐行读取长会话日志，保留最后一个有效标题。若此前因启动时内存耗尽而停用插件，升级后可重新启用并重启 DSH。无需删除会话或清空账本。
- 需要重建历史用量时，无法完整读取或超过预算的会话会被跳过，避免仅计入部分费用。修复日志后可重新导入历史。
- 已验证 Codex Subscription 3.6.9 的常规额度查询和强制刷新。详见[兼容性记录](plugin-compatibility-watch.md)。

## v1.9.136（2026-12-28）—— Windows 中文用户目录下的百炼 CLI 登录

- 修复浏览器已授权、百炼 CLI 却未能保存凭据的问题。升级后，请在千问 Token Plan 的「百炼 CLI」卡片重新登录一次。插件沿用已有配置，授权完成后自动刷新额度。[使用说明](qwen-cli-quota.md#百炼-cli)

## v1.9.135（2026-12-28）—— OpenCode Go 纯文字额度默认横排

- 在侧栏打开「隐藏进度条，仅显示紧凑文本」后，Go 额度默认横排。可在「调整组件 → Go 额度 → 纯文字窗口排列」选回「纵向」，主账号和附加账号共用该设置。恢复进度条后，原有样式不变。

## v1.9.134（2026-12-28）—— DSH 0.4.0-rc.1 适配与自动路由重试计费修复

- 适配 DSH 0.4.0-rc.1 和 Cordis 4.3，保留旧版宿主的安装范围。
- 修复自动路由请求重试前的费用在会话统计和历史回放中可能显示为零的问题。配置模型没有可用价格时，插件按该次请求回执中的实际模型计价。后续重试独立计费，显式免费路由仍免费。

## v1.9.133（2026-12-27）—— 失败与重试计费、Web 启动和 Go 额度卡

- 修复同一步中失败请求和后续重试的用量互相覆盖的问题。累计费用卡、调用明细和导出文件分别列出失败与重试成功的费用，两项均已计入总额。没有用量回执的失败只记笔数，金额显示为未知。
- 内置 DeepSeek 官方渠道遇到工具参数错误时，若能核实当前请求的完整用量回执，插件会在报错前补记用量。本地工具执行失败不会增加模型调用次数。
- 新增 `repair-retries` 命令，默认只预览。对能唯一核实的历史漏单，写入前先备份。已计费的调用只补分类。重新导入和按日补账时，跳过可能已在前一天入账的跨日重试。
- 自定义名称的 Web 配置也能延迟加载计费核心。首个模型请求仍会及时入账。纯命令行配置保留原启动方式。
- OpenCode Go 侧栏将 5 小时、周和月额度分行显示，主窗口优先。可悬停或展开查看完整重置时间。修复并排显示今日费用和余额时的文字错位。
- 验证 Codex Subscription 3.6.5 的额度查询、切换账号和缓存更新，保留 3.6.4 回归。

## v1.9.132（2026-12-27）—— 新增额度服务商与快捷接入模型

- 额度页新增「添加额度服务商」。填写 HTTPS 余额接口和查询密钥即可创建查询卡，支持常用余额字段自动识别和手填路径。每张新卡单独保存凭据。
- 各服务商卡片左侧用方形开关控制额度查询，右侧「接入模型」在当前卡片内展开。右上角的「接入模型」可浏览全部 57 条预设线路。输入模型密钥后自动获取模型列表，支持多选和手动追加模型 ID。
- 新增独立插件 `dsh-model-connect@0.1.0`。只需配置模型时可以单独安装。两处入口使用 DSH 凭据库，保留原有默认模型。

## v1.9.131（2026-12-27）—— Windows 账本锁恢复、百炼登录修复与 TokenRiver 计价

- 修复 Windows 重启后旧账本锁导致费用面板消失的问题。受保护进程复用 PID 时，插件会核对进程创建时间。无法确认原持有者已退出时保留锁，防止两个进程同时写入。
- 修复 Windows 下百炼 CLI 登录时浏览器未打开、中文用户目录下凭据保存失败的问题。授权后以实际额度查询结果判断会话是否仍然有效。
- 新增 TokenRiver 的 `deepseek-v4.1-flash-1214` 峰谷参考价，默认零售 3.5 折，已获协议价的用户可切换至 3.2 折。补齐 2027 年默认假期表，保留自定义日期。

## v1.9.130（2026-12-26）—— DSH 0.4.0-alpha.2 适配与子代理费用修复

- 适配 DSH 0.4.0-alpha.2。子代理现在可以继承父会话当前轮已完成的步骤。修复历史回放中父子调用经 ModLens 转发、用量相同时，子代理的新调用可能漏计的问题。
- 在步骤费用中将会话搜索、追溯和事件读取归入「本地检索」。OpenRouter 价格提示优先按供应商和模型 ID 匹配，带徽标或显示名称相同的模型也能对应到各自的价格。

## v1.9.129（2026-12-26）—— Codex 全局重置提醒与用券建议

- 在「设置 → 费用 → 显示 → 侧栏 / 输入区 → Codex 额度」管理重置提醒。已开启并显示 Codex 额度时，默认提醒高可信全局重置和发券消息。弹窗可直接关闭提醒或打开详细设置。24 / 48 小时预测和券到期前 24 小时提醒默认关闭。
- 根据 5 小时和每周额度的消耗速度、自然恢复时间与券有效期，提示何时留券、等待或考虑用券。全局重置临近且余量充足时提示提前安排计划内的任务。不会自动用券。
- 全局提醒和第三方预测共用 codex-reset.com 匿名查询。两个开关都关闭后停止外部查询。用券建议和到期提醒在本地计算。常规轮询跳过客户端已持有的同版价格表校验。
- 感谢 @liooil 在 [#743](https://github.com/Han-1413141/dsh-cost-meter/issues/743) 提出建议并在 [#744](https://github.com/Han-1413141/dsh-cost-meter/pull/744) 实现额度条预告、悬停预测、设置和测试。[#745](https://github.com/Han-1413141/dsh-cost-meter/pull/745) 在此基础上加入重置提醒和用券建议。

## v1.9.128（2026-12-26）—— SCNet 官网账号用量

- 在「费用 → 额度」启用 SCNet 后，点「登录 SCNet 查用量」即可通过官网查询主账号当期已用和总 Credits。无需另装 DSH 插件或复制 Cookie。
- 在运行 DSH 的电脑上使用独立的 Edge 或 Chrome 窗口，支持手动刷新、会话恢复、取消登录和断开清除。登录失效时提示重新登录，区分官网读数和本地估算，保留旧版工具及外部快照兼容性。

## v1.9.127（2026-12-26）—— SCNet 用量查询与 Magpie 积分汇总

- 修复 SCNet 自定义渠道和 `scnet-tp` 漏算、跨端写入后首次手动刷新仍读到旧用量的问题。本地无可计入记录时显示「—」和排查提示，保留重置日期。可选用已登录的 `dsh-scnet-plan` 读取主账号用量，失败时回退到外部快照或本地估算。
- Magpie 支持按供应商合并多个账号积分，或只显示剩余总积分。保留不同单位的独立读数，避免总额与分项重复相加（#740）。
- 验证 `dsh-codex-subscription` 3.6.4 的兼容性，更新持续测试和跟踪基线（#739）。

## v1.9.126（2026-12-25）—— SCNet 用量估算与自定义渠道修复

- 按 SCNet 官方分项抵扣表更新全部 22 款在列模型，补齐 DeepSeek V4.1 Flash、GLM-5.4、Kimi-K3.1-Pro、MiniMax-M4 等模型的用量。小额消耗保留小数，缺少费率时标明已知部分并隐藏总占比。
- 修复已有账本开启 SCNet 后漏算本期用量的问题。主账号可在额度卡中选择专用的自定义渠道，绑定与解绑均不改变账本金额。按模型手动指定套餐后切回「自动」会清除旧归属。
- 为缺少配色的主题补上额度进度条颜色。修复桌面端和 Web 端先后写入同一账本时，首次刷新可能漏掉另一端用量的问题。

## v1.9.125（2026-12-24）—— SCNet 月末重置与跨期用量修复

- SCNet Token Plan 在月末开通后，只有缺少对应日期的月份才按月末计算到期日，后续月份继续按开通日推算。感谢 [@monlex13](https://github.com/Han-1413141/dsh-cost-meter/pull/736) 提交修复和回归测试。
- 到期日全天的用量只计入即将结束的周期，次日开始重新统计本地 Credits。未设置开通日时仍按自然月统计。

## v1.9.124（2026-12-24）—— Codex 重置券次数与到期提醒

- 启用 Codex 额度后，侧栏会显示可用的重置券数量。紧凑布局用 ▽ 标出已知到期时间，悬停可查看每张券的到期时间和能提前多久重置。感谢 [@liooil](https://github.com/Han-1413141/dsh-cost-meter/pull/733) 贡献功能和测试。
- 额度重置时间与查询时间沿用本地时区，券到期时间标注香港时间（HKT）。切换额度来源时清除旧券。上游连续返回临近重置的倒计时时，同一窗口每分钟最多触发一次自动刷新，手动刷新不受影响。
- 用 dsh-codex-subscription 3.6.3 发布包验证额度和重置券读取，保留旧版兼容测试。插件只展示券信息，不会使用重置券。
- 仓库首页默认显示简体中文，保留英文说明，更新社区二维码。补充 MiMo 旧版 Cookie 回归测试。

## v1.9.123（2026-12-23）—— ModelGo 余额查询与 API 倍率快捷设置

- 在「设置 → 费用 → 额度」中新增项目赞助商 ModelGo 的余额查询，默认关闭，排在未启用来源首位。首次打开费用设置时，「额度」标签显示小红点，查看后消失。可隐藏该来源，也可从「恢复额度来源」找回。
- 启用后可用 ModelGo 个人访问令牌查询个人或指定租户的可用余额。保留原币种，支持在侧栏、设置页和输入框上方显示。余额查询不改变模型计费方式。
- 启用中转站或自定义余额后，可从额度卡片直接调整对应渠道和模型的 API 倍率。同名模型在其他渠道的价格不变，官方订阅不显示此按钮。
- 中英文 README 新增赞助商说明和浅色桌面端会话截图，将主要界面、侧栏与图标布局移到安装说明之前。

## v1.9.122（2026-12-23）—— DSH RC.5 与 Alpha.1 适配、Kimi K3.2 Flash 和模型价格更新

- 适配 DSH 0.3.0-rc.5 和 0.4.0-alpha.1。识别省略描述的 PowerShell 命令及转后台状态，分别记录主对话和标题等辅助请求，兼容新旧 Cordis 服务键与分叉会话格式。RC.5 用官方 CLI 验证，Alpha.1 用上游源码验证。
- 新增 Kimi K3.2 Flash 人民币和美元报价，可搜索模型显示名、查看缓存写入时长和编辑人民币峰谷价。第三方目录新增 486 条渠道与模型组合，更新 7 条。按图片、时长等单位计费的模型在卡片中显示计费说明。
- 保留已有渠道的旧模型匹配和用户自定义价格，避免转售价跨渠道生效。修复 OpenDesign 和 OpenRouter 同步丢失历史价格的问题。

## v1.9.121（2026-12-23）—— 会话费用归属、额度查询与账本写入优化

- 今日会话和费用排行优先显示 DSH 当前标题。启用「本会话费用包含子代理」后，父会话当天没有直接调用也能汇总子代理费用。Mnemon 空闲复盘按类型合并，可展开查看每次运行的时间、工作区和费用。
- 展开「本轮费用」可查看本轮子代理调用、同工作区的后台任务和含 Plan 等值的合计。后台任务按启动时间归入最近开始的一轮，可能与该轮无关。原有主对话金额、逐次调用和账本记录保持不变。
- 新增 TokenPlus 余额查询，区分现金和有效代金券。自定义余额在侧栏同时显示余额和有效上限。价格设置会提示自定义单价全为零的情况。
- Codex 紧凑侧栏分别显示 5 小时和 7 天额度的消耗、时间进度和预警。修复 WorkBuddy 英文积分弹窗的文字溢出，补充 dsh-codex-subscription 3.6.1 和 3.6.2 兼容性测试。
- 后台保存账本前先压缩历史定价，遇到并发修改时再按需传递基准数据。写盘改为分块输出，减少大账本的主线程复制和写入时的堆内存占用。修复回执丢失时并发写入可能漏记或重复的问题，Windows 短暂占用文件时由后台线程重试替换。
- 小米 MiMo Token Plan 额度查询改用新控制台 `mimo.mi.com/platform`，可识别新 Cookie 字段 `mimo-mi-st_serviceToken`。旧控制台已跳转到新地址，旧字段名仍可保存。感谢 [@ChengFPL7882](https://github.com/Han-1413141/dsh-cost-meter/issues/724) 报告问题、定位代码并验证三个新端点。
- 修复 OpenDesign 原生多账号的工作区归属：Control Key 的工作区 ID 可留空并自动解析；命名账号无论作为当前查询账号还是额外额度卡，都只读取自己的活动工作区，一键授权不再覆盖默认账号的工作区。多个宿主共享账本时，切换账号或工作区会同时刷新主卡和附卡。中英文额度说明同步更新，并补充双账号、跨工作区的回归测试。

## v1.9.120（2026-12-17）—— 适配 DSH 0.3.0-rc.4

- 将 [DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4) 加入已验证的宿主版本，保留原有安装范围。已验证插件加载、会话恢复、团队费用、额度刷新和界面隔离。
- 新增 Bash 调用省略 `description` 时的计费测试。在 JSONL 和 SQLite 会话中，这类调用均归入「命令执行」，同一步的模型用量只计费一次。费用列表不显示命令正文，展开调用明细可以查看原始参数。

## v1.9.119（2026-12-17）—— 修复 DeepSeek 网页搜索费用统计和 Antigravity ACP 额度刷新

- DeepSeek 网页搜索费用现在可以从今日费用、月度与累计、预算中分别排除。进入「设置 → 费用 → 价格 → 模型定价」，搜索 `deepseek-official`，在搜索辅助模型、搜索 API、服务端搜索或网页抓取记录下展开「计入统计」。感谢 [@wayiven](https://github.com/Han-1413141/dsh-cost-meter/issues/709) 提供复现步骤、费用明细并定位模型目录过滤问题。
- Antigravity ACP 额度查询失败或返回过期数据时，缓存最长保留 60 秒，之后再次查询即可重试。正常结果仍按原先设置的刷新间隔更新。感谢 [@Rutarosha](https://github.com/Han-1413141/dsh-cost-meter/pull/708) 提交修复和回归测试。
- 已验证 `dsh-codex-subscription@3.4.0` 的额度读取、刷新和账号切换。附加模型额度和 Chat Pass 不影响 Codex 五小时及每周额度的显示。接口变化由 `@github-actions[bot]` 在 [#710](https://github.com/Han-1413141/dsh-cost-meter/issues/710) 中报告。

## v1.9.118（2026-12-16）—— 适配 DSH 0.3.0-rc.3，新增 GPT-6.3 Astra 定价，修复 Timeline 历史重算

- 已验证 [DSH 0.3.0-rc.3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.3) 的插件加载、会话恢复、团队费用和界面隔离。开发依赖同步至 RC.3 和 Cordis 4.2.1，运行时复用宿主模块。
- 新安装默认关闭 OpenCode Go 额度查询。使用 OpenCode CLI 登录时，请在「设置 → 费用 → 额度 → OpenCode Go」开启查询，勾选「允许使用 OpenCode CLI 登录信息」并保存。升级后也需要单独勾选。只有当前配置中发现 billion-context 时，插件才会监听代理启动和 HTTP 请求。感谢 [@gengwg](https://github.com/Han-1413141/dsh-cost-meter/issues/706) 报告两项默认行为并提出修改建议。
- 新增 [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) Standard 定价。每百万 Token 的输入、缓存读取、30 分钟缓存写入、输出分别为 8、0.40、10、40 美元。输入超过 272,000 Token 时，整次请求分别按 16、0.80、20、60 美元计费。升级只补缺失价目，保留手动定价。感谢 [@zqcing678](https://github.com/Han-1413141/dsh-cost-meter/pull/704) 提交定价、迁移和测试。
- 手动重算可识别 Timeline 模型报告。仅当缺失调用数与账本相符且单价和汇率能确定时补算。会话概览显示账本与明细的差额，重算时可按侧栏名称搜索。感谢 [@zqcing678](https://github.com/Han-1413141/dsh-cost-meter/pull/705) 提供复现、修复和测试。
- 已验证 `dsh-codex-subscription@3.3.3` 的额度查询、刷新和账号切换。版本变化由 `@github-actions[bot]` 在 [#702](https://github.com/Han-1413141/dsh-cost-meter/issues/702) 中报告。

## v1.9.117（2026-12-15）—— 新增 OpenKodo 余额和子代理费用开关，修复千问额度与多条余额排序

- 插件不再限制 DSH 版本。Windows 一键安装脚本默认查询 npm 当前稳定版，指定 `-Rev` 时才使用 GitHub。新增 Windows 下 DSH 0.3.0-rc.2 的市场安装测试。感谢 [@qys](https://github.com/Han-1413141/dsh-cost-meter/issues/701) 提供 Plugin Hub 1.4.7 在 Web 端的安装命令和错误摘要。
- 插件市场显示 v1.9.112 时会按旧版要求判断兼容性。国内和全球目录现已收录兼容 DSH 0.3.0-rc.2 的 v1.9.116。新增市场兼容性测试和[安装排障说明](https://github.com/Han-1413141/dsh-cost-meter/blob/v1.9.117/docs/install-troubleshooting.md)。感谢 [@HS-bruce](https://github.com/Han-1413141/dsh-cost-meter/issues/696) 提出适配需求、[@zjiabao](https://github.com/Han-1413141/dsh-cost-meter/issues/696#issuecomment-7720990385) 提醒更新，以及 [@Su-1003](https://github.com/Han-1413141/dsh-cost-meter/issues/696#issuecomment-7726850831) 提供 Windows 11 安装报错和新版兼容声明。
- 会话费用明细可直接切换「计入子代理」。开启后，正在运行的子代理及其下级费用也计入主会话，保留原有开关设置。感谢 [@zjiabao](https://github.com/Han-1413141/dsh-cost-meter/issues/695) 提出在输入框下方查看合计费用的需求。
- OpenKodo 额度卡增加美元余额，保留 5 小时、周和月额度。感谢 [@kongxiangyiren](https://github.com/Han-1413141/dsh-cost-meter/pull/697) 提交功能和测试。
- 千问 Token Plan 本地估算支持选择套餐或手填额度，按订阅起始日计算周期，识别 `qwen-token-plan-cn`。缺少额度、日期或抵扣率时显示提示。旧配置保留原值，请核对套餐和日期。感谢 [@BayMaxBHL](https://github.com/Han-1413141/dsh-cost-meter/issues/698) 反馈额度显示 0% 和重置日期问题。
- 多条自定义余额可以分别点击、拖动排序和隐藏。感谢 [@Oinling](https://github.com/Han-1413141/dsh-cost-meter/issues/699) 定位到多条余额共用同一个显示标识。

## v1.9.116（2026-12-14）—— 修复桌面启动阻塞和 WorkBuddy 额度误报

- 桌面端和 Web 端检查上下文集成时，只查询 `dsh-context`，同一时间的请求共享查询结果。首次读取账本遇到占用时，界面请求共同异步等待，宿主仍可响应 HTTP 请求。感谢 [@TenviLi](https://github.com/TenviLi) 在 [#691](https://github.com/Han-1413141/dsh-cost-meter/issues/691) 中提供 macOS 上的启停对照和 HTTP 记录。
- DSH 0.3 拒绝访问 WorkBuddy 本机路由并返回非 JSON 的 401 或 403 时，自动模式继续尝试官方渠道。连接插件返回的业务错误和官方认证失败仍按原意显示。感谢 [@SternChiri](https://github.com/SternChiri) 在 [#692](https://github.com/Han-1413141/dsh-cost-meter/issues/692) 中定位问题，并在 [#693](https://github.com/Han-1413141/dsh-cost-meter/pull/693) 中提交修复和测试。
- 已验证 `dsh-codex-subscription@3.3.1` 的额度读取和刷新，将该版本加入兼容性测试。版本变化由 `@github-actions[bot]` 在 [#689](https://github.com/Han-1413141/dsh-cost-meter/issues/689) 中报告。
- 开发依赖升级至 DSH 0.3.0-rc.2 和 Cordis 4.2.0，运行时继续复用宿主模块。感谢 [@Unical-NB](https://github.com/Unical-NB) 在 [#688](https://github.com/Han-1413141/dsh-cost-meter/pull/688) 中更新依赖、锁文件和验证用例。

## v1.9.115（2026-12-14）—— 修复 DeepSeek Flash 人民币费用偏低和高峰时段同步

- 修复 DeepSeek 价表切换币种时可能沿用原币种单价的问题。升级时，只有与另一币种内置模板完全一致的官方条目才会自动纠正。保留自定义单价、倍率和时段设置。
- 修复自动汇率模式下人民币显示沿用美元汇率 1 的问题。保留手动汇率。同步官方价格时识别新版中文页面的工作日高峰时段，拒绝混用美元和人民币的价格数据。
- 修复对新调用生效，已入账金额保持不变。需要核对旧记录时，请先确认受影响的渠道、模型和时间范围，再按[历史费用说明](https://github.com/Han-1413141/dsh-cost-meter/blob/v1.9.115/docs/model-history-repricing.md)处理。

## v1.9.114（2026-12-14）—— 支持 DSH 0.3.0-rc.2，修复 MiniMax 和火山方舟额度查询

- 修复 DSH 0.3.0-rc.2 拒绝安装或加载插件的问题。桌面端运行 `dsh plugin --profile desktop add dsh-cost-meter@latest` 后重启即可，无需版本豁免。DSH 版本不再设上限，新发布的正式版和预发布版默认允许安装。实测版本单独记录。感谢 [@CaiYan12](https://github.com/CaiYan12) 在 [#683](https://github.com/Han-1413141/dsh-cost-meter/issues/683) 中核对版本范围并建议分开维护。
- MiniMax 自动查询优先使用 `api.minimaxi.com`，支持按剩余百分比和已用百分比读取 5 小时及每周额度。密钥被拒绝时显示对应站点和错误码，网络连接失败时列出无法访问的域名。感谢 [@ansellchen-boop](https://github.com/ansellchen-boop) 在 [#681](https://github.com/Han-1413141/dsh-cost-meter/issues/681) 中对比端点并提供脱敏样例。
- 火山方舟会区分订阅已回收（`Reclaimed`）、没有生效的额度窗口、接口报错和无法识别的响应。报错时显示接口名称、错误码和经过过滤的说明。感谢 [@wzwei1990](https://github.com/wzwei1990) 在 [#682](https://github.com/Han-1413141/dsh-cost-meter/issues/682) 中定位错误提示并补充[实际响应](https://github.com/Han-1413141/dsh-cost-meter/issues/682#issuecomment-7696116079)。

## v1.9.113（2026-12-14）—— 修正 Antigravity ACP 额度标签、重置时间和 Gemini 筛选

- Antigravity ACP 的额度标签精简为 `Gemini · 7d`、`Claude/GPT · 5h` 等格式，方便在侧栏区分不同周期。上游尚未开始计时的窗口不再显示 1970 年的重置时间。
- 在「设置 → 费用 → 额度」中切换「只显示 Gemini 额度」后，侧栏立即按缓存更新，无需重新查询。关闭筛选即可恢复全部分组。未登录时仍会显示登录提示。
- 感谢 [@Rutarosha](https://github.com/Rutarosha) 在 [#678](https://github.com/Han-1413141/dsh-cost-meter/pull/678) 中贡献标签精简、重置时间过滤、额度缓存调整和回归测试。

## v1.9.112（2026-12-13）—— 新增 Antigravity ACP 多账号额度，适配 Codex Subscription 3.3.0

- 在「设置 → 费用 → 额度」中选择「添加 Antigravity ACP」，保存后即可在侧栏和设置页查看各账号的剩余额度、用量比例和重置时间。最多显示 16 个账号，当前账号排在首位，可勾选「只显示 Gemini 额度」。感谢 [@Rutarosha](https://github.com/Rutarosha) 在 [#676](https://github.com/Han-1413141/dsh-cost-meter/pull/676) 中贡献额度读取、界面和测试。
- Antigravity ACP 通过同一宿主中已启用的 `dsh-bundle-antigravity-acp` 读取额度，无需另填密钥。临时查询失败时会标明沿用上次额度，刷新后会清除已退出或移除账号的旧额度。错误提示不会转发 CLI 原始输出。
- 已用 `dsh-codex-subscription@3.3.0` 发布包验证单周和双窗口额度、强制刷新、账号切换及授权失效恢复。原有 Codex 额度配置可继续使用。[#675](https://github.com/Han-1413141/dsh-cost-meter/issues/675)

## v1.9.111（2026-12-12）—— 适配 DSH 0.3.0-rc.1，修复会话费用刷新和智谱额度查询

- 支持 [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1)。升级插件并重启宿主后即可加载，无需添加版本豁免。原有的 DSH 0.2 系列和 0.3.0-alpha.1 仍受支持。
- 修复连续更新时会话费用长时间停在“正在读取”的问题。首笔结果返回后立即显示金额，后续刷新保留上次结果。DSH 尚未打开会话或打开失败时，费用栏会显示对应状态。
- 智谱 GLM Coding Plan 的默认账号可直接读取 DSH 保存的 `ZAI_CODING_CN_API_KEY`，只向国内站点查询。单独添加的查询账号仍使用各自的密钥。
- 在「设置 → 费用 → 显示 → 会话内容」中选择「每轮费用」，即可切换「本轮费用位置」。选择「回复操作栏（紧凑）」后，费用按钮显示在分叉之后，使用透明背景并跟随主题文字颜色。

## v1.9.110（2026-12-11）—— 修正 DSH 0.3 的上下文和团队费用显示

- 撤回消息或创建子代理后，“最近一次调用”只显示新会话自己的调用。继承的消息仍参与上下文估算，原会话的费用记录保持不变。
- DSH 0.3 报告某项会话数据已停止更新时，插件会忽略该项旧值。上下文估算继续使用其他有效数据，团队费用不再沿用已失效的队友名单。
- 即使关闭“本会话费用包含子代理”，只要总额中计入了团队成员的费用，会话顶部和输入区的悬停提示都会注明“含成员费用”。升级无需重算账本。

## v1.9.109（2026-12-11）—— 适配 DSH 0.3.0-alpha.1，修复团队费用漏算

- 支持 [DSH 0.3.0-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1)，安装时无需添加版本豁免。原有 DSH 0.2 系列的兼容范围保持不变。
- 修复新版团队主会话漏算队友费用的问题。开启团队模式后，插件从子代理目录识别可继续执行的队友，合计他们及其后代的费用。旧版团队名册仍可用。
- 上下文费用优先读取新版会话投影。撤回消息或创建子代理后，继承的历史不重复计费，原会话已发生的费用保留。升级无需重算账本。

## v1.9.108（2026-12-11）—— 火山与千问额度查询、套餐跟随与月费折算

- 火山方舟 Agent Plan 有了独立额度卡，和 Coding Plan 共用一组密钥。两张卡分别查询各自的用量，切换账号后同时清除旧读数。感谢 @Naposonic 提供接口实测、代码和测试。[#660](https://github.com/Han-1413141/dsh-cost-meter/issues/660) · [PR #663](https://github.com/Han-1413141/dsh-cost-meter/pull/663)
- 侧栏和输入框上方可只显示当前对话所用套餐。预算仍由原开关控制，未选模型时保留全部已启用的套餐。新开关默认关闭。感谢 @Naposonic 提出需求并实现输入框上方的筛选和测试。[#661](https://github.com/Han-1413141/dsh-cost-meter/issues/661) · [PR #664](https://github.com/Han-1413141/dsh-cost-meter/pull/664)
- 在套餐卡填写人民币或美元月费后，卡片会显示已用额度和全部额度的估算价值，以及它们分别是月费的多少倍。优先使用月度数据，采用其他周期时标明周期。没有估算数据时只显示月费。感谢 @Naposonic 提供计算、界面和测试。[#662](https://github.com/Han-1413141/dsh-cost-meter/issues/662) · [PR #665](https://github.com/Han-1413141/dsh-cost-meter/pull/665)
- 千问 Token Plan 中国站个人版可选阿里云 AccessKey 直接查询额度，无需在宿主机登录 CLI。密钥与阿里云余额共用，保存在 DSH 凭据库或宿主环境变量中。感谢 @SonderSong-sudo 提供接口、请求参数和返回字段说明。[#666](https://github.com/Han-1413141/dsh-cost-meter/issues/666)

## v1.9.107（2026-12-09）—— 套餐额度显示与峰谷模板计价

- Magpie 额度卡可调整账号和额度项目的显示顺序，隐藏指定项目，选择剩余量、已用量或百分比。合并 WorkBuddy 时，同时显示各账号都有读数的套餐积分和附加积分。只有余额的账户保留余额，会话金额可单独设为两位小数。感谢 @gakaks 提供不同供应商的卡片截图，@842840076 补充国内与国际账号的显示需求。[#652](https://github.com/Han-1413141/dsh-cost-meter/issues/652)
- 千问官方 CLI 只有月度百分比时，插件从当前个人套餐规格读取月总额，换算剩余 Credits 并标明估算。套餐卡可选百分比、Credits 或两者。会话和每轮费用可改用本地抵扣率估算 Credits，缺少费率时显示“—”。感谢 @Blue-gun 提供脱敏 CLI 响应和显示方案。[#653](https://github.com/Han-1413141/dsh-cost-meter/issues/653)
- 复制自定义价格模板时保留峰谷单价并启用对应计费模式。已有固定价记录若带有峰谷单价，编辑器显示实际状态，可直接勾选启用。感谢 @Blue-gun 提供复现步骤、落盘记录和峰时金额对照。[#654](https://github.com/Han-1413141/dsh-cost-meter/issues/654)
- 接入 @Seramys 提交的 dshq 静态检查。双语 README 的徽章链接到检查结果，工作流只读访问仓库。[PR #658](https://github.com/Han-1413141/dsh-cost-meter/pull/658)

## v1.9.106（2026-12-07）—— 模型定价更新

- MiniMax-M4 现可在 MiniMax 直连、`minmax` 别名和 Trae 中显示 API 等价费用。每百万 token 的输入、缓存读取、输出分别为 $0.80、$0.05、$3.10，国内为 ¥5、¥0.30、¥20。感谢 @Luckyre 报告问题、提供复现并实现双币种定价和存量迁移。[问题 #649](https://github.com/Han-1413141/dsh-cost-meter/issues/649) · [贡献 PR #650](https://github.com/Han-1413141/dsh-cost-meter/pull/650)
- 对比 v1.9.105，在 18 个厂商或渠道的价表中新增 122 条、更新 49 条。GLM-5.4、Step 5、Qwen4-35B-A3B、Amazon Ergo 和 SubQ Savant 1.4 已有按渠道区分的报价。OpenCode Go、Zen、OpenDesign 和 OpenRouter 使用各自公布的价格。
- GPT-5.6 Sol、Gemini 4 Argon 等模型按调用日期选择费率。Gemini 2.5 Pro 自 12 月 1 日按 Gemini 3.8 Flash 计费。MiniMax M3 支持美元及人民币长上下文档位，价格设置显示当前生效的金额。
- 这 171 条记录中，137 条可按 token 计算，34 条列明其他计量单位、所需用量或缺少公开直连单价的情况。渠道未公布调价时间时，此版以 12 月 7 日为新快照日期。升级保留自定义价格、停用项及已记费用。

## v1.9.105（2026-12-07）—— 会话费用明细、Magpie 账号与订阅额度

- 会话费用明细和计费统计按显示货币及所设小数位显示金额。只有四舍五入后会变为零的非零费用才增加位数。矩形图按整次会话计算占比，图例合计为 100.0%，小色块可展开查看名称、金额和占比。感谢 @nimeizina 提供人民币换算示例、逐项定位和图表改进建议。[#638](https://github.com/Han-1413141/dsh-cost-meter/issues/638) · [#639](https://github.com/Han-1413141/dsh-cost-meter/issues/639)
- Magpie 网关可逐个显示或隐藏账号，也可合并所选 WorkBuddy 账号的积分。已用与剩余随显示设置切换，套餐、附加积分和总积分分别展示，合计只计算一次。感谢 @gakaks 提供额度卡截图和多账号需求。[#642](https://github.com/Han-1413141/dsh-cost-meter/issues/642)
- 新增 OpenKodo 订阅额度。在「费用 → 额度」启用 OpenKodo 并填写 API Key，可查看 5 小时、7 天和月度用量及各自的重置时间。感谢 @kongxiangyiren 提供官方接口和脱敏响应。[#645](https://github.com/Han-1413141/dsh-cost-meter/issues/645)
- 修复重载费用插件时，原生网页搜索和抓取处理函数的清理回调留在宿主服务上的问题。感谢 @alpha-beta-eta 从源码定位了未释放的 Cordis effect。[#643](https://github.com/Han-1413141/dsh-cost-meter/issues/643)
- 已用 dsh-codex-subscription 3.2.39 的 npm 发布包验证额度查询、账号切换、强制刷新及授权失效恢复，并更新兼容基线。[#641](https://github.com/Han-1413141/dsh-cost-meter/issues/641)
- 适配 billion-context 0.1.219 拆分后的代理和原生模块。费用记录继续覆盖模型调用、摘要压缩和重试，已用原版 npm 包验证两个插件按不同顺序启动时均能记账。[#647](https://github.com/Han-1413141/dsh-cost-meter/issues/647)
- 新增原生 SuperGrok 额度来源：浏览器 OAuth 登录一个 Grok 账号（支持粘贴完整回调 URL），显示额度窗口、重置时间与套餐档位。授权保存在 DSH 凭据库的结构化记录中，自动刷新令牌，退出即清除；不注册模型或推理渠道，不迁移其他插件凭据。显式 `supergrok` / `grok` 订阅渠道按 Plan 归类，普通 `xai` API 渠道不受影响；启用后不再与 dsh-plugin-subscriptions 来源重复显示 Grok 账号。行为参考 [V1ki/dsh-plugin-subscriptions](https://github.com/V1ki/dsh-plugin-subscriptions)。感谢 @JoeShi 实现并在 DSH Desktop 验证单账号查询。[#644](https://github.com/Han-1413141/dsh-cost-meter/pull/644) · [SuperGrok 说明](supergrok-quota.md)

## v1.9.104（2026-12-04）—— 会话用量入账与紧凑额度卡修复

- 修复其他流监听器直接返回结果时，当前轮有用量但日账漏记的问题。新增 `restore-day`，可从会话日志按日期和模型预览、备份并补录缺失用量。感谢 @zjdmyyzyq-stack 提供宿主版本、时间线及会话日志与账本的对照。[#635](https://github.com/Han-1413141/dsh-cost-meter/issues/635)
- 修复紧凑侧栏展开额度卡时，详情只占半列、重置日期逐字换行的问题。感谢 @gongfpp 报告问题、测量宽度并提交修复。[#633](https://github.com/Han-1413141/dsh-cost-meter/issues/633) · [#634](https://github.com/Han-1413141/dsh-cost-meter/pull/634)

## v1.9.103（2026-12-03）—— 百炼 CLI 额度刷新与登录状态修复

- 修复百炼 CLI 使用 OpenAPI AK/SK 查询额度时误报“未登录”的问题。刷新时依次查询 Token Plan 和 Coding Plan，避免两条命令同时刷新凭据。感谢 @dylan-myks 提供 CLI 输出、定位原因并对比两种查询方式。[#631](https://github.com/Han-1413141/dsh-cost-meter/issues/631)

## v1.9.102（2026-12-03）—— DeepSeek 渠道峰谷计价与 Codex 订阅兼容性

- 修复 DeepSeek 渠道价表中已填写峰价、谷价，但未单独指定计价模式时，峰段调用仍按基础价入账的问题。选择「沿用上级」即可使用全局时段，已入账金额保留。感谢 @SougetsuEli 提供账本对照、配置和复现时间。[#628](https://github.com/Han-1413141/dsh-cost-meter/issues/628)
- 验证 dsh-codex-subscription 3.2.38 的实际 npm 发布包，更新额度查询兼容基线。单周和双窗口额度、强制刷新、账号切换及授权失效恢复均通过回归。[#629](https://github.com/Han-1413141/dsh-cost-meter/issues/629)

## v1.9.101（2026-12-02）—— Ollama Cloud 额度、渠道隐藏与桌面恢复

- 新增 Ollama Cloud 额度查询。新版套餐显示月度已用比例、套餐余额和购买余额，旧套餐显示会话与周额度及其重置时间。[官方余额接口](https://docs.ollama.com/api/balance)
- 额度页的 OpenCode Go、各厂商套餐、网关和自定义余额卡均可隐藏。页面底部的「已隐藏的额度」可逐项恢复，原有查询、凭据和侧栏设置继续生效。
- 「显示」设置新增本轮费用位置选项。默认在回复下方单独一行，也可将图标和金额放进复制、分叉所在的操作栏，点击可查看明细。感谢 @jacksonvick 提出两种布局及交互建议。[#625](https://github.com/Han-1413141/dsh-cost-meter/issues/625)
- 修复桌面恢复时，同一批状态通知可能重复调用订阅者、重复注册插槽的问题。页面重新可见时保留现有插槽，侧栏合并布局读取，只在展开本轮费用后渲染逐次调用明细。感谢 @1825322954abc-source 提供 Windows 11 锁屏对照、CPU 采样及心跳记录。[#626](https://github.com/Han-1413141/dsh-cost-meter/issues/626)
- 自定义余额卡支持凭据失效后自动重新登录，支持已知站点模板和手动配置。每个账号独立处理登录请求，基元律动余额卡支持品牌图标。感谢 @kevindawn11-hash 实现登录配置、凭据界面和图标。[#623](https://github.com/Han-1413141/dsh-cost-meter/pull/623)
- 切换到没有独立峰谷时段的渠道后，侧栏继续将默认时段与 DeepSeek 官方余额合并显示。感谢 @chanyuenpang 修正图标分组。[#624](https://github.com/Han-1413141/dsh-cost-meter/pull/624)

## v1.9.100（2026-11-30）—— 修复日账与会话明细差额

- 修复跨日会话调整日期与另一宿主同时写账时，新增调用留在日合计却失去会话明细的问题。已有账本可用 `repair-day` 按日期和模型核对 JSONL 日志，预览多出的调用、Token 和金额，确认后备份并扣减。感谢 @Luckyre 提供 K3 日账、会话明细及本地日志的对照数据。[#620](https://github.com/Han-1413141/dsh-cost-meter/issues/620)
- Trae 国内版个人积分、企业额度及国际版订阅在自动模式下归入 Plan。历史记录同步调整 API 支出，模型和渠道的手动分类优先。

## v1.9.99（2026-11-29）—— 修复 Zod 3 环境下的会话失败

- 修复 1.9.98 在使用 Zod 3 的 DSH 配置中发送消息失败的问题。费用插件随包提供校验会话和费用数据所需的 Zod 4，覆盖解压更新后也能使用。感谢 @ztan4706 提供复现步骤、版本对照并定位到对象字段的读取方式。[#616](https://github.com/Han-1413141/dsh-cost-meter/issues/616)
- 已验证 `billion-context` 0.1.217、0.1.218 的计费与原版 CLI 接入，以及 `dsh-codex-subscription` 3.2.36 的额度读取、刷新、账号切换与授权失效处理。[#614](https://github.com/Han-1413141/dsh-cost-meter/issues/614) · [#615](https://github.com/Han-1413141/dsh-cost-meter/issues/615)

## v1.9.98（2026-11-29）—— Linux 历史会话启动与 OpenDesign 首次查询

- Desktop 和 Web 恢复历史会话后再加载费用和额度。会话列表不再传送每个会话的完整分模型用量，打开的会话和可选的列表费用仍按原设置显示。
- 启动时保留实时计费入口。会话打开后，插件才加载费用界面并在后台补账。已有账本漏记当前会话时，只补这段历史。首次安装在后台导入已有记录。旧账本缺少配置备份，也可以先打开会话。
- OpenDesign 首次自动查询遇到网络故障或服务端临时错误时，3 秒后可自动重试一次。手动刷新与同一工作区正在进行的查询共用请求。

感谢 @playgithub 提供 CachyOS 上的安装与卸载对照、两个入口的复现步骤，以及首次查询失败后手动刷新成功的观察。[#608](https://github.com/Han-1413141/dsh-cost-meter/issues/608) · [#612](https://github.com/Han-1413141/dsh-cost-meter/issues/612)

## v1.9.97（2026-11-28）—— Windows 启动、CommandCode 设置与 DSH 0.2.3-alpha.3

- **Windows 启动。** 首次显示费用从本地账本读取。billion-context 的历史恢复在启动 30 秒后开始，普通模型请求跳过代理目录和会话快照。已有入账凭据的调用不再逐条回读流记录，同一会话的旧记录共用一次日志扫描。感谢 @C505949084 提供 Windows 11 上的启停对照、单核占用时间、账本大小和文件数量。[#610](https://github.com/Han-1413141/dsh-cost-meter/issues/610)
- **CommandCode。** 在「设置 → 费用 → 额度」勾选 CommandCode 计划，或为任一账号配置密钥后，会出现独立的 CommandCode 标签页。取消勾选并移除最后一份密钥后，标签页隐藏。判断覆盖默认账号、未选中的账号、环境变量和旧配置，在本地完成。
- **DSH 0.2.3-alpha.3。** 费用界面适配新的侧栏插槽、React 渲染文档和插件样式隔离。SQLite 冷归档损坏时保留重试机会，避免从迁移前的 JSONL 导入不完整的费用。

## v1.9.96（2026-11-28）—— Desktop 历史会话与 OpenDesign 额度刷新

- **历史会话。** DSH Desktop 0.2.3 的后台账本通过宿主的 JSONL 或 SQLite 存储服务读取用量，打开长对话时无需为其他历史会话构建会话对象。异常退出后的日志恢复和分叉会话计费也使用宿主提供的记录。
- **OpenDesign 额度。** 启动和手动刷新共享同一次查询，OpenDesign 返回后侧栏即可显示额度，即使其他套餐还在查询。连接或响应正文停滞时，查询在 15 秒后结束，可以再次刷新。感谢 @playgithub 报告 v1.9.95 在 CachyOS 上的启动延迟，并补充手动刷新时的表现。[#608](https://github.com/Han-1413141/dsh-cost-meter/issues/608)

## v1.9.95（2026-11-28）—— Desktop 历史加载与 Codex Subscription 兼容更新

- **Desktop 历史加载。** 打开会话时，费用插件等待 DSH 完成历史加载，再读取会话费用。每轮费用在对应回合进入可视区域时读取。感谢 @playgithub 提供 CachyOS 上 DSH Desktop 0.2.3-alpha.2 的版本信息、OpenDesign 配置场景和停用插件后的对照结果。[#606](https://github.com/Han-1413141/dsh-cost-meter/issues/606)
- **Codex Subscription。** 已验证 3.2.33 和 3.2.35 的额度读取、强制刷新、账号切换和授权失效恢复，兼容性监控基线更新至 3.2.35。[#602](https://github.com/Han-1413141/dsh-cost-meter/issues/602)

## v1.9.94(2026-11-26)—— 供应商额度标签可选翻译

- 「设置 → 费用 → 额度」新增「翻译供应商额度标签」，默认开启。DSH 和插件都使用中文时，侧栏额度卡、入口浮层、额度设置和费用总览会翻译 Total credits、Add-on credits 等固定短语。任一方使用英语时，供应商标签保留原文。Credits、7 days、动态读数和自定义标签沿用原文。感谢 @abworks-dev 提出并实现固定短语精确匹配，并复核额度卡片的构建产物。[PR #604](https://github.com/Han-1413141/dsh-cost-meter/pull/604)

## v1.9.93(2026-11-26)—— CommandCode 模型服务、OpenCode Go 额度与大目录性能修复

- **历史会话读取。** 修复启动回填逐个会话重复扫描整个目录的问题，并复用侧栏的会话目录缓存。在 DSH 0.2.2-rc.5 的 256 个压缩会话测试中，完整读取所有会话共读取 256 次文件头。感谢 @sigmaraye 提供 CPU 采样和插件启停对照。[#597](https://github.com/Han-1413141/dsh-cost-meter/issues/597)
- **CommandCode。** 在「设置 → 费用 → CommandCode」管理登录、推理账号、模型、搜索和零数据保留。原有额度卡继续使用同一套宿主凭据。原生推理复用 Mars-Sea 的 CommandCode 适配器，调用费用进入现有账本。感谢 @lordraiden 整理需求与参考实现。[#596](https://github.com/Han-1413141/dsh-cost-meter/issues/596)
- **OpenCode Go。** 在原有额度卡查看查询账号、凭据来源、最近成功时间和限额状态。额度查询迁移到官方 Go API，并可复用宿主模型配置中的密钥。Extra Usage 的实际扣款请以 OpenCode Console 为准。感谢 @lordraiden 梳理接口与计费要求。[#595](https://github.com/Han-1413141/dsh-cost-meter/issues/595)
- **Magpie 侧栏。** 额度卡可以跟随当前会话的供应商，入口内可查看各供应商的账号。没有实际路由信息时显示待确认。插件生成的余额、积分和套餐标签随界面语言显示。感谢 @abworks-dev 实现会话跟随、账号总览和额度本地化。[#598](https://github.com/Han-1413141/dsh-cost-meter/pull/598) · [#599](https://github.com/Han-1413141/dsh-cost-meter/pull/599)
- **用量设置。** 「每 1% 与满窗估算」宽表可在卡片内横向滚动，阅读最后一列时标题和其它卡片保持原位。感谢 @fishdivinity 提供复现步骤和布局定位。[#600](https://github.com/Han-1413141/dsh-cost-meter/issues/600)

## v1.9.92（2026-11-25）—— Magpie 网关额度与 Codex Subscription 3.2.30 兼容更新

- 在「设置 → 费用 → 额度」添加并启用 Magpie 网关，可查看各提供商和账号的使用比例、重置时间及余额。已配置 Magpie 连接器的用户可以留空地址，直接使用连接器线路。手动配置支持含 `/v1` 的地址，非本机 HTTP 需要显式启用。感谢 @abworks-dev 实现 Magpie 额度来源与连接器接入。[PR #591](https://github.com/Han-1413141/dsh-cost-meter/pull/591)
- Codex Subscription 兼容基线更新至 3.2.30，覆盖额度读取、手动刷新、账号切换和授权失效恢复。[Issue #592](https://github.com/Han-1413141/dsh-cost-meter/issues/592)

## v1.9.91(2026-11-25)—— 修复升级后只显示一个套餐账号与设置按钮间距

- **升级后恢复同套餐的多个账号。** 对旧版已添加账号、尚无显示名单的套餐，保留当前账号并恢复已命名的账号；检测到原默认凭据时，同时显示默认账号。已手动隐藏的账号继续隐藏，无需重新输入密钥。
- **额度页和侧栏。** 账号选择、添加、改名与编辑凭据分行显示，窄窗口按钮自动换行。紧凑侧栏保留已选账号的查询状态，单个账号查询失败时可以直接重试。新版主界面使用独立的多账号设置文件，避免复用旧版单账号选择器。

## v1.9.90(2026-11-25)—— 同套餐多账号与 11 月模型定价

- **同一套餐并排显示多个账号。** 在「设置 → 额度」展开套餐，在凭据区给账号命名并勾选「同时显示额度的账号」。智谱、Claude、Kimi、MiniMax、OpenRouter、火山方舟、OpenCode Go 等分别查询每个账号，支持设置、侧栏和输入框上方的额度显示。工作账号和个人账号可以独立刷新，旧的单账号配置继续生效。
- **账本与账号池来源。** 千问和 SCNet 可将不同的 DSH 渠道分别绑定到套餐账号，单独估算 Credits。WorkBuddy 和 Trae 可展示连接插件返回的逐账号额度。Codex 等订阅可通过已有的 dsh-plugin-subscriptions 账号池查询。没有查询接口的套餐可添加多个手动账号，录入余额后保留记录时间。
- **模型计价。** 感谢 [@Z-Only 的 PR #588](https://github.com/Han-1413141/dsh-cost-meter/pull/588) 补齐 GPT-6.2 Sol 和 Astra 的标准价、缓存写入与长上下文档。本版另收录 14 个供应商和网关的 92 条目录记录，含 82 条可按 Token 计算的价格及 10 条需按其他单位或等待公开报价的记录。补齐人民币原价、促销到期和 OpenRouter 分档，升级保留用户自定价格和已记账金额。
- **Trae 额度。** 针对 [@2TimesMeta 在 #583 中反馈的账号池读取失败](https://github.com/Han-1413141/dsh-cost-meter/issues/583#issuecomment-7149462556)，宿主读取被拒时提供同源浏览器读取，并显示具体状态。同步收紧额度来源导入、缓存和凭据处理。

## v1.9.89（2026-11-24）—— 修复主线程高 CPU 热点（#586）

- **消除反复全量序列化配置树导致的 100% CPU**：读取宿主 `locale` 与官方余额模型路由时，改为优先走单命名空间内存直读（`settings.get(ns)` / `configEditor.entries()` 活跃条目 + `Volatile` 解包），不再在大型 `cordis.patch.yml` 实例上反复触发 `settings.describe({ redactSecrets: true })`；回退路径共享单次描述与 60 秒缓存，事件监听按命名空间过滤并改为惰性失效，非本地化只读 RPC 不再触发语言同步，同时加固余额晚登录自愈的 3 秒冷却守卫。感谢 @sigmaraye 在 [#586](https://github.com/Han-1413141/dsh-cost-meter/issues/586) 中的问题报告、V8 CPU 采样与根因定位。

## v1.9.88（2026-11-24）—— 手机端侧栏专用适配、官方余额诊断、Trae 与多渠道订阅额度

- **手机端侧栏专用适配（桌面端零改动）**：手机/触屏/Pocket 端在纵向底栏或与其他插件共存时自动收为 36 × 36 钱包按钮并浮层展开，显式「图标」布局按 §20 触控规格（36 × 36 / 12px）生效；桌面端默认卡片、图标与窄栏完全不变；另提供主动勾选的「入口（`entry`）」布局。感谢 @abworks-dev 在 #576、#581、#582 中的方案与建议。
- **官方余额诊断与自愈**：显示设置与概览余额面板直接展示「暂无可用数据」的脱敏原因，支持就地切换「DSH 登录钱包」来源、直达余额设置并在晚登录时自动恢复。
- **新增字节 Trae 连接器（`dsh-connect-trae`）额度支持**：覆盖国内版、企业版与国际版积分/套餐状态与多账号余额。感谢 @2TimesMeta 在 #583 中的需求与参考。
- **新增 `dsh-plugin-subscriptions` 多渠道订阅额度支持**：经宿主鉴权 RPC 展示 Codex / Claude / Grok / Antigravity 订阅额度并接入 Codex 单卡数据源。感谢 @huct8 在 #578 中的需求。

## v1.9.87（2026-11-24）—— 恢复侧栏费用卡

展开侧栏时，今日费用、余额和已启用的额度卡片恢复常驻显示。即使同时安装了其他侧栏插件，也能直接看到金额，其他插件的按钮仍可使用。

概览中的搜索漏记说明仍可通过余额旁的小号信息按钮查看。原有侧栏显示设置继续生效。

## v1.9.86(2026-11-23)—— 搜索提示、侧栏共存、群聊计费与额度来源恢复

- 概览中的搜索漏记说明收进账户余额旁的小号信息按钮。悬停或点击可查看次数，真实的余额差异仍单独提醒。
- 侧栏底部与其他插件共用时，费用卡收为 36 × 36 的钱包按钮，点击查看完整卡片。费用插件独占底部时沿用原布局。@abworks-dev 提供了多插件布局截图和三种共存方案。[#576](https://github.com/Han-1413141/dsh-cost-meter/issues/576)
- DS Bot 群费用汇总主控、成员的群专属会话和历史分段。开启「计入子代理」后也会汇总成员的子代理。可归属该群的外部调用从 DS Bot 用量库只读补入。@wuming-dobby 提供了数据库结构、会话示例和复现步骤。[#573](https://github.com/Han-1413141/dsh-cost-meter/issues/573)
- 额度来源删除前可取消，误删后可撤销。重开设置后可从「恢复额度来源」找回最近删除的来源，或从旧配置备份中选取单条恢复。
- 已验证 Codex Subscription 3.2.29 的额度读取、刷新和登录失效恢复，旧版本继续在 CI 中测试。[#575](https://github.com/Han-1413141/dsh-cost-meter/issues/575)

## v1.9.85(2026-11-22)—— DSH 0.2.3 会话存储与分支计费

- 官方 SQLite 会话可从费用设置导入历史，也可查看单回合费用。使用旧版时漏导的历史会在升级后补入，已手动清空历史的账本保留清空状态。
- 分支继承的调用保留在父会话账单。JSONL 和 SQLite 都按宿主记录的继承边界区分父子调用，支持同毫秒创建、嵌套分支和普通重启。已导入的重复记录经逐项核对后备份并纠正。
- 补齐 npm 对 `0.2.3` 预发布版的依赖范围，在 `0.2.3-alpha.2` 上验证两种存储和 Web 安装。

## v1.9.84(2026-11-22)—— 历史费用日期修复与 Codex Subscription 兼容

- 修复安装前历史回填的日期。跨午夜请求按发起时的本地日期计费，每天的会话明细记录当天首笔用量的时间。升级时按请求日志核对旧账，调整费用前自动备份。日志或金额对不上的记录保留原账。@aabbqq1 提供了跨日期的账本明细、调用次数与金额。[#570](https://github.com/Han-1413141/dsh-cost-meter/issues/570)
- 验证 `dsh-codex-subscription@3.2.28` 的 npm 发布包，更新兼容基线和两套宿主 CI。GitHub Actions 报告了上游版本变化。[#569](https://github.com/Han-1413141/dsh-cost-meter/issues/569)

## v1.9.83(2026-11-22)—— Antigravity-Manager 额度与计费修复

- 新增 Antigravity-Manager 额度来源。设置页和侧栏可按账号查看分组额度与重置时间，也支持旧版接口返回的逐模型额度。由 @snhun 提出。[#566](https://github.com/Han-1413141/dsh-cost-meter/issues/566)
- 修复 Kimi 余额标签重复。旧版余额数据在英文界面显示为 `Balance ¥83.32`，在中文界面显示为 `余额 ¥83.32`。@Rayawa 提供了问题截图。[#567](https://github.com/Han-1413141/dsh-cost-meter/issues/567)
- 新增 billion-context 辅助计量开关。关闭后，新请求使用宿主计费。存储维护会回收超龄的无回执预留文件和中断分片，保留待处理回执，并在归档前恢复旧记录的计费归属。@isryanyhliu 提供了文件增长记录、修复代码和回归用例。[#563](https://github.com/Han-1413141/dsh-cost-meter/issues/563) · [PR #564](https://github.com/Han-1413141/dsh-cost-meter/pull/564)
- 修复 OpenAI API 赠送额度预估漏计当前 UTC 日费用的问题。查询包含当天的费用时间桶，截止时间最晚到赠送额度到期时。@xu-mengnan 提交了修复和分页、到期边界测试。[PR #565](https://github.com/Han-1413141/dsh-cost-meter/pull/565)

## v1.9.82(2026-11-21)—— 路由响应模型计价、Kimi 降级额度保护与总览间距修复

- **路由响应模型计价回落**：当配置的路由模型 ID（如 `openrouter/auto`）无法识别计价时，自动回落使用供应商实际返回的 `responseModel` 计算费用并归属到实际模型；已定价、本地、显式免费路由与手动覆盖/动态报价配置保持原样。感谢 [@res0Nanz](https://github.com/res0Nanz) 在 [#558](https://github.com/Han-1413141/dsh-cost-meter/issues/558) 提出需求并指明日志字段路径。
- **Kimi 降级占位响应保护**：忽略 Kimi Code 上游偶发返回的 68 字节降级占位响应（无 `usage`/`limits` 计数块与 `reset_time` 且 `used_ratio` 恒为 0），保留上一次有效额度读数与采样时间并在冷却后自动重试，不再将真实周额度覆盖为 0%。感谢 [@yzchangle](https://github.com/yzchangle) 在 [#559](https://github.com/Han-1413141/dsh-cost-meter/issues/559) 提供实测响应样本、复现步骤与解析定位。
- **总览页「今日会话」标题行布局**：将「导出费用记录」按钮对齐到「今日会话」标题行右侧，并与下方会话列表保持统一分组间距。感谢 [@y2bz](https://github.com/y2bz) 在 [#561](https://github.com/Han-1413141/dsh-cost-meter/issues/561) 报告布局问题、附截图并定位组件位置。
- **Codex Subscription 3.2.27 兼容核验**：验证 `dsh-codex-subscription` 3.2.27 的 npm 发布包 SHA-512 与两套 DSH 宿主回归，更新兼容基线与 CI 矩阵。版本及接口指纹变化由 [github-actions[bot]](https://github.com/apps/github-actions) 在 [#560](https://github.com/Han-1413141/dsh-cost-meter/issues/560) 报告。

## v1.9.81(2026-11-20)—— 侧栏布局截图

- **侧栏布局截图**。中英文仓库首页增加标准、紧凑、简洁、合并卡片与图标布局截图，使用同一组示例用量、余额和套餐额度。

## v1.9.80(2026-11-20)—— 阿里云代金券修复与 Codex 插件兼容

- 修复阿里云通用券和百炼券因适用范围带括号说明而被漏算的问题。感谢 [@dustplume](https://github.com/dustplume) 在 [#553](https://github.com/Han-1413141/dsh-cost-meter/issues/553) 提供脱敏的券数据、定位过滤条件并建议处理括号说明。
- 验证 `dsh-codex-subscription` 3.2.26 与 `dsh-codex-connect` 0.2.0-alpha.16 的实际发布包，更新兼容基线与 CI。两项版本变化由 [github-actions[bot]](https://github.com/apps/github-actions) 在 [#551](https://github.com/Han-1413141/dsh-cost-meter/issues/551) 和 [#552](https://github.com/Han-1413141/dsh-cost-meter/issues/552) 报告。

## v1.9.79(2026-11-20)—— DeepSeek 余额与峰谷图标

- 侧栏「图标」样式将 DeepSeek 余额和峰谷时段合为一个按钮。圆环颜色显示当前时段，点击可查看余额和下次切换时间。
- 隐藏余额时，图标金额同步遮住。多个账号使用不同币种时，展开可分别查看。
- 感谢 [@chanyuenpang](https://github.com/chanyuenpang) 在 [#548](https://github.com/Han-1413141/dsh-cost-meter/pull/548) 贡献图标合并、时段配色和余额展示。

## v1.9.78(2026-11-20)—— 额度侧栏、历史计费和渠道余额

- 在额度页启用套餐后，首次成功查询会自动在侧栏显示结果。套餐、网关、积分和自定义余额卡片旁的「侧栏」开关与显示设置同步，关闭后仍可刷新额度。
- 自定义余额可以填写归属渠道，进度条按这些渠道的当日支出计算。感谢 @PersueFree 在 [#543](https://github.com/Han-1413141/dsh-cost-meter/issues/543) 提供渠道账单和金额对照。
- 历史重算识别失败尝试的用量、标题请求及 fork 的继承范围。标题调用缺少逐次用量时，仅在账本差额能确定价格时重算。感谢 @wexther 在 [#544](https://github.com/Han-1413141/dsh-cost-meter/issues/544) 提供日志结构和复现条件。
- DS Bot 模式下，费用卡片显示在左栏底部，返回标准界面后恢复原位置。感谢 @Tommy8081 在 [#545](https://github.com/Han-1413141/dsh-cost-meter/issues/545) 提供布局信息。
- DSH Desktop 关闭浏览器访问后，Antigravity 额度可通过桌面窗口已有的同源会话读取与刷新。感谢 @liluosama55 在 [#546](https://github.com/Han-1413141/dsh-cost-meter/issues/546) 报告 HTTP 403 的触发条件。
- Host 插件可以为指定渠道和模型注册动态报价。账本保存每次调用的报价、分项和汇率。感谢 @SnowNight777 在 [#547](https://github.com/Han-1413141/dsh-cost-meter/issues/547) 提出扩展接口和历史报价需求。[接口文档](https://github.com/Han-1413141/dsh-cost-meter/blob/v1.9.78/docs/host-price-calculators.md)
- 额度页增加 Fireworks.ai 余额来源，可配置可信的 HTTPS 余额接口，通过 DSH 凭据库鉴权，并显示余额和查询时间。感谢 @Huaweidev 在 [#549](https://github.com/Han-1413141/dsh-cost-meter/issues/549) 提出需求和自定义接口方案。

## v1.9.77(2026-11-19)—— Kimi 按量付费余额修复

- 修复 Kimi / Moonshot 按量付费余额达到 ¥100 时被缩小 100 倍的问题。余额统一按人民币元读取，中文界面显示「余额」，英文界面显示 `Balance`。
- 感谢 [@Rayawa](https://github.com/Rayawa) 在 [#541](https://github.com/Han-1413141/dsh-cost-meter/issues/541) 提供 ¥100 边界复现，定位换算和翻译问题，并指出了旧测试的单位假设。

## v1.9.76(2026-11-19)—— GLM 额度查询与 Codex Subscription 兼容

- 修复 GLM 额度查询中状态被校验丢弃的问题，并对齐智谱官方额度查询的鉴权方式。保存当前账号的 Coding Plan API Key 后立即查询，凭据变化时清除旧额度缓存。
- 验证 `dsh-codex-subscription` 3.2.25 的 npm 发布包，在两个 DSH 宿主版本上通过额度查询回归，并更新兼容基线和 CI。感谢 `github-actions[bot]` 在 [#539](https://github.com/Han-1413141/dsh-cost-meter/issues/539) 报告上游版本更新。

## v1.9.75(2026-11-19)—— GLM 与 Antigravity 额度、阿里云代金券及搜索计费

- 修复 GLM Coding Plan 额度卡的查询状态，支持识别智谱官方助手为 Claude Code 配置的套餐凭据，并处理缺少有效百分比的额度响应。
- 支持读取 `dsh-agy-link` 多账号 Antigravity 额度，按上游数据展示模型组、剩余百分比及重置时间。感谢 [@Rayawa](https://github.com/Rayawa) 在 [#536](https://github.com/Han-1413141/dsh-cost-meter/issues/536) 提出需求并提供上游接口线索。
- 阿里云余额展示资金账户和符合条件的代金券余额。感谢 [@Strunus](https://github.com/Strunus) 在 [#535](https://github.com/Han-1413141/dsh-cost-meter/pull/535) 报告券账户余额显示为零并贡献查询实现。
- 北京时间 11 月 18 日 12:00 起，DeepSeek 服务端搜索按官网停止收取次数费。历史费用支持按 `deepseek-official:deepseek-search-server` 单独重算。感谢 [@XinXinTang123](https://github.com/XinXinTang123) 在 [#537](https://github.com/Han-1413141/dsh-cost-meter/issues/537) 提供变更时间、日志字段及收费复现。

## v1.9.74(2026-11-19)—— 余额显示、价格模板与界面调整

- 更新微信交流 5 群二维码；余额缺少预算上限时只显示金额。
- 支持复制自定义模型价格，调整显示设置和会话费用明细。
- 在额度页加入 OpenAI API 赠送额度预估，验证 `dsh-codex-subscription` 3.2.24。

[更新说明 / Release notes](update-notes-1.9.74.md)

## v1.9.73(2026-11-18)—— Magpie 官方价格补齐与长会话历史重算修复

- 为旧版升级账本一次性补齐 `deepseek-flash` 官方模型条目，恢复 `magpie:deepseek/deepseek-flash` 自动匹配。
- 过滤会话读取中的流式文本与推理增量块，解决长会话因超过 20 万原始事件上限而无法重算的问题。
- 支持重算此前费用为 0 且含宿主自动标题等未落盘附属调用残差的会话，保留原 Token／调用数并同步消除会话明细 `0 + ?`；验证 `dsh-codex-subscription` 3.2.21。

[更新说明 / Release notes](update-notes-1.9.73.md)

## v1.9.72(2026-11-17)—— 官方账户渠道价格匹配修复

- 恢复 deepseek-account 的官方价格匹配，覆盖精确模式、自动模式和本轮费用显示。
- 保留自定义价格、币种、峰谷计价和已保存账单，验证 billion-context 0.1.216。

[更新说明 / Release notes](update-notes-1.9.72.md)

## v1.9.71(2026-11-17)—— 本地零消耗与额度显示修复

- 本地零消耗显示为已知零价格，保留 Token 统计；真正缺价仍显示问号。
- 修复 MiniMax 百分比和今日费用、余额同行文字对齐；Go 额度可点击展开详情并刷新。
- 加入离线品牌 Logo，调整图标与金额的排列，验证两个 Codex 插件新版本。

[更新说明 / Release notes](update-notes-1.9.71.md)

## v1.9.70(2026-11-16)—— 工作站与套餐模型价格匹配

- 补齐第三方 DeepSeek、工作站与套餐别名，以及 Magpie 多层账号路由的价格匹配。
- 保留渠道自有价格和手动映射，区分型号、免费及本地来源，修正转发后的套餐归属。
- 旧账单保留原匹配规则，可按新规则显式重算。

[更新说明 / Release notes](update-notes-1.9.70.md)

## v1.9.69(2026-11-16)—— 长上下文价格与图标侧栏

- 自定义价格增加长上下文阈值与单价编辑，保留原有价格档位。
- 新增主动选择的图标侧栏布局，点击展开余额、预算和套餐等组件。
- 验证 billion-context 0.1.215 与 dsh-codex-subscription 3.2.17 / 3.2.18。

[更新说明 / Release notes](update-notes-1.9.69.md)

## v1.9.68(2026-11-16)—— 历史费用重算与差异明细

- Token 完整、调用次数不同的历史记录可以重算，原调用次数保持不变。
- 未重算记录可展开查看会话、日期、模型及用量差值。
- 本会话费用悬停提示注明是否包含子代理。

[更新说明 / Release notes](update-notes-1.9.68.md)

## v1.9.67(2026-11-15)—— 26 种显示币种与余额来源选择

- 显示币种扩展至 26 种，官方与自定义余额可单独选择显示币种。
- 官方余额可手动选择当前 DSH 登录账号钱包，默认保持模型 Key 优先。
- 多账号列表与侧栏显示各账号余额，补齐改名和删除后的切换；空凭据不计数，相同 Key 合并显示。
- 修复调整余额展示设置后余额行消失的问题，更新凭据来源说明。

[更新说明 / Release notes](update-notes-1.9.67.md)

## v1.9.66(2026-11-15)—— billion-context 兼容验证与余额凭据排查

- 验证 billion-context 0.1.214 的实际发布包，更新兼容基线并加入持续集成。
- 补充官方余额 HTTP 401 与旧 Key 更换说明，保留现有余额来源顺序。

[更新说明 / Release notes](update-notes-1.9.66.md)

## v1.9.65(2026-11-14)—— 套餐金额开关与账号余额、历史价格修复

- 输入区套餐进度条新增“显示套餐余额”开关，默认开启。关闭后保留进度条，余额可在悬浮提示中查看，预览和保存状态同步。
- 修复没有模型 API Key 时，模型设置读取失败阻断官方账号钱包查询的问题；手动刷新可重新读取失败的模型路由。
- 历史价格差分共用已清洗的不可变价表分支，减少重复遍历和序列化，保留全部价格版本与时间点。
- 自定义余额 `sum` 支持 `where` 精确过滤，可按 Magpie provider 汇总 WorkBuddy 积分。
- 核对 dsh-codex-subscription 3.2.16 发布包与既有接入函数，将兼容基线更新至 3.2.16。

[更新说明 / Release notes](update-notes-1.9.65.md)

## v1.9.64(2026-11-10)—— Magpie 模型价格自动匹配

- 适配 Magpie 自带接入、dsh-magpie-connect、dsh-magpie-connector 和 @zhiqiangme/dsh-magpie，按模型 ID 中的来源前缀自动匹配价格。
- 切换模型后使用对应单价，保留手动定价、渠道专属价格、免费模型及本地模型规则。
- 同步前后端价格解析，补充实际连接插件目录和连续模型切换回归。

[更新说明 / Release notes](update-notes-1.9.64.md)

## v1.9.63(2026-11-10)—— 额度与余额来源修复

- 优先读取 Antigravity 的 daily 端点，修复额度滞后，并补齐异常响应的回退处理。
- 官方余额跟随模型 API Key，保留手动选择账号和专用余额凭据的优先级。切换凭据或服务地址时清除旧余额与对账基准。
- 核验 dsh-codex-subscription 3.2.8、3.2.9 的实际发布包，将兼容基线更新至 3.2.9。

[更新说明 / Release notes](update-notes-1.9.63.md)

## v1.9.62(2026-11-09)—— 合并卡片峰谷进度条修复

- 修复合并卡片模式下峰谷进度条过薄、高光被裁切的问题，实际侧栏与显示预览完整呈现进度条。
- Fix the thin peak-period track and clipped highlight in the merged sidebar card and its display preview.

感谢 [@ansel-open](https://github.com/ansel-open) 在 [#487](https://github.com/Han-1413141/dsh-cost-meter/issues/487) 报告问题，并提供复现步骤及侧栏、显示预览截图。

[更新说明 / Release notes](update-notes-1.9.62.md)

## v1.9.61(2026-11-09)—— OpenDesign 设备码授权

- 在 OpenDesign 额度卡点击“一键获取额度凭据”，浏览器批准后保存控制面密钥、读取工作区并刷新额度。
- 修复授权等待期间跨宿主切换账号或工作区，以及手工修改凭据与旧授权写入之间的竞态。
- 补充取消提示和中英文、浅深色、窄屏交互验证。

[更新说明](update-notes-1.9.61.md) · [配置说明](opendesign-billing.md)

## v1.9.60(2026-11-08)—— 本地模型费用折算与界面反馈修复

- 新增可选“本地节省”卡片：按渠道 ID 前缀统计本地模型 Token，用选定的 DeepSeek 参考模型与固定价格档位折算今日、本周、本月和累计金额，展开查看各模型。默认关闭。
- 修复峰谷进度条悬停出现两层相同提示；纯文字模式下仍可查看三种图形预览，选择样式即可恢复进度条。
- 将额度横条放在 Agent 任务、目标和消息队列之后，紧邻输入框；预算、Go、Plan 与 Codex 统一标明“已用”或“剩余”。
- 将会话费用入口和显示预览中的货币符号放回金额前，例如“本会话 ¥2.1382”。
- 双语 README 保留四个常用徽章与鲸鱼宣传图，功能总览改为适合手机阅读的列表，保留实际界面截图。

[更新说明](update-notes-1.9.60.md)

## v1.9.59(2026-11-08)—— 峰谷倍率、额度状态、会话性能与文档更新

- 基础价、峰价、谷价提供独立倍率和统一倍率输入，同时显示实际单价。
- 已启用的 MiniMax 与其他 Coding Plan 在缺凭据、查询失败或无窗口时保留卡片，显示原因并支持点击或键盘重试。
- 会话切换复用同一版本的用量与代理计费记录，修复并发读取的取消隔离及归档变化后的缓存失效。
- 补充 Mistral 托管 GLM 5.3 Flash 和 DeepSeek V4.1 Flash 1017 的价格，修复渠道别名匹配，保留 Ollama 和既有日期模型的计价。
- 更新 billion-context 0.1.213、dsh-codex-subscription 3.2.7 兼容基线与 CI 覆盖。
- 补充 Billion Context 与 NodeJS 诊断的共存配置，保留计费和其他诊断组件，仅关闭 Host fetch 抓包。
- 重整中英文 README 与专题文档，保留全部徽章、贡献者和 Star 记录，加入 23 张界面截图并修正旧说明。

[更新说明](update-notes-1.9.59.md)

## v1.9.58(2026-11-05)—— 会话费用入口消失修复

- 修复恢复会话或重新加载插件时，用量先于设置到达导致费用组件报错、输入框下方金额入口消失的问题。
- 设置尚未就绪时保留加载或错误提示，设置到达后正常显示已记录的金额；标题栏入口同步修复，保留手动隐藏设置。
- 增加配置延迟、失败后恢复、账本先返回、固定汇率金额及切换会话的回归验证，并在 DSH 0.2.2-alpha.3 的错误边界中检查实际 React 渲染。
- Keep the session-cost entry mounted when usage arrives before configuration; recover the recorded amount after loading without changing explicit visibility preferences.

[更新说明](update-notes-1.9.58.md)

## v1.9.57(2026-11-04)—— 桌面更新退出超时修复

- 修复历史回填已经开始后仍阻止 Desktop Host 退出、导致客户端更新等待超时的问题。退出时取消扫描，等待读取结束和文件关闭，再保存账本。
- 将取消信号传入 JSONL、zstd、SQLite 会话读取和搜索／Billion Context 历史；取消后不继续降级读取或扫描下一会话。
- 被中断的历史导入和 fork 修复不写入完成标记，下次启动继续处理。
- Cancel active startup history scans during shutdown, close readers before saving the ledger, and preserve interrupted imports for retry.

[更新说明](update-notes-1.9.57.md)

## v1.9.56(2026-11-04)—— 账本读取与写入合并

- 修复费用查询提前触发账本保存的问题，让磁盘 revision 未变时的本地更新在原定两秒窗口内合并，减少重复快照、Worker 启动与磁盘写入。
- 待写数据缺少计时器时安排保存，跨进程变更立即合并，显式提交与退出保存继续完成持久化。
- Preserve the two-second ledger write window during fee reads, with bounded scheduling recovery and immediate reconciliation of sibling-process writes.

感谢 [@XHPAN](https://github.com/XHPAN) 在 [#470](https://github.com/Han-1413141/dsh-cost-meter/issues/470) 提供定位、隔离复现、真实临时账本对照和修复建议。

[更新说明](update-notes-1.9.56.md)

## v1.9.55(2026-11-04)—— 会话费用入口与圆环居中

- 合并输入区会话费用与明细入口，沿用官方 StatsPills 的间距、字号、悬停与展开样式，支持点击整行打开明细。感谢 [@yyc001](https://github.com/yyc001) 在 [#467](https://github.com/Han-1413141/dsh-cost-meter/issues/467) 提出需求并在 [#468](https://github.com/Han-1413141/dsh-cost-meter/pull/468) 提供实现。
- 保留输入区／标题栏／关闭的位置设置和旧配置，修复自定义货币符号影响金额数字的问题，显示预览同步入口状态。
- 修复套餐开口圆环的百分比文字偏移，覆盖明暗主题、四种布局和窄侧栏。感谢 [@Eancen](https://github.com/Eancen) 在 [#469](https://github.com/Han-1413141/dsh-cost-meter/issues/469) 提供环境、复现步骤与截图。
- Unify the clickable session-cost pill with native statistics, preserve saved display positions and custom currency amounts, and center percentages in open-ring quota cards.

[更新说明](update-notes-1.9.55.md)

## v1.9.54(2026-11-03)—— Codex Subscription 3.2.4 兼容

- 验证 dsh-codex-subscription 3.2.4 的实际发布包，更新兼容基线和两个宿主的持续集成矩阵，处理 github-actions[bot] 在 [#465](https://github.com/Han-1413141/dsh-cost-meter/issues/465) 提供的接口变化报告。
- 补充权限错误经 RPC 保留公开说明、登录完成后清理账号额度缓存，以及失败冷却结束后重新获取额度的回归检查。
- Validate Codex Subscription 3.2.4 access-error messages, login cache invalidation and fresh quota after failure cooldown against its published package.

[更新说明](update-notes-1.9.54.md)

## v1.9.53(2026-11-03)—— billion-context 0.1.212 兼容

- 验证 billion-context 0.1.212 的实际发布包，更新兼容基线并加入持续集成，处理 github-actions[bot] 在 [#462](https://github.com/Han-1413141/dsh-cost-meter/issues/462) 报告的原生拦截函数变化。
- 新增连续原生请求验证，覆盖预填充进度学习、Request 输入、请求体保留及费用关联确认。
- Validate billion-context 0.1.212 native prefill-progress headers, cost acknowledgements and stock automatic integration against the published package.

[更新说明](update-notes-1.9.53.md)

## v1.9.52(2026-11-03)—— DSH 0.2.2-alpha.3 兼容

- 适配 DSH 0.2.2-alpha.3：使用新 Cordis 服务提供记录发现已加载的隔离 Web 服务，修复原生搜索漏计；保留旧宿主及卸载重载支持。
- 两个宿主 peer 显式接受 0.2.2 预发布版；next-host 与客户端加载器检查加入 alpha.3，并更新新版工具执行测试。
- Adapt to the updated Cordis service-provision records and 0.2.2 prerelease dependency resolution; verify real host installation, billing, RPC and client loaders.

[更新说明](update-notes-1.9.52.md)

## v1.9.51(2026-11-03)—— 峰谷显示时区

- 峰谷开始、切换时间与设置摘要默认读取当前设备系统时区；新增手动 IANA 时区选择，支持即时预览、持久化、夏令时、跨日及非整小时偏移，保持计费与历史日期规则。感谢 [@jt-at-home](https://github.com/jt-at-home) 在 [#460](https://github.com/Han-1413141/dsh-cost-meter/issues/460) 提供问题报告和本地时区配置建议。
- Display peak times in the system timezone by default, with a saved manual override and daylight-saving-aware labels; provider billing calendars remain unchanged.

[更新说明](update-notes-1.9.51.md)

## v1.9.50(2026-11-02)—— billion-context 输入误计与历史账本纠正

- 修复 billion-context 无模型调用时的输入估计值误计，统一检查缓存、实时导入与归档记录，保留真实大上下文及有效宿主用量。感谢 [@191xhq](https://github.com/191xhq) 在 [#458](https://github.com/Han-1413141/dsh-cost-meter/issues/458) 提供回放对照、异常统计、原因定位和过滤建议。
- 启动时备份并纠正有入账凭据的历史误计记录，同步会话、日期、模型和套餐小时统计，沿用历史价格及汇率；重复启动和并发写入不会再次扣除。
- Stop billing input-only context estimates without model-call evidence; repair receipted historical charges atomically with a backup and original pricing/FX.

[更新说明](update-notes-1.9.50.md)

## v1.9.49(2026-11-02)—— 套餐圆环、搜索计费与费用核对

- 套餐侧栏新增可选的开口圆环，多个额度窗口并排显示，保留刷新、重置提示及纯文本模式。感谢 [@Eancen](https://github.com/Eancen) 在 [#455](https://github.com/Han-1413141/dsh-cost-meter/issues/455) 提供需求和参考图。
- 修复网络插件后加载并替换 fetch 时的原生搜索漏记，避免嵌套观察重复计费；新增可预览、可去重的搜索请求费手动补记命令。感谢 [@loxxa-carry](https://github.com/loxxa-carry) 在 [#456](https://github.com/Han-1413141/dsh-cost-meter/issues/456) 提供运行环境、诊断计数和补记建议。
- 概览新增计费核对，区分实际价表币种、显示币种和套餐 API 等值，提供官方价格同步入口；记录缓存、峰谷、去重、历史汇率和并发写入检查结果。
- Add optional plan quota gauges, reconnect native-search observation after transport replacement, support explicit idempotent request-fee corrections, and explain active billing currency and subscription cost basis.

[更新说明](update-notes-1.9.49.md) · [计费检查](billing-review-2026-11-02.md)

## v1.9.48(2026-11-01)—— 模块注册兼容与 Codex 重置时间

- 修复启用 dsh-loader 时的客户端重复注册及异步模块加载失败：为费用插件保留原生 `chunk` 与 `require.async`，继续使用按需加载和宿主热更新。感谢 [@3-yanyupingsheng](https://github.com/3-yanyupingsheng) 在 [#452](https://github.com/Han-1413141/dsh-cost-meter/issues/452) 提供桌面环境、错误日志、重启复现及跨版本对照。
- Codex 输入栏额度的悬停提示按窗口显示剩余百分比与完整重置时间，并显示更新时间；有 5 小时窗口时与 7 天窗口一起展示，缺少时间时保留额度、不生成日期。
- 验证 billion-context 0.1.210、0.1.211 实际发布包的计费与原版 CLI 自动接入，更新兼容基线和 CI，处理 github-actions[bot] 的 [#451](https://github.com/Han-1413141/dsh-cost-meter/issues/451)。
- Preserve native chunk registration under dsh-loader, display Codex reset dates in the input-bar tooltip, and verify published billion-context 0.1.210–0.1.211 packages.

[更新说明](update-notes-1.9.48.md)

## v1.9.47(2026-11-01)—— 余额公式与渠道峰谷设置

- 自定义余额支持算式、嵌套运算及订阅数组求和，区分剩余额度与已用量。[配置示例](custom-balance-sources.md#复杂计算与订阅余额)。
- 按渠道与模型配置峰谷时段、日历及节假日，自定义模型可分别填写峰价和谷价；设置进入价格历史并在官方同步时保留。感谢 [@wexther](https://github.com/wexther) 在 [#445](https://github.com/Han-1413141/dsh-cost-meter/issues/445) 提出需求与配置结构建议。
- 合并 [@wegret](https://github.com/wegret) 的 [#447](https://github.com/Han-1413141/dsh-cost-meter/pull/447)，修复其在 [#446](https://github.com/Han-1413141/dsh-cost-meter/issues/446) 报告的 Go 侧栏额度明细方向问题。
- 合并 Dependabot 的 [#448](https://github.com/Han-1413141/dsh-cost-meter/pull/448)、[#449](https://github.com/Han-1413141/dsh-cost-meter/pull/449)，同步 rc.4 开发依赖与安装策略；验证 Codex 订阅 3.2.2、3.2.3 发布包，处理 github-actions[bot] 的 [#444](https://github.com/Han-1413141/dsh-cost-meter/issues/444)。
- Add custom balance arithmetic and subscription sums, provider/model peak schedules and separate rates; preserve historical pricing and synchronization overrides, correct Go detail direction, and verify current Codex subscription packages.

[更新说明](update-notes-1.9.47.md) · [渠道峰谷配置](provider-peak-schedules.md)

## v1.9.46(2026-10-29)—— 峰谷箭头与上游兼容更新

- 验证 billion-context 0.1.209 与 dsh-codex-subscription 3.2.1 的实际发布包，更新兼容基线与持续集成；处理 github-actions[bot] 的 [#441](https://github.com/Han-1413141/dsh-cost-meter/issues/441)、[#442](https://github.com/Han-1413141/dsh-cost-meter/issues/442)。

- 分段样式的箭头在峰谷切换前后保持在组件内部，修复临近切换时的横向溢出。
- 包含上一版的 OpenDesign Cookie、余额快速隐藏、费用页修复与内存优化。

[更新说明](update-notes-1.9.46.md)

## v1.9.45(2026-10-29)—— 额度查询、余额隐藏与内存优化

- OpenDesign 支持网页 Cookie 与当前工作区查询，新增具体配置步骤。
- 显示设置提供可选的余额隐藏操作，金额、进度条与悬停内容同步隐藏。
- 同一会话只缓存最新记录版本，限制统计快照总量，并释放闲置的前后端缓存。
- 针对 [#440](https://github.com/Han-1413141/dsh-cost-meter/issues/440) 将命令弹窗费用内容与 dsh-context 原卡片分开，避免异步加载改变上游测量高度；感谢 @LUgABeEEE 的对照测试与探针。
- 费用明细加载超时可重试；修复 [#438](https://github.com/Han-1413141/dsh-cost-meter/issues/438) 的按钮错位，感谢 @fouriyeo 的报告与定位。
- 合并 @windybirth 的 [#437](https://github.com/Han-1413141/dsh-cost-meter/pull/437)，修复 Anthropic 主窗口的误报红色并补充重置时间与预测。

[更新说明](update-notes-1.9.45.md) · [OpenDesign 配置](opendesign-billing.md)

## v1.9.44(2026-10-28)—— 峰谷游标与模型、套餐目录

- 修复 [#434](https://github.com/Han-1413141/dsh-cost-meter/issues/434) 的固定游标；报告者为 [@shutongX](https://github.com/shutongX)。
- 补入 Kimi K3.1 Pro / Highspeed、MiniMax M3.1 Flash 等模型及 OpenCode Go / Zen、OpenRouter 的新条目。
- 更新 Kimi 新套餐与 MiniMax M Plan 说明，并兼容 Kimi 新旧额度响应。

[更新说明](update-notes-1.9.44.md) · [目录与来源](catalog-2026-10-28.md)

## v1.9.43(2026-10-28)—— 空闲扫描修复、统一显示引导与订阅兼容验证

- billion-context 使用运行中实例与异步目标元数据识别，空闲不再调用全量插件清单；账本格式和补记机制不变。
- 五个首次显示介绍合并为一个可选提示，尊重旧已读标记与用户设置。
- 验证 Codex 订阅实际发布包至 3.2.0 后更新兼容基线；贡献者与原始问题见 [CHANGELOG](../CHANGELOG.md#1943---2026-10-28)。

[更新说明](update-notes-1.9.43.md)

## v1.9.42(2026-10-28)—— 提醒交互、计价币种保护与纯文本侧栏

- 修复余额刷新提醒的点击拦截与保存失败后重现；已读本地持久化，重复挂载同步关闭。
- 侧栏新增“隐藏进度条，仅显示紧凑文本”，保留数字、计价时间、悬停与刷新操作。
- 官方价格同步跨币种时拒绝不完整的模型集合，避免旧数值被错误重标币种；不自动重算历史费用。
- 同时发布既有的多账号查询、Go 订阅归类、Agent Teams 合计、百度 Token Plan、官方渠道余额过滤与自定义余额链接改进；贡献者及原始 issue/PR 保留在 [CHANGELOG](../CHANGELOG.md#1942---2026-10-28)。

[更新说明](update-notes-1.9.42.md)

## v1.9.41(2026-10-26)—— Web 启动修复与账本配置恢复

- 修复 Web 端 chain 插槽缺少 `select` 导致插件加载失败的问题。
- 账本与独立配置备份先刷盘再替换；账本损坏或缺失时恢复自定义余额源等设置。
- 保留损坏账本和恢复日志，备份沿用凭据脱敏规则；仅用量变化时不重复写配置备份。
- 感谢 [@korion3](https://github.com/korion3) 在 [#413](https://github.com/Han-1413141/dsh-cost-meter/issues/413) 报告、定位并提供修复，以及 [@kevindawn11-hash](https://github.com/kevindawn11-hash) 在 [#412](https://github.com/Han-1413141/dsh-cost-meter/issues/412) 提供故障证据和修复建议。

[更新说明](update-notes-1.9.41.md)

## v1.9.40(2026-10-26)—— 费用提示与余额查询优化

- 费用误差说明移入设置页，以普通灰字按需显示，减少聊天中的打断。
- 增加余额查询等待与限流处理，减少无效请求及相关使用风险；连续手动刷新遵守服务端等待时间。
- 成功恢复或切换查询来源后清除对应等待状态，保留可见的错误信息。
- 感谢 [@qingyu-ye](https://github.com/qingyu-ye) 在 [#409](https://github.com/Han-1413141/dsh-cost-meter/issues/409) 提供问题报告和附件。

[更新说明](update-notes-1.9.40.md)

## v1.9.39(2026-10-25)—— 计费恢复、请求取消与导出清理

- Zod 升级至 4.6.6，修复超长集合校验内存占用漏洞；避免本进程流元数据读写在 Windows 上冲突。
- 修复扫描中断、文件和归档读取失败后的计费补录，保持空闲增量扫描。
- 归档同步成功后再移除原文件；网关和 WorkBuddy 查询完整响应取消。
- 主动清理过期导出任务，限制导出资源占用，并保留非法 Token 分项之外的有效费用。

[更新说明](update-notes-1.9.39.md)

## v1.9.38(2026-10-25)—— dsh-xdpool 的 WorkBuddy 积分适配

- 读取 XD Pool 国内、国际账号积分，支持当前、全部和勾选账号。
- 增加积分来源选项，区分连接插件与 XD Pool 的账号，保留查询失败和无数据状态。
- 精确归类两个 WorkBuddy 池路由，保留手动覆盖和历史总金额；完成已发布版本接口验证。
- 感谢 @qiyeren 的需求建议：[issue #404](https://github.com/Han-1413141/dsh-cost-meter/issues/404)。

[更新说明](update-notes-1.9.38.md)

## v1.9.37(2026-10-25)—— 对话费用导出与额度窗口排序

- 单个对话费用明细和设置概览增加导出入口，支持 CSV / JSON 及完整调用明细。
- 支持全部记录和当前筛选范围，保留历史金额、币种、API / Plan 与子代理归属。
- 窗口按 5h、日、周、月排列；火山 Coding Plan 仅显示 5h、周、月。

[更新说明](update-notes-1.9.37.md)

## v1.9.36(2026-10-24)—— 余额名称选项与输入区额度位置

- 余额默认使用简短名称，来源名称可在显示设置中开启，悬停提示保持来源说明。
- Go 与各家 Coding Plan 可直接选择输入框上方，支持多个位置组合和单家独立控制。
- 保留旧横条设置；仅在输入框上方显示时，查询、刷新、保存与重启恢复均正常。

[更新说明](update-notes-1.9.36.md)

## v1.9.35(2026-10-24)—— 火山方舟计费与余额提示

- 识别 YYMMDD 日期快照，并为 volcengine / ark 使用不豁免节假日的工作日峰谷规则。
- 峰谷显示优先跟随当前会话渠道，无会话时读取宿主公开的默认模型渠道。
- 余额卡标明 DeepSeek 来源，提示分成短行，搜索用量缺失只保留次数和统计提醒。
- 保留旧价格版本及官方渠道对账范围；感谢 @littleyellowbicycle 的 #399、#400、#401 复现、定位与建议。

[更新说明](update-notes-1.9.35.md)

## v1.9.34(2026-10-24)—— 空闲扫描与计费历史存储

- 空闲扫描异步检测会话目录变化，跳过未变化目录中的已完成流，消除每轮逐文件同步查询。
- 新增存储统计、清理预览与确认、7/30 天或全部保留选项，以及默认只预览的 CLI。
- 先压缩归档已完成流，再清理原始辅助文件，保留费用、调用次数、明细及重放能力；自动维护每小时执行。
- 根据 @ZiYuan258 的 #397 报告与建议修复；受控复现、数据一致性和浏览器操作范围见更新说明。

[更新说明](update-notes-1.9.34.md)

## v1.9.33(2026-10-24)—— 上游新版兼容验证

- 验证 billion-context 0.1.205 / 0.1.206、Codex Subscription 3.1.6 和 Codex Connect alpha.10 的实际发布包，费用插件运行时代码保持原样。
- 新增 Connect 额度解析与只读状态路由检查，覆盖当前账号快照、登录/额度失败及鉴权；新版本进入持续集成，监控基线同步更新。
- 处理 `github-actions[bot]` 的 #392、#393、#394 监控报告；详细范围和发布包指纹见兼容监控文档。

[更新说明](update-notes-1.9.33.md)

## v1.9.32(2026-10-24)—— dsh-chatgpt-sub 图形化额度

- `dsh-chatgpt-sub` 接入现有 ChatGPT (Codex) 额度卡片与输入区横条，显示实际剩余比例和重置时间，支持周窗口单独显示及点击刷新。
- 新增同名数据源，并加入自动检测；先确认已绑定，再通过 DSH 托管凭据查询，错误信息不携带令牌。
- 通过真实 DSH 宿主和浏览器检查；额度及账号使用模拟响应验证。

[更新说明](update-notes-1.9.32.md)

## v1.9.31(2026-10-23)—— 插件配置入口与费用一致性修复

- 插件详情页接入完整费用设置，与左下角设置共用组件、实时快照、配置保存和按需加载；旧宿主保留设置入口。
- 预备只展示实时费用、余额、额度、预算、Token 用量和今日会话的设置页，不提供配置控件；本版本保持关闭，两个现有入口仍可配置。
- 修复两个入口并发保存时旧请求覆盖新操作的问题；共用串行保存队列，失败后后续修改仍可提交。
- 修复外部调用记录和旧账本价格修复使用显示汇率的问题；人民币价格统一使用 CNY 汇率，美元或欧元显示不再改变计费金额。
- 价格修复同步更新已冻结的人民币、欧元金额，保留记录时的汇率；日级模型汇总即使美元金额一致，也会修复可由完整会话记录确认的币种金额差异，缺失记录不当作零。
- Add shared settings to plugin details and prepare a disabled read-only overview. Serialize saves across both entries, use CNY FX for CNY billing, and keep repaired historical currency amounts consistent with recorded rates.

[更新说明](update-notes-1.9.31.md)

## v1.9.30(2026-10-23)—— 后台保存降级与 OpenCode Go 计费修复

- 后台线程失败后立即同步保存待写用量，本次运行只告警一次，后续定时保存继续使用同步路径；保留跨宿主锁重试与提交回执恢复。
- 服务端、浏览器和发布产物补齐 `dsh-opencode-go` 别名，修复新调用的套餐/API 分类；保留手动覆盖与 API 等值金额。
- 感谢 @2239058652（#387）提供复现与根因分析，感谢 @ZIye1208（#389）提供渠道对照和补丁验证。

[更新说明](update-notes-1.9.30.md)

## v1.9.29(2026-10-23)—— 桌面侧栏与账本卸载修复

- 独立打包后台账本线程，修复 v1.9.28 在部分 Desktop/Web 环境中找不到 `@deepseek-ai/dsh-home-paths`、反复保存失败的问题。
- 卸载时异步等待账本写入；超时后终止线程、释放其独占锁并完成最终保存，避免占住宿主重载流程。
- 收紧桌面皮肤拉伸造成的侧栏底部空白；OpenDesign 余额移至标题右侧；今日消费与余额同行时保留首行对齐，并完整显示第二行 Token 数。
- 验证已有 pi-ai Codex 额度读取、旧 RPC 清单兼容和重载流程；测试使用真实 DSH 宿主及模拟账号响应。

[更新说明](update-notes-1.9.29.md)

## v1.9.28(2026-10-23)—— 计费完整性、后台保存与兼容修复

- 完成代码审查中的 9 项修复及 6 项优化：修复日志漏读、输出预算、乱序去重、billion-context 零明细漏记、Token 总量、真实额度周期、空百分比与发布脚本。
- 日常账本后台保存，保留跨宿主合并、原子替换、卸载提交及确认丢失恢复；查询开关不再改变历史套餐归属。
- 辅助日志轮转压缩并保留历史，增加增量发现；网络读取统一限制实际正文与解压输出，缓存及回归测试覆盖边界。
- 本机单次样本：10,000 行后台保存主线程延迟约 40 ms；4,800 次调用冷缓存费用明细约 760 ms 显示完整统计。合成测量不代表生产平均值。

[更新说明](update-notes-1.9.28.md)

## v1.9.27(2026-10-23)—— OpenRouter 重启冷却与已合并修复发布

- OpenRouter 启动与定时同步共用持久化的一小时冷却，失败或下载途中退出后不因重启立即重试；并行宿主只放行一次自动任务。冷却期间不改写账本或刷新状态，手动同步仍可立即执行。
- 发布 master 已合并的修复：DSH 内置 pi-ai Codex 额度、直接重载后的观察器与 RPC 恢复、billion-context 代理用量漏记恢复、Antigravity 项目与 Gemini 额度、WorkBuddy 紧凑标题及今日/余额同行对齐。
- 感谢 @yanzhaohui1999（#384）的流量测量、代码定位与冷却建议，以及 @Sieuno（#382）、@SternChiri（#377）的问题报告和 @Oct1AtJoe（#381）的代码贡献；具体来源见更新说明。

[更新说明](update-notes-1.9.27.md)

## v1.9.26(2026-10-21)—— OpenDesign 额度窗口修复

- 修复 OpenDesign 的 5 小时与每周额度颠倒问题：18,000 秒对应 5h，604,800 秒对应每周，使用比例和重置时间始终取自同一条窗口记录。
- 侧栏、设置页和输入区额度条使用统一结果；覆盖返回顺序变化、中英文及已用/剩余两种显示方向。

[更新说明](update-notes-1.9.26.md)

## v1.9.25(2026-10-21)—— WorkBuddy 多账号统计与设置修复

- WorkBuddy 新增当前账号、全部账号和勾选账号统计，显示剩余积分及今日、近 7 天、启用以来观测到的积分减少；保留全部调用的 API 等值费用。
- 接入独立多账号接口，本地查询绕开全局网络代理；查询失败保留未知状态，旧接口保留单账号兼容，不把部分数据当作完整总额。
- 修复旧配置缺少新字段导致保存失败，以及旧宿主不支持新增侧栏字段时的兼容问题。已有价格、历史金额和非法值校验保持有效。
- 将峰谷与合并侧栏引导挂到页面顶层，保留非模态行为，修复被会话遮挡后无法点击的问题。
- 修复本轮费用强制显示至少 8 位小数的问题，金额遵循显示设置，单价保留精度；感谢 @mzjqwq 的 #374 报告。
- 感谢 @picklerick422（#371）、@hua0424（#372）和 @paperclip476-sys（#373）的报告、定位与复现，详细署名见更新说明。

[更新说明](update-notes-1.9.25.md)

## v1.9.24(2026-10-21)—— dsh-connect-workbuddy 积分适配

- 新增从 `dsh-connect-workbuddy` 读取国内、国际版已选账号的积分和最近到期时间，继续兼容原 `dsh-workbuddy-connect`。
- 支持未登录及关闭区域的回退、有效零积分和查询错误提示，不复制凭据，也不调用模型探测、签到或账号刷新接口。
- `workbuddy-global` 沿用 WorkBuddy 套餐分类，并修正历史 API 归属，保留原金额、各币种记录、Token 和调用数。

[更新说明](update-notes-1.9.24.md)

## v1.9.23(2026-10-21)—— 团队费用汇总与价格列表清理

- 主代理窗口自动包含智能体团队成员及其子代理的费用、Token 和调用明细，保留逐代理记录，不重复入账，也不归并普通分叉会话。
- 已删除的供应商和模型从当前价格配置列表隐藏，历史账本、保存的价格与统计设置保留；渠道目录变化后刷新缓存。
- 上下文洞察联动区跟随显示币种与当前显示汇率即时更新，保留非缓存参考价说明。
- 感谢 [@Theicecold](https://github.com/Theicecold) 在 [issue #367](https://github.com/Han-1413141/dsh-cost-meter/issues/367) 报告币种不一致并建议统一显示。

[更新说明](update-notes-1.9.23.md)

## v1.9.22(2026-10-20)—— WorkBuddy 国际版计费分类修复

- 国际版 `workbuddy-ai` 沿用 WorkBuddy 套餐设置，修正套餐等值金额误计入 API 支出的问题。
- 升级启动时自动修正历史每日、会话和模型明细的 API 分类，保留原金额、各币种记录、历史价格、Token 和调用数。
- 支持自定义渠道的显式 plan/api 配置，保留模型级覆盖与官方搜索、抓取请求费的 API 分类。
- 费用明细先显示包含子代理的完整汇总，再加载步骤图表；逐次调用列表在展开时渲染，减少首次打开的等待。
- 感谢 [@pcs801](https://github.com/pcs801) 在 [issue #364](https://github.com/Han-1413141/dsh-cost-meter/issues/364) 提供复现数据、原因定位和修复建议。

[更新说明](update-notes-1.9.22.md)

## v1.9.21(2026-10-20)—— 侧栏透明度适配修复

- 修复侧栏合并卡片、简洁卡片和模型费用等组件未跟随透明度设置的问题。开启“跟随皮肤透明度”后，侧栏卡片不再叠加独立底色，关闭后恢复原样。
- 覆盖标准、紧凑、简洁和合并四种布局，以及今日与余额同行、余额进度条和套餐卡片；弹窗继续保留至少 90% 不透明度。

[更新说明](update-notes-1.9.21.md)

## v1.9.20(2026-10-20)—— OpenDesign 额度窗口对应修正

- 修正 OpenDesign 的 5 小时与周额度对应关系，使用量百分比和重置时间跟随同一窗口对调，设置卡片、侧栏和额度横条使用统一结果。

[更新说明](update-notes-1.9.20.md)

## v1.9.19(2026-10-20)—— 侧栏对齐与显示设置精简

- 统一侧栏峰谷条、余额、今日用量、模型费用、预算、Coding Plan、Codex 与网关额度的内容边线；标题靠左，金额与比例靠右，模型卡片展开箭头移到标题后。
- 标准、紧凑、简洁和合并卡片沿用各自的留白，兼容“今日消费与余额同行”；长标题在窄侧栏内换行或省略，避免挤出金额。
- 显示设置顶部缩小留白，“使用示例数据”并入区域切换工具栏；透明度与 billion-context 兼容提醒移入右侧默认收起的“通用设置”。侧栏布局继续默认展开。
- 简洁卡片隐藏右侧滚动条和上下箭头，内容较多时仍可通过滚轮、触控和键盘滚动查看。

[更新说明](update-notes-1.9.19.md)

## v1.9.18(2026-10-20)—— WorkBuddy 加密登录、公告交互与快照计价

- WorkBuddy 积分优先读取连接插件的本地状态接口，兼容加密登录文件；移除“重新登录生成明文副本”的错误提示，同一条刷新错误只显示一次。已用真实加密登录文件验证查询值与上游一致。
- 更新公告改为非模态窗口，补齐皮肤兼容标记；被隐藏时不再让宿主进入 inert 状态。感谢 [@SherUnlocked-4869](https://github.com/SherUnlocked-4869) 在 [issue #355](https://github.com/Han-1413141/dsh-cost-meter/issues/355) 提供环境、A/B 复现和原因定位。
- Ollama Cloud 的 `deepseek-v4.1-flash:1017`、`deepseek-v4-pro:0813` 等快照与连续安全后缀可自动匹配，显式映射同样使用 Ollama 峰谷日历。冻结历史匹配策略，旧账本加载、回放和重启不自动改价；手动模型重算保留原汇率。感谢 [@LetterXbox](https://github.com/LetterXbox) 在 [issue #356](https://github.com/Han-1413141/dsh-cost-meter/issues/356) 提供复现、定位及历史保护要求。

- UI 设置增加“今日消费与余额同行”独立开关，保留现有布局、悬停详情和余额进度条。感谢 [@zhuwnq](https://github.com/zhuwnq) 在 [issue #359](https://github.com/Han-1413141/dsh-cost-meter/issues/359) 提出需求。
- 整合 [@LetterXbox](https://github.com/LetterXbox) 在 [PR #358](https://github.com/Han-1413141/dsh-cost-meter/pull/358) 提交的历史时间线恢复与升级测试，扩展自动匹配时继续保留原账单和策略切换时间。

[更新说明](update-notes-1.9.18.md)

## v1.9.17(2026-10-20)—— 侧栏显示、排序保存与皮肤公告修复

- 主页侧栏恢复普通展示，移除六点拖动手柄、额外左侧留白和保存提示；拖动与方向键排序仅保留在“费用 → 显示”的预览中。
- 修复网关卡片拖动遗漏来源 ID 导致排序保存失败的问题；无效排序标识在提交前过滤，保存失败后仍可继续修改组件显示。
- “侧栏布局”默认展开，切换组件时保持用户的展开选择；四种布局缩略图在窄面板中排为两列。
- 合并卡片使用对称内边距和紧凑行高，统一简洁卡片的今日行背景；移除拖动造成的多余空间，三行卡片不再出现内部滚动条。
- `dsh-our-free-model` 免费计费选项改为同一行的开关与文字，说明缩短；仅该插件后续调用记为免费，Token、历史费用与其他渠道规则不变。
- 修复皮肤隐藏更新公告却留下模态锁定的问题：为公告补齐 dialog 语义与显示样式，无法显示时关闭模态，避免锁住整页。感谢 [@SherUnlocked-4869](https://github.com/SherUnlocked-4869) 在 [#355](https://github.com/Han-1413141/dsh-cost-meter/issues/355) 提供复现和定位。
- 纳入 [@LetterXbox](https://github.com/LetterXbox) 在 [PR #358](https://github.com/Han-1413141/dsh-cost-meter/pull/358) 提供的 Ollama Cloud 快照模型日历修复，问题来源 [#356](https://github.com/Han-1413141/dsh-cost-meter/issues/356)。带标签模型仍需已有价格或手动映射，历史金额保留原规则。

[更新说明](update-notes-1.9.17.md)

## v1.9.16(2026-10-20)—— 搜索版本、合并侧栏、免费模型与提醒修复

- 读取 DSH `web.searchProvider`／`web.fetchProvider`，在调用开始时保存所选提供方，并结合实际接口区分旧版 Messages 搜索与新版 Search／Fetch API。新版独立接口按成功请求每千次 ¥5 计费；旧版保留模型 Token 费用，已观察到的服务端成功搜索在北京时间 2026 年 11 月 1 日 00:00 前免请求费，此后按次收费。历史记录保持调用时的版本、单价与汇率。
- “今日”支持仅费用、仅 Token、同时显示；预览费用与 Token 子项各有独立虚线和开关，窄侧栏自动换行。
- 显示设置预览与实际主侧栏支持拖动排序和方向键移动；不同套餐卡片独立排序，Go 与预算分开显示。自动保存顺序，保存失败保留原顺序，隐藏再显示后仍恢复已保存的位置。[更新说明](update-notes-1.9.16.md)

- 新增“合并卡片”侧栏样式，将今日 Token 与费用、余额和峰谷进度放在同一张卡片中，提供一次性介绍与可选启用入口；原有布局、组件开关和拖动排序继续可用。
- 检测当前宿主已启用的 `dsh-our-free-model` 后，可在“价格 → 按模型设置”选择将其两个渠道之后的所有调用按零费用统计；保留真实 Token，不影响其他渠道和已保存的历史单价。
- 修复 Codex 显示开关只改变侧栏位置、没有启用额度查询的问题；查询开关可直接设置并保存，未开启时提供入口，页签统一对齐。感谢 [@forkhala](https://github.com/forkhala) 在 [issue #350](https://github.com/Han-1413141/dsh-cost-meter/issues/350) 提供重启和手改账本的对照复现。
- Go 悬浮详情同时显示 5 小时、周和月用量，以及三个窗口各自的重置时间；峰价浮层使用浏览器顶层显示和页面级后备挂载，限制低高度窗口中的弹窗高度。
- `billion-context` 兼容提醒的确认记录保存到账本；增加“不再弹出此提醒”及“费用 → 显示”设置开关，切换地址、重启及兼容状态往返变化后保留选择。
- 千问 CLI 的普通查询保留 15 秒超时，订阅兜底查询使用 60 秒，提示说明 CLI 响应耗时。感谢 [@forkhala](https://github.com/forkhala) 在 [issue #349](https://github.com/Han-1413141/dsh-cost-meter/issues/349) 提供计时与复现，感谢 [@orshih6](https://github.com/orshih6) 在 [PR #351](https://github.com/Han-1413141/dsh-cost-meter/pull/351) 提供分命令超时实现和回归测试。

## v1.9.15(2026-10-19)—— 皮肤透明度选项与 Cline Pass 额度

- 新增默认关闭的“跟随皮肤透明度”：费用页复用设置窗口背景，统计正文共用弹窗背景；浮层保留至少 90% 不透明度。关闭后恢复现有遮挡效果。感谢 [@MuFeng262](https://github.com/MuFeng262) 在 [issue #345](https://github.com/Han-1413141/dsh-cost-meter/issues/345) 报告液态玻璃色块问题、定位强制 alpha 的原因并提出可选开关。
- 支持 Cline Pass 5 小时、周、月额度，汇总在一张卡片中；补齐前后端套餐名称识别，拒绝无效额度类型。感谢 [@kongxiangyiren](https://github.com/kongxiangyiren) 在 [PR #343](https://github.com/Han-1413141/dsh-cost-meter/pull/343) 提供实现和回归测试。[更新说明](update-notes-1.9.15.md)

## v1.9.14(2026-10-19)—— ChatGPT 订阅插件 Codex 额度

- 支持 `@eddyskywalker/dsh-chatgpt-subscription` 当前账号的 5 小时、周额度与重置时间，侧栏和输入区沿用现有剩余额度显示。
- 自动检测加入该插件，也可指定 `chatgpt` 来源；登录后恢复查询，点击手动刷新，只返回周窗口的账号不显示 5 小时额度。查询使用已登录插件，不发送模型请求。[更新说明](update-notes-1.9.14.md)

## v1.9.13(2026-10-19)—— 会话列表金额、额度显示与计费修复

- 新增 WorkBuddy 官方积分余额，读取本地登录文件，支持个人与企业账号；默认关闭。感谢 [@SternChiri](https://github.com/SternChiri) 在 [PR #341](https://github.com/Han-1413141/dsh-cost-meter/pull/341) 提供实现和测试，凭据与计费适配源自 [@corrinehu 的 dsh-workbuddy-connect](https://github.com/corrinehu/dsh-workbuddy-connect)，已保留 MIT 许可。
- 会话列表支持累计／今日金额及 Token 悬停说明；CommandCode 新增月额度比例，Codex 显示剩余额度进度与重置时间。
- 模型统计显示宿主目录名称；修复本轮费用的币种参数，验证 OpenCode Go 认证回归。
- Ollama Cloud 的 DeepSeek V4.1 Flash / V4 Pro 改按 Ollama 自己的峰谷时段计费（周一至周五 12:00–18:00 UTC 峰时，其余时段与周末谷价，无中国法定假日规则）；DeepSeek 官方、OpenCode Go、本地模型与其他渠道不变。
- 历史价格版本保留各自的时段规则，更新前的调用不会因加载或回放改价；需要时按渠道模型手动重算。峰谷状态指示与提醒仍只显示 DeepSeek 官方时段。[更新说明](update-notes-1.9.13.md)

## v1.9.12(2026-10-19)—— 侧边调整、紧凑布局与隐藏子项预览

- 恢复左预览右调整，相关选项成组排列；隐藏组件及内部子项保留淡灰，补齐输入区模型与独立额度胶囊预览。
- 修复放大预览关闭按钮的点击范围和滚动定位，覆盖窄面板、深浅色及开关保存回归。[更新说明](update-notes-1.9.12.md)

## v1.9.11(2026-10-19)—— 统一显示开关、侧栏金额与上游兼容验证

- 每个组件共用右侧显示开关，移除重复勾选项；今日费用及模型摘要金额靠右，官方 Flash 名称统一为 V4.1 Flash。
- 实际发布包验证 billion-context 0.1.201 与 dsh-codex-subscription 3.1.1，覆盖直连、原生回退、周额度、双窗口及 RPC；更新监控基线和 CI。[更新说明](update-notes-1.9.11.md)

## v1.9.10(2026-10-19)—— 费用明细提速、午夜黑控件与 Windows 账本锁

- 4,800 次调用及两层子代理的真实浏览器冷打开测试，费用合计在 835 ms 内显示；修复午夜黑皮肤下“今日”按钮和显示设置下拉菜单的文字对比度。
- 正常写入不再同步启动 PowerShell；修正新旧锁格式混用和 PID 复用后的回收，防止误删活动锁，保留原生身份精度与未知身份保护。[更新说明](update-notes-1.9.10.md)

## v1.9.9(2026-10-19)—— OpenCode Go 凭据读取与认证错误修复

- 兼容独立 Key、模型路由凭据、OpenCode 环境登录态和自定义数据目录；修复重复 Bearer 认证头，区分 401 与工作区无订阅权限。[更新说明](update-notes-1.9.9.md)

## v1.9.8(2026-10-19)—— 峰谷弹窗皮肤兼容与悬浮挂件点击修复

- 峰谷弹窗脱离皮肤侧栏的层级与裁切，恢复鼠标交互，保持不透明主题背景；实际加载 Deep Whale 的 Maid Atelier 与 Orca Link 两套皮肤验证。
- 修复不透明角色图与侧栏提示重叠时，鲸鱼挂件的页面级鼠标拦截吞掉提示按钮点击的问题；关闭与布局选择均可操作，外部拖动保持可用。[更新说明](update-notes-1.9.8.md)

## v1.9.7(2026-10-18)—— 侧栏引导关闭与皮肤兼容

- 引导避开桌面端标题栏，并使用非模态浏览器浮层解决皮肤、插件容器裁切与层级遮挡；一次关闭同步隐藏重复挂载的提示。[更新说明](update-notes-1.9.7.md)

## v1.9.6(2026-10-18)—— 余额恢复显示、CLIProxyAPI 局域网设置与额度条背景

- 官方余额重新开启后立即恢复；CLIProxyAPI 每个来源提供准确主机白名单与非回环 HTTP 开关；输入区额度组件背景跟随页面。[更新说明](update-notes-1.9.6.md)

## v1.9.5(2026-10-18)—— Codex 额度恢复显示与兼容插件监控

- Codex 查询失败保留提示和点击重试入口，登录后自动恢复，关闭后停止查询；GitHub 每日检查三个兼容插件的发布版本与接口变化。[更新说明](update-notes-1.9.5.md)

## v1.9.4(2026-10-18)—— 定价列表、模型统计、独立显示与 OpenDesign 修复

- 定价列表保持模型顺序，自定义编辑只定位一次；各模型可独立计入今日、月度累计和预算。显示设置统一组件开关与套餐账户选择，峰谷新增时间进度条。修复 OpenDesign 凭据保存、别名状态与部分失败反馈，加入 Codex 双窗口和来源切换保护。[更新说明](update-notes-1.9.4.md)

## v1.9.3(2026-10-18)—— Codex 兼容交互与费用设置布局修复

- 兼容弹窗可立即关闭，修复热更新后的归类接口 404 和 Codex 标签页空白；概览卡片及统计页面减少留白，兼容设置默认收起。[更新说明](update-notes-1.9.3.md)

## v1.9.2(2026-10-18)—— 额度查询、自定义余额、皮肤与性能修复

OpenDesign 改为直接读取 Control Key preflight；自定义余额支持相对路径和显式配置的局域网 HTTP；新增 WorkBuddy2API 积分预设；修复皮肤透明度透出，并减少自动语言模式的设置读取开销。见[配置说明](custom-balance-sources.md)与[性能、透明度测量](performance-2026-10-18.md)。

> 本文是面向使用者的版本更新总览；逐条开发记录见 [CHANGELOG.md](../CHANGELOG.md),完整提交历史见
> [Commits](https://github.com/Han-1413141/dsh-cost-meter/commits/master)。

v1.9.1 未单独发布到 npm，下列记账、落盘与渲染优化随 v1.9.2 一并发布。见[本版更新说明](update-notes-1.9.2.md)。

## v1.9.1(2026-10-18)—— 皮肤半透明透出修复与性能优化

- 修复皮肤插件把主题别名调成半透明后，插件浮层与弹窗（统计明细弹窗、额度引导、峰谷提醒、费用明细、组合浮层等）透出后方页面内容的问题：改为「本地不透明基底 + 皮肤色渐变叠层」合成，保留皮肤色调，默认主题视觉不变。[更新说明](update-notes-1.9.1.md)
- 性能优化：记账不再每笔重建价格历史快照（1000 笔 1308ms → 93ms）、落盘合并去掉冗余深拷贝（flush 约 40ms → 30ms）、统计渲染缓存键改用 `pricesRev`（2.55ms → 0.015ms）、设置页差异比较引用短路；账本内容与历史金额口径不变，无需迁移。[验证与影响](release-notes/v1.9.1.md)

## v1.9.0(2026-10-18)—— 订阅插件与 SQLite 会话存储兼容、手机端适配与 OpenDesign preflight 回退

- Codex / ChatGPT 订阅插件兼容：订阅用量自动归为 Plan，首次检测弹出一次性可关闭提示，设置页「Codex 订阅兼容」可随时重新操作；历史归类需用户确认且幂等。[更新说明](update-notes-1.9.0.md)
- better-session SQLite 会话存储兼容：会话后端自动探测，RDB 下回填/导入/历史重定价/逐会话统计继续可用；JSONL 行为不变，并修复 RDB 空扫描误消费一次性迁移标记。[兼容说明](better-session.md)
- 全部费用 UI 适配 dsh-pocket 手机端（≤1023px 与移动布局）；OpenDesign 增加 `/billing/preflight` Control Key 回退与窗口/钱包独立降级（#274，感谢 [@playgithub](https://github.com/Han-1413141/dsh-cost-meter/issues/274#issuecomment-6215322540)、[@codeforker654](https://github.com/Han-1413141/dsh-cost-meter/issues/274#issuecomment-6236228870)、[@yunjuanhuakai](https://github.com/Han-1413141/dsh-cost-meter/issues/274#issuecomment-6236591566)）。[验证与影响](release-notes/v1.9.0.md)

## v1.8.36(2026-10-17)—— 旧会话金额修复、赠送余额对账与 DSH 0.2.1-rc.2

- 修复 [#300](https://github.com/Han-1413141/dsh-cost-meter/issues/300)：升级后老会话费用显示 ¥0；冻结汇率金额随首次落盘持久化，跨进程合并不丢失不重复，客户端增加 USD 回退。USD 账本与历史金额不变。
- 修复 [#302](https://github.com/Han-1413141/dsh-cost-meter/issues/302)：赠送余额部分到期/回收不再误报消费偏差，改为重置基准并给出一次性说明；真实 drift 仍提示。
- DSH 最低要求 0.2.0，适配目标 npm `next` 0.2.1-rc.2；补充宿主内置 pnpm 供应链策略导致的安装/卸载失败排障。[验证与影响](release-notes/v1.8.36.md)

## v1.8.35(2026-10-16)—— DSH alpha.5 适配

- 新增官方 Search／Fetch API 次数费：有结果的成功请求 ¥0.005／次，保留历史汇率；网页抓取独立分类，不将本地抓取套成付费接口。[计费说明](web-request-fees.md)
- 完成真实 alpha.5 安装、启动、计费、搜索、RPC 和上下文界面验证，日常计费逻辑保持不变。
- 适配旧会话离线修复命令的新宿主加载方式，保留独占锁、原样备份和旧版本支持；更新兼容性声明及自动回归。[验证与影响](release-notes/v1.8.35.md)

## v1.8.34(2026-10-16)—— 压缩后的上下文费用校准

- 上下文参考费用改用与 dsh-context 标题、宿主占用环一致的校准总量，修正压缩后原始文本估算偏大的问题；分类保持比例估算，实际账单不变。
- 补充金额口径与分类估算说明，监听上下文占用变化，保留原有性能策略。
- 感谢 [1349422030 的截图与环境信息](https://github.com/Han-1413141/dsh-cost-meter/issues/293)。[更新说明](update-notes-1.8.34.md)

## v1.8.33(2026-10-16)—— Pro 价格修正与单模型历史重算

- 修复 [ztszzz733 提供报告与定位的 #292](https://github.com/Han-1413141/dsh-cost-meter/issues/292)，恢复 Pro 独立官方价格；官方同步同时更新旧 Flash 名称。
- 新增按渠道＋模型重算历史费用，保留其他模型、原调用汇率、完整备份与范围记录；不完整日志不改，升级不自动重算旧金额。[操作说明](model-history-repricing.md)

## v1.8.32(2026-10-16)—— Token Rhythm 可用余额

- 额度页新增 Token Rhythm 余额卡片，保存网站登录 Cookie 后显示官网人民币可用余额，沿用缓存、凭据库与显示设置。
- 核对当前官网钱包接口，区分可用余额、冻结金额与历史消费；凭据变更后旧结果作废，登录失效或金额缺失时提示错误。
- 感谢 [ykoneee 的需求与参考](https://github.com/Han-1413141/dsh-cost-meter/issues/290)，以及 [162568316 的认证与字段参考](https://github.com/162568316/dsh-tokenrhythm-bill)。[设置说明](tokenrhythm-balance.md)

## v1.8.31(2026-10-16)—— 价格设置与交互优化

- [Oct1AtJoe 的 PR #288](https://github.com/Han-1413141/dsh-cost-meter/pull/288)：Antigravity 额度优先查询生产端点，补齐 daily / sandbox 回退结果的解析。

- 接入 [UNscientific-9 的 PR #287](https://github.com/Han-1413141/dsh-cost-meter/pull/287)：价格模型搜索与选择合为单框，支持键盘和输入法，候选浮层沿用宿主主题并避开滚动裁剪。
- 修复该选择器搜索新模型后 Enter 仍选择旧值的问题；先定位并限制面板高度，再把末尾已选项滚入视野，搜索词改变时同步滚动。保留当前自定义价格、倍率和设置预览。
- 价格表统一使用 SVG 展开箭头；OpenRouter 重开恢复上次价格、搜索、排序和页码，一分钟内复用，后台更新失败保留旧表。
- 概览按可见数量等宽排列：显示今日费用时三张卡片同排，隐藏时两张平分；窄窗口统一纵向排列，避免“2＋1”留白。
- 价格设置拆为模型定价、参考价格表、同步与规则三个分区；默认显示常用的渠道模型定价，按需挂载其他分区。
- 模型先显示当前单价摘要，展开后以四个来源按钮切换自动、价格表、自定义、本地计价，只挂载对应控件；搜索复用已匹配结果，准备价格表选择时不改配置。
- 参考价格表改为可搜索、可按厂商筛选的列表，逐行展开编辑；统一输入、缓存读写、输出顺序，窄窗口使用带标签的输入区。
- 模型按卡片显示渠道、完整模型名、价格来源与匹配状态，加入已用模型搜索；首屏限制 24 个，搜索覆盖完整列表，可展开更多。
- 自定义价格使用完整宽度，币种、单价与倍率分组，实际价格分项显示；长名称换行，窄窗口调整列数，深浅色跟随 DSH 主题。
- 保留原有配置、倍率输入、价格匹配和历史计费规则；搜索及分区切换不保存配置，不触发历史重算。

## v1.8.30(2026-10-16)—— 渠道自定义价格、倍率与性能修复

- 模型下拉新增自定义价格，渠道＋模型独立保存；支持 USD/CNY，复用统一和独立倍率输入，显示折算后的实际单价，历史费用保持原值。
- 补充 StepFun 全球站 5 个模型的官方美元价格。参见[设置方法与价格来源](custom-model-prices.md)。

- #284：会话费用刷新改为依赖实际用量数值，修复投影每次返回新对象时“回读 → 渲染 → 再回读”的请求循环。页面隐藏时暂停，重新可见后刷新。
- 费用徽章只读取汇总，不再触发完整明细预计算；明细入口保留悬停、键盘聚焦预加载及已有缓存，打开页面后再计算缺失内容。
- 启动只恢复近期会话的轻量元数据，不扫描旧明细；只有实际查看的会话接收后台更新，关闭后 90 秒停止该后台工作。
- 上下文联动已挂载后不再随内部 DOM 更新反复查找卡片；提示弹窗打开后停止等待轮询，隐藏页面暂停等待。
- 刷新提示动画限定为两次，避免长时间查询时持续合成。
- 感谢 @KezhiAdore 在 #284 提供 macOS 开关对照、CPU/GPU 数据和代码线索。本地浏览器回归复现并修复重复请求，未将 Windows 测试结果当作 macOS 原机 CPU 复测。

## v1.8.29(2026-10-16)—— 显示设置与历史汇率保护

- 显示设置复用实际侧栏、模型和额度卡片；选择虚线框直接调整，右侧用实际组件预览简洁、标准、紧凑样式。正常字号、分区加载、局部尺寸监听，关闭后清理监听器。
- 可勾选“使用示例数据”，展示预算、余额、Go、套餐、模型等完整效果；示例不写入账本、不启用账户请求。修复组件菜单的提示文字选项，简化“仅显示金额”说明。
- 自动保存从 600ms 缩短到 120ms，连续编辑串行提交，关闭设置时提交待保存项；显示修改不再触发套餐历史重算，也不等待远程额度查询。
- 货币符号随币种选择，移除独立编辑框；保留升级前保存的自定义符号。
- 每日后台更新 ECB 参考汇率，失败保留旧值，支持手动关闭；历史费用保存当时的折算金额，汇率更新不重算旧账。缺少历史汇率的旧聚合记录保留升级前显示金额。
- #282：价格映射选择器按模型和提供商筛选，大目录只渲染前 80 个结果，保留当前选择与键盘操作。感谢 @lxz946786639 提出渠道价格下拉筛选建议。
- #279：生成、摘要期间暂停联动上下文测量与历史扫描，保留上次结果，结束后刷新；加入不包含会话内容的断流诊断说明。感谢 @nico-zhuang 提供故障场景和因果边界。尚未复现原始上游断流。

## v1.8.28（2026-10-15）—— 原版 billion-context 自动接入

- 原版 0.1.181 及更新版本无需安装配套兼容包；相关接口不变时自动接入，变化时提供群与 issue 反馈入口。
- 支持插件并行启动和费用插件重载，修复响应结束后保存会话造成的计费确认延迟。
- 更新后完全重启 DSH 及其本地代理。详见 [1.8.28 更新说明](update-notes-1.8.28.md#中文)。

## v1.8.27（2026-10-15）—— 历史价格保护与插件内部计费

- 历史调用保存价格版本，修改单价、映射或价格币种只影响后续调用；主动重算前确认，保留原金额、价格版本和完整账本备份。
- 模型价格支持搜索，修复会话费用消失和分叉继承历史重复计费。
- billion-context 从 0.1.181 起按实际接口检查兼容，记录内部压缩、重试及子代理调用；0.1.180 及更早版本提示升级，接口变化时提供群和 issue 反馈入口。
- 新增 OpenDesign 35 个模型价格及工作区额度／钱包查询，补齐其他渠道价格、缓存写入价编辑和套餐归属。
- 详见[v1.8.27 更新说明](update-notes-2026-10-15.md#中文)及[billion-context 配套包说明](billion-context-billing.md#中文)。

## v1.8.26(2026-10-14)—— 自定义渠道的套餐归属

- 在「设置 → 费用 → 用量 → 按模型统计」中，为自定义渠道的模型选择具体套餐，无需重新创建 DSH Provider。
- 自动识别渠道或模型 ID 中明确的厂商名称与套餐特征；手动设置优先。历史日、近期窗口统计及千问／SCNet 本地 Credits 使用同一归属。
- 后台恢复能完整核对的近期用量，保护已有费用和并发调用；新增可关闭的微信交流群提示，关闭后入口位于费用设置底部。

## v1.8.25(2026-10-14)—— Factory（Droid）订阅额度

- 支持 Factory Standard 与 Droid Core 两套额度的 5 小时、每周、每月窗口，默认 Standard，可在卡片中切换或同时显示。
- 额度卡片、侧边栏和输入框额度横条联动，支持手动刷新、自动缓存与可选组织 ID；凭据沿用 DSH 凭据库。
- 更新后在「设置 → 费用 → 额度」启用 Factory（Droid），按需选择显示位置。

## v1.8.24(2026-10-13)—— 千问个人订阅与模型计费选择

- 千问官方 CLI 在用量汇总缺少额度时补查订阅状态，显示有效个人订阅的月／周用量百分比、重置时间和总额度。
- 模型统计中的长名称不再遮住计费方式下拉框和 Plan 标签，窄窗口也能选择并自动保存。

## v1.8.23(2026-10-12)—— 深色皮肤下的模型选择菜单

- 修复 #258：价格设置中的模型下拉菜单随 DSH 皮肤显示背景与文字，无需悬停也能看清所有选项。
- 适配 dream-skin“午夜黑”及 DSH 原生明暗主题，保留模型选择与自动保存行为。

## v1.8.22(2026-10-12)—— 联动页签清理与百炼月额度

- 百炼 CLI 支持 Token Plan 个人版月额度字段，显示已用百分比、重置时间与来源，修复 #256 的空白卡片。
- 修复 #253 的最新反馈：联动保留会话页的原生“上下文”页签，反复开关不增加同名页签；三个入口的费用展示继续可用。
- 处理宿主同步插槽事件导致的安装重入，关闭及卸载时移除自己的费用区域和挂载，不修改会话、账本或其他插件注册。
- 如旧客户端已经遗留重复页签，更新后重新加载客户端或重启宿主一次。此后开关切换无需重启。

## v1.8.21(2026-10-11)—— 计费口径保存与新版 dsh-context 联动

- 修复 #253：API、Plan 和合计口径写入插件配置，关闭重开及重启后保留；首次选择前沿用既有全局口径。
- 联动按实际接口检测，移除精确版本名单；已验证 dsh-context 0.62.0、0.66.0、0.68.1 的三个入口及启停行为。

## v1.8.20(2026-10-10)—— 步骤计费与逐次调用详情

- “费用明细”默认显示全部轨迹步骤的费用占比圆环图，每块代表一步；每步独立圆环与 Token、单价明细默认折叠。
- 概览保留费用构成和紧凑计费轨迹，逐步显示输入、输出、缓存金额、总额及占比。
- 保留原有输入／输出／缓存费用构成。按已有步骤编号和工具名称关联费用，多工具步骤不会重复计费，不分析轨迹正文。
- 单次调用的费用、输入记录、模型回复、工具参数、结果与耗时可按需展开；清理重复说明，减少页面切换。
- 合入 #251，网关额度卡片可配置 1–1440 分钟刷新间隔。

![步骤计费预览](step-billing-preview.png)

[调用详情预览](call-detail-preview.png)

## v1.8.19(2026-10-10)—— 紧凑费用视图与加载优化

- 费用明细改为“费用概览、上下文、调用明细”三个视图，首屏集中显示指标与占比；上下文和最近一次调用并排，轮次、步骤和单价收起。移除两项说明折叠栏，统一使用“费用构成”等直接文案。
- 统一明亮的圆环图配色；新增逐次调用费用占比、缓存 Token / 输入费用对比，以及多模型和多环节费用分布。高费用的 7 次调用单列，其余合并，分母始终覆盖全部调用；点击可跨页定位，展开每次调用可看输入、输出和缓存构成。
- 提前准备当前对话的统计，概览不再等待上下文测量；同一会话和计价配置的内存结果先显示、后台刷新，切换会话或价格后隔离。缓存限制 32 项，卸载时清理。
- 同时读取子代理目录时合并请求，持久化目录短暂复用 5 秒，实时会话每次合并；显示设置保存不等待无关的冷额度查询。明确的余额、额度刷新仍等待对应结果。
- 增加跨页占比、图例跳转、缓存打开、目录并发与显示设置保存回归；保持只读、零额外模型请求与 dsh-context 原有兼容开关。

[界面预览](context-costs-design.md) · [检查范围与结果](maintenance-review-2026-10-10.md)

## v1.8.18(2026-10-10)—— 上下文费用圆环图与可选联动

- 新增只读的上下文费用构成：系统提示、工具定义、输入、技能、历史回复等按 Token 和参考输入费拆分；最近一次调用展示非缓存输入、缓存、输出与推理的用量计费。金额与占比采用圆环图和紧凑图例；悬停或键盘聚焦临时查看详情，移开后清除高亮，完整明细默认折叠。
- 对话入口直接显示当前对话的调用日志汇总、上下文费用和轮次明细，移除全局日期、排行与全部对话导航；日志可用但账本已过保留期时，不再先显示误导性的全局零费用。
- dsh-context 0.62.0 / 0.66.0 联动默认关闭，首次提供启用前后预览；用户选择后，在会话页、右侧栏及 /context 弹窗的当前上下文卡片内加入费用。关闭提示后不反复弹出，开关和预览保留在折叠设置中。
- 弹窗标题与关闭按钮固定在滚动内容之外，遮罩避开完整桌面标题栏；遵循 DSH 弹窗背景变量，修复 dsh-dream-skin 透明度设置未作用于费用弹窗的问题（#247）。
- 可见界面响应上下文和用量变化，并每 10 秒补充刷新；隐藏时暂停，失败保留同一对话的旧值。只读取宿主数据和已有价格，不发送模型请求、不改写上下文或账本。
- 性能：会话/统计页按会话、筛选条件和计价配置复用最近结果，合并在途请求；入口悬停或聚焦时预加载。OpenRouter 价格页复用最近快照；首次设置页先返回本地数据，再补齐余额和额度，不等待慢网络才显示整个页面。缓存只存在于当前客户端内存，限制数量与有效期。
- 增加真实 DSH 服务、两版 dsh-context 客户端及真实浏览器回归，覆盖会话隔离、弹窗关闭与键盘操作、明暗/窄屏布局、透明度变量和禁止外部请求。

[使用说明与界面预览](context-costs-design.md)

## v1.8.17(2026-10-09)—— 模型选择菜单显示 OpenRouter 单价

- 响应 [#244 的后续建议](https://github.com/Han-1413141/dsh-cost-meter/issues/244#issuecomment-6075764881)：悬停模型选择菜单中的 OpenRouter 模型，原生提示直接显示输入、输出、缓存单价、上下文长度和更新时间。
- 价格按完整模型 ID 匹配，免费与付费版本分别显示；菜单在前台打开时每分钟刷新，关闭后停止请求，失败保留旧价格并提示。界面支持中英文，沿用 DSH 的提示外观与模型选择操作。
- 只读取公开目录，无需 API Key，不产生模型调用费用；设置中的价格搜索面板继续保留。

## v1.8.16(2026-10-09)—— OpenRouter 模型价格查询

- 新增 OpenRouter 模型价格面板（#244）：在设置 → 费用 → 价格中按模型名称或完整 ID 搜索，按输入或输出价排序，展示缓存单价、上下文长度和官方模型链接。
- 打开面板及回到前台时查询，前台每分钟刷新，支持手动刷新、最近成功时间及价格变动提示；后台暂停轮询，失败保留旧价格与时间。查询只读取公开目录，无需 API Key，不产生模型调用费用，不修改计费配置和历史账本。
- 面板沿用 DSH 明暗主题、表格和控件，中英文对应，窄窗口内价格表可横向滚动；使用独立按需加载模块，保持主客户端低于 256 KiB。

## v1.8.15(2026-10-07)—— 费用明细标题栏避让与自动刷新

- 合入 UNscientific-9 的 [#240](https://github.com/Han-1413141/dsh-cost-meter/pull/240)，修复 [#239](https://github.com/Han-1413141/dsh-cost-meter/issues/239)。弹窗在桌面标题栏下方居中，兼容旧版 Windows、macOS、全屏与 Web；窄窗口保留边距，内容在弹窗内滚动。
- 客户端热更新替换陈旧样式，皮肤仍可覆盖弹窗定位。无效的宿主高度变量不会使弹窗失去高度限制。
- 自动刷新保留已显示的统计、明细和展开轮次，新用量入账后概览与明细同步更新；仅时间戳变化不发起请求。后台失败显示错误并保留旧值，明细可重试。
- 完整本地回归、242 条浏览器断言和 PR 的 12 项 CI 通过；另用发布客户端验证 54 种窗口布局与状态变化。主客户端 261,470 字节，双语文案完整保留。macOS 布局以宿主变量模拟验证，未执行原生 macOS 桌面测试。

## v1.8.14(2026-10-07)—— 账本锁 PID 复用恢复

- 修复 #237：旧锁中的 PID 被复用后，不再把无关进程误认成原锁持有者。新锁记录原生进程启动身份，兼容旧版空锁文件，恢复过程不重新定价、不修改账本金额。
- 保留匹配的有效持锁进程、身份不明或未写完整的锁；有身份记录的 Linux 锁同时核对主机和 PID 命名空间。确认失效后只删除对应持有者文件和空锁目录。
- 增加[账本锁恢复说明](ledger-lock-recovery.md)：已失败的旧宿主升级后重启一次，无需额外配置覆盖；DSH 加载器自身的重试策略保持原有行为。
- Windows 本地完整回归、真实 Cordis 旧锁冷启动及 PR CI 通过，覆盖旧/新锁的 PID 复用、真实持锁进程、八进程并发写入和账本保留。

## v1.8.13(2026-10-07)—— 输入区会话费用只显示金额

- 合入 JanEickholt 的 #236。在“设置 → 费用 → 显示”开启“输入区下方只显示金额”，隐藏费用行中的 Token 与命中率文字；默认关闭。
- 悬停保留完整费用行与模型金额，API 费用和 Plan 等值继续分开显示。“含 Plan 总额”及子代理费用合计沿用当前计费口径，标题栏徽章和“费用明细”入口保持原有行为。
- 补齐配置默认值、保存校验、清洗、严格 RPC schema 和双语文案。完整本地回归及 PR 的 12 项 CI 通过；客户端为 261,976 字节，符合 256 KiB 限制。

## v1.8.12(2026-10-05)—— 百炼 CLI 控制台登录

- 合入 WinterXMQ 的 #235：千问额度卡片在缺少控制台凭据或 CLI 明确返回认证失败时显示“登录”。点击后在 DSH 主机打开授权浏览器，登录后核验凭据并刷新额度。
- 合并并发登录；切换额度来源、关闭显示或卸载插件时取消子进程。丢弃原始输出并使用双语分类错误，登录成功与额度不可用分别说明。
- 登录与刷新共用操作状态，保留状态切换后的提示；双语使用说明补充远程与无界面主机的手动登录路径。
- 完整本地回归和 PR 的 12 项 CI 通过，包括两版真实客户端网关、CLI 子进程与双语按钮检查。字典保留全部 1,058 条翻译，客户端继续满足 256 KiB 限制；未执行真实账号浏览器授权。

## v1.8.11(2026-10-04)—— 凭据编辑隔离与侧栏搜索恢复

- 打开费用概览时不再立即创建密码框。点击“编辑凭据”后才显示独立表单；取消、成功保存或清除后移除输入框并清空草稿，阻止重复保存和清除请求。
- 增加[侧栏搜索恢复说明](session-sidebar-recovery.md)。#232 所报正常浏览器中的具体触发原因仍待报告者确认，现有受影响标签页可用宿主“清除搜索”或刷新页面恢复。
- DSH 0.1.7-rc.2 和 0.2.0-rc.2 的搜索恢复与凭据编辑检查通过；模拟数据覆盖 18 个工作区及 78,000 次调用账本，未在报告者浏览器中完成端到端复现。
- 双语字典保留全部 1,054 条翻译，生成的客户端继续满足 256 KiB 发布限制。Bug 模板补充其他插件、配置与浏览器扩展信息。

## v1.8.10(2026-10-04)—— 累计费用与对话费用一致

- 会话徽章读取已入账金额，单对话统计默认使用与侧栏相同的 API / 含 Plan 总额口径。
- 以完整的 Token 和调用次数覆盖为依据，修复旧日总额与各对话金额的差额；使用已记录金额，不重新定价。匿名调用和历史裁剪留下的金额保留。
- 取消每日 200 个会话的存储裁剪，跨天排行合并同一对话；开启子代理合计时，排行把所有子代理后代归入所属主会话，点击明细金额保持一致，每笔费用只计一次。
- 已复核 #226 的自动语言修复并关闭该 Issue。

## v1.8.9(2026-10-03)—— 对账修复与子代理费用明细

- 余额对账保存起点对应的账本费用，只比较同一时间范围内的费用增量，修复重启、充值或账号基准重置后的误报；旧基准缺少费用起点时自动重建。
- 官方美元余额的当日已用不再乘人民币汇率，余额进度条各部分使用同一币种。
- 包装 Provider 去重加入真实上游身份，修复不同渠道同模型、同用量请求被漏计的问题；实时入账、会话投影和日志回放使用同一规则，旧投影自动重放。
- 读取概览和统计时同步其他进程已写入的账本，保留本地待写用量，修复桌面端、Web 和后台进程共用账本时显示旧数据的问题。
- 开启“本会话费用包含子代理”后，会话徽章、单会话日/周/全部汇总及费用明细统一包含全部子代理后代。明细单列各代理账本费用；调用、轮次和步骤标注所属会话，展开子代理轮次读取其自身输入和工具记录。全局统计仍每笔计入一次，普通分叉及继承历史不重复收费。

## v1.8.8(2026-10-03)—— 桌面端账号费用对账

- 官方余额对账与当日已用进度条补计 `deepseek-account` 渠道，修复会话费用正常但对账费用过低的问题，直接使用已有账本。详见[版本说明](release-notes/v1.8.8.md)。

## v1.8.7(2026-10-03)—— 账号余额、价格目录与宿主语言一致性

- DSH Desktop 已登录官方账号可提供余额；独立 Key、账号和模型凭据按明确优先级选择，失败如实提示，账号退出或服务替换会清除旧缓存与对账基准（#201）。
- 补齐多厂商模型价格，OpenCode Zen 按量与 Go 订阅分别使用独立目录；改进前后端渠道、模型变体和别名匹配，保留用户覆盖、未核价条目与历史金额（#224）。
- 自动语言跟随 DSH，覆盖设置、会话、侧栏及按需加载统计页；显式中英文设置仍优先（#226）。
- 自动识别兼容全角字符、已知厂商前缀、Gemini 资源名及带附注的日期快照，避免跨厂商猜价。详见[版本说明](release-notes/v1.8.7.md)。

## v1.8.6(2026-10-02)—— 费用明细弹窗皮肤兼容

- 修复启用皮肤后费用明细弹窗及内部控件背景透明的问题（#219）。弹窗现在能匹配皮肤的 `[role=dialog]` 样式，详见[版本说明](release-notes/v1.8.6.md)。

## v1.8.5(2026-10-01)—— 原生风格统计、步骤占比与轮次详情

- 统计页使用 DSH 的浅色/深色主题和轻量控件；新增步骤费用/调用次数占比，跨分页统计全部调用。
- 轮次支持展开用户输入、工具参数和结果，原文按需读取，工具支持独立翻页。
- 搜索计费增加 JSON 兼容观察与匹配前计数，补充 #203 所报 Node/Undici 组合及真实代理安装链验证。详见[版本说明](release-notes/v1.8.5.md)。

## v1.8.4(2026-10-01)—— 输入框统计同排与 Desktop 安装来源

- 「费用明细」与轮数、速度、Token、缓存命中率同排显示，预算不再撑开额外一行。
- Desktop 安装脚本默认使用固定 npm 正式版，避开重复 Git 安装的宿主识别错误。详见[版本说明](release-notes/v1.8.4.md)。

## v1.8.3(2026-10-01)—— 费用入口开关与窄屏布局

- 显示设置可分别隐藏标题栏、输入框下方的费用明细入口及本轮费用（#213）。按钮缩小，窄屏自动隐藏标题栏入口，避免挤压会话标题（#214）。
- 原生搜索新增运行时诊断与未捕获请求提示，#203 保留开放等待 fnOS 证据；#197 仍待安装日志。依赖 Zod 更新到 4.6.5。详见[版本说明](release-notes/v1.8.3.md)。

## v1.8.2(2026-09-30)—— 修复统计面板重复注册

- 修复打开计费统计或本会话费用明细时的 Remote package 重复注册错误（#210）。主客户端与按需加载的统计模块现在可以共同注册和卸载。
- 使用真实 DSH 0.1.7-rc.2 / 0.2.0-rc.2 客户端覆盖首次打开、重复打开、失败重试和重载。详见[版本说明](release-notes/v1.8.2.md)。

## v1.8.1(2026-09-30)—— 单会话入口与按轮次费用

- 在会话输入框下方点击「本会话费用明细」，直接查看费用构成、按轮次及按调用类型汇总。标题栏也保留入口；关闭费用徽章不影响明细按钮。
- 逐次调用标明轮次、步骤和计价公式，轮次与调用分别翻页。详见[统计说明](billing-statistics.md)和[版本说明](release-notes/v1.8.1.md)。

## v1.8.0(2026-09-30)—— 计费统计与单对话明细

- 新增独立计费统计页，可查看全部对话或单个对话，切换日、周、月、全部和自定义时间范围，按提供商、模型及 API / Plan 等值筛选。
- 费用趋势、模型和对话排行可继续展开逐次调用，核对各类 Token、单价和金额。汇总读取账本，明细按需读取日志，缺失记录和金额差异明确提示。
- 统计页按需加载，支持 DSH 0.2.0-rc.2；详见[使用说明](billing-statistics.md)和[版本说明](release-notes/v1.8.0.md)。

## v1.7.49(2026-09-30)—— Codex 侧栏独立开关

- 在“费用 → 显示”中关闭“在侧栏显示 Codex 额度”，即可隐藏卡片并保留会话额度条（#207）。旧配置默认显示，总开关仍统一控制两处。详见[版本说明](release-notes/v1.7.49.md)。

## v1.7.48(2026-09-30)—— 每轮费用明细与搜索捕获

- 每轮回复下方可展开输入、输出、缓存和推理的 Token、单价与估算金额，支持美元、人民币及 Plan 等值费用（#205）。
- 继续展开可查看模型调用、上下文压缩和原生搜索的逐次明细、路由及长上下文档位，金额最多显示八位小数，缺价用量明确标注。
- 原生搜索计费增加宿主事件入口，覆盖已保存的 search 方法绕过包装器的路径；完整 DSH 0.2.0-rc.2 Web profile 集成验证通过。#203 保留等待 fnOS 复测，#197 仍待安装日志。详见[版本说明](release-notes/v1.7.48.md)。

## v1.7.47(2026-09-30)—— 原生搜索跨服务计费

- 修复隔离 web 服务中的 DeepSeek 原生搜索费用漏记（#203），覆盖已有、后加载及重载的服务，并保留会话明细。
- 真实 DSH 0.2.0-rc.2 集成测试覆盖本地 HTTP 响应、账本、历史明细、统计缺口和卸载恢复。详见[版本说明](release-notes/v1.7.47.md)。
- 已向报告者索取 fnOS 配置及 #197 的安装日志，继续跟进未确认的环境问题。

## v1.7.46(2026-09-30)—— 官方余额独立凭据

- 修复账号登录模式下余额 Key 被模型推理令牌覆盖的问题（#201）：可在官方余额卡片保存独立的开放平台 Key，并显示明确的 401 处理方法。
- 补齐 Desktop 的安装、升级与重启提示，并在实际 Windows Desktop 0.2.0-rc.2 运行时验证安装、加载、用量和独立余额凭据。
- 补充安装日志定位和禁用状态恢复说明；#197 缺少原始日志，继续保留。详见[版本说明](release-notes/v1.7.46.md)。

## v1.7.45(2026-09-29)—— 输入区布局与 Token 总数

- 修复插件费用行挤压 DSH 官方统计胶囊的问题（#198）。
- 侧栏 Token 显示五类用量合计；会话费用悬停明细可核对不同模型的费用，缺失切换头记录时使用最终消息来源修正归因（#199）。
- 在隔离 Windows 环境验证 DSH 0.2.0-rc.1 的 Git 地址和 npm 包名安装，并加入 Git 地址 CI。#197 报告者机器的失败原因仍待其 `pnpm.log` 确认。详见[版本说明](release-notes/v1.7.45.md)。

## v1.7.44(2026-09-28)—— 支持 DSH 0.2.0-rc.1

- 修复 DSH 0.2.0-rc.1 的安装拒绝和启动跳过问题（#195），保留原有 DSH 0.1 支持范围。
- 真实宿主安装、Web 启动、模块复用、RPC、合成计费及完整回归通过，并加入新宿主 CI。详见[版本说明](release-notes/v1.7.44.md)。

## v1.7.43(2026-09-28)—— 补齐 DSH 0.1.7 侧栏兼容

- 修复 v1.7.42 遗漏宿主插槽包装层导致的按钮挤出问题（#192 追加反馈）。费用区与其他插件入口在 DSH 0.1.7 中正确分行，同时保留旧宿主布局。
- 浏览器回归新增实际插槽结构和动态隐藏、卸载检查。详见[版本说明](release-notes/v1.7.43.md)。

## v1.7.42(2026-09-28)—— 侧栏多插件布局修复

- 修复与 dsh-context 同时启用时按钮被挤压的问题（#192）；展开时费用区与其他插件按钮分行，收起时保持纵向排列。
- 隐藏或停用费用区后自动恢复宿主布局。详见[版本说明](release-notes/v1.7.42.md)。

## v1.7.41(2026-09-28)—— 外部对账、Token 视图与模型价格

- 有效外部快照的今日费用参与余额对账；过期快照暂停偏差提示。
- 侧边栏今日摘要可显示费用或 Token；MiMo V2.6 增加官方人民币价。
- 自动价格匹配收紧；任意渠道的模型可手动指定 Plan/API 分类。详见[版本说明](release-notes/v1.7.41.md)。

## v1.7.40(2026-09-27)—— 插件列表中文信息

- 合并社区贡献 PR #184；DSH 插件列表在中文界面显示中文名称和简介，英文界面沿用现有包信息。
- 安装包加入语言文件；使用 DSH 的元信息读取器验证中英文结果，完整测试通过。

## v1.7.39(2026-09-26)—— 额度缓存与计费稳定性修复

- 网关额度复用有效缓存与首次并发请求，查询失败保留上次成功结果；自定义余额修改地址、请求内容或条目顺序后及时刷新。
- 修改配置或凭据、关闭查询、卸载插件时取消失效请求，旧响应不能覆盖新状态；显示币种转换仍复用原始余额快照。
- 修复超过 1024 个会话后包装路由转发重复计费；异常账本保留原文件并恢复写入，外部用量拒绝不存在的日期和错误的来源结构。
- 新增 14 组针对性回归，完整回归、真实宿主热安装检查及客户端构建通过。升级后重启 DSH，并刷新浏览器。

## v1.7.38(2026-09-26)—— 外部用量来源

- 读取同账户其他进程写入的外部用量快照，在费用设置中按来源展示 DSH 与外部用量及日/月/累计合计。
- 支持准确费用日汇总或逐次调用记录；快照有大小、字段和时间限制，外部数据不混入 DSH 会话金额、预算及官方余额对账。格式见[外部用量说明](external-usage.md)。

## v1.7.37(2026-09-25)—— 中国法定假日全天谷价

- 中秋和国庆假期按北京日期全天使用 DeepSeek 谷价；周末即使调休上班仍按谷价。设置页可以编辑 `peakHolidays`，假日时段条显示独立标签，倒计时跳过假期内的无效切换点。
- 有完整会话日志的历史金额在升级时自动逐次重算；日志缺失或不匹配的记录保留原金额。


## v1.7.36(2026-09-24)—— CommandCode 额度响应兼容

- PR #176：修复 DSH 0.1.7 环境下，CommandCode 的 CDN 返回压缩字节却不带 `Content-Encoding` 时出现的 JSON 解析错误。额度和余额请求默认发送 `Accept-Encoding: identity`；调用方明确设置的编码保持原样。
- #174：报告者已确认 v1.7.35 在宿主内恢复 GLM 额度查询，Issue 已关闭。

## v1.7.35(2026-09-23)—— 百炼额度、压缩响应与模型名称

- 千问额度来源新增“百炼 CLI”，查询 Token Plan 与 Coding Plan；按官方 CLI 字段与比例展示，保留千问 CLI 和本地估算两种来源。
- 模型统计图可悬停查看完整模型名；裸 gzip 响应自动解压后解析，并保持大小限制。
- GLM 查询失败显示每个候选端点的具体阶段与状态，便于定位宿主内故障；宿主内失败原因仍待报告者复测。更新后重启 DSH 并刷新浏览器。

## v1.7.34(2026-09-22)—— 多进程账本合并

- #168：修复 web、headless 等多个 DSH 进程共享账本时互相覆盖会话及统计的问题；并发保存和常驻进程的后续保存都保留其他进程已写入的数据。
- 同步处理会话追加、匿名调用、套餐小时用量与采样；保留每日总量，不受 200 条会话明细上限影响。清空历史后，旧进程不会恢复此前的数据。
- 请在所有使用插件的 profile 中升级到本版本，再重启全部 DSH 进程。已丢失的会话可通过“导入安装前历史”从仍存在的宿主日志补回；已清理的日志无法回放。

## v1.7.33(2026-09-22)—— POST 请求体与小米 MiMo 额度

- #165：自定义余额选择 POST 后可填写 JSON 请求体，支持格式提示、清空及每条配置独立保存。
- JSON 原文发送，兼容旧对象/字符串配置；修正 Content-Type 大小写识别，补充双语示例与真实 HTTP、RPC、重启回归。
- #166：整合小米 MiMo Token Plan 额度查询，支持套餐/补偿积分、重置时间、余额和 Cookie 凭据托管；补齐重定向拒绝、取消请求及异常数字校验。

## v1.7.32(2026-09-22)—— 自定义余额按显示币种折算

- #162：在每条自定义余额配置中，开启“按显示币种折算（USD 余额）”，让余额与今日费用使用相同显示币种；默认关闭。
- 美元余额、已用金额和上限一起换算，原始数据与进度比例不变；其他源币种及积分保留原单位。支持设置保存、重启及旧单条配置。

## v1.7.31(2026-09-22)—— 币种提示、MiniMax 额度与缓存命中率

- #157：新增人民币对账提示和官方 CNY 选择入口，详见[币种说明](billing-currency.md)。
- #158：补齐 macOS / Linux 的 pnpm 安装与 PATH 排障；安装环境修复后重新启动 DSH。
- #159：MiniMax 无周限额显示 ∞，5h 卡片显示每分钟更新的重置倒计时。
- #160：会话底部直接显示缓存命中率；兼容无会话 ID、API / Plan 与子代理费用。

## v1.7.30(2026-09-18)—— OpenRouter 目录定价与刷新

- 合入 @GnaneshKunal 的 PR #156：四模型离线参考价，启动、价格同步与每小时从 OpenRouter 公开目录刷新 token 价格。
- 定向修复 OpenRouter 零费用旧账；保留已记金额、其他厂商及手改价格。请求并发合并，失败保留本地价格，卸载取消在途请求。见[定价说明](openrouter-pricing.md)。

## v1.7.29(2026-09-17)—— 插件市场热安装修复

- #154：修复市场安装后费用设置显示“账本不可用”，重启 DSH 才恢复的问题；热安装时补齐 RPC 清单并跟随插件生命周期清理。
- 首屏读取失败会自动重试，也可查看具体错误并点击“刷新”；加载成功后恢复正常轮询。
- 回归覆盖真实宿主热安装、正常启动、服务晚到与卸载重装。详见[热安装说明](market-hot-install.md)。

## v1.7.28(2026-09-16)—— MiniMax 新域名与自定义查询地址

- #152：MiniMax 额度查询默认优先使用 `www.minimax.cn`，保留国际站和旧国内站回退。
- 在「设置 → 费用 → 额度 → MiniMax Token Plan」填写 HTTPS 查询域名，更新插件后保留；手动模式只访问指定域名，清空可恢复自动选择。见[配置说明](minimax-quota-endpoint.md)。
- 切换来源清除旧缓存并取消在途请求；拒绝非法地址和重定向，覆盖配置持久化、前后端 codec、双语界面与并发回归。

## v1.7.27(2026-09-15)—— 源码宿主兼容与会话恢复说明

- **#149 源码宿主加载失败**：Host 和 Client 的全部 strict codec 同时提供 `schema` 与 `create()`，修复新版 DSH 源码启动时报 `result codec has no create() factory`，保留 npm 旧宿主的 schema 接口及原有参数/结果校验。
- 安装检查分别覆盖 npm 发布版和固定提交的源码版，防止相同 DSH 版本号下的接口差异漏测。
- **#140 恢复反馈**：手工备份整个目录时放在 sessions 根目录外；Zstandard 头帧必须独立且保留换行。工具生成的相邻备份使用非规范文件名，可被宿主忽略；1.7.22+ 搜索明细保存在插件独立文件中。详见[恢复说明](session-history-recovery.md)。

## v1.7.26(2026-09-15)—— 千问 CLI 额度与网关、积分配置

- #146：千问额度可选择官方 CLI，查看订阅 Credits、加量包和订阅到期时间；保留本地估算配置。先安装并登录千问 CLI，再在额度卡片中切换来源。见 [使用说明](qwen-cli-quota.md)。
- PR #145：Antigravity 各来源可独立开启「只显示 Gemini 额度」，全部被过滤时显示空状态。
- PR #147：自定义余额新增 `CREDITS` 单位，保留小数；支持本机回环 HTTP 端点，其他主机仍需 HTTPS。积分不套用货币预算或美元消费换算。感谢 @Oct1AtJoe 的两项贡献。

## v1.7.25(2026-09-15)—— 侧栏模型花费与统一额度卡片

- #142：在「设置 → 费用 → 显示」启用按模型花费卡片，就地展开今日或近 90 天的 Top-N、其它汇总、占比与 Token；支持展开记忆和 Top-1 角标。见 [使用说明](model-cost-card.md)。
- #143：额度区逐卡启用、展开与刷新，启用项自动置顶；保留原有配置、来源上限和重复条目，展开状态不持久化。整合 @UNscientific-9 的原始实现并补充排序、Go 设置与状态稳定性修复。
- 界面跟随中英文和币种设置；标准、简化、紧凑与 rail 侧栏均保留可用展示。

## v1.7.24(2026-09-14)—— OpenCode Go 路由凭据自动发现

- 修复 #139：Go 额度读取官方 Go 路由实际配置的凭据引用，路由名无需固定；凭据配置状态同步修正。
- 专用 Go Key 优先，保留环境变量和 opencode 登录态回退。详见 [凭据发现说明](opencode-go-credentials.md)。
- #140 报告的是 1.7.21 已知日志问题，1.7.22 已修复。桌面程序升级后仍需确认插件实际版本；已有受影响会话见 [恢复说明](session-history-recovery.md)。

## v1.7.23(2026-09-14)—— 自定义余额靠右对齐

- 处理 #137：侧栏自定义余额金额靠右，与官方余额一致。长名称自动省略、悬停显示全名，查询失败状态保持相同对齐方式。
- 覆盖标准与简化侧栏、中英文及窄侧栏显示。

## v1.7.22(2026-09-13)—— 搜索后会话恢复与版本化历史导入

### 会话日志与历史恢复

- **#132 / #133 / PR #135**：停止向宿主会话日志追加原生搜索私有事件，解决搜索后重启时整份会话被拒绝读取的问题。保留 PR 的止损目的与作者提交，移除不能证明持久化契约的函数源码探测。
- **原生搜索明细**：真实 usage 继续写入账本，并独立保存于账本旁的逐会话文件；历史导入与币种重算按请求 UUID 合并新明细和旧日志，重复搜索分别计数，重叠记录只计一次。不保存查询、响应正文或凭据。
- **旧会话修复工具**：新增 `dsh-cost-meter-repair-sessions`，默认只读检查；显式 `--write` 时取得宿主内核会话锁，保留原样备份后，只给本插件合法事件补 `ignorable: true`。保留未改动压缩帧；占用、截断、异常或超出预算的日志拒绝写入。详见 [恢复说明](session-history-recovery.md)。
- **#134 版本化日志**：识别 `session.vN.jsonl[.zstd]`，每个会话按数字选择最高代际，同代际优先压缩格式，排除备份、临时文件及非规范名称。历史回填、安装前导入、币种重算和 fork 种子清洗均覆盖新版文件名。
- 已运行过首次自动导入的用户，可在「设置 → 费用 → 用量 → 导入安装前历史」重跑。插件不自动重写宿主日志，也不重新导入用户主动清空的数据。

### 验证

- Asia/Shanghai 与 UTC 全量回归；DSH 0.1.5-rc.1 / rc.2 真实写盘、冷读拒绝、锁竞争、备份修复、继续追加和再次重启。
- 搜索独立文件落盘、会话金额、坏行恢复、UUID 去重、跨峰谷与双币种重算；版本化日志四条历史路径与重复导入。
- CI 安装测试使用已安装宿主执行真实日志冷读回归，防止仅内存 Session 验证漏掉持久化门禁。

## v1.7.21(2026-09-11)—— 会话与搜索计费、额度切换

### 会话与搜索计费、额度切换

- **#130 重启后会话费用**：使用宿主提供的会话头与继承事件数，普通重启不再把已计费用当作 fork 种子扣除；旧投影 checkpoint 自动重放。会话显示优先采用完整账本，保留实时投影回退。
- **#127 子代理费用**：新增「本会话费用包含子代理」开关，默认关闭。按宿主明确的父子关系汇总连续子代理后代，保留 API/Plan 区分；普通 fork 不合并，今日及历史账本不重复入账。
- **#128 原生搜索**：捕获 DeepSeek 官方原生 web_search 的真实响应 usage，按请求时间、渠道和会话入账并保存用量事件。兼容 Node 20/22/24，不替换全局 fetch。未取得完整用量或事件无法保存时提示统计缺口；旧版未保存 usage 的搜索无法精确补回。
- **#129 Codex 探测**：新增默认关闭的 Codex 额度显示开关；未开启时不请求可选插件的 auth/status 端点，消除未安装插件时的启动 404。
- **PR #124 Astra 定价**：纳入 GPT-6 Astra，补齐独立缓存写入费率和单次完整输入超过 272,000 token 的长上下文档位；历史聚合 token 不再被误当成一次长请求重算。
- **PR #125 多账号额度**：网关卡片支持鼠标及键盘切换账号，按来源与账号 ID 保存选择；修复同名账号、重排、空额度、窄栏切换和预警颜色覆盖。
- 构建时压缩完整 CSS，并复用 RPC 描述符公共字段，保留全部功能及 262,144 字节单文件门禁。

### 验证

- Asia/Shanghai 与 UTC 全量回归；真实 DSH 0.1.5-rc.1 Session/Registry 的重启、fork、checkpoint 与增量恢复。
- Node 20.20.2、22.23.2、24.19.0 的本地 HTTP 原生搜索计量；真实宿主 provider、Cordis 和 Session 接线，无付费调用。
- 浏览器验证空账号及窄栏切换、刷新后保留选择、同卡预警颜色、子代理开关保存及未启用 Codex 时零控制台错误。

## v1.7.20(2026-09-10)—— 简化侧栏回归修复与布局优化

- 修复 #121：保存失败或等待时也可关闭首次提示，浏览器记住关闭状态。
- 修复 #122：恢复简化宽栏无预算时的峰谷条，避免重复渲染。
- 完成 #123：稳定悬停分隔线、余额右对齐和充值图标、额度留白压缩、今日与预算合并。
- 双时区全量回归及隔离 DSH 0.1.5-rc.1 页面验证通过；见[简化模式说明](sidebar-simple.md)。

## v1.7.19(2026-09-10)—— 可选简化侧栏

- 解决 #118 的多功能侧栏高度占用：新增简化分区布局和面板高度上限，保留关键金额、额度与详情。
- 更新首次提示选择，配置持久化；设置中随时切换，关闭后恢复原布局。
- 双时区回归及实际 DSH 页面验证通过，覆盖中英文、深色窄栏、键盘滚动与设置保存。
- [使用说明与合成数据截图](sidebar-simple.md)。

## v1.7.18(2026-09-10)—— DeepSeek 9 月新价与历史计价

- 更新 Flash 双币种新价，并为 Pro 保留独立的 9 月 14 日切换边界。
- 旧账单保留历史价，完整日志支持升级修正；自定义价格与第三方渠道保持用户配置。
- 修复人民币目录及旧配置加载的币种混用，双时区完整回归通过。
- [价格来源、人民币/美元对照与升级边界](deepseek-pricing-2026-09.md)。

## v1.7.17(2026-09-09)—— SCNet 外部快照与项目审查修复

- 整合 PR #114：有效外部控制台快照优先显示，保留小数和真实采集时间，不混入本地账本。
- 补齐时间语义、24 小时/周期有效期、16 KiB 有界异步读取和无效快照回退。
- 增加双语接入文档、实际服务回归及中英文来源标记。
- 修复 SCNet 跨渠道误计、自定义余额空白误判、响应体限额与请求取消、混合凭据模板脱敏。
- 整合 PR #117：额度行仅使用卡片统一悬停提示，避免浏览器原生提示重叠，保留完整额度与倒计时信息。
- 完成双时区回归、三版宿主安装包加载（含 `0.1.5-alpha.1`），以及当前 alpha.2 本地链接的费用页面验证；补入新实验版的兼容声明与 peer 范围，详见[审查记录](project-audit-v1.7.17.md)。

## v1.7.16(2026-09-08)—— 侧栏布局与额度悬停提示

- 合并 PR #112 的紧凑单行布局，以及 PR #110 的窗口重置倒计时。
- 补齐双语、到期与无效日期处理、剩余方向提示、网关账号前缀及悬停/聚焦更新。
- 构建支持从其他工作目录调用，移除个人固定依赖路径。

## v1.7.15(2026-09-08)—— 千问渠道隔离与默认峰谷价修复

- 千问 Credits 只统计订阅 provider，同名模型经 `qianwen` 按量渠道调用不再挤占估算额度；显式 API 分类继续生效。
- DeepSeek 默认回退保留峰谷和历史价，修复峰时套用谷价造成的约半价路径，美元、人民币及官方同步均覆盖。
- 升级时仅补齐符合旧内置值的默认价，并按完整日志逐事件修复历史；缺失日志保留原金额，主动清空价格档位可持久保存。
- #109 尚缺反馈者的原始配置和调用日志，本版修复已复现的默认回退路径，原截图的实际路径待核实。

## v1.7.14(2026-09-08)—— 设置保存、子代理计费与宿主适配

- 修复千问费率新增行消失、未填齐被自动保存清除及带分隔符模型名覆盖无效；三项填齐后自动保存。
- 修复未知模型移除后重现，支持恢复已移除行，保留用量记录。
- 隔离 LLM 服务的子代理和后台 usage 纳入统计；父子会话独立记账，未向宿主上报 usage 的外部请求仍无法统计。
- 整合 PR #102 / #105 的 Antigravity 友好分组名、长标签、紧凑两列布局和 daily 双语标签。
- 宿主模块改为 peer dependencies；验证 DSH 0.1.2-rc.1 / 0.1.3-alpha.2 的安装、运行、模块复用和卸载。[兼容记录](host-compatibility-v1.7.14.md)

## v1.7.13(2026-09-06)—— 千问 / 阿里云余额与网关重试

- 新增千问 / 阿里云余额入口，使用 RAM AccessKey 查询账户可用金，按响应币种显示；凭据只写入 DSH 凭据库，支持可选 STS 临时 token。[使用说明](qianwen-balance.md)
- 合入 PR #99：CLIProxyAPI 两跳链路对暂态 HTTP 错误重试一次，补充错误响应连接释放及失败边界测试，缩短 Codex 主限额窗口标签。
- 修复最后一条自定义余额无法删除，以及带空白的凭据占位符未触发缓存作废。
- 发布包含此前已合入的 1.7.11 / 1.7.12 修复：网关侧边栏卡片、来源折叠/删除、源码大小约束和安装脚本修复。

## v1.7.12(2026-09-03)—— 🏪 DSH STORE 重新上架修复 + 网关额度侧边栏卡片(源码切片 + 逐版本兼容声明,issue #239/#96)
- **更新暂缓根因**:`src/client.js` 人类可读源码 437,004 字节,超过 DSH STORE 固定 Commit 自动审核的 256 KiB(262,144 字节)单文件上限(此前只有压缩产物 `lib/client.js` 受控)。浏览器端是单个 factory 闭包、无法按 ES 模块拆分,故按区段切为 `src/client/` 三个顺序片段,`scripts/build.mjs` 按文件名排序拼接构建;verify 新增逐片段字节门禁防复发。
- **兼容性下架根因**:`package.json` 新增 `dsh.compatibility` 块,对官方最新三个 DSH 发行版(0.1.2-alpha.3/4/5)逐项声明 `dshReleases: compatible`(与 `dshhub` 的 `>=0.1.0-rc.5` 范围同口径),并补 `os` 三系统声明;SemVer 提升至 1.7.12(商城仅接受高于商城版本的新固定 Commit),版本链五处对齐。修复推送 master 后商城每八小时自动复检(issue #239)。
- **网关额度侧边栏卡片(issue #96)**:`display: sidebar/both` 此前是未接线开关(宿主正常下发 `state.gatewayQuotas`,侧边栏渲染路径却无任何 gateway 分支)。现按来源出卡:启用 + display 侧边栏/两者 + 快照有账号数据(ok/partial/stale)才渲染;行渲染复用 MiniMax 卡(已用口径/告警阈值一致),多账号加 Provider 前缀、credits-only 账号退化文本行,可点击刷新、rail 显示百分比、tooltip 带重置与抓取时间;i18n 全复用既有键。
- **bundle 瘦身**:esbuild `charset: 'utf8'`(宿主模块路由本就按 utf-8 下发),中文从 `\uXXXX` 转义(每字 6 字节)改为原文 3 字节,`lib/client.js` 261,614 → 248,282 字节(含 #96 卡片),256 KiB 上限余量回到 ~13.9 KB;清理死文案键 `periodCustom`。

## v1.7.11(2026-09-03)—— 🩹 网关额度设置 UI 修复(单来源可删 + 卡片折叠)+ install-smoke 窗口期修复
- **设置 UI**:「网关额度」仅剩一个来源时「删除来源」按钮不渲染、删不掉也清不掉——现始终可删,可清空到空态;来源卡片此前永远全展开(表单 + 账号列表整块占位),现可折叠:默认收起为一行,收起时标题旁显示来源状态,「添加来源」新增的卡片自动展开。顺带补上缺失的 `gatewaySourceFetchedAt` 中英文案(此前状态行显示键名)。
- **瘦身**:删除客户端字典死键 `credentialUnknownTarget`;六处重复的折叠标题行 JSX 合并为 `collapseHeader` 助手(客户端 bundle 有 262,144 字节 DSH STORE 上限,本版 261,598 字节)。
- **CI**:install-smoke Windows leg 固定 tag 在「发版链已合入、tag 未推送」的窗口期必红(v1.7.10 实测翻车)——现优先装固定 tag,未推送时退回被测提交;`install.ps1` 新增 `-Rev` 覆盖参数,默认固定 tag 行为不变。

## v1.7.10(2026-09-03)—— 🚨 紧急修复:浏览器端 bundle 第二个 Ge TDZ
- **崩溃**:v1.7.9 修好了 Desktop 宿主侧,但 dsh 仍报 `Cannot access 'Ge' before initialization`——这次在 web 客户端 bundle:v1.7.8 的 gateway 提合入时把 `GATEWAY_PROVIDERS` 写成了自引用常量(`const Ge=Ge`),宿主首次调用 client factory 必崩。与 v1.7.8 是两处独立的雷,错误文案恰好相同。
- **修复**:补上与服务端一致的六家 Provider 白名单真值;新增浏览器端 bundle **执行**门禁(vm + 良性 DOM 桩全程求值 factory),此前的门禁只编译不执行、恰好漏过这类初始化期错误。

## v1.7.9(2026-09-03)—— 🚨 紧急修复:v1.7.8 在 DSH Desktop 无法启动
- **崩溃**:v1.7.8 加载即报 `Cannot access 'Ge' before initialization`。根因是 v1.7.6 埋下的模块循环导入(custom-balance → store 叠加既有环边),Desktop 的模块加载序下顶层常量触发 TDZ——不是 v1.7.8 新功能的错,是它改变了加载图把旧雷引爆。
- **修复**:共享判定函数迁到零依赖底层 net.js,导入图自此无环;附「无环 + 逐模块独立首导入」回归测试,任何加载器顺序都不再可能复现。CLIProxyAPI 网关额度功能在修复之上重新合入,功能不变。

## v1.7.8(2026-09-03)—— 🌐 CLIProxyAPI 网关额度适配层(issue #87 / PR #90)
- **新功能**:经 CLIProxyAPI Management API 查询多账号多 Provider 额度——Antigravity(5h/weekly)、Claude(5h/7d/模型周窗)、Codex、Kimi、xAI、WorkBuddy 六家适配器;额度页新增「网关额度」面板,Management key 走凭据库 write-only 输入,loopback 默认放行/远程须白名单;last-known-good 缓存与逐账号容错。
- **安全边界**:token 永不进插件($TOKEN$ 在 CPA 侧替换)、副作用端点(消费/补全)硬闸拒发、响应 256KB 上限、错误消息脱敏;合并前审查实装了副作用闸门并补行为测试。

## v1.7.7(2026-09-02)—— 🩹 大日志回填 OOM 修复 + 对账口径修复(issue #88/#89)
- **P0 修复**:168MB(压缩后)的会话日志在启动回填时把 Electron 主进程堆耗尽(整体卡死后崩溃)。回填链路全部改为流式:分块读入、按帧边界增量解压、逐帧释放,回填期间 UI 不再卡死;巨长打包行经头部探针直接跳过;单文件解压超 4GB 按损坏文件跳过(防解压炸弹)。
- **对账修复**:赠送余额当日到期归零时,「官方余额当日变动」会把整块赠送失效金额当成消费,金额虚高数倍——现在该日重置基准不对账,次日起从零余额继续对账。

## v1.7.6(2026-09-01)—— 🔐 自定义余额凭据治理(issue #86)
- **安全**:请求头里的明文密钥(Bearer sk-… / X-Api-Key)此前会明文落盘 ledger.json 并随页面下发——现按值形态判定一律置空(占位符与普通头不受影响),落盘/下发/补丁三条路径同一闸门;启动时自动把存量明文迁入 DSH 凭据库并替换为稳定占位符,重启后功能不丢。
- **防护**:凭据外带判定从 {{VAR}} 占位符扩展到明文 key——白名单(allowedHosts)外的主机会被直接拒绝,明文不再绕过校验。
- **UI**:条目面板新增「凭据白名单」输入框(此前有字段无入口)与逐占位符的 write-only「凭据输入」框(密钥直接存凭据库,不落盘不回显);请求头上方标注 {{VAR}} 命名规则(<ROUTE>_API_KEY,与模型页同名即共用同一把密钥)。

## v1.7.5(2026-09-01)—— 🧮 GLM-5.3 补价 + GLM-5.3-Flash 新增(issue #85)
- **修复**:智谱官方已公布 GLM-5.3 定价(国内 ¥8/¥28/缓存¥2)，扩展目录按 OpenCode Go 核价收录 .40/$0.26/$4.40——此前的 unpriced 标记随之退役。
- **新增 GLM-5.3-Flash**(Ox Alpha 普惠版，2026-08-26 发布）：双目录收录 $0.15/$0.03/$0.50，大小写归一命中，可在拓展价格表挂载编辑。
- **消歧**：设置页新增说明——「从官方文档同步价格」仅更新 DeepSeek 官方价，第三方目录价随插件版本维护(可在拓展价格表编辑或经模型名匹配手动指定)。

## v1.7.4(2026-09-01)—— 📦 依赖升级(#82/#83/#84)
- **升级**:官方运行时包 dsh-credentials / dsh-home-paths → 0.1.0-rc.8,zod → 4.5.1;esbuild → 0.28.2。本地冻结安装下全量测试双时区绿、实机 dsh web 启动冒烟通过。
- **修正锁版门窟断言**:不再硬编码具体版本号(此前任何依赖升级都会误报红，本次三个 Dependabot PR 全红的根因);改锁精确格式，并新增 workspace 排除表与锁版的一致性断言。

## v1.7.3(2026-09-01)—— ⚡ 中转链路缓存未上报显式标注(issue #65 讨论)
- **改进**:经中转/代理调用时缓存字段可能被剥离(或中转导致缓存真实未命中),插件端命中率恒 0% 且金额按全未命中价计(上界)——此前无从区分。现按模型统计面板对「多次长上下文却恒零命中」的模型显式标注「未上报?」并附说明;真零命中(单轮/短上下文)不会被误标。
- **边界说明**:插件无法恢复被剥离的数据或修复中转导致的真实未命中——请求由宿主/中转组装,插件仅为计量方;本改进是消除误导性显示。

## v1.7.2(2026-09-01)—— 💱 对账警告币种符号修复(issue #81)
- **修复**:CNY 账户触发余额对账警告时,同一句话里两个金额的币种符号不一致(本地费用 $ 、官方变动 ¥)。现两侧统一按账户币种显示:CNY 账户的本地费用按展示汇率折算为 ¥ 并附 ≈$ 参考,与变动侧对称。

## v1.7.1(2026-08-31)—— 🚨 紧急修复:v1.7.0 导致 dsh 无法启动
- **修复**:v1.7.0 给自定义余额刷新接口新增的参数声明写错了 codec 形态,导致完整插件树加载失败、dsh web 无法启动。现已按 typert 契约改为标准形态并允许旧调用无参传递;并新增「宿主级 manifest 校验」回归测试,此类错误今后在测试期即暴露。

## v1.7.0(2026-08-31)—— 💳 自定义 Provider 余额多配置(issue #79)
- **新增自定义 Provider 余额支持多条并行(最多 8 条)**——设置页可逐条添加/删除,每条独立的名称、币种、显示位置、刷新间隔、请求与解析规则;侧边栏按条目逐卡显示余额,点击逐条刷新。
- **无缝升级**——升级前的单条配置自动迁移为第 1 条,无需任何操作;每条独立缓存与自动刷新,失败的条目单独显示错误不影响其它条目。

## v1.6.13(2026-08-31)—— 🐋 千问 Qwen Token Plan 接入(issue #78)
- **新增:千问 AI 平台 Token Plan 个人版额度显示**——设置 → Coding Plan 新增「千问 Qwen Token Plan」卡片,展示月度 Credits 用量百分比与已用/总额,可上侧边栏。
- **本地 Credits 计量**:千问未提供 API-Key 化的额度查询端点(额度仅控制台可见),与 SCNet 同模式按官方 Credits 抵扣率由本地账本估算——无需任何凭据,不发网络请求。内置个人版 10 个模型的抵扣率,官方调价或表外模型可在设置中逐模型覆盖;月度 Credits 额度与订阅起始日均可配置。
- 千问渠道调用默认按 Plan 类计费(等值不动真金白银),与其它订阅渠道口径一致。

## v1.6.12(2026-08-29)—— 🗜️ 压缩摘要调用计费补齐(issue #77)
- **修复:压缩(compaction)摘要调用此前漏计**——长会话触发上下文压缩时,宿主会把旧上下文发给模型做一次摘要调用,这是真实的 provider 计费,但它的用量记录在 `compaction/summary` 事件上,会话徽章与历史回放此前都不识别(实测单次摘要 44,444 token 被记 0)。现两处均已计入;侧边栏账本原本就经实时流覆盖,不受影响。
- 摘要调用按事件自带的路由(provider/model)归因,旧版宿主与新版两种字段形态都兼容;升级后宿主会对历史会话重新折叠,摘要用量自动补齐。

## v1.6.11(2026-08-29)—— 🧩 modlens 路由漏计修复 + 本地模型零消耗 + 今日费用实时化(issue #76)
- **修复:modlens 包装路由的调用完全不进账**——`modlens-go-ds4f` 等转售路由整条链都是包装型 id,旧逻辑把包装层的用量一律丢弃、只等「上游真实流」,结果整单漏计(会话日志有用量、账本为空、今日费用恒 ¥0)。现改为指纹窗口去重:包装层用量改挂上游 id 后与真实流按「模型 + 五桶 token 逐位指纹(10 秒窗)」互斥,转发对无论先后只记一次,包装层单链照常入账;会话徽章与历史回放同语义。
- **修复:本地模型被按云端价误计**——`lmstudio:qwen3.8-9b-…` 这类本地网关模型会被模糊匹配套上同家族云端单价(实测 64 次多计 $3.29)。现本地来源(lmstudio / ollama / vLLM / SGLang / TabbyAPI / Jan / GPT4All / llama.cpp / LocalAI / koboldcpp / lmdeploy / oobabooga / text-generation-webui / llama-server 及对应模型前缀)自动按零消耗处理(token 照记、费用 0);启动时一次性把历史误计金额归零。
- **新增:已命中模型可改映射 + 本地模型零消耗开关**——设置页「模型名匹配」的目标下拉新增「本地模型（零消耗）」:任意模型(含已自动命中的云端模型)都可手动标记为本地,写入后历史金额即时归零;新增「本月已命中价格的模型」区块,已命中的模型同样允许改挂其它价格条目。
- **改进:今日费用实时刷新**——侧边栏「今日费用」此前靠 60 秒轮询,对话结束后平均要等半分钟才变;现在监听会话用量的实时推送,流结束约 1 秒内更新,60 秒轮询保留兜底。同时余额/额度快照改为「有旧值立即返回、后台静默刷新」,刷新不再被网络查询卡住。

## v1.6.10(2026-08-29)—— 🌏 跨天会话「今日 ¥0」:宿主/浏览器时区错位提示(issue #74)
- **排查结论:跨天会话的费用本就按「调用发生日」归账**——每次调用按发起时刻记入当日(与官方请求侧计费一致),同一会话跨天会在两个日条目下各有会话行;新增行为级测试锁定该保证。
- **根因:宿主进程时区与浏览器不同**(如宿主跑在 UTC):北京时间 0-8 点的调用会记到前一日——「今日 ¥0」但月合计正常、余额对账报偏差,此前界面没有任何提示,极易误判为漏计。
- **改进**:设置页概览检测到宿主与浏览器时区不一致时显示双语提示(附宿主 IANA 时区名),说明日界差异与对齐方法(在宿主机以本地时区运行 dsh);不影响任何计费数值。

## v1.6.9(2026-08-28)—— 💰 计费审计:客户端/服务端口径漂移修复
- **修复:官方余额条「当日已用」漏计官方路由键**:侧边栏官方余额进度条的当日段此前只认 `deepseek` 前缀,而官方路由实际落账键为 `deepseek-official:模型`——当日已用恒为 0 或偏低,与对账口径不一致。现双前缀同计,并与服务端同口径剥离 `llm-` 包装前缀。
- **修复:会话徽章回退估算丢失峰谷档**:会话内含订阅(Plan)用量需拆分 API/Plan 金额、或旧快照缺精确成本时,客户端回退计价把峰谷价格子档剥掉——峰时调用按谷价(半价)重估。现峰/谷/历史子档随主档保留,峰/谷/周末/分界前四相位的档位与金额和服务端逐位一致。
- **修复:小数位设为 0 仍显示两位**(纯显示):客户端格式化把 decimals=0 误抬成 2,现与服务端同规则保留 0。
- **加固**:峰谷「生效时刻」为非法值时峰侧/谷侧判定归一;包装层重复清洗的保留键优先选上游真实键;官方渠道判定补 `llm-` 前缀剥离。
- 测试 verify.mjs 全量通过(新增 v1.6.9 审计回归块:双端四相位档位/金额一致性等行为级断言);完整审计报告见 docs/code-audit-2026-08-28.md。

## v1.6.8(2026-08-28)—— 🔐 密钥改由 DSH 凭据库托管 + 测试门禁
- **安全(P0):API Key 不再明文落盘**:此前账本文件把整个配置(含 OpenCode Go Key、各 Coding Plan Key、火山 AK/SK)原样写盘;现落盘前统一脱敏只留空占位,明文只存 DSH 凭据库,配置补丁入口同步加闸门防止密钥经更新设置回流。
- **安全(P0):密钥不再回传前端**:此前设置接口把配置原样下发给浏览器,密码框只是界面掩码;现下发的密钥字段恒为空,只附「已配置(来源)」状态;设置页输入框改为 write-only——保存后不回显,写入/清除走专用通道直达凭据库。
- **存量明文自动迁移(升级即迁移)**:升级后首次启动会自动把账本里已有的明文密钥逐项导入凭据库后清空;凭据库已有值不覆盖;凭据库不可写时**保留明文**并在设置页提示手动导出对应环境变量(绝不静默丢弃用户密钥),下个启动周期重试。
- **端点收紧**:自定义余额端点强制 https、禁止跟随重定向(防凭据跨源转发),凭据占位符发往白名单外主机时拒绝或警告;插件网络权限声明补全为代码实际出站的 16 个域名;额度类端点仅在显式启用对应 Provider 时出站。
- **工程化**:CI 在安装冒烟之外新增 verify.mjs 回归门禁与客户端产物漂移检查;`npm test` 可用;README 中英版补「密钥不落盘 / write-only 输入框」与隐私边界说明;补发 v1.6.4 / v1.6.5 / v1.6.6 release notes。
- **破坏性变更**:设置页密码框不再回显已存密钥(显示「已配置(来源)」状态);升级后首次启动自动迁移存量密钥,期间密钥解析短暂回落旧值,功能不中断。
- 测试 verify.mjs 全量通过(新增密钥治理回归块:落盘/下发双路径无明文、迁移五路径、strict codec 一致性、RPC 双侧对齐)。

## v1.6.7(2026-08-27)—— 💰 计费口径专项修复:峰谷生效时刻锚定 + 币种切换全量换基准
- **修复(高危):价格同步把「峰谷生效时刻」重置为「现在」**:官方价格页已无生效时间字段,同步的兜底分支把生效时刻写成同步时刻——此后任何历史重算(会话投影回放 / 按模型回填)中,同步时刻之前的**峰时事件全部被按谷价半价重算**。现官方页无值时不再改写该键;存量账本升级时自动钳制回 2026-08-16 16:00 UTC 历史分界(幂等迁移)。
- **修复:币种切换不重算历史 → 新旧口径并存(「误差更大」的直接来源)**:切到 CNY 后价格表换 ¥ 价而账本不动,会话徽章却是 CNY 口径——插件自身两个表面对同一天差 ~5%。现**切换币种即全量换基准**:后台回放会话日志按新价目逐事件重定价(日志覆盖完整的日子整体替换,已清理日志的会话保持原口径),历史与官方账单同基准,完成后有提示;存量混口径账本升级自动重算一次。
- **文档化已知近似**:客户端回退计价(会话徽章估算路径)按当前时刻档位定价,跨峰谷会话在峰时会高估谷时部分,精确金额以账本为准;#65 的 6 倍高估与 #62 修复前的历史形态吻合,升级即解。
- 测试 verify.mjs 全量通过(新增源哨兵 / 半价回归 / clamp 幂等 / CNY 重算端到端);真实账本影子验证:今日总额 ¥5.83 → ¥5.74,与官方 ¥5.64 偏差从 ~3.4% 收窄至 ~1.7%。

## v1.6.6(2026-08-27)—— 峰谷档位按请求发起时刻判定
- **改进:峰谷档位按请求发起时刻判定**:流式调用可能跨峰谷边界整点,以完成时刻归档会把数分钟前发起的请求算进另一个峰位;billing-stream 在请求发起时刻捕获时间戳传入账本,消除跨点调用的档位分歧。
- **改进:概览页新增口径脚注**:本地金额为最近一次落盘快照,与官方实时账单存在分钟级时差属预期;对账以金额为准。

## v1.6.5(2026-08-27)—— 官方余额对账双错修复
- **修复:今日官方费用恒 $0 + ¥ 变动错标 $**:官方渠道判定漏了 `deepseek-official` 前缀键;对账直接拿 ¥ 计价的余额差减 USD 计价的本地账本,跨币种错配几乎恒报 drift。现渠道白名单补入 `deepseek-official`,余额差先折算 USD 再比阈值,提示金额按余额真实币种取符号。

## v1.6.4(2026-08-27)—— 全新安装 ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION 修复(issue #72)
- **修复:全新安装被 pnpm「最小发布年龄」策略拒绝**:三个运行时依赖由浮动区间改为精确锁版——锁定版本发布时间固定不变,对任意年龄阈值永远满足,该错误对本插件不再可能复发。

## v1.6.3(2026-08-27)—— modlens 包装层重复计费修复 + 火山方舟 Coding Plan 额度解析
- **修复:modlens 视觉包装层重复计费(issue #70,报告 @lucas-wang-1)**:modlens 为纯文本模型路由自动注册 `modlens-<upstream>` 视觉包装模型并在监听器体内再发起一次上游调用,逃逸嵌套调用标记,实时钩子/会话投影/历史回放把同一次调用记两遍(token/费用翻倍)。三个计费入口统一跳过包装层 provider,只记上游真实流;**历史账本一次性清洗**(镜像对扣除、合并残留改挂上游等四形态,幂等迁移 `modlens-wrapper-dedup-v1`)。
- **修复:火山方舟 Coding Plan 额度解析失败(issue #71,报告 @suyukun)**:Action 白名单缺官方用量接口 `GetCodingPlanUsage`(原首位的 `GetAFPUsage` 实为 AgentPlan 接口,CodingPlan 用户拿到全 0/空)。补 `Result.QuotaUsage[]` / `Level` 三窗解析,原 Action 保留兜底。
- 测试 verify.mjs 全量通过,新增 modlens 去重(id 判定/四形态清洗/回放单记/接线)与火山 CodingPlan 解析两组回归。

## v1.6.2(2026-08-26)— 💰 计费逻辑专项审计修复
- **修复(高危):客户端回退计价金额放大汇率倍**(parseConfig 白名单丢 prices.currency,CNY 价目下徽章/明细 ×7.2)、**第三方模型「取消挂载」失效**(mergeDeep 把已删模型复活)、**自定义余额空值强转残留**(null/空串伪装成「余额 $0」,B-3 变体)。
- **修复(计费正确性):模型名数字分叉三条绕过路径**(`glm-5.3` 套 `glm-5` 旧价 ~29% 低计,双端镜像同步)/ **usage:null 判空击穿**(投影中断、有效快照被覆盖致整次调用漏计)/ **Anthropic 子配额覆盖主周窗**(`seven_day_sonnet` 顶替整体百分比)/ **backfill 全覆盖判定漏 reasoning** / **apiCost>cost 倒挂封顶** / **hunyuan-a13b CNY 价按 USD 入账(~7 倍高估)折算修正**。
- **修复(额度/面板):MiniMax 国际域 Key 401 即失败**(换域重试补齐,issue #42 同型)/ **Kimi 滚动窗落 48h 兜底**(满窗估算单位错配)/ **清空价格档写显式 0 价**(该档静默变免费;输入组件 emptyMode 三档语义)/ **官方余额符号错位**(¥53 显示成 $53)/ **跨厂商兑底 billingMode 失步**(客户端 flat vs 服务端峰谷两档)。
- **加固:中文峰窗口正则放宽**(官方页紧凑排版不再静默沿用旧窗口)、turn/step 去重键与回放对齐、fetchWithRetry 保留调用方取消信号(AbortSignal.any 组合)。
- 测试 verify.mjs 全量通过并补 20+ 条回归断言;OpenCode 目录夹具 70/70 对齐。

## v1.6.1(2026-08-26)—🛡 全仓安全审计修复
- **修复(高危×3):账本退出丢写**(close 先关门再落盘,最终 flush 从未生效)/ **发版脚本命令注入**(UPDATE-HISTORY 标题拼进 shell,改 execFileSync 数组参数)/ **Go 月窗空值崩溃**(额度框 monthly 未判空,整树崩溃)。
- **修复(计费正确性):路由调用小时桶漏记**(今日段本地量系统性偏低)、**历史重算 apiCost 倒挂**、**DeepSeek 分支两桶简写 NaN 入账**、**SCNet 周期末日少一天**。
- **修复(UI/链路):官方余额对账告警失效**(客户端丢弃 reconcile 字段)、**自定义余额提取失败误显 $0**、**计费流中断泄漏**(上游照扣本地漏记)、**额度查询 200+HTML 击穿多端点回退**、设置页自动保存并发回滚竞态及十余项低危批次。
- **加固:账本损坏自动备份**(.corrupt-* 改名留存)、**写失败自动重试**、配置补丁原子性(结构化克隆)、原型链/凭据 `$&` 序列/实体双重解码加固、目录抓取千分位与括号价支持、路由缓存 WeakMap、启动导入异步让步、install.ps1 corepack 兼容与清单解析报错。
- 逐项审计清单与验证记录见 [security-audit-v1.6.1.md](security-audit-v1.6.1.md);测试 verify.mjs 全量通过、OpenCode 目录夹具 70/70 对齐。

## v1.6.0(2026-08-25)—✨ 计费口径一致性重建 + 「含 Plan 总额」全局开关
- **修复:累计费用失真(用户实测:插件 $5.26 vs 桶级分布 $12.41)**:桶级 apiCost 从不回写、容器值来自不同时刻——现一致性重建迁移(billing-rebuild-v3)按分类回写桶级并重算容器,幂等。
- **新增:「含 Plan 总额」全局开关**(概览页汇总卡片下方,即时生效):关闭 = 真金白银 API 口径;开启 = 含 Plan 等值的旧总额;覆盖卡片/徽章/预算/表格/会话徽章全部金额展示。
- **新增:路由调用归类**(provider 空/'deepseek' + 第三方目录模型 → go);**modlens-zen 无特判统一按 api 计**;**无明细残差归 API**。

## v1.5.53(2026-08-25)—🛠 百分比量化误差:段式差分 + 置信标注
- **修复:每 1%/满窗估算对百分比读数量化敏感(用户复核追问)**:读数只精确到个位时,逐对差分误差可达 ±50% 以上;改为「连续可信段首尾差分」——中间读数的量化噪声两两抵消,跨度越大越准(Δp≥5 标 high,不足标 low 并在方法列提示「读数精度受限」)。
- **修复:DeepSeek/空 provider 渠道误套默认低价(用户实测)**:第三方模型(minimax-m3 等)被套 DeepSeek 默认价($0.22/M),773M tokens 差 5-15 倍;现 DeepSeek 分支内先跨目录最佳匹配兑底,真 DeepSeek 模型不受影响。
- **zen 路由 `gemini-3.1-pro` 精确计价条目**(对表夹具 70 条全对齐)。

## v1.5.52(2026-08-25)—🛠 Token Plan 算法修复 + 历史 Plan 自动归类
- **修复:Token Plan 周/月估算系统性偏低(用户反馈复核)**:周期首日(周一/每月 1 日)整天被丢弃、凌晨 5 小时窗丢失昨日尾部;改为时间区间与「日」求交的精确聚合,首日尾部与今日由小时桶覆盖。
- **修复:重度使用下 5 小时窗低估**:环形缓冲 2000 条硬截断 → provider×小时聚合桶(48h 无截断),旧数据自动转换。
- **新增:历史 Plan 渠道静默自动归类**:启动扫描账本中用过的 Plan 渠道,「auto+未配置」的自动归入 plan 并重算历史 apiCost。
- **新增:采样区间 7 天时效 + 基准时刻标注**;zen 路由 `gemini-3.1-pro` 精确计价条目;`llm-` 前缀归并对齐。

## v1.5.51(2026-08-25)—✨ Plan/API 双轨计费分离 + Token Plan 用量统计
- **新增:Plan/API 双轨计费分离(issue #64,报告 @mumchristmas)**:MiniMax/Codex 等订阅制渠道的调用此前按目录 API 价计入金额,导致每日真实支出虚大。现账本同时记录总等值金额与真金白银(apiCost),预算/今日费用/概览卡片等只统计 API 部分,订阅消耗以等值口径单独呈现;同一会话两类渠道并存可精确区分;历史数据自动回溯拆分(幂等)。
- **新增:Token Plan 用量统计面板(设置 → 用量)**:每 1% 额度与满窗 100% 对应的 token 数/等值金额估算(采样差分,样本不足回退当前用量折算),附每日/每周/每月曲线;覆盖全部已启用 Coding Plan 与 OpenCode Go。
- **新增:按模型统计行「API 按量 / Plan 订阅」计费方式标记**。
## v1.5.50(2026-08-25)—— 修复 非 fork 会话代币漏计
- **修复: 对话框下方本会话统计与今日会话不一致(issue #63 @Alan0x01)**:普通会话的 `length` 被误作 `seedLength` 导致早期 token 被过滤为种子,现仅显式 `seedLength` 生效,`length` 仅 fork 时回退;`stateVersion 6→7` 触发重放自愈。

## v1.5.49(2026-08-25)—— 修复 人民币币种会话费用虚高
- **修复: 人民币价格会话费用虚高(issue #62 @Alan0x01)**:`CNY` 价格直接计为美元后展示再 `×7.2`,现投影与客户端回退均按 `÷exchangeRate` 落库为美元,显示往返一致。

## v1.5.48(2026-08-25)—— 修复 火山方舟探测顺序与 daily 窗口
- **修复: 火山方舟 GET 用量探测优化(issue #60 反馈 @sanqiPanax)**:`GetAFPUsage` 优先,减少 `GetUsageDetails` 400 探测;新增 `daily`/`AFPDaily` 窗口归一。

## v1.5.47(2026-08-25)—— 修复 fork 多 end-seed 边界
- **修复: fork 会话徽章仍显示全量费用(issue #61, 跟进 @csliuchi)**:`v1.5.43` 的 `end-seed` 取首个边界,父会话重启的 `end-seed` 被拷进种子段导致中间种子漏扣(256 条 usage);`v1.5.47` 改为取种子段内最大边界、延迟至首个 own 事件整段扣回,header 的 `seedLength` 作为边界,子会话自身重启的 `end-seed` 过滤; `stateVersion` 5→6 触发重放自愈。

## v1.5.46(2026-08-25)—— 新增 火山方舟 Volcano Ark Coding Plan
- **新增:火山方舟 Volcano Ark Coding Plan 额度查询(issue #60, 需求 @sanqiPanax)**:第 9 家 Coding Plan——管控面 `open.volcengineapi.com`(Action `GetUsageDetails`/`GetPersonalPlan`/`GetAFPUsage`, service `ark`) 走 AK/SK HMAC-SHA256 签名(非 Bearer),需 IAM 子用户双权限,三窗口 5h/weekly/monthly 归一化与其它 8 家同款卡片/横条/点击刷新;配置双字段 `accessKeyId`/`secretAccessKey`(兼容环境变量与 `AK:SK` 冒号写法),凭据仅发往官方域名,含签名/解析/清洗/端点白名单与客户端双输入框的 verify 覆盖。

## v1.5.45(2026-08-25)—— 进度条方向统一 + 目录价格对表夹具 + 充值直达与 Codex 周额度

- **修复:Plan 类余额进度条方向统一(issue #57,报告 @mumchristmas)**:MiniMax 卡片此前按「余量」填充、其它厂商按「已用」填充,同屏方向相反;现全部统一为「已用」(条越满用得越多),告警阈值同步对齐。
- **修复:OpenCode 目录价格漂移(issue #58,实测与脚本 @xyzs996)**:`gpt-5.6-sol` 降价六成($2/$10/缓存读$0.20,>272K 档 $4/$15;09-18 前五折促销价已注明);`opencode-go.glm-5.3` 按目录价补齐 $1.40/$4.40/$0.26(z-ai 维持不编造);新增 `muse-spark-1.2`(Meta)、`longcat-2.0`(美团)、`muse-spark-1.2-contributor` 三个模型;新增 `test/check-opencode-catalog.mjs` 对表夹具(69 条全对齐)与 `scripts/gen-provider-pricing.mjs` 再生成脚本。
- **新增:DeepSeek 充值直达(issue #59)**:官方余额旁「↗」新开平台账单页直达充值,不影响点击刷新。
- **新增:ChatGPT(Codex)周额度显示(issue #59)**:安装 dsh-codex-connect 并登录后自动出现 Codex 周额度卡片与额度横条 chip(同源只读探测、零配置、无凭据读取),插件不在时自动隐藏。

## v1.5.44(2026-08-24)—— 安全加固:Kimi 端点识别精确化

- **修复:Kimi 订阅端点识别改用 URL 主机名精确匹配(CodeQL 高危告警 no. 6)**:此前用子串匹配判断当前请求是否 `api.kimi.com` 订阅端点,理论上可被恶意相似域名误命中;现改为主机名精确等值(大小写归一),对正常使用行为无任何变化,仅消除安全隐患。

## v1.5.43(2026-08-24)—— fork 会话徽章费用修复 + 手动价格映射自愈

- **修复:fork 会话「本会话」徽章仍显示全量费用(issue #55,根因分析 @csliuchi)**:fork 出来的会话,徽章把从父会话拷贝来的历史用量一并计入(如缓存显示 157M 而非 fork 自己的 ~65M)。原因是插件投影拿不到会话创建时刻,无法区分拷贝段;现已改用宿主日志中的 `session/end-seed` 边界标记精确扣除拷贝段,账本侧数据本就正确、不受影响。升级重启后徽章自动恢复正确(受污染的旧状态会被宿主重建)。
- **修复:第三方渠道手动指定 DeepSeek 价格后金额显示 0(issue #56)**:设置页「手动指定价格」下拉框此前把 DeepSeek 目标模型存成了缺前缀的名字,跨渠道映射因此查不到价格、金额归零。现下拉框存储带 `deepseek:` 前缀的正确格式;已保存过的旧格式映射也会在查价时自动按 DeepSeek 价签兜底命中,**无需手动修正配置**。升级后重启 dsh web 即可。

## v1.5.42(2026-08-24)—— 额度横条修复 + Kimi 订阅配额

- **修复:输入框上方额度横条(issue #52,报告者 @ProximaCentauri0)**:迷你进度条现在真实显示填充(此前因 CSS display 缺失永远空白);点击横条上的任意 chip 即可刷新对应数据源,不用再去侧边栏找刷新按钮;同一厂商的多个额度窗口(如 Z.ai 的 5 小时档 + 周档)合并为一条 chip 分段显示,不再占多个位置。
- **新增:Kimi Code 订阅配额查询(issue #53,方法贡献者 @Angelyeye)**:Kimi 项现在显示订阅的真实配额(本周 + 5 小时滚动窗口用量% 与重置时刻),不再只有 PAYG 余额;填 `KIMI_CODING_API_KEY`(sk-kimi-* 订阅 Key)即生效,没有订阅 Key 时自动回落显示原来的 PAYG 余额。
- **新增:周末全谷价规则回归夹具(issue #54,向量提供者 @xyzs996)**:15+3 条边界一致性断言钉住「周末按北京时间日历全天谷价」这条规则,防止未来重构时悄悄改错(改错这类规则的麻烦是测试照样全绿)。

## v1.5.41(2026-08-23)—— 启动 OOM 修复

- **修复:大会话日志导致 dsh web 启动崩溃(issue #50,PR #51,感谢 @cftest120241104-lang)**:有长期大会话(日志解压后数百 MB)且账本里存在标题还没写进日志的活跃会话时,插件启动后约 20 秒内内存耗尽崩溃。已按 PR 原样采用两层修复:大日志改为逐帧流式解压解析(峰值内存降到约四分之一),标题补齐只读缺失标题的那份会话日志(不再每次启动重扫全部日志);历史账单数字分毫不受影响。

## v1.5.40(2026-08-22)—— 周末全谷价适配

- **周末全谷价适配(官方通知:2026-08-23(周日)00:00 北京时间起,周六及周日全天不再区分峰谷,统一按低谷时段价格计费)**:计费侧新增「周末全谷价」区间(北京时间周六/周日日历日,生效时刻起)——周末恒按谷时档(offPeak)计费,峰窗口在周末不再生效;生效前的费用仍按原峰谷规则结算(首个受覆盖的周末仅周日全天,自 2026-08-29 起周六、周日全天均为谷价),历史账单分毫不受影响。展示侧四处时段条(展开/收起 × 简洁/经典)周末显示「周末时段——全谷价 · 倒计时」(收起态短词「周末全谷」,绿色系标识省钱档,标记线居中指向全谷轨道);倒计时直达下个工作日首个峰时段起点(周五晚 → 周一 09:00 之间不再出现虚假的「进入平价」切换提示);设置页峰谷面板状态行同步周末感知,并新增新规说明文案。verify.mjs 新增周末区间边界、窗口判定、计费档位与相位倒计时全套断言。

## v1.5.39(2026-08-22)—— 隐藏开关改为 UI 隐藏

- **修正:隐藏官方余额/今日消耗金额改为真正的 UI 隐藏(issues #45 / #46,建议者 @JayWu199751)**:v1.5.38 的「隐藏金额(隐私模式)」把金额打星(`$ ***`),不是期望的效果——现在改为开关开启后对应 UI 区块**整体消失**:「设置 → 显示 → 隐藏官方账户余额」开启后侧边栏余额行/余额进度条、会话页与设置页的官方余额面板全部不再显示;「隐藏今日消耗金额」开启后侧栏今日费用行、预算盒明细与悬停提示中的今日金额、概览页今日卡片全部不再显示。token 与调用次数统计不受影响;v1.5.38 期间开启过隐私模式的配置字段自动清理。

## v1.5.38(2026-08-22)—— 包装路由去重 + 隐私模式

- **修复:modlens / vision-router 包装路由下费用虚高 2~3 倍(issue #48,报告者 @aiseaai)**:这类包装插件会在内部把请求再转发一层给上游 provider,旧版计费把每层都当成独立请求记账(报告者当天账本里 official / modlens / modlens-vision 三行 token 逐位相同,同一批请求记了 3 份)。现已改为只由最外层记一次账,直连官方路由数字不变。**升级后首次启动会自动扣除已污染的重复账目**(按 token 指纹逐位相同识别,真实调用不受影响),今日费用会立刻回落到与官网一致。
- **新增:隐藏金额隐私模式(issues #45 / #46,建议者 @JayWu199751)**:「设置 → 费用 → 显示设置 → 隐藏金额(隐私模式)」一键把所有余额与费用金额遮罩为「$ ***」——共享屏幕、截图不再泄露消费数字,token 统计照常显示。

## v1.5.37(2026-08-22)—— 智谱 Lite 套餐适配

- **修复:GLM Coding Lite 套餐额度查询失败(issue #44)**:v1.5.36 适配的智谱新接口只认 Pro/Max 套餐的 `TOKENS_LIMIT` 条目,Lite 套餐返回的是 `CREDIT_LIMIT`(按 Credit 计费),被跳过后回落到已 404 的旧端点,报「HTTP 404」误导排查方向。已一并接受 `CREDIT_LIMIT`(字段语义完全一致),Lite 用户现在能正常看到 5 小时档 / 每周档额度。
- **改进:Coding Plan 查询报错不再指错方向(issue #44 建议)**:多端点尝试全部失败时,优先报「主端点返回了数据但结构解析失败」这一更有诊断价值的错误,不再被兜底端点的 404 盖住。

## v1.5.36(2026-08-22)—— 智谱 Coding Plan 新接口适配

- **修复:智谱 / Z.ai Coding Plan 额度查询失效(issue #42)**:智谱官方把额度接口迁移到了 `/api/monitor/usage/quota/limit`,旧接口对新套餐不再返回数据,导致面板查询报错。已适配新接口的 5 小时档 + 每周两窗口(含老套餐单窗口形态),并保留旧接口兜底。另修复一个老问题:国内(bigmodel.cn)与国际(z.ai)的 Key 不互通,以前国内 Key 先请求国际域名收到 401 会直接报「凭据无效」,现在会自动换域重试、全部失败才提示。

## v1.5.35(2026-08-21)—— 未命中列表口径修正 + 外部查询自动重试

- **修复:「未命中模型」列表误报(路由 provider 前缀)**:像 `go:deepseek-v4-flash`、`opencode:gpt-5.6-luna` 这类经路由入口的模型,计费上早已按模型名正确命中价格(跨厂商兑底),但设置页待处理列表仍按裸键查找把它们列为「未命中」。现列表判定与计费口径完全一致:已正确计价的模型不再出现,只剩真正需要人工指定价格的(DeepSeek 默认价兜底或完全未命中)。之前为这类键手动设置过的匹配覆盖仍保留,可在列表中复核移除。
- **修复:外部查询失败后被缓存钉死,断网恢复不自动重试(PR #40,贡献者 @yanzhaohui1999)**:余额/Go 额度/自定义余额/Coding Plan 额度查询失败时也计入「已刷新」时间戳,缓存有效期内轮询一律跳过,瞬时网络抖动要等整个刷新间隔过期(或手动刷新)才恢复。现在临时性失败会显示错误提示并按轮询节奏自动重试;不会自愈的配置类错误(未配置 Key/未登录/无订阅)仍只提示一次不重复请求。

## v1.5.34(2026-08-21)—— fork 会话去重 + dsh 0.1.1-rc.1 适配

- **修复:fork 会话把父会话历史费用重复计算(issue #38)**:DSH 的 fork 会把父会话事件流整段拷贝进新会话,旧版无差别计数导致子会话徽章与账本日合计虚高(父会话的历史被再记一遍)。现已按「事件时间早于会话创建时刻 = 父会话拷贝」识别并跳过;升级后首次启动自动一次性清洗已污染的账本(只扣 fork 拷贝的部分,父会话与普通会话分毫不碰),会话徽章经宿主重放自动恢复正确。非 fork 会话不受影响。
- **适配:dsh 0.1.1-rc.1 下输入区下方的会话费用不再显示(PR #39,贡献者 @aaronlei)**:该版本起宿主要求会话投影声明 `wire` 才向客户端推送,未声明的投影客户端一律收不到。本插件已补齐声明(并同时声明新契约的 `stateSchema`,防持久化恢复报错);旧版 dsh(0.1.0 及更早)不受影响。升级后重启 dsh web 即恢复显示。

## v1.5.33(2026-08-21)—— 引导卡已读标记双通道

- **修复:点击刷新引导卡每次刷新后重现**:「知道了」的已读标记此前只存于配置,经 RPC 往返;当服务端与浏览器端版本错位(升级后未重启 dsh web 的窗口期,或开发模式),网关按旧版 schema 解码会把新增的标记字段剥掉,客户端读不到,卡片于是反复出现。现已读标记改为**配置 + localStorage 双通道**,本地标记不经网络,任一生效即永久消失;重启 dsh web 后两条通道同时对齐。

## v1.5.32(2026-08-21)—— 点击余额图框立即刷新 + 峰谷通知去重

- **侧边栏余额/额度图框点击即刷新(issue #37)**:官方余额、自定义余额与各 Coding Plan 图框(含窄栏收起态)现在点击就会立即查询最新数据,不用等自动刷新间隔、也不用进设置页;刷新中图框呼吸闪烁,失败保持原值、原因进悬停提示,连点会被忽略;键盘 Enter/Space 同样有效。更新后首次进入会弹一张非模态引导卡说明此功能(「知道了」永久消失)。新装/升级后无需任何配置即可使用。
- **修复:峰/谷切换的浏览器(系统)通知连发**:旧版防重逻辑实际无效,提前量窗口内(默认 2 分钟)每 10 秒弹一条、最多约 12 条;现在同一切换点只发一次,配置变化导致组件重挂后也不会重发。
- **修复:点击刷新引导卡「知道了」体验加固**:与额度横条首次引导卡改为串行出现(避免两张顶部浮层卡片重叠互顶);点击后立即消失(写盘失败才恢复),RPC 往返已通过含网关校验的 e2e 验证。
- **新增 DeepSeek-V4-Flash-Vision-Exp 计价**:与 deepseek-v4-flash 同价(谷时 $0.007/$0.22/$0.66、峰时 $0.014/$0.44/$1.32),内置价格表与设置页价格目录同步支持,升级后自动生效。

## v1.5.31(2026-08-21)—— 官方余额进度条渠道拆分

- **官方余额条的「当日已用」只统计官方渠道费用(issue #36)**:同时启用官方余额与 Coding Plan / 自定义 Provider 时,这些渠道的本地账本费用此前也会进入官方余额进度条的「当日已用 / 已用」段,与开放平台实际扣款不一致。现只统计会扣 DeepSeek 开放平台余额的调用,订阅/自定义渠道消耗只体现在各自的额度条上;余额差对账(⚠ 提示)同步修复,订阅用户不再被误报「偏差较大」。

## v1.5.30(2026-08-21)—— 自定义 Provider 余额 extract 支持 divide 运算

- **extract 规则新增 `divide` 除法缩放(NewApi 等 quota 端点适配,贡献者 @CialloAlone)**:自定义余额的解析规则此前只有点路径 / 数字常量 / add / subtract,而 NewApi 的余额以 quota 整数计量(1 USD = 500000 quota),cc-switch 等工具需 `total_available / 500000` 才能换算成美元。现支持 `{"op": "divide", "path": "data.total_available", "by": 500000}`,remaining / maxBudget / spend 三个字段可独立使用;边界(路径缺失、除数为 0、缺除数、目标非数字)返回 null 不中断。README(中/英)新增 NewApi 模板完整配置示例,测试套件新增 divide 换算与边界单测。

## v1.5.29(2026-08-20)—— Coding Plan 刷新间隔可设置

- **Coding Plan 各家新增「刷新间隔(分钟)」控件(issue #33)**:此前刷新间隔只能手改账本;现每家配置区(启用后)可直接填 1-1440 分钟,保存后立即生效,与官方余额 / Go 额度 / 自定义余额的间隔控件同款。SCNet 为本地计量、无缓存间隔,不显示该控件。

## v1.5.28(2026-08-20)—— 修复额度横条引导卡 React #300

- **首次更新引导卡点击「开启/暂不」后控制台报 React #300(issue #32)**:引导卡组件的 `useRef` 写在了两个条件 `return null` 之后,点击按钮把 `promptSeen` 写为 `true` 的那次渲染会少调用一个 Hook,React 以「Rendered fewer hooks than expected」报错并重新挂载 sidebar footer。修复后 Hook 调用顺序在每次渲染保持一致;引导卡行为本身不变(选择后永久消失)。测试套件新增 Hook 顺序门禁,今后任何组件把 Hook 写在条件返回之后都会在验证阶段被拦截。

## v1.5.27(2026-08-20)—— 输入框上方额度横条

- **输入框上方额度横条**:在输入框上方以一条横排 chips 实时显示**预算已用% / OpenCode Go 主窗口 / 各已启用 Coding Plan 前两个用量窗口**——每片「短标签 + 迷你进度条 + 百分比」,≥80% 预警、≥100% 超支着色,悬停见全部窗口、重置时刻与更新时间;无可用额度数据时整条自动隐藏。默认**关闭**,更新后**首次打开会弹一张引导卡由你自主决定开启与否**(选择后永久消失);开关与内容细化(预算/Go/Coding Plan 三项独立开关)在「设置 → 显示 → 输入框上方额度横条」。
- 数据口径与侧边栏图框完全一致(预算按周期与汇率、Go 主窗口、Coding Plan 仅统计启用且查询成功的厂商),无新查询、无新凭据。

## v1.5.26(2026-08-20)—— Coding Plan 额度可显示在侧边栏

- **Coding Plan 额度侧边栏显示(issue #31)**:每家 provider 新增「显示位置」(主页面侧边栏 / 设置页 / 两者 / 关闭,默认设置页),选中侧边栏/两者后额度以图框卡片常驻侧边栏——与 Go 额度/余额同款,每窗口一行进度条、余额类文本窗口整行文本,≥80% 预警、≥100% 超支着色,悬停见全部窗口/重置时刻/更新时间;侧边栏收起窄栏显示前两档百分比。MiniMax 沿用 5h/7d 专用卡片,其余七家(含 CommandCode)走通用卡片;设置入口在「额度 → Coding Plan」各家行内。旧版 MiniMax「启用即上侧边栏」的行为经一次性迁移保持不变(迁移只跑一次,此后尊重用户的显式选择)。

## v1.5.25(2026-08-20)—— 新增 CommandCode 为第 8 家 Coding Plan

- **CommandCode(commandcode.ai)接入(issue #30)**:Coding Plan 面板从七家扩至八家。官方 billing credits 端点(硬编码白名单,凭据只发往 `api.commandcode.ai`)查询 **5 小时/周滚动窗口用量%**(used/cap,进度条 + 重置时刻)与**月度 Credits 余额文本**(1 credit ≈ $1,与 Kimi/SiliconFlow 余额同形态);凭据走通用发现链(面板 Key → DSH 凭据库 `COMMANDCODE_API_KEY` → 环境变量),无订阅为中性软提示,无需再装独立插件即可在设置页/侧边栏统一管理。
- 解析器容错:非法窗口(cap≤0/负 used)剔除、未知窗口名透传、零余额仍展示;verify.mjs 新增解析器单测与端点域名/凭据 env 断言。

## v1.5.24(2026-08-20)—— 紧急修复 1.5.23 插件加载失败

- **v1.5.23 导致插件整体加载失败**:标签页改造引入两处括号缺失,浏览器端 bundle 语法错误无法解析,宿主报 `loaded without registering "dsh-cost-meter"`(HARNESS「Failed to load plugins」),费用徽章/侧边栏/设置分节全部消失。**1.5.23 用户请立即升级**;配置与账本数据不受影响。测试套件同步新增浏览器端 bundle 语法门禁(vm 整份编译),此类错误今后在验证阶段即被拦截。

## v1.5.23(2026-08-20)—— 设置页改为标签页分区

- **设置页改为五个标签(issue #29)**:概览(汇总卡片/今日会话/预算/官方余额)、额度(Go 订阅/Coding Plan/自定义 Provider 余额)、用量(热图/按模型统计/历史/会话排行/历史数据操作)、价格(峰谷计价/价格表/模型名匹配/拓展价格表/官方价格同步)、显示(语言/位置/货币/角标等)。此前十几个分区排成一整页,滚动定位困难;现点击标签直达,默认落在概览。
- **自动保存状态常驻标签栏右侧**:在任意标签页改动配置都能看到「已自动保存」反馈;价格同步/历史导入/清除的结果提示同样全局展示,不随触发按钮所在标签页隐藏。
- **仅切可见分区,配置与保存逻辑不变**:所有配置项仍在原面板内(查询配置在额度标签、显示位置开关在显示标签),升级无迁移、无配置变化。

## v1.5.22(2026-08-20)—— Go 额度面板偶发 fetch failed 自动重试

- **Go 订阅额度面板偶发 `fetch failed`(issue #28)**:`opencode.ai` 的 Go 用量端点部署在 Cloudflare 之后会间歇性重置连接(ECONNRESET),此前插件单次请求无重试,瞬断错误直接透传到面板。现仅对瞬时网络错误自动重试(默认共 4 次尝试、指数退避 300/600/1200ms,每次尝试新建超时信号);401/403(无订阅/Key 无效)等业务状态不重试,软提示语义不变。
- **全部对外请求统一接入同一重试封装**:官方余额、官方定价页抓取、7 家 coding plan 额度、自定义 Provider 余额——同类网关/Cloudflare 瞬断一律自愈,面板不再残留 `fetch failed`。

## v1.5.21(2026-08-19)—— 设置页「预览弹窗」按钮点了没反应

- **设置页「预览弹窗」按钮点了没反应**(1.5.20 引入):弹窗组件此前挂在 `conversation.composer.dock` 插槽——该插槽**仅在有活跃会话的页面渲染**(宿主源码 `footer: !hero && zone !== void 0 ? renderSlot(...)`),在 hero/欢迎页与设置页组件未挂载、`window.cmPeakAlertPreview` 未注册,按钮可选链静默跳过。现改挂常驻的 `sidebar.footer.action` 插槽(fixed 定位弹窗与宿主位置无关),并顺带修复**真实提醒在无会话页面不弹**的同源缺陷;`window.cmPeakAlertPreview` API 挪到插件 activate 顶层注册(不依赖插槽),组件挂载期间置 `__cmPeakAlertLive` 在线标志,未挂载时 API 输出可诊断的 console 提示;预览脚本 `ready()` 同步改为校验在线标志,版本提示更新为 ≥ 1.5.21。

## v1.5.20(2026-08-19)—— 峰/谷弹窗一键预览

- **峰/谷弹窗一键预览(真实组件)**:设置页「峰谷计价与提示」面板新增**预览弹窗**按钮(预览 进入峰 / 预览 进入谷),直接调用真实 PeakAlert 组件渲染——文案语言跟随插件语言设置、位置跟随弹窗位置配置、系统通知遵循 Web 通知开关与浏览器授权(标题带「(预览)」标记),与实际触发时完全一致;提醒开关关闭时也可预览(组件改为仅由峰谷计价开关控制挂载);同时暴露 `window.cmPeakAlertPreview('peak'|'offpeak')` 控制台 API。
- `scripts/peak-alert-preview.js` 重写为真实组件触发器(此前为易漂移的复刻版、仅中文文案):插件 ≥ 1.5.20 时经真实 API 预览,未就绪时提示升级。
- PeakAlert 渲染路径重构:真实触发窗口优先,预览请求兜底(虚拟 2 分钟倒计时),预览关闭不影响真实提醒记点。

## v1.5.19(2026-08-19)—— README×2 简介行补上峰/谷切换提醒

- **README×2 简介行补上峰/谷切换提醒**:中英简介此前只提"峰谷计价时段显示",现补齐"切换前弹窗与系统通知提醒(位置/提前量/提醒类型可配)";顺带把 Coding Plan 列表从旧的"六家(无 SCNet)"更正为七家(与 1.5.13 起 package.json 描述一致)。
- **package.json `description`(npm/插件 about)与 `dshhub.summary`(插件市场副标题)同步补上该功能**,中英双份。

## v1.5.18(2026-08-19)—— 开启系统通知开关在旧版 Safari 可能抛错

- **开启系统通知开关在旧版 Safari 可能抛错**:`Notification.requestPermission()` 在旧 Safari 不返回 Promise,直接 `.catch` 会 TypeError;现以 `Promise.resolve(...)` 包裹,拒绝时静默。
- **清理 PeakAlert 遗留死代码**(1.5.17 开发过程中废弃的游离快照变量,无功能影响)。

## v1.5.17(2026-08-19)—— 峰/谷切换弹窗改为原生 dsh 提醒风格

- **峰/谷切换弹窗改为原生 dsh 提醒风格**:全屏色条徽标弹窗(进入峰琥珀警示色 / 进入谷信息蓝 + 圆点状态徽标),圆角/阴影/动效对齐 dsh 设计 token;弹窗位置可选**右下角 / 屏幕中心**(新增 `peakAlertPosition`,默认右下角),同步更新 `scripts/peak-alert-preview.js` 预览脚本(支持切换峰/谷与位置)。
- **新增浏览器(系统)通知提醒**(`peakAlertWebNotify`,默认关):弹窗触发的同时利用 Web Notification API 向系统发送一条通知(标题/正文与弹窗一致),页面最小化或切走后仍能收到提醒;开启时若权限未授权会在设置页通过用户手势申请地址栏通知权限,每切换点只发一次。

## v1.5.16(2026-08-19)—— 峰/谷切换前弹窗提醒

- **峰/谷切换前弹窗提醒**:距下次峰/谷档位切换不足设定提前量(默认 2 分钟)时,右下角弹出全局浮层(进入峰橙色 / 进入谷品牌色边条,含切换倒计时与「知道了」按钮);提醒类型可选**进入峰时 / 进入谷时 / 峰和谷**(默认峰和谷),提前量 1-30 分钟可配,同一切换点只提醒一次(手动关闭即记点,切换完成后浮层自然消失),峰谷计价未生效或切换提醒关闭时不打扰。设置项位于设置页「峰谷计价与提示」面板内(峰谷时段条样式旁):开关、提前分钟数、提醒类型三项;配置链(默认值/校验/清洗/typert 声明/客户端解析)全同步,verify.mjs 新增配置链与组件接线断言。

## v1.5.15(2026-08-19)—— 安装前历史改为首次启动自动导入

- **安装前历史改为首次启动自动导入**(issue #27 跟进):不再需要手动点按钮——安装/升级后的首次启动会在按模型回填完成后自动导入一次安装前历史(同样的幂等规则:缺失日期整日重建、已有日期只补未知会话、绝不与实时计费重复),并在配置中打标 `legacyAutoImportedAt` 保证只跑一次(空结果同样打标,避免每次启动重扫);后续启动只做常规回填。设置页「数据与同步」保留手动重跑入口(如后续拷入了旧日志),说明文案同步更新。启动逻辑抽为可测的 `runStartupImports()`;verify.mjs 新增 e2e:首次启动导入/打标、后续启动跳过、标记随配置补丁保真、apply 定时器接线断言。

## v1.5.14(2026-08-19)—— 导入安装前历史

- **导入安装前历史**(issue #27):设置页「数据与同步」新增「导入安装前历史」按钮(带确认),一键回放宿主全部会话日志(`$DSH_HOME/sessions`,明文/zstd 双格式),把**未装插件时期**的对话导入账本——dsh 原生日志完整记录了每次调用的 provider/model 与 token 用量,数据一直在磁盘上,本功能把它变成费用条目。规则(幂等,绝不与实时计费重复计数):缺失日期(账本无条目或为无用量空日)整日重建(合计 + 会话明细含标题/创建时间 + 按模型拆分);已有日期只追加账本完全未知的会话(安装前活跃、安装后未再用的「幽灵会话」),既有会话条目与合计结构绝不动;金额按事件时刻计价(峰谷分界前自动落 legacyBase 历史价);导入后日期键升序重排,重复点击无新增。已知局限(界面注明):历史价格按当前价目表回推,厂商中途调价会有偏差;已清理的日志无法回放;同一会话跨安装时刻时其安装前用量不计入(实时条目已存在,无法安全拆分)。新增 `costMeter.importLegacyHistory()` RPC(服务端 + typert 清单 + 客户端 descriptor 三侧同步,strict codec);verify.mjs 新增单测(缺失日期重建/未知会话追加/已知会话不动/幂等/升序)与真实 `apply()` 路径 e2e(RPC/明细拉取/幂等/网关 JSON 安全/双端清单断言)。

## v1.5.13(2026-08-19)—— SCNet 超算互联网 Token Plan 本地 Credits 计量

- **SCNet 超算互联网 Token Plan 本地 Credits 计量**(issue #26):SCNet Token Plan 为 Credits 包月订阅(基础 60,000 / 标准 240,000 / 高级 600,000),平台仅有 `sk-tp-` 专属推理端点、额度用量只在控制台可见,**无 API-Key 化额度查询端点**——插件按**官方 Credits 抵扣表**(2026-08-11 生效)对本地账本当前计费周期的用量折算 Credits(未命中输入 = input+cacheWrite、命中缓存输入 = cacheRead、输出 = output;覆盖 GLM-5.x / DeepSeek-V4 / Kimi-K2.x/K3 / MiniMax-M2.x/M3 / Qwen3.8-max 等主力量型,模型名归一化匹配、跨 provider 归并)。Coding Plan 面板新增 SCNet 卡片:月度已用% 进度条 + 「已用 / 总额 Credits(est.)」文本;计费周期自「订阅起始日」(可配 `YYYY-MM-DD`,月末日期自动钳制)每月重置,留空按自然月;**无需任何凭据、不走网络**(端点白名单为空数组),本地纯函数同步重算随账本实时更新,实际消耗以控制台账单为准,抵扣表未覆盖的模型不计入。verify.mjs 新增抵扣表碰撞/折算数学/周期推进(含月末钳制与跨年)/跨 provider 归并/非法额度拒绝单测与真实 `apply()` 路径 e2e(getState 快照、refreshCodingPlan 幂等、网关 JSON 安全、planCredits 配置保真)。

## v1.5.12(2026-08-19)—— 会话排行加载失败(真正根因)

- **按会话统计面板「会话排行加载失败」**:Typert 网关对 RPC **返回值**做 JSON 安全校验,含 `undefined` 值的自有属性会被 `undefined is not JSON-safe` 拒绝(RPC result-invalid)。`getTopSessions` 组装行时对未命名会话/无时间戳(旧账本)会话写入 `title: undefined` / `at: undefined` 键,而 zod 会原样保留已声明 optional 键的 undefined 值——排行内只要混入任一未命名或无时间戳会话,整个面板即加载失败。现改为缺席时完全不写该键;`buildState` 的 codec 漂移降级路径同步改为解构剔除 `priceCatalog`。verify.mjs 固化网关 JSON 安全校验复刻 + 真实 `apply()` 路径(含未命名/无时间戳会话)回归。

## v1.5.11(2026-08-19)—— 多币种账号余额显示 0

- **多币种账号余额显示 ¥0.00 / 0.00**(issues #24 #25,感谢 @chentianhai4、@yupengliuCU 的报告与定位):官方余额接口对多币种账号返回 CNY/USD 两条 `balance_infos` 且**排列顺序每次请求不稳定**,旧代码固定取首条——USD 排前时读到 `total_balance = 0`,余额在正确值与 0 之间跳变。现按「有余额优先、同有余额优先 CNY(开放平台主币种)、全为零时优先 CNY、兜底首条」确定性挑选(单币种账号行为不变;仅 USD 有余额的国际账号选 USD)。
- **余额差对账误报 ⚠**(issue #25 附带影响):选中条目币种切换(或升级前账本的旧参考点无币种标记)时金额不可比,原逻辑会把 USD 0.00 误读算成近百元「余额差」触发 drift;现参考点记录币种,币种不一致即静默重置基准,不对账不告警。
- **按会话统计面板「会话排行加载失败」**:Typert 网关对 RPC `args` 字段做精确匹配,`getTopSessions` 的 `sort`/`dir` 参数有函数默认值却未在清单声明 `acceptsUndefined`——浏览器端缓存旧版 client.js(单参数调用)或宿主进程滞后时,RPC 以 `missing "sort"/"dir"` 被网关拒绝,面板直接加载失败;现两端清单均声明可缺省,单参数调用回落默认 cost-desc。

## v1.5.10(2026-08-18)—— 按会话排行不显示会话名称

- **按会话排行不显示会话名称**:`getTopSessions` 组装行数据时遗漏透传 `title` 字段(账本里已有标题但排行面板全回落成短 ID,连带「附显会话 ID」开关看似无效);已修复,同时透传会话时间戳 `at`(实时入账与回填双通道补齐,会话日志 `createdAt` 为权威来源)。
- **按会话排行排序可切换**:费用 高→低 / 低→高、时间 新→旧 / 旧→新、实时顺序(账本/侧边栏顺序),服务端排序后再截取条数(不同排序的 Top N 语义正确);`getTopSessions` 扩为三参数(limit/sort/dir),typert 清单与客户端 descriptor 同步。
- **历史记录改为三角折叠面板**(默认收起),与按模型统计/按会话统计/价格表风格统一;日期行的会话明细展开保留。
- verify.mjs 新增排序语义(费用升降/时间降/实时顺序/title 与 at 透传)、回放捕获 createdAt、纯标题通道补 at、schema 断言。

## v1.5.9(2026-08-18)—— 会话名称显示与会话 ID 可选附显

- **会话名称显示与会话 ID 可选附显**:历史回填新增标题补齐通道——从会话日志的 `session/title` 事件提取每个会话的名称(同名多次取最后一次)写入账本会话条目,含「无回填需求但缺标题」的纯标题通道(实时新建会话下次启动补齐);三处会话列表(今日会话 / 历史各天展开明细 / 按会话排行)改为**标题为主行**(超出省略、悬停看完整标题与 ID),未命名会话回落显示短 ID;新增配置 `showSessionId`(默认关,显示设置 → 通用 可勾选附显等宽短 ID);verify.mjs 新增标题补齐/幂等/纯标题通道/配置链/schema 回归。

## v1.5.8(2026-08-18)—— 历史各天的会话明细

- **历史各天的会话明细**(issue #22,感谢 @JokerQyou 的建议):历史记录表的日期行可点击展开,按需拉取当日各会话的调用次数 / token / 费用(与「今日会话」同口径);新增 `costMeter.getDaySessions(date)` RPC(服务端 + typert 清单 + 客户端 descriptor 三侧同步,strict codec),展开才拉取并缓存,不在 state 中预载避免膨胀;无会话明细的日期(早期数据/日志已清理)给出明确提示。
- **按会话统计(不分日期视角)**(issue #22):设置页新增「按会话统计(全部历史)」折叠面板(默认收起),跨全部日期按费用降序展示会话排行(每条带所属日期,可选 50/100/200 条),展开时按需拉取;新增 `costMeter.getTopSessions(limit)` RPC(同上三侧同步,服务端限制 1-500 条);verify.mjs 新增清单断言、copyDay/history 保真与排行语义回归。

## v1.5.7(2026-08-18)—— MiniMax Token Plan `model_remains` 未解析

- **MiniMax Token Plan `model_remains` 未解析**(1.5.6 仍失败,follow-up of issue #20):现行接口返回 `{ model_remains: [{ model_name: "general"|"video", current_interval_remaining_percent, current_weekly_remaining_percent, ... }] }`,`total_count` 常为 0。1.5.6 只认根上平铺字段,旧计数路径又跳过 total=0,因而报「未解析出用量窗口」。现优先取 `general` 一行抽出 5h/7d 余量(`status=3` 无限量窗如 video 不展示),平铺/旧数组/旧计数形态仍兼容。
- **MiniMax 额度条改为一框两条**:侧边栏与设置页用同一个大框展示 **MiniMax Plan** 标题 + **5h / 7d** 两条余量进度条(小标题在条左侧,百分比在右侧),不再按模型各画一框;重置时间改为悬停 tooltip。
- **图框标题字重统一**:官方余额、自定义余额与 MiniMax Plan 标题均为 12px / 600。

## v1.5.6(2026-08-18)—— MiniMax Token Plan 额度「未解析出用量窗口」

- **MiniMax Token Plan 额度「未解析出用量窗口」**(issue #20,感谢 @hi-wenw 的报告):接口现行响应为平铺结构(根节点或 `data.data` 直含 `current_interval_*` 5小时窗与 `current_weekly_*` 周窗字段、无窗口数组),旧解析器只认数组形态;修复:平铺形态优先(计数推导→剩余百分比反推,`*_remaining_percent` 为剩余口径、`status=3` 不限量窗不展示),旧数组/计数形态保留兜底(对照 OpenClaw 同端点实现);verify.mjs 新增 7 组断言。

## v1.5.5(2026-08-18)—— 余额差交叉对账

- **余额差交叉对账**(issue #18 讨论,感谢 @Fantasymax 的设计建议):每日首次余额拉取打基准,之后用「官方余额当日变动」反推消费与本地账本今日合计比对,偏差超阈值(max($0.30, 15%))时展示对账提示(侧边栏余额 tooltip + ⚠、设置页余额面板警告行);充值/授信变动自动重置基准防误判;订阅/Coding Plan 消费不动官方余额时静默不对账(故不采用余额差替代今日费用的方案);开关 `balance.reconcile`(默认开启);基准随账本落盘、跨重启续对;verify.mjs 新增 8 组断言。
- **Coding Plan 「刷新」报 `refreshCodingPlan is not a function`**(issue #16,感谢 @Hchunjun 的精准诊断):客户端 CONTRIBUTION descriptor 漏注册该方法,已补齐(含 provider 参数 strict codec);verify.mjs 新增「客户端 descriptor 与服务端 typert 清单逐方法对齐」静态回归断言。
- **Z.ai / 智谱 GLM 额度查询 404**(issue #17,感谢 @Hchunjun 的报告与排查):接口已变更——带有效 Key 请求 v4 返 404、v3 存活;端点改为 z.ai / bigmodel.cn 双域 v3 优先、v4 保留兑底;非 2xx 错误信息带上实际请求 URL;200 但业务失败(如 `{code:1001,msg:...}` 错误信封)时透出服务端 msg;verify.mjs 新增双域白名单 + v3 优先断言。
- **订阅制模型被模糊匹配到同家族付费价导致费用虚增**(issue #18,感谢 @Fantasymax 的报告与高质量排查):模型名去后缀曾把裸数字后缀当版本后缀剥离(`glm-5.3`/`glm-5.2` 都退化成 `glm` 而互配),免费 GLM Coding Plan 调用被按 glm-5.2 单价实时记账;修复:仅剥带 v 的版本后缀(-v2),模型名本体的数字后缀(-5.3)保留;家族相似匹配在分歧位两侧均为数字 token 时也拒绝匹配(pricing.js/client.js 双实现同步);verify.mjs 新增跨版本误配/前缀式家族匹配回归。
- **历史回填对回放完整覆盖的日期重算金额**(issue #18):某日调用与 token 能被会话日志完整回放时,按事件时刻正确价重算当日总额与会话金额,修正旧版本误计费造成的历史虚高;`deepseek:legacy` 差额桶仅保留部分覆盖的差额,客户端文案改为「未分模型(早期数据 · 按当时记录计费)」;verify.mjs 新增完整覆盖重算回归。
- **自定义余额 headers 值类型防击穿**(代码审查发现):`customBalance.request.headers` 值非字符串时写入拒绝、加载剔除(此前会击穿 strict configSchema 导致所有 RPC 被拒、「账本不可用」);客户端 Headers JSON 输入同步前置校验;verify.mjs 新增回归。
- **自定义余额刷新按钮门控改用服务端已保存配置**:修复刚勾选启用未过防抖保存时点刷新被拒的时序错位。
- **`extract` 规则 `subtract` 空 paths 防 TypeError**(返回 null 而非抛 Reduce of empty array)。
- **历史回填改为异步分片**:每 8 份会话日志让出一次事件循环,会话多的用户启动后不再被同步卡住数秒。
- **补齐 GitHub 社区标准文件**:新增 CODE_OF_CONDUCT(Contributor Covenant 2.1)、CONTRIBUTING(含本项目的 strict codec / descriptor 对齐 / 发布产物 / 双语等集成坑位清单)、SECURITY(私有漏洞报告通道)、Issue 表单模板(bug/feature)与 PR 模板(自检清单)。

## v1.5.4(2026-08-18)—— 自定义 Provider 余额查询

- **自定义 Provider 余额查询**(社区 PR by @hi-wenw):可配置 HTTP 请求 URL / Headers / 声明式 `extract` 规则查询第三方余额(凭证占位符 `{{ENV_VAR}}` 从 DSH 凭据库或环境变量解析);设置页可编辑中/英名称、币种(USD/CNY/EUR)、显示位置与刷新间隔;服务端 `refreshCustomBalance` RPC + strict config/state codec 全链路。
- **余额三段进度条(全局)**(社区 PR by @hi-wenw):`balance.showProgressBar` 开启后,官方余额与自定义余额在侧边栏均以预算图框同款进度条展示(蓝=剩余余额,橙=当日已用,灰=历史已用);可选 `balance.budgetCap` 手动额度上限,未配置时优先 API `max_budget`,仍无则整条蓝色。
- **设置页 UI 重排与折叠面板**:「界面语言」移至费用设置顶栏(打开即见);「Token 用量统计」与「按模型统计」上移至费用设置最上方,按模型统计改为与其余面板同款的圆角方框背景;「按模型统计」与「价格表」改为常规三角展开按钮的可折叠分节(均默认收起),价格表折叠区含第三方已挂载模型卡;「未命中模型」行的 provider:model 键同步展示归一。
- **provider 展示名归一**:历史请求携带的 `zen` 是错误叫法,界面展示统一为 `go`(仅展示层,账本键与价格覆盖键不变);价格目录文案中的「Zen 网关」同步改为「Go 网关」。
- **历史账本按模型统计回填**:按模型统计(`byProviderModel`)上线前的旧账本只有每日/会话合计;新增 `lib/backfill.js`,启动后回放宿主会话日志(`$DSH_HOME/sessions` 下的 `session.jsonl[.zstd]`,自实现拼接 zstd frame 扫描 + 逐帧解压,与宿主持久化格式一致),按与 `costUsage` 投影同规则的逐次重建(request/header 切换 provider/model、(turn, step) 去重、按事件时刻计价——峰谷时代前的旧调用按 `legacyBase` 历史价)回填空 `byProviderModel` 的日期与会话条目;日志已清理无法回放的调用以账本总量差额归入 `deepseek:legacy` 残差行,保证按模型合计与当日总量对齐;幂等(只填空条目,已有记录不改动、不重复计数),回填后调度落盘;verify.mjs 第 8 节固化回归(会话日志回放/历史价/残差/幂等/zstd)。
- 「按模型统计」口径说明去掉「(权威算法)」括号附注。
- **git/npm 安装产物缺失 `lib/backfill.js` 导致启动崩溃**(issue #14):`files` 白名单逐文件列举漏配新增模块,改为按 `lib` 目录整体发布,后续新增文件不再漏配;`npm pack` 产物已验证含全部 8 个 lib 模块。

## v1.5.3(2026-08-18)—— opencode-go 目录去重

- Go 目录中的 DeepSeek V4 Flash/Pro 参考价与官方主表重复,以官方为准(含峰谷两档),从目录移除;旧账本挂载自动剔除;17 个非 DeepSeek 模型保留。

## v1.5.2(2026-08-18)—— 修复路由模型费用为零 + 匹配放宽 + 默认全部挂载

- **修复:路由 provider(opencode/zen 等)下本会话费用为零**——按模型名跨厂商全库查找,DeepSeek 模型保留峰谷两档;宿主入账同步手动覆盖与匹配模式;
- **模型名匹配放宽**:忽略大小写/空格/横杠/点号与括号附注,请求名包含价格表模型名即命中(如 `gpt5.6 luna(go)` → `gpt-5.6-luna`);
- **默认挂载全部目录模型**:挂载≠直接显示,是否直接显示在费用设置由逐模型开关控制;
- 价格卡逐模型「在费用设置直接显示」开关(仅决定展示位置,不影响挂载与计费)。

## v1.5.1(2026-08-18)—— 经典收起态精修与配图整理

- **经典样式收起态精修**:去掉旗标箭头与进度填充叠层,上橙下蓝两段恒定满色(与展开态完全一致,任何主题下无色差);当前时段由描边标记与短词指示,倒计时悬停可见;
- README 中英配图整理:峰谷段落改为「设置页峰谷面板 + 右下角显示设置」两图,新增真实界面截图;
- 安装链固定 tag 同步至 v1.5.1。

## v1.5.0(2026-08-18)—— 多厂商适配大版本:Coding Plan 六家 + 90+ 模型价格目录

![峰谷时段条](peak-strip-zh.png)

- **Coding Plan 额度查询(6 家)**:Anthropic Claude Pro/Max、Z.ai/智谱 GLM、MiniMax Token Plan、Kimi/Moonshot 余额、OpenRouter credits、SiliconFlow 余额;各家独立开关与 Key,凭据只发往官方端点;面板默认折叠且记住状态;
- **模型名自动匹配计费**:未知模型 id 自动匹配价格表(去日期/版本后缀 → 前缀 → 家族相似),可切为仅精确;未命中模型可在设置中手动指定计费条目;
- **拓展价格表(90+ 模型)**:内置各厂商、按模型家族分类的参考价格目录(含 OpenCode Go 订阅全部 18 个模型,价格与各厂官方价目交叉核对,无法核价的如实标注);点开展开、厂商默认折叠;一键挂载到费用设置价格表(与 DeepSeek 价格同区直接显示),DeepSeek 模型可取消挂载回退默认价;
- **「账本不可用」根治**:目录条目 schema 修复 + 加载边界配置清洗 + 状态下发逐级降级兑底,附回归测试;
- 模型与 Plan 适配的完整矩阵、匹配机制与数据来源见 [model-and-plan-adaptation.md](model-and-plan-adaptation.md)([English](model-and-plan-adaptation.en.md))。

## v1.4.1(2026-08-18)—— 峰谷时段条与双样式切换(适配 PR #9)

- **峰时/平价时段条**:展开态升级为单行紧凑时段条(细轨道左橙右蓝 + 标记线 + 倒计时文字,30 秒刷新),竖向占用约一行;
- **收起态竖向时段条**:侧边栏收起(rail)时显示同构竖向条,下方横排短词「峰时 / 平价」,倒计时与完整文案悬停可见(不采纳 PR #9 的 rail 隐藏方案);
- **双样式可切换**(`peakStyle`):简洁(单行紧凑,默认)与经典(分段轨道 + 旗标 + 胶囊芯片;收起态为竖向胶囊条,满色橙/蓝与展开态一致)两代样式均保留,设置页下拉切换;
- 峰时色改亮橙 #ff9800;取消非当前段淡化(两段恒定满色);峰谷设置与预算分离为独立面板,含随草稿即时刷新的时段条预览;设置页字段按五组重排;Coding Plan 面板默认折叠。

## v1.4.0(2026-08-17)—— 官方纯峰谷两档计价与峰时显著提示

- **官方纯峰谷两档计价**:官方取消基础价档与生效时间,改为两档即时生效(空闲 = 高峰一半):flash 空闲 0.007/0.22/0.66、峰值 0.014/0.44/1.32;pro 空闲 0.022/0.66/1.98、峰值 0.044/1.32/3.96;官方价格一键同步适配新页面;
- **历史计费正确性**:2026-08-16 16:00 UTC(峰谷时代分界)之前的调用按当时的基础价计费(`legacyBase`),之后按峰谷两档;会话徽章改为按每次调用实际时刻**精确计费**(不再估算);
- **峰时高价时段显著提示(PR #8)**:侧边栏预算框、今日费用区域与设置页预算面板在峰时段显示一行警示提示,中英双语,rail 窄栏不显示;新增独立开关(`peakNotice`,默认开启)可一键关闭;README 同步加入真实中英文界面截图;
- **价格表适配更多模型计费方式**:支持 `input`/`output` 两档简写(Anthropic / Gemini / Mistral 等无缓存折扣模型),`cacheHit` 缺省自动取未命中价,不再误判非法或按 0 计费;
- 修复:编辑价格表保存不再抹掉模型的 `legacyBase`;账本入账对非法 token 归一化,防聚合污染。

## v1.3.1(2026-08-16)—— Token 用量统计

![Token 用量统计](screenshot-usage-grid.png)

- **类 Codex 的 26 周每日用量方格热图**:费用设置内新增 Token 用量统计——历史累计总量(输入 / 缓存 / 输出 / 调用次数)一行总览,下方方格热图横向铺满整个设置页宽度;
- 无用量日为**半透明玻璃格**(带宿主风格边框),有用量按四档蓝色渐进,今天描边高亮;悬停任意格子见当日 token 明细、调用次数与费用;月份标签随网格对齐;
- **多窗口配置互覆修复**:设置保存改为只提交改动的顶层键(diff 补丁),多个 dsh 窗口同开时不再互相覆盖;设置页打开期间的周期轮询也不再覆盖未保存的草稿。

## v1.3.0(2026-08-16)—— OpenCode Go 订阅额度

![合并卡片](screenshot-sidebar-footer-v2.png)

- **OpenCode Go 订阅额度进侧边栏**:滚动 5 小时 / 本周 / 本月用量百分比与重置时间;与预算图框同款圆角样式,各自独立开关,两者同开自动**合并为一张卡片**(仅 Go / 仅预算 / 合并三态随意切);
- **收起更紧凑**:「图框详细信息」开关收起次要行,只留 标签 + 已用% + 进度条;主档位(5h/周/月)可配;窄栏(rail)收成百分比方块;
- **右下角 dock chips**:5h / 周 / 月额度、预算已用% 四项独立开关;
- **Key 自动发现**:显式配置 → DSH 凭据库(`OPENCODE_GO_API_KEY`)→ 环境变量 → opencode 登录态,基本零配置;
- 修复社区反馈 #2、#3(见文末),文档截图全面翻新(v2)。

## v1.2.0(2026-08-14)—— 中英双语界面

- 插件界面全面接入 i18n:简体中文 / English / 跟随浏览器,切换即时生效;服务端消息(余额、价格同步、校验错误)同语言输出;
- 安全加固:余额查询凭据仅发往官方域名 `api.deepseek.com`,非官方 baseURL 直接拒绝;安装链固定到发布 tag 与 pnpm 版本,可审计可复现;
- 新增 `dshhub` 清单,接入 DSH Hub 收录。

## v1.1.2(2026-08-14)—— 一键安装

- 内置 `install.ps1`:`irm … | iex` 一行直装(自动补齐 pnpm / 探测 git / 无 git 走 tag 打包直链);重跑即为更新;
- 支持 `dsh plugin add github:Han-1413141/dsh-cost-meter` 与 GitHub 打包直链安装;
- CI 新增 `install-smoke`:Windows / Linux 真机验证一键安装;README 英文版上线。

## v1.1.0 – 1.1.1(2026-08-14)—— 布局打磨

- 余额行移到预算图框上方;预算图框新增「今日费用与占预算%」;修复合并渲染与 `normalizePrice` 峰谷价清零问题;侧边栏截图改紧凑版。

## v1.0.0(2026-08-14)—— 首个正式版

- 功能全览:会话徽章(输入区下方 / 标题栏)、当日费用、预算(额度 + 周期 + 预警色)、官方余额、汇总卡片、今日会话明细、按天历史、价格表、峰谷计价、官方价格一键同步、AI 价格同步提示词。

## v0.4.0(2026-08-14)—— 官方余额

- 侧边栏 / 设置页显示官方开放平台余额(总 / 赠送 / 充值),刷新间隔可配 + 手动刷新;设置改即时自动保存;峰谷计价状态提示。

## v0.3.0(2026-08-14)—— 预算图框

- 自定义预算周期(今日 / 本月 / 累计 / 自定义区间);侧边栏圆角预算图框(已用%、进度条、≥80% 预警、≥100% 超支),窄栏为百分比方块。

## v0.2.0(2026-08-14)—— 预算与缓存分计

- 设置页预算面板;输入 / 缓存 / 输出 token 分列统计,缓存读写按命中价计费。

## v0.1.0(2026-08-13)—— 首发

- 本会话费用徽章、当日费用徽章、设置 → 费用页(汇总 / 明细 / 历史 / 价格表)、峰谷计价、官方价格同步、账本持久化。

---

## 社区 issue 处理记录

> 按编号倒序;处理详情以对应 issue 页为准。

| # | 类型 | 标题 | 提出者 | 处理 | 版本 |
|---|---|---|---|---|---|
| [#3](https://github.com/Han-1413141/dsh-cost-meter/issues/3) | issue | 客户端无轮询：侧边栏「今日费用/余额」冻结在页面加载时刻 | Silence-Jun | 已修复:60s 周期轮询(隐藏跳过)+ visibilitychange 可见即刷新 + reload 并发防抖 + 卸载清理([05dfcfa](https://github.com/Han-1413141/dsh-cost-meter/commit/05dfcfa)) | v1.3.0 |
| [#2](https://github.com/Han-1413141/dsh-cost-meter/issues/2) | issue | OpenCode Go 额度显示 HTTP 403（key 解析未走 DSH 凭据库 + 请求缺 User-Agent 被 Cloudflare 拦截） | mlosun | 已修复:Key 解析优先级对齐余额路径(显式配置 → DSH 凭据库 `OPENCODE_GO_API_KEY` → 环境变量 → 兼容旧名 → auth.json)+ 浏览器 User-Agent 绕过 Cloudflare 1010([ad3aaf7](https://github.com/Han-1413141/dsh-cost-meter/commit/ad3aaf7)) | v1.3.0 |
| [#1](https://github.com/Han-1413141/dsh-cost-meter/pull/1) | PR | 侧边栏 rail 改用钱包图标（官方填充式 SVG） | zhtx2024 | 已合并:窄栏余额行由 ¥ 文本符号改为官方风格钱包图标(currentColor 跟随主题)([0d55fa1](https://github.com/Han-1413141/dsh-cost-meter/commit/0d55fa1)) | v1.2.0 前 |
