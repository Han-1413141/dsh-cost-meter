# 显示设置预览

## 金额与额度 / Amounts and quotas

费用汇总、余额、预算、数值型积分和额度百分比默认保留两位小数。汇总金额大于零但四舍五入后为零时，显示为「<¥0.01」等。会话金额、余额和套餐余额仍可单独设置精度。第三方套餐、网关和自定义余额也采用以上规则。请求次数显示整数，服务商提供的状态说明保留原样。明细和单价可显示更多小数。

Cost summaries, balances, budgets, numeric credits and quota percentages default to two decimal places. A positive total that rounds to zero appears as `<¥0.01` in CNY. Session amounts, wallet balances and plan balances retain their precision options. The same defaults apply to third-party plans, gateways and custom balances. Request counts stay whole and provider status messages are preserved. Details and unit prices can use more digits.

## 界面语言 / Interface language

打开「设置 → 费用 → 显示」，展开「通用设置 · 外观、金额与语言」，在「界面语言」中选择「跟随 DSH(自动)」或手动选择语言。例如，选择「Русский」可单独切换费用插件的界面，无需修改 DSH 的语言设置。

Open **Settings → Cost → Display** and expand **General · appearance, currency and language**. Under **Language**, choose **Follow DSH (auto)** or select a language manually. For example, choose **Русский** to use the plugin in Russian without changing the DSH language.

**30 种界面语言 / 30 interface languages**

简体中文 · English · 繁體中文 · Русский · 日本語 · 한국어 · Español · Français · Deutsch · Italiano · Português · Nederlands · Polski · Українська · Türkçe · Tiếng Việt · Bahasa Indonesia · ไทย · हिन्दी · العربية · فارسی · עברית · বাংলা · Bahasa Melayu · Svenska · Čeština · Română · Magyar · Ελληνικά · اردو

新增语言包随插件安装，按需从本地加载。缺少译文或语言包加载失败时，界面会显示英文。部分宿主服务消息、外部文案和导出内容仍以中文或英文显示。其他新增语言尚未全部经过母语使用者校对。

The new language packs ship with the plugin and load locally on demand. The interface falls back to English if a translation is missing or a pack fails to load. Some host service messages, third-party text and exports remain in Chinese or English. Native speakers have yet to review some of the other new translations.

## 套餐余额 / Plan balances

侧栏中只有一笔余额的套餐会把供应商名称和金额放在同一行。重新启用 ModelGo CN 或 ModelGo 的余额显示时，首次请求完成前显示「刷新中」。两站独立查询，切换预览不会切换账户。

要去掉侧栏费用卡片四周和行间的细线，请在「设置 → 费用 → 显示 → 侧栏 → 侧栏全局设置」打开「隐藏侧栏卡片边框和分隔线」。默认关闭，进度条和键盘焦点提示不受影响。

在「设置 → 费用 → 显示 → 侧栏」的「调整组件」中选择「套餐进度条」，或点击预览里的 ModelGo 卡片。套餐余额默认保留两位小数。选择「自动」时，简体和繁体中文界面显示人民币，其他语言保留原币种。例如汇率为 7.2 时，USD 1.441375044575 显示为 ¥10.38。选择「原币种」可显示 USD 1.44。

套餐与网关共用这两项设置，在输入区的「套餐进度条」中也能调整。币种可跟随钱包余额、通用显示币种或指定目录中的币种。小数位可选 0 至 10 位或跟随通用货币设置。缺少汇率时保留原币种，积分、用量比例和账本金额不变。

In **Settings → Cost → Display → Sidebar**, choose **Plan bars** under **Customize** or click the ModelGo preview. Plan balances default to two decimal places. **Automatic** shows CNY in Simplified and Traditional Chinese and the original currency in other languages. At a rate of 7.2, USD 1.441375044575 appears as ¥10.38 in Chinese. Choose **Native currency** to see USD 1.44.

Plans and gateways share these settings, also available under **Composer → Plan strip**. Choose a currency, follow the wallet or general currency setting, and select 0–10 decimal places or follow the general precision. Missing rates keep the original currency. Credits, percentages and ledger amounts stay unchanged.

Plans with a single balance show the provider and amount on one line. When you re-enable ModelGo CN or ModelGo, the sidebar shows a refresh in progress until the first request completes. Each site has its own balance. Changing the preview leaves your account selection intact.

To remove the outer borders and the lines between sidebar cards, turn on **Hide sidebar card borders and dividers** under **Settings → Cost → Display → Sidebar → Sidebar-wide settings**. This option is off by default. Progress bars and keyboard focus indicators stay visible.

## 图标 / Icons

在“费用 → 显示 → 侧栏 → 侧栏布局”主动选择“图标”。原有布局、简洁模式和查询偏好不会自动迁移。图标行沿用上游费用区块，在设置入口上方占用原有区域；不定位或重排设置按钮及其他插件。

每个已启用的余额、预算、Coding Plan、Go、Codex、网关、模型或本地节省组件保留一个图标入口。官方余额使用 DeepSeek Logo，Codex 使用 OpenAI 品牌标识，Go 使用 OpenCode Logo；有 Claude 用量时今日入口使用 Claude Logo。13 个常见套餐来源使用对应的单色品牌 Logo：Claude、Z.ai/GLM、MiniMax、Kimi、OpenRouter、SiliconFlow、CommandCode、Cline、火山引擎、Qwen、小米 MiMo、百度智能云、WorkBuddy。未确认素材的 OpenDesign、SCNet、Factory 保留简写；自定义余额保留中性图形，网关保留来源名称标识，不按用户标签冒认品牌。全部 16 个套餐来源仍保留入口和完整名称提示。Logo 随可选分块内嵌，继承主题前景色，无外部图片请求；素材来源、固定版本和 MIT 许可见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。点击图标展开原有组件，继续使用完整的账户列表、充值链接、刷新、错误与重试操作；再次点击、“收起”或 Escape 关闭。今日用量复用原币种、精度和费用/Token/双项设置；有 Claude 用量时，今日图标的圆环表示 Claude 在今日费用中的占比。图标模式中，今日用量图标与数字作为金额组固定在行末，金额后不再排列其他图标；其他图标之间保持已保存的相对顺序，其他布局的排序不变。数字仍紧跟自身图标，不靠额外留白吸附侧栏最右；图标较多可横向滚动。开启“今日消费与余额同行”时，点击今日或配对余额图标会在明细中同时展开原有两个组件，继续使用上游同行布局。

额度圆环表示**剩余**比例，与明细条形方向无关。Codex、Go、各 Coding Plan 和网关依次优先显示周、月、日、其他有效窗口；悬停提示的第一项对应圆环，随后列出其余窗口。多账号不相加：套餐优先使用主账号，无有效比例时取首个可用的展示账号；网关跟随卡片默认选中的账号。预算、有明确上限的余额和积分也显示剩余比例。隐藏余额、仅有金额、无限额或没有有效读数时不推测百分比。与峰谷合并的官方余额图标仍显示时间。

峰谷圆环不是整个计价阶段的归一化进度：它是固定的 8 小时感知窗口。距下一次切换超过 8 小时时保持满环，提示“距切换超过 8 小时”，不显示动态倒计时；剩余不超过 8 小时才按“剩余时间 / 8 小时”缩短。实际阶段和切换点复用渠道、周末、节假日和自定义时段规则，不修改计价。展开的原有峰谷组件保留其完整信息与原样式设置。

窄栏、1023px 及以下视口、粗指针触屏和强制 `data-dsh-pocket-layout="mobile"` 暂使用原有卡片；可随时切回其他布局。可选图标分块加载中或失败时也保留原有组件，失败可重试。样式随组件卸载移除，未新增账户请求或轮询器。

Choose **Cost → Display → Sidebar → Sidebar layout → Icons** explicitly. Existing layout preferences are not migrated. The existing full-width cost footer owns placement; this mode adds no host/sidebar class selectors. Every enabled sidebar component keeps an icon entry; click it to disclose its original component and actions, including all account rows, links, refresh, errors and retries. Collapse, the same icon or Escape closes details. Currency, decimal places and cost/token choices remain effective. In Icons, the Today icon/value group is always last, so no icons follow the amount; all other icons retain their saved relative order, and other layouts keep their original ordering. Values sit immediately after their own icon, without blank space pinning them to the sidebar edge. When Today and balance on one line is enabled, opening either paired icon discloses both original cards in the upstream same-line container. The optional Claude share ring uses the existing cost conversion helper. Common providers use bundled monochrome brand logos (13 plan sources plus DeepSeek/OpenAI/OpenCode); OpenAI identifies the Codex provider. OpenDesign, SCNet and Factory retain initials; custom balances/gateways keep neutral/name fallbacks rather than inferring a brand from user labels. Geometry follows the theme foreground color and adds no remote image requests; source/version/MIT attribution is in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

Quota rings show the **remaining** share regardless of bar direction. Codex, Go, Coding Plans and gateways prefer weekly, then monthly, daily and other available windows. The first reading in the tooltip matches the ring, followed by the other windows. Accounts are never summed: plans prefer the primary account, then the first displayed account with a valid reading; gateways follow the card’s default account selection. Budgets, capped balances and credits also show their remaining share. Hidden balances, amounts without limits, unlimited windows and missing readings do not imply a percentage. The merged official balance and peak icon still shows time.

The peak ring uses a fixed eight-hour countdown horizon, not whole-period progress. Above eight hours it stays full with a threshold message; inside the window it shrinks as remaining time divided by eight hours. Provider calendars and switching times remain upstream-owned. The expanded original peak component keeps its saved presentation and full information.

Collapsed rails, viewports up to 1023px, coarse pointers and forced Pocket mobile mode retain the original cards. Loading/failure of the optional icon chunk also retains native content with retry. Cross-platform/theme geometry and real touch interaction require running-UI acceptance; logic/static tests alone do not certify them.


在“费用 → 显示 → 输入区 → 套餐进度条”关闭“显示套餐余额”，输入框上方只保留套餐进度条与百分比，隐藏余额等文本段。默认开启，悬浮详情保留完整信息；该开关不会修改侧栏或账户查询。设置预览同步显示开关效果，保存后重启仍生效。

在“费用 → 显示 → 通用设置”（或“侧栏 → 调整组件 → 通用设置”）的“货币单位”中可选择 26 种展示币种。切换时更新符号与该币种的每日参考汇率，小数位保持当前设置；关闭自动更新后使用输入的手动值，切换币种则改用该币种的目录汇率。旧版本保存的自定义币种仍作为一条选项显示。人民币与欧元保留调用时记录的金额，其他币种按最新参考汇率折算；完整说明见[每日汇率与历史金额](exchange-rates.md)。

**Display currency:** the **Currency** field in **Cost → Display → General** (also in **Sidebar → Customize → General**) lists 26 reference currencies. Selecting one updates the symbol and that currency's daily rate; the decimal places stay as configured. With auto-update off the manual rate applies, and switching currency falls back to the catalog rate. A custom currency saved by an older version stays listed. CNY and EUR keep the amount recorded per call, other currencies follow the latest daily rate — see [daily rates and historical amounts](exchange-rates.md).

在「侧栏 → 调整组件」中选择「官方余额」或自定义余额，两者共用币种和小数位。默认保留两位小数，中文界面自动换算为人民币。旧版已保存的币种选择会保留，可将「余额显示币种」改为「自动」。进度比例和预算上限仍按记账币种计算。详见[自定义余额来源](custom-balance-sources.md)。

Under **Sidebar → Customize**, official and custom balances share a currency and precision. The default is two decimal places with automatic CNY conversion in Chinese. Previously saved wallet currency choices are retained. Select **Automatic** to follow the interface language. Progress percentages and budget limits use the source currency. See [custom balance sources](custom-balance-sources.en.md).

在“费用 → 显示 → 侧栏”打开“隐藏进度条，仅显示紧凑文本”，可去掉峰谷时段、套餐额度、余额、预算和模型占比的图形条。额度保留窗口名与百分比，峰谷保留当前时段、倒计时和切换时间；悬停详情、点击刷新与超额警告仍可使用。偏好会保存，重启后保留。此选项只影响侧栏和侧栏预览，不改变用量查询、账本、计价、输入区额度条或原有布局/条形方向；关闭后恢复原样式。在峰谷组件里仍可选择只显示倒计时或切换时间。

**Compact text:** In **Cost → Display → Sidebar**, enable **Hide progress bars, show compact text** to hide sidebar pricing-period, quota, balance, budget and model-share bars. Window labels, percentages, period times, hover details, refresh actions and warnings remain available. The preference survives restart, applies to the sidebar preview, and never changes billing, account queries, composer bars or the saved graphical style. Disable it to restore the existing bars.

启用纯文字模式后，OpenCode Go 的 5 小时、周、月额度默认横向排列，空间不足时自动换行。想恢复每行一个窗口，进入「侧栏 → 调整组件 → Go 额度」，把「纯文字窗口排列」改为「纵向」。主账号和附加账号共用该设置。切回进度条或重启插件后，插件仍会记住你的选择。

In compact text mode, OpenCode Go shows the 5-hour, weekly and monthly quotas side by side by default. They wrap when space is limited. For one window per line, go to **Sidebar → Customize → Go quota** and set **Text-only window layout** to **Vertical**. The setting applies to all Go accounts and survives switching back to bars or restarting the plugin.

在“费用 → 额度”展开自定义余额条目，可设置“跳转链接（可选）”。填写账户、充值或控制台的 HTTP(S) 地址后，侧栏该条余额名称旁显示跳转箭头；余额行、进度卡和查询失败提示均可使用。点击箭头在新标签页打开，不触发余额刷新。每条链接独立保存，留空时不显示箭头；不从余额查询接口或请求头推导链接。

选择“侧栏 → 调整组件 → 余额”，可开启“仅官方渠道显示”（`balance.officialChannelOnly`，默认关闭）。开启后，侧栏官方余额只在当前会话使用 `deepseek`、`deepseek-official` 或 `deepseek-account` 渠道时显示；带 `llm-` 前缀的名称按相同渠道识别。无活跃会话或宿主未提供渠道投影时，按今日账本是否有官方渠道调用判断，包括零费用调用。当前会话明确使用其他渠道时，即使今天调用过官方渠道也隐藏；切换渠道后下一次调用更新显示。设置页官方余额面板和显示预览不受渠道限制，“隐藏官方余额”、显示位置与来源标注继续独立生效。

会话列表行末金额默认关闭。在“侧栏 → 调整组件 → 会话列表金额”打开“显示此组件”，选择累计或今日。金额沿用显示币种、精度与汇率设置；没有记录显示“—”，悬停查看输入、缓存和输出 Token。仅合并查询当前可见行，结果缓存五秒，显示期间每十秒刷新；关闭功能或隐藏页面时停止定时查询，收起为图标侧栏时不显示。

关闭输入框上方的 Codex 额度条：选择“输入区 → 调整组件 → Codex 额度”，取消“在输入区显示 Codex 额度”。该开关与侧栏额度独立，不影响预算、Go 或其他套餐的额度条；两个 Codex 显示位置都隐藏时停止查询。

在“费用 → 显示 → 输入区”打开“侧栏和输入框上方只显示当前对话所用套餐的额度”。也可以在“套餐进度条”的调整面板打开同一个开关。侧栏套餐卡和输入框上方的额度条会随模型切换，预算、其他余额和后台额度查询保持原有设置。该开关默认关闭。

插件先读取当前对话准备使用的模型，未选择时沿用上次使用的模型。按模型指定的套餐优先于渠道名称匹配。手动指定按量计费或模型不属于套餐时，隐藏套餐额度。没有可用的模型信息时，保留全部已启用的套餐。

Under **Cost → Display → Composer**, enable **Only show the current session’s plan in the sidebar and above the composer**. The Plan strip inspector has the same switch. It is off by default. The sidebar cards and composer strip follow the selected model, falling back to the last model used in this session. An explicit plan assignment takes priority over provider matching. A model billed as API or outside a plan hides the plan cards. If the host has no model information, all enabled plans stay visible. Budget, other balances and background queries keep their own settings.

Codex 额度的真实数据来自已启用并登录的 `dsh-codex-subscription`、DSH 内置 pi-ai 登录、`dsh-chatgpt-sub`、`@eddyskywalker/dsh-chatgpt-subscription` 或 `dsh-codex-connect`。自动检测按上述顺序尝试；在 Codex 显示设置中指定数据源后，只读取所选来源当前账号的额度。侧栏以“周额度 · 剩余 83% · 10/25 08:10 重置”显示，5h 窗口单列一行；会话额度条也标明“剩余”。只返回周额度的账号仅显示周窗口。重置时间按本机时区显示，Codex 不随其他套餐的进度条方向切换口径。示例百分比只用于预览；真实查询未成功时，已开启的侧栏卡片会显示登录与重试提示，可以点击重新查询。启用期间每分钟检查一次，成功数据缓存五分钟，失败一分钟后重试；两个显示位置都关闭后停止检查。查询只读取额度，不发送模型请求。

`dsh-chatgpt-sub` 与 `@eddyskywalker/dsh-chatgpt-subscription` 是两个独立插件。前者只提供登录绑定状态：费用插件先确认它已绑定且通道可用，再由服务端用 DSH 中该插件管理的凭据查询额度；不会读取共享的 Codex 登录文件，也不要求安装 Bottom Info Bar。后者沿用 `/api/dsh-chatgpt-subscription/status` 与 `/quota/refresh` 接口。使用 `dsh-chatgpt-sub` 时，在“侧栏 → 调整组件 → Codex 额度”中开启显示并选择同名数据源，也可单独开启输入区额度条。该设置与计费归类独立。

进入 DSH 设置 → 费用 → 显示。默认勾选“使用示例数据”，展示余额、预算、Go、套餐、峰谷和三种模型的完整效果。选中 Codex 或自定义余额时也提供对应示例。取消勾选后展示当前缓存数据，缺失的会话值显示“—”。数据来源的选择仅保存在本机预览偏好中，不更改插件配置或账本。

预览分为侧栏、输入区和会话内容三个区域，使用正常字号，只渲染当前区域。点击虚线框，在右侧调整对应组件。示例模式下隐藏的组件保留淡化效果，方便再次选中；当前数据模式下未显示的组件保留淡色标签。组件菜单只列出可调整的组件，操作提示不再作为菜单选项。显示设置的更改自动保存。

首次安装默认使用简洁布局。升级时保留原有布局，从配置备份恢复时也沿用原来的选择。右侧的“侧栏布局”提供图标、入口、合并卡片、简洁、标准和紧凑六种样式的小预览，复用实际预算与多时段额度的进度卡片。小预览标记为样式示例，未配置的额度使用本地示例数值。紧凑样式将多时段额度排成两列，预算卡片保持完整。点击峰谷条可切换细条或分段样式；点击“今日金额 · 模型数”可调整模型卡片的展开、周期、摘要、位置、行数、Token 和费用占比条。预算、余额、会话费用和额度条的选项各自放在对应组件旁。金额格式、换算和语言集中在下方。宽窗口将样式缩略图横向排列，窄窗口再改为竖向；右侧面板在空间不足时排到预览下方。放大预览中按 Escape 返回。

侧栏预览和真实侧栏共用完整的呈现函数与当前缓存数据，包含余额错误状态、独立的 Go 与预算卡片、预算摘要、今日用量和峰谷条、模型花费卡片。选择框使用独立覆盖层，不改变组件 DOM 层级和紧凑布局。打开时最多读取三个宿主表面的背景、圆角、字体等六项外观属性；主题属性变化时更新。共用插件组件、DSH 图标和主题变量，跟随这些外观的皮肤修改；其他插件的独立控件不重复挂载。

两种数据来源共用实际展示组件。示例状态只传给预览，不写入配置、余额、额度或账本，也不会启用账户查询或 Codex 探测。预览不复制会话内容，不遍历整页 DOM，不创建 iframe，不解码图片，不订阅会话投影。选择框只测量当前预览内最多 32 个标记节点，使用一个局部尺寸监听器；关闭时清理尺寸与主题监听器。异常组件由预览内部的错误边界隔离，仍可使用详细显示选项。

预算显示和预算统计分别控制。隐藏预算卡片不会关闭预算统计；隐藏峰谷条不会关闭峰谷计价；显示 Go 占位不会启用账户查询。

原生图标的来源和许可证见仓库根目录 THIRD_PARTY_NOTICES.md。

侧栏区域上方直接提供预算、今日用量、峰谷时段和模型花费四个显示开关，不必先选中组件。今日用量单行与“今日金额 · 模型数”摘要分别控制；关闭其中一个不影响其他组件，没有其他组件时也可以只显示峰谷条。隐藏侧栏今日用量不会隐藏概览里的今日费用，预算详细信息开关也不影响今日用量。所有组件关闭时不保留空白区域。

选择套餐进度条后，可以在同一面板选择 MiniMax 等账户、调整该账户的显示位置和侧栏开关。切换账户只切换编辑对象，不启用额度查询；进度条方向统一应用于所有套餐。需要修改凭据或查询参数时，点击“账户与额度设置”直接展开并定位到所选账户。

价格 → 模型定价中，每个模型下方的“计入统计”可展开三个独立开关：今日费用、月度与累计、预算。开关按渠道和模型保存，只改变对应汇总，不删除原始调用或重新定价。重新勾选可恢复统计。今日模型花费摘要跟随今日费用的选择；月度与累计、预算各用自己的选择。

要排除 DeepSeek 网页搜索费用，在“模型定价”中查找 `deepseek-official`，分别调整搜索辅助模型（例如 `deepseek-v4-flash`）、`deepseek-search-api` 和 `deepseek-search-server` 的“计入统计”。网页抓取请求也可单独设置。按次记录和未列入宿主模型目录的官方调用只提供统计开关。辅助模型与普通对话共用同一渠道和模型 ID 时，开关对两类调用一起生效。“费用 → 统计”中的明细仍保留原始费用。

模型定价以固定排序的紧凑列表展示，宽窗口中三项单价按列对齐，窄窗口在模型名下方排列。切换价格来源时模型保留原位置；选择自定义后，只定位一次到自定义编辑区的开头。保存价格或修改币种时不重新滚动。

峰谷时段新增“进度条”样式，显示当前计价时段已过的比例。峰时使用橙色，平价、周末和节假日使用 DSH 主题蓝色。标准侧栏显示完整信息，简洁侧栏使用两行，紧凑侧栏使用单行；可选择倒计时、切换时间或同时显示两者，悬停查看完整说明。周末和节假日会显示下一次切换的星期或日期，进度从连续谷价时段真正开始的时刻计算。

选中峰谷时段后，右侧以三张紧凑的实际效果卡片展示进度条、细条和分段样式，复用侧栏呈现函数，包含当前时段文字、橙蓝轨道和倒计时。蓝色边框和“已选”标明当前选择，样式说明放在悬停提示中，点击后立即更新左侧预览。右侧收窄并减少内边距和重复说明；桌面设置保持左侧预览、右侧调整，与其他组件使用相同的窄屏换行条件。显示时间的完整选项放在右侧卡片下方。预览中超长的时段文字以省略号收起，保留可见轨道，悬停或键盘聚焦可读取完整说明。样式示例只渲染峰谷组件，不挂载余额、额度和模型卡片，也不会把示例开关写入配置。

1.9.43 起，五个显示介绍合并为一个可关闭的首次提示，统一指向「设置 → 费用 → 显示」。已有任一介绍的已读记录会抑制新提示；关闭不会修改显示、查询或计费偏好。峰谷三种布局及预览仍可随时在显示设置中选择，原细条和分段样式保留。预览只读取配置和本机时间，不查询余额、不发送模型请求、不改变计价或历史记录。界面按需加载，页面隐藏时停止刷新，关闭组件时清理定时器和监听器。

“费用 → 显示”提供“跟随皮肤透明度”，默认关闭。开启后，费用页共用设置窗口的背景，统计正文不再另铺实心底色；费用明细、引导、提醒与下拉浮层使用皮肤层色，保留至少 90% 不透明度。关闭后立即恢复不透明遮挡效果。该开关只修改插件自己的界面，保存后重启仍生效。

选中“今日用量”后，右侧可分别开关 API 费用、Plan 等值、Token 用量和单价。点击预览中某一项的虚线会定位到对应开关。至少保留一项，关闭“显示此组件”可隐藏整行。新安装默认显示两种金额和总 Token，单价可按需开启。升级会保留原来的费用或 Token 显示偏好。

默认第一行显示今日 Token 总量和 API 费用，包含搜索、抓取等按次费用。当日使用套餐时，第二行左侧显示“Plan 等值”，右侧的参考金额与上方费用对齐。等值保留两位小数，正数舍入到零时显示“<¥0.01”。关闭“Plan 等值”后这一行收起，Token 仍是全天总用量。综合单价按 API 费用和 Plan 等值之和除以总 Token 换算。计费和存储精度不变。

“Token 单位”默认用 K、M、B 分别表示千、百万、十亿，最多保留一位小数。也可切换为中文万、亿。悬停 Token 数字可查看完整数值。

拖动排序仅在显示设置的侧栏预览中提供，主界面侧栏按保存顺序正常展示，不显示拖动手柄。预览中可拖动组件，拖到目标卡片的上半部或下半部决定放在前面或后面。手柄聚焦后也可用上下方向键移动。顺序保存到 `sidebarOrder`，重启、切换样式和暂时隐藏组件后保留；不同 Coding Plan 与网关卡片分别排序。Go 与预算使用独立卡片。原模型花费位置选项用于旧配置；手动使用该选项会清除拖动顺序并恢复原位置规则。

“合并卡片”将今日 Token 与费用、余额和峰谷进度放入同一外框。选择布局时保留已自定义的今日用量选项。Codex 组件提供额度查询总开关，显式开启其显示时会启用查询。billion-context 的统计偏差说明放在“费用 → 概览”，使用普通灰色文字，不再自动弹窗或提供弹窗开关。

“费用 → 显示 → 侧栏”中的“今日消费与余额同行”是独立开关，可与现有布局组合使用。未自定义时开启同行默认只显示金额。已有自定义选项时保留选择，空间不足自动换行。余额进度条照常显示，隐藏官方余额时使用第一条可见的自定义余额。排序在设置预览中调整，关闭开关恢复各组件独立排列。

## 点击名称隐藏余额

1.9.45 起，在“设置 → 费用 → 显示 → 侧栏 → 调整组件 → 余额（或自定义余额）”中可以开启“点击名称快速隐藏余额”。默认关闭。开启后，点击余额名称隐藏或显示金额，点击金额继续刷新。隐藏时不显示进度条及悬停金额；四种侧栏布局、同行显示和收起样式共用隐藏状态。本机浏览器记住隐藏状态；关闭选项即恢复原有点击刷新方式。

In Settings → Cost → Display → Sidebar → Balance (or Custom balance), enable **Click name to hide balance**. This is off by default. Click the label to hide/show the amount; click the amount to refresh. Hidden balances also hide progress bars and tooltip amounts across sidebar layouts. The browser remembers hidden state. Disabling this option restores the original click-to-refresh behavior.

## 套餐额度圆环

1.9.49 起，在“设置 → 费用 → 显示 → 侧栏 → 调整组件 → 套餐进度条”选择“套餐额度样式 → 开口圆环”，可将多个额度窗口并排显示。默认保留横向进度条；所有套餐共用样式选择，已用／剩余方向继续由原选项控制。鼠标悬停查看完整额度和重置时间，点击或按回车刷新。“隐藏进度条，仅显示紧凑文本”开启时优先显示文本，收起侧栏仍使用原有数字布局。

In **Settings → Cost → Display → Sidebar → Plan quota style**, select **Open rings**. The choice applies to Coding Plan cards; used/remaining direction, reset tooltips and refresh remain available. Compact text takes precedence, and collapsed sidebars retain their numeric layout.

Go 额度入口支持点击展开详情，展示滚动 5 小时、本周、本月的用量与重置时间。输入区入口的刷新按钮放在详情中，展开本身不发起查询；再次点击入口或按 Escape 收起。桌面悬停提示继续保留在侧栏。
