<h1 align="center">dsh-cost-meter · DeepSeek Harness 费用与额度插件</h1>

<p align="center">
  <strong>简体中文</strong> | <a href="README.en.md">English</a><br>
  面向 DSH 的几乎全种类套餐额度显示、官方余额显示及费用统计插件。
</p>

<p align="center">
  <img src="docs/promo.png" alt="dsh-cost-meter 费用、余额与套餐额度一览" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Han-1413141/dsh-cost-meter/releases/latest"><img src="https://img.shields.io/badge/version-1.9.156-4176E6?style=flat-square" alt="version"></a>
  <a href="https://www.npmjs.com/package/dsh-cost-meter"><img src="https://img.shields.io/npm/dm/dsh-cost-meter?label=downloads&style=flat-square&color=4176E6" alt="npm monthly downloads"></a>
  <a href="https://github.com/Han-1413141/dsh-cost-meter/stargazers"><img src="https://img.shields.io/github/stars/Han-1413141/dsh-cost-meter?label=stars&style=flat-square&color=D9A400" alt="GitHub stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="MIT license"></a>
  <a href="https://github.com/Han-1413141/dsh-cost-meter/actions/workflows/dshq.yml"><img src="https://github.com/Han-1413141/dsh-cost-meter/actions/workflows/dshq.yml/badge.svg?branch=master" alt="dshq" height="20"></a><br>
  <strong>按会话、模型和调用查看费用与 Token 用量</strong><br>
  <em>在 DSH 中查看几乎所有类型的套餐额度 · 余额显示</em><br>
  <em>计费统计&ensp;·&ensp;历史统计&ensp;·&ensp;花费占用图&ensp;·&ensp;用量热图&ensp;·&ensp;峰谷提醒&ensp;·&ensp;预算</em><br>
  <a href="#图文演示">图文演示</a> · <a href="#安装">安装</a> · <a href="#功能总览">功能总览</a> · <a href="#文档">文档</a> · <a href="#交流与反馈">交流与反馈</a> · <a href="#contributors">贡献者</a>
</p>

<a name="sponsor"></a>

## 赞助商

[<img src="docs/sponsors/modelgo.webp" alt="项目赞助商 ModelGo，DeepSeek V4.1 Flash 1214 享 5 折" width="100%">][modelgo-sponsor]

[ModelGo][modelgo-sponsor] 是一站式大模型 API 聚合平台，兼容 OpenAI 和 Anthropic 接口。使用一个 API Key，即可在 Claude Code、Codex、Cursor 等工具中调用 DeepSeek、Claude、GPT 和 Gemini。你可以在控制台逐笔核对调用费用，为工作区设置预算，为每个 API Key 设置消费上限。

**[注册体验][modelgo-sponsor] · 享 5 折 DeepSeek V4.1 Flash 1214**

[modelgo-sponsor]: https://modelgo.ai/zh?utm_source=dsh-cost-meter&utm_medium=sponsorship&utm_campaign=github&utm_adgroup=readme

---

<a name="screenshots--walkthrough"></a>

## 图文演示

[![DeepSeek Harness 桌面端会话，显示账户余额、本轮费用与 Codex 套餐额度](docs/images/conversation-light.png)](docs/images/conversation-light.png)

<p align="center"><sub>侧栏和输入框上方同步显示 Codex 的 5 小时和每周剩余额度。截图使用示例数据。</sub></p>

<a name="main-views"></a>

### 主要界面

| 费用趋势与模型排行 | 单个会话费用分布 |
|---|---|
| [![费用趋势与模型排行](docs/images/statistics.png)](docs/images/statistics.png) | [![会话费用矩形图](docs/images/treemap.png)](docs/images/treemap.png) |

| 套餐额度与余额 | 显示设置与交互预览 |
|---|---|
| [![套餐额度与余额](docs/images/quotas.png)](docs/images/quotas.png) | [![显示设置与交互预览](docs/images/display.png)](docs/images/display.png) |

点击图片查看大图。[更多界面：调用详情、价格、历史、深色与手机端](docs/features.md)

<a name="sidebar-layouts"></a>

### 侧栏布局

在 **设置 → 费用 → 显示 → 侧栏 → 侧栏布局** 中切换。各张截图使用同一组示例余额、套餐额度和用量。

| 标准 | 紧凑 |
|:---:|:---:|
| <a href="docs/images/sidebar-standard-zh.png"><img src="docs/images/sidebar-standard-zh.png" width="200" alt="标准布局，套餐额度纵向排列"></a> | <a href="docs/images/sidebar-compact-zh.png"><img src="docs/images/sidebar-compact-zh.png" width="200" alt="紧凑布局，套餐额度两列排列"></a> |

| 简洁 | 合并卡片 |
|:---:|:---:|
| <a href="docs/images/sidebar-simple-zh.png"><img src="docs/images/sidebar-simple-zh.png" width="200" alt="简洁布局，以短行显示用量和额度"></a> | <a href="docs/images/sidebar-summary-zh.png"><img src="docs/images/sidebar-summary-zh.png" width="200" alt="合并卡片布局，同一张卡片显示用量、余额和峰谷时段"></a> |

<a name="icons-layout"></a>

### 图标布局

DeepSeek 图标显示余额和当前计价时段，点击可展开明细。

| 平价时段 | 高峰时段 | 高峰时段展开余额 |
|:---:|:---:|:---:|
| [![平价时段的 DeepSeek 蓝色圆环图标](docs/images/sidebar-icons-deepseek-off-peak.png)](docs/images/sidebar-icons-deepseek-off-peak.png) | [![高峰时段的 DeepSeek 橙色圆环图标](docs/images/sidebar-icons-deepseek-peak.png)](docs/images/sidebar-icons-deepseek-peak.png) | [![展开 DeepSeek 图标，显示余额和下次切换时段](docs/images/sidebar-icons-deepseek-open.png)](docs/images/sidebar-icons-deepseek-open.png) |

感谢 [@chanyuenpang](https://github.com/chanyuenpang) 提出并实现侧栏图标布局。

<a name="installation"></a>

## 安装

已启用却提示「未运行」或版本不兼容，请看[原位升级方法](docs/install-troubleshooting.md#已启用却显示未运行提示与当前-dsh-版本不兼容)。桌面端与 Web 端需要分别更新。

插件需要 **Node.js ≥ 20** 和 DSH 可用的 pnpm。插件不限制 DSH 版本。已验证的 0.3 版本包括 0.3.0-alpha.1、0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4 和 0.3.0-rc.5，均要求 Node.js `^24.22.3 || >=26.13.1`。DSH 0.4.0-alpha.2、0.4.0-rc.1、0.4.0-rc.2、0.4.1-alpha.1 和 0.4.1-alpha.2 的 Node.js 要求相同。见 [DSH 0.4 兼容说明](docs/host-compatibility.md)。

在「价格 → 参考价格表」中搜索 `Kimi K3.2Flash` 可查看人民币和美元报价。搜索「词元之河」可查看 TokenRiver 零售价，并按账号协议切换折扣。查看[本月新增模型、报价来源与计费范围](docs/provider-pricing-2026-12.md)。

```sh
dsh plugin --profile web add dsh-cost-meter
```

安装或更新后重启 `dsh web`。**Desktop** 使用应用自带 CLI 和 `desktop` Profile，见 [Desktop 安装与更新](docs/install-troubleshooting.md#desktop-安装与更新)。

<details>
<summary>Windows 一键安装 / 固定版本安装</summary>

按包名安装选到旧版时，可运行以下脚本。脚本查询 npm 当前稳定版，默认安装到 `web` Profile。

```powershell
irm https://raw.githubusercontent.com/Han-1413141/dsh-cost-meter/v1.9.156/install.ps1 | iex
```

固定 Git tag 安装：

```sh
dsh plugin --profile web add github:Han-1413141/dsh-cost-meter#v1.9.156
```

更新、卸载及无 Git 的安装方法见[安装说明](docs/install.md)。

</details>

当前版本 **v1.9.156**：[更新说明](docs/release-notes/v1.9.156.md) · [安装排障](docs/install-troubleshooting.md)

费用界面现可选择 [30 种语言](docs/display-settings.md#界面语言--interface-language)。打开「设置 → 费用 → 显示」，展开「通用设置 · 外观、金额与语言」，在「界面语言」中选择「跟随 DSH(自动)」或手动选择语言。

感谢 [@VallCrouge](https://github.com/VallCrouge) 在 [讨论 #768](https://github.com/Han-1413141/dsh-cost-meter/discussions/768) 提议支持俄语，并提供 568 条主界面文案、1,591 条内联文案以及插件标题、简介、软件包说明和 DSHHub 摘要的俄语译稿。其他新增语言由项目另行整理。

在「费用 → 概览」的项目选择器中切到「本机 DSH」，展开「累计费用」即可查看失败与重试成功的金额。两项均已计入本机总额。没有用量回执的失败只记笔数。[查看统计口径与核对旧账的方法](docs/billing-statistics.md#失败请求与重试)

在「设置 → 费用 → 显示 → 侧栏 / 输入区 → Codex 额度」开启额度查询后，全局重置和发券提醒默认开启。可在同一处或弹窗的「详细设置」中关闭。悬停查看用券建议。[提醒与第三方查询说明](docs/features.md#codex-重置提醒与用券建议)

[OpenCode Go 额度设置](docs/opencode-go-credentials.md) · [CommandCode 模型与账号设置](docs/commandcode-provider.md)

在「设置 → 费用 → 额度」启用 **OpenKodo** 并填写 API Key，也可设置环境变量 `OPENKODO_API_KEY`。额度卡显示 5 小时、7 天和月度用量，以及各自的重置时间。[OpenKodo 官方接口](https://openkodo.dev/docs/api#subscription-usage-for-quota-plugins)

在「设置 → 费用 → 额度」启用 **Ollama Cloud**，填写 API Key，或在宿主设置 OLLAMA_API_KEY。新版套餐显示月度额度和购买余额，旧套餐显示会话及周额度。每张渠道卡上的「隐藏」可将它收进页面底部的「已隐藏的额度」，展开后可逐个恢复。隐藏卡片会保留原有查询和侧栏设置。[Ollama 余额接口](https://docs.ollama.com/api/balance)

在「费用 → 额度」启用 SCNet，点「登录 SCNet 查用量」，在专用浏览器窗口登录官网即可查看主账号当期已用和总 Credits。无需另装 DSH 插件。未连接时可按本地账本估算。[登录与刷新说明](docs/scnet-official-snapshot.md)

在同一页添加并启用 Magpie 网关，可按供应商合并多个账号的积分，也可只显示剩余总积分。

<a name="feature-overview"></a>

## 功能总览

- **[添加额度服务商](docs/custom-balance-sources.md)**　在「额度」页搜索套餐，点图标，按提示启用查询或登录。已配置的凭据可直接使用。未收录的服务商可用「添加接口」或「手动记录」。
- **[快捷接入模型](docs/quota-models.md)**　查到额度后，支持的账号可直接选择模型并点击「接入所选模型」。Codex 支持 DSH 原生 pi-ai 登录。其他线路可点「接入模型」选择站点、填写模型密钥，或单独使用 [dsh-model-connect](https://www.npmjs.com/package/dsh-model-connect)。
- **费用明细**：输入区、标题栏和每轮回复显示费用；展开查看单价、Token、输入内容及工具结果。支持父子代理费用归属。
- **费用统计**：按日期、渠道和模型筛选，查看趋势、模型排行、缓存命中率与 Token 热图；导出单个或全部会话记录；单独查看本地模型的 API 等值费用。
- **套餐额度**：支持 Codex / ChatGPT、OpenCode Go、MiniMax、Claude、GLM、Kimi、千问、MiMo、OpenDesign 等；支持 CLIProxyAPI 多账号额度、Qoder2API 个人积分与共享池查询，以及自定义 HTTP 余额查询。
- **模型定价**：自动匹配模型价格，编辑单价、倍率及峰谷档位；同步 DeepSeek 官方价格和 OpenRouter 目录。API 与 Plan 分开统计。
- **预算提醒**：按日、月、累计或自定义日期设预算；显示峰谷时段和倒计时，支持切换前弹窗与系统通知。
- **显示与历史**：自定义侧栏、输入区、额度横条和每轮费用；支持 30 种界面语言、深色主题和手机端。可导入历史、设置保留范围及管理存储。

功能入口和配置见[功能与截图](docs/features.md)；厂商、模型及凭据要求见[适配说明](docs/model-and-plan-adaptation.md)。

<a name="documentation"></a>

## 文档

| 主题 | 文档 |
|---|---|
| 安装与使用 | [安装、更新、卸载](docs/install.md) · [安装排障](docs/install-troubleshooting.md) · [显示设置](docs/display-settings.md) |
| 统计与计费 | [计费规则](docs/billing.md) · [统计与明细](docs/billing-statistics.md#简体中文) · [模型定价与适配](docs/model-and-plan-adaptation.md) · [峰谷时段](docs/provider-peak-schedules.md) |
| 余额与套餐 | [凭据来源](docs/balance-credentials.md) · [自定义余额](docs/custom-balance-sources.md) · [网关额度](docs/cliproxyapi-quota.md) · [SuperGrok](docs/supergrok-quota.md) · [套餐用量估算](docs/token-plan-stats.md) |
| 历史与存储 | [保留与清理](docs/pricing-history-storage.md) · [历史重定价](docs/model-history-repricing.md) · [外部用量](docs/external-usage.md) · [账本恢复](docs/ledger-lock-recovery.md#简体中文) |
| 开发与贡献 | [架构与开发](docs/architecture.md) · [贡献指南](CONTRIBUTING.md) · [宿主兼容](docs/host-compatibility.md) |
| 版本记录 | [更新历史](docs/UPDATE-HISTORY.md) · [CHANGELOG](CHANGELOG.md) |

<a name="community"></a>

## 交流与反馈

[提交 issue](https://github.com/Han-1413141/dsh-cost-meter/issues) 时请附插件版本、宿主版本、复现步骤和相关日志。使用交流与功能讨论可加入微信群。

<p align="center">
  <a href="docs/community-wechat.png"><img src="docs/community-wechat.png" alt="dsh-cost-meter 插件交流 6 群微信二维码" width="280"></a>
</p>

<a name="contributors"></a>

## 贡献者

感谢社区的问题报告、功能建议、文档和代码贡献。[查看 GitHub 贡献记录](https://github.com/Han-1413141/dsh-cost-meter/graphs/contributors)。

<!-- contributors:start -->
<p>
<a href="https://github.com/Han-1413141" title="@Han-1413141"><img src="https://avatars.githubusercontent.com/u/209751045?s=96" alt="@Han-1413141" width="48" height="48"></a>
<a href="https://github.com/UNscientific-9" title="@UNscientific-9"><img src="https://avatars.githubusercontent.com/u/128057826?s=96" alt="@UNscientific-9" width="48" height="48"></a>
<a href="https://github.com/Oct1AtJoe" title="@Oct1AtJoe"><img src="https://avatars.githubusercontent.com/u/140482860?s=96" alt="@Oct1AtJoe" width="48" height="48"></a>
<a href="https://github.com/chanyuenpang" title="@chanyuenpang"><img src="https://avatars.githubusercontent.com/u/700662?s=96" alt="@chanyuenpang" width="48" height="48"></a>
<a href="https://github.com/yyc001" title="@yyc001"><img src="https://avatars.githubusercontent.com/u/37399792?s=96" alt="@yyc001" width="48" height="48"></a>
<a href="https://github.com/kongxiangyiren" title="@kongxiangyiren"><img src="https://avatars.githubusercontent.com/u/72970235?s=96" alt="@kongxiangyiren" width="48" height="48"></a>
<a href="https://github.com/kevindawn11-hash" title="@kevindawn11-hash"><img src="https://avatars.githubusercontent.com/u/230747029?s=96" alt="@kevindawn11-hash" width="48" height="48"></a>
<a href="https://github.com/abworks-dev" title="@abworks-dev"><img src="https://avatars.githubusercontent.com/u/100452806?s=96" alt="@abworks-dev" width="48" height="48"></a>
<a href="https://github.com/WinterXMQ" title="@WinterXMQ"><img src="https://avatars.githubusercontent.com/u/3694982?s=96" alt="@WinterXMQ" width="48" height="48"></a>
<a href="https://github.com/LetterXbox" title="@LetterXbox"><img src="https://avatars.githubusercontent.com/u/82464405?s=96" alt="@LetterXbox" width="48" height="48"></a>
<a href="https://github.com/OMSociety" title="@OMSociety"><img src="https://avatars.githubusercontent.com/u/85862362?s=96" alt="@OMSociety" width="48" height="48"></a>
<a href="https://github.com/YiHui-Liu" title="@YiHui-Liu"><img src="https://avatars.githubusercontent.com/u/30190271?s=96" alt="@YiHui-Liu" width="48" height="48"></a>
<a href="https://github.com/gongfpp" title="@gongfpp"><img src="https://avatars.githubusercontent.com/u/22683417?s=96" alt="@gongfpp" width="48" height="48"></a>
<a href="https://github.com/SternChiri" title="@SternChiri"><img src="https://avatars.githubusercontent.com/u/103919801?s=96" alt="@SternChiri" width="48" height="48"></a>
<a href="https://github.com/yanzhaohui1999" title="@yanzhaohui1999"><img src="https://avatars.githubusercontent.com/u/64406210?s=96" alt="@yanzhaohui1999" width="48" height="48"></a>
<a href="https://github.com/ideascf" title="@ideascf"><img src="https://avatars.githubusercontent.com/u/5330706?s=96" alt="@ideascf" width="48" height="48"></a>
<a href="https://github.com/Rutarosha" title="@Rutarosha"><img src="https://avatars.githubusercontent.com/u/156592805?s=96" alt="@Rutarosha" width="48" height="48"></a>
<a href="https://github.com/Naposonic" title="@Naposonic"><img src="https://avatars.githubusercontent.com/u/28785442?s=96" alt="@Naposonic" width="48" height="48"></a>
<a href="https://github.com/GnaneshKunal" title="@GnaneshKunal"><img src="https://avatars.githubusercontent.com/u/20211167?s=96" alt="@GnaneshKunal" width="48" height="48"></a>
<a href="https://github.com/CDeZT" title="@CDeZT"><img src="https://avatars.githubusercontent.com/u/219222753?s=96" alt="@CDeZT" width="48" height="48"></a>
<a href="https://github.com/zqcing678" title="@zqcing678"><img src="https://avatars.githubusercontent.com/u/62373482?s=96" alt="@zqcing678" width="48" height="48"></a>
<a href="https://github.com/liooil" title="@liooil"><img src="https://avatars.githubusercontent.com/u/11557619?s=96" alt="@liooil" width="48" height="48"></a>
<a href="https://github.com/hi-wenw" title="@hi-wenw"><img src="https://avatars.githubusercontent.com/u/136070013?s=96" alt="@hi-wenw" width="48" height="48"></a>
<a href="https://github.com/wegret" title="@wegret"><img src="https://avatars.githubusercontent.com/u/72203526?s=96" alt="@wegret" width="48" height="48"></a>
<a href="https://github.com/ZhanRuiXin" title="@ZhanRuiXin"><img src="https://avatars.githubusercontent.com/u/274984484?s=96" alt="@ZhanRuiXin" width="48" height="48"></a>
<a href="https://github.com/aaronlei" title="@aaronlei"><img src="https://avatars.githubusercontent.com/u/16218247?s=96" alt="@aaronlei" width="48" height="48"></a>
<a href="https://github.com/abworks" title="@abworks"><img src="https://avatars.githubusercontent.com/u/7550337?s=96" alt="@abworks" width="48" height="48"></a>
<a href="https://github.com/baisebaoma" title="@baisebaoma"><img src="https://avatars.githubusercontent.com/u/55008707?s=96" alt="@baisebaoma" width="48" height="48"></a>
<a href="https://github.com/cftest120241104-lang" title="@cftest120241104-lang"><img src="https://avatars.githubusercontent.com/u/265484364?s=96" alt="@cftest120241104-lang" width="48" height="48"></a>
<a href="https://github.com/korion3" title="@korion3"><img src="https://avatars.githubusercontent.com/u/166224934?s=96" alt="@korion3" width="48" height="48"></a>
<a href="https://github.com/lewispumpkin" title="@lewispumpkin"><img src="https://avatars.githubusercontent.com/u/48039629?s=96" alt="@lewispumpkin" width="48" height="48"></a>
<a href="https://github.com/monlex13" title="@monlex13"><img src="https://avatars.githubusercontent.com/u/136154954?s=96" alt="@monlex13" width="48" height="48"></a>
<a href="https://github.com/orshih6" title="@orshih6"><img src="https://avatars.githubusercontent.com/u/34618353?s=96" alt="@orshih6" width="48" height="48"></a>
<a href="https://github.com/ruijiaang-lab" title="@ruijiaang-lab"><img src="https://avatars.githubusercontent.com/u/239600606?s=96" alt="@ruijiaang-lab" width="48" height="48"></a>
<a href="https://github.com/windybirth" title="@windybirth"><img src="https://avatars.githubusercontent.com/u/3445793?s=96" alt="@windybirth" width="48" height="48"></a>
<a href="https://github.com/xchrix" title="@xchrix"><img src="https://avatars.githubusercontent.com/u/26772408?s=96" alt="@xchrix" width="48" height="48"></a>
<a href="https://github.com/xu-mengnan" title="@xu-mengnan"><img src="https://avatars.githubusercontent.com/u/36294047?s=96" alt="@xu-mengnan" width="48" height="48"></a>
<a href="https://github.com/zhanghao3693" title="@zhanghao3693"><img src="https://avatars.githubusercontent.com/u/293223713?s=96" alt="@zhanghao3693" width="48" height="48"></a>
<a href="https://github.com/zhtx2024" title="@zhtx2024"><img src="https://avatars.githubusercontent.com/u/161483297?s=96" alt="@zhtx2024" width="48" height="48"></a>
<a href="https://github.com/YiShanZe" title="@YiShanZe"><img src="https://avatars.githubusercontent.com/u/320973021?s=96" alt="@YiShanZe" width="48" height="48"></a>
<a href="https://github.com/Z-Only" title="@Z-Only"><img src="https://avatars.githubusercontent.com/u/45382865?s=96" alt="@Z-Only" width="48" height="48"></a>
<a href="https://github.com/ykoneee" title="@ykoneee"><img src="https://avatars.githubusercontent.com/u/32426528?s=96" alt="@ykoneee" width="48" height="48"></a>
<a href="https://github.com/Luckyre" title="@Luckyre"><img src="https://avatars.githubusercontent.com/u/28688081?s=96" alt="@Luckyre" width="48" height="48"></a>
<a href="https://github.com/TLEWA" title="@TLEWA"><img src="https://avatars.githubusercontent.com/u/151437512?s=96" alt="@TLEWA" width="48" height="48"></a>
<a href="https://github.com/imssurya" title="@imssurya"><img src="https://avatars.githubusercontent.com/u/31724055?s=96" alt="@imssurya" width="48" height="48"></a>
<a href="https://github.com/Strunus" title="@Strunus"><img src="https://avatars.githubusercontent.com/u/121219810?s=96" alt="@Strunus" width="48" height="48"></a>
<a href="https://github.com/SomJsA" title="@SomJsA"><img src="https://avatars.githubusercontent.com/u/127103197?s=96" alt="@SomJsA" width="48" height="48"></a>
<a href="https://github.com/Seramys" title="@Seramys"><img src="https://avatars.githubusercontent.com/u/358601929?s=96" alt="@Seramys" width="48" height="48"></a>
<a href="https://github.com/RikkaCode" title="@RikkaCode"><img src="https://avatars.githubusercontent.com/u/95519293?s=96" alt="@RikkaCode" width="48" height="48"></a>
<a href="https://github.com/Unical-NB" title="@Unical-NB"><img src="https://avatars.githubusercontent.com/u/138775738?s=96" alt="@Unical-NB" width="48" height="48"></a>
<a href="https://github.com/Lu2O3GaN" title="@Lu2O3GaN"><img src="https://avatars.githubusercontent.com/u/289401225?s=96" alt="@Lu2O3GaN" width="48" height="48"></a>
<a href="https://github.com/JhanSu" title="@JhanSu"><img src="https://avatars.githubusercontent.com/u/90711835?s=96" alt="@JhanSu" width="48" height="48"></a>
<a href="https://github.com/Jerryyyyy1" title="@Jerryyyyy1"><img src="https://avatars.githubusercontent.com/u/323065163?s=96" alt="@Jerryyyyy1" width="48" height="48"></a>
<a href="https://github.com/JanEickholt" title="@JanEickholt"><img src="https://avatars.githubusercontent.com/u/98643940?s=96" alt="@JanEickholt" width="48" height="48"></a>
<a href="https://github.com/CNO335" title="@CNO335"><img src="https://avatars.githubusercontent.com/u/158484502?s=96" alt="@CNO335" width="48" height="48"></a>
<a href="https://github.com/Aaryan-Thakur" title="@Aaryan-Thakur"><img src="https://avatars.githubusercontent.com/u/49814390?s=96" alt="@Aaryan-Thakur" width="48" height="48"></a>
<a href="https://github.com/yzxq1" title="@yzxq1"><img src="https://avatars.githubusercontent.com/u/106797409?s=96" alt="@yzxq1" width="48" height="48"></a>
</p>

**自动化贡献者**

<p>
<a href="https://github.com/apps/dependabot" title="@dependabot[bot]"><img src="https://avatars.githubusercontent.com/in/29110?s=96" alt="@dependabot[bot]" width="32" height="32" align="middle"> dependabot[bot]</a><br>
<a href="https://github.com/apps/usehoplite" title="@usehoplite[bot]"><img src="https://avatars.githubusercontent.com/in/3873669?s=96" alt="@usehoplite[bot]" width="32" height="32" align="middle"> usehoplite[bot]</a>
</p>
<!-- contributors:end -->

<a name="star-history"></a>

## Star 增长记录

<a href="https://www.star-history.com/?repos=han-1413141%2Fdsh-cost-meter&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=han-1413141/dsh-cost-meter&type=timeline&legend=bottom-right" />
 </picture>
</a>

## License

[MIT](LICENSE) © 2026 dsh-cost-meter contributors
