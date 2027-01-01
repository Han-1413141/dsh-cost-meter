# 宿主兼容验证

## DSH 0.4.1-alpha.2

[官方 Alpha 2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.2) 要求 Node.js `^24.22.3 || >=26.13.1`。插件的安装范围不变。新版 Cordis 将 `fiber.inject` 改为只读，费用插件使用静态依赖和 `ctx.inject()`，无需改写依赖声明。宿主在写入前运行 `session/before-append` 校验，插件继续从写入后的 `session/event` 读取会话事件。

- [图片搜索](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.2/packages/web/web-deepseek-api/src/search.ts) 和文本搜索共用 Search API。用官方 Web 服务和搜索提供方接收本地模拟响应，直接调用两次 `web.searchImages()`，再从工具内调用一次。每次返回两张图，共计三笔请求费、0.015 元、零模型 Token。另一次请求的原始结果非空，但缺少图片地址，DSH 未展示图片，仍按[官方计费规则](https://api-docs.deepseek.com/zh-cn/guides/search/)记一笔。空结果、HTTP 429 和自定义网关均未增加费用。
- [JSONL 会话删除](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.1-alpha.2/packages/session/session-persistence-jsonl/src/deletion.ts) 先重命名目录，再清理文件。历史扫描按原始目录名跳过带 `~deleting-` 的残留目录，保留名称中含 `~007Edeleting-` 的正常会话。已有账本不随会话删除而清空。

在 Windows 上使用 Node.js 24.23.0 和官方 npm 包验证了宿主准入、JSONL 与 SQLite 会话分叉及恢复、上下文费用、重试选模、桌面端解包加载、费用 RPC 和 Chromium 的四种脚本与样式隔离组合。使用合成用量和本地响应，未调用付费模型或启动完整 Electron 应用。

## DSH 0.4.0-rc.2 与 0.4.1-alpha.1

[RC.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.2) 修复了部分已完成或已停止轮次的分叉入口。[0.4.1-alpha.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.1-alpha.1) 是预发布版，更新了 Cordis 插件生命周期和子代理模型选择。两版宿主均要求 Node.js `^24.22.3 || >=26.13.1`。

v1.9.141 保留已有安装范围，补充 npm 对 0.4.1 预发布版的 peer 匹配。客户端优先使用 `ctx.use`，旧版走 `ctx.plugin`。若加载期间插件已停用，不再注册费用页，并释放延迟返回的远程接口。读取设置和识别订阅插件时，优先检查 Cordis 的就绪与卸载状态。

在 Windows 上使用 Node.js 24.23.0 和两版官方 npm 包验证了隔离 Web 配置的安装、启动及 HTTP 响应。两版均复用宿主的凭据和路径模块，三次模拟调用共记录 300 个输入 Token。另检查了桌面配置解包加载、费用 RPC、JSONL 和 SQLite 分叉与重启、模型选择器、上下文费用和 Chromium 脚本与样式隔离。用量和余额来自测试数据，未启动完整 Electron 应用或调用付费模型。

## DSH 0.4.0-rc.1

[官方 RC.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-rc.1) 要求 Node.js `^24.22.3 || >=26.13.1`。插件开发依赖已更新到该版本的凭据与路径模块、Cordis 4.3.0。运行时继续复用宿主模块，旧版 DSH 的安装范围不变。

[DSH 的请求处理逻辑](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-rc.1/packages/core/agent-loop/src/agent.ts) 会把未采纳的回复写入 `assistant/attempt`。这类记录只有流式数据，没有最终消息。v1.9.134 从当前请求的 `finish` 中读取实际模型。费用索引只保留计费所需的模型名和用量，排除回复正文、推理内容和签名。

用 RC.1 的 `AssistantStreamAccumulator` 模拟 OpenRouter 自动选模。第一次请求返回 Kimi K3.1 Pro，输入 100 万、输出 10 万 Token，按每百万 Token 输入 2 美元、输出 10 美元计算。修复前实时账本记 3 美元，会话统计和回放均为 0 美元。修复后三者均为 3 美元。相同步骤内再次请求时，若未返回实际模型，插件不会套用上一次的价格。

在 Windows 上使用 Node.js 24.23.0 和 npm 发布的 RC.1 测试 Web 安装与 HTTP 响应、桌面端解包加载与费用接口、JSONL 和 SQLite 分叉及重启、上下文面板、模型选择器和 Chromium 四种脚本及样式隔离组合。模型用量与额度响应使用测试数据，未调用付费模型或启动完整 Electron 应用。

## DSH 0.4.0-alpha.2

[官方 Alpha 2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.2) 要求 Node.js `^24.22.3 || >=26.13.1`。插件安装范围保持不变。宿主兼容测试使用 npm 发布的 `@deepseek-ai/dsh@0.4.0-alpha.2`，覆盖 Web 安装与 HTTP 响应、共享宿主模块、桌面端解包加载、费用 RPC 和 Chromium 脚本及样式隔离。

根据[子代理分叉变更](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.4.0-alpha.2/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.zh.md)，父会话在一轮中途创建子代理时，已完成的步骤也会被继承。JSONL 和 SQLite 回归用例让父子调用在同一毫秒分别消耗 100 个输入 Token，子代理通过 ModLens 调用相同模型。费用投影、单轮明细和历史回放均应只将新增的 100 个输入 Token 计入子代理。

模型选择器测试使用宿主发布的组件和模拟目录，核对带徽标的模型、同名模型、供应商隔离与旧版回退。测试使用合成用量，不调用付费模型。桌面端测试未启动完整 Electron 外壳。

## DSH 0.3.0-rc.5 与 0.4.0-alpha.1

[DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.5) 的 PowerShell 工具允许省略 `description`。插件将 `pwsh` 与 `bash` 都归入命令执行。当前台命令超时，宿主返回转入后台的标记时，调用明细和本轮明细显示「已转后台」。该状态记录移交时的情况，不推断后台进程的最终结果。工具返回不另算一次模型调用。

在 Windows 和 Node.js 24.22.3 下，使用官方 RC.5 CLI 将本地打包的插件安装到隔离的 Web Profile。宿主无需版本豁免便可启动，HTTP 服务有响应，插件复用宿主的凭据和路径模块。三次模拟调用共记入 300 个输入 token。桌面端分别在只有 Zod 3 和没有 Zod 的环境中验证了解包加载和费用接口。JSONL 和 SQLite 测试覆盖命令参数、后台状态、重复导入、会话继承和重启，另测了上下文费用、团队侧栏及 Chromium 四种脚本和样式隔离组合。

0.4.0-alpha.1 按[上游源码 c6539eb](https://github.com/deepseek-ai/deepseek-harness/tree/c6539ebc8944965a06ebcc78df817f79feaea9fb/docs/upgrade-guide/v0.4.0-alpha.1) 验证。npm 的两个宿主 peer 已允许 0.4.0 预发布版。客户端优先读取 Cordis 的 `remote:costMeter`，旧宿主回退到 `remote.costMeter`。与会话共用 ID 的标题、时间线和自动审查请求按各自实际调用的模型记账，即使辅助请求先返回，主对话仍可通过最终消息补记用量。

该源码测试使用 RC.5 的外部依赖，实际运行 Alpha 的版本检查、Cordis、模型选择、标题请求、LLM 流、Typert 注册和网关。模拟模型目录分别验证了账号 Flash、API 密钥 Flash 及主模型三种标题路由，并验证了主对话用量不会漏记。在 Alpha 的 JSONL 和 SQLite 后端，按新的 `parentSource.continuation` 接口创建分叉，验证只计入子会话新增的用量，反复导入不重复收费。构建后的客户端经网关完成费用查询，非法参数在调用业务方法前被拒绝。截至 2026-12-23 本次核对，尚未取得公开的 Alpha.1 CLI 安装包，未将其列入 `dshReleases`。两个版本均未启动完整 Electron 外壳。

## DSH 0.3.0-rc.4

已安装 v1.9.119 的用户可以直接升级到 [DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4)。该版本允许 Bash 调用省略 `description`。插件按工具名将 `bash` 归入命令执行，按模型用量计费。JSONL 和 SQLite 回放测试均确认，同一步只计费一次，费用列表不含命令正文，展开调用明细可查看原始参数。

在 Windows 和 Node.js 24.22.3 下，使用官方 CLI 将 npm 上的 `dsh-cost-meter@1.9.119` 安装到独立 Web Profile。宿主正常启动并响应 HTTP 请求，插件复用宿主的凭据和路径模块。三次模拟调用共记录 300 个输入 Token。会话恢复、分叉、上下文费用、团队费用及 Chromium 的四种脚本与样式隔离组合均通过。额度测试使用 `dsh-codex-subscription@3.4.0` 和模拟响应。桌面端验证了解包加载及费用接口，未启动完整 Electron 应用。

## DSH 0.3.0-rc.3

v1.9.118 使用官方 [DSH 0.3.0-rc.3](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.3) 和 Node.js 24.22.3 验证。开发依赖更新至 RC.3 和 Cordis 4.2.1，保留原有 DSH 安装范围。

在 Windows 的隔离 Web Profile 中，使用官方 CLI 安装打包插件。启动后两个 peer 均复用宿主模块，三次模拟调用共记录 300 个输入 Token。另已验证宿主版本检查、JSONL 和 SQLite 历史读取、会话恢复、分叉、上下文费用、团队费用及 Chromium 的四种脚本与样式隔离组合。使用 `dsh-codex-subscription@3.3.3` 验证额度查询、账号切换、认证失败和刷新，测试使用模拟响应。

## DSH 0.3.0-rc.2

从 v1.9.117 起，`engines.dsh` 和两处市场兼容声明统一为 `*`。DSH 按包含预发布版的规则判断。两个宿主模块的 peer 依赖允许所有正式版，并为 npm 单独声明已测试的预发布系列。`dshReleases` 只记录验证过的版本。[#683](https://github.com/Han-1413141/dsh-cost-meter/issues/683)

在 Windows 上使用官方 [DSH 0.3.0-rc.2](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.2) 和 Node.js 24.22.3 验证，宿主拒绝 v1.9.113 的旧声明，接受新声明。官方 Windows Desktop 安装包解压后，其 CLI 将插件安装到独立的 Desktop Profile，未启用版本豁免。启动宿主后，两个 peer 复用宿主模块，模拟用量和余额凭据的保存、查询与清除均通过。

另用 npm 发布的宿主模块验证 JSONL 和 SQLite 历史、会话恢复、分叉、团队与上下文费用，以及 Chromium 下脚本和样式隔离的四种组合。0.3.0 正式版、后续 RC 和 0.4 系列仅用于版本范围测试。

## DSH 0.3.0-rc.1

v1.9.111 将 [DSH 0.3.0-rc.1](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.1) 加入 `engines.dsh`、`dsh.compatibility.dsh`、`dshhub.compatibility.dsh` 和两个宿主模块的 peer 范围。DSH 0.2 的支持范围和 0.3.0-alpha.1 保持不变。宿主 [CLI](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-rc.1/apps/cli/package.json) 要求 Node.js `^24.22.3 || >=26.13.1`。

在 Windows 和 Node.js 24.22.3 下，官方 RC 的版本检查拒绝 v1.9.110 的旧声明，接受新声明。验证覆盖 JSONL 和 SQLite 历史、会话恢复、子代理和撤回分支、团队与上下文费用，以及 Chromium 下脚本隔离与样式隔离的四种组合。

使用官方 CLI 将打包的插件安装到独立 Web Profile，无需添加版本豁免。启动后两个 peer 均复用宿主模块，三次模拟调用共记录 300 个输入 token。桌面端验证了插件解包加载、上下文与每轮费用接口，未运行完整 Electron 外壳。

## DSH 0.3.0-alpha.1

从 v1.9.109 起支持该预发布版。宿主 [CLI](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-alpha.1/apps/cli/package.json) 要求 Node.js `^24.22.3 || >=26.13.1`。

- 上下文费用和团队费用优先使用 `sessionProjections.getProjections()`，旧版仍使用 `snapshot()`。费用投影继续在 `sessionProjections` 注册，由新版宿主将状态交给 `sessionData` 管理。
- 开启团队模式后，主会话从 `subagentCatalog` 读取可继续执行的队友。关闭“本会话费用包含子代理”时，只自动合计队友及其后代。旧版 `agentTeam.members` 名册仍可用。
- 撤回消息生成的 `rewind` 会话单独计费。继承的历史按宿主提供的事件边界排除，原会话已发生的费用保留。无需转换账本或重算历史。

在 Windows 和 Node.js 24.22.3 下，使用官方 `@deepseek-ai/dsh@0.3.0-alpha.1` 的 CLI 将本地打包的插件安装到独立 Web Profile。未添加版本豁免。Web 启动后，两个 peer 均复用宿主模块，主会话、子会话和无会话的三次模拟调用共计入 300 个输入 token。

另已验证 JSONL 和 SQLite 历史、归档损坏后重试、会话恢复、子代理和撤回分支、上下文费用、桌面 Profile 的费用 RPC，以及 Chromium 的四种脚本与样式隔离组合。桌面测试使用宿主模块加载插件，未启动 Electron 外壳。[官方版本](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-alpha.1) · [会话存储拆分](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-alpha.1/docs/upgrade-guide/v0.2.3-alpha.3/session-store-package/guide.zh.md) · [会话状态与投影](https://github.com/deepseek-ai/deepseek-harness/blob/dsh-v0.3.0-alpha.1/docs/upgrade-guide/v0.2.3-alpha.4/session-state-map/guide.zh.md)

## DSH 0.2.3-alpha.3

- 客户端继续使用宿主提供的 React 与 React DOM。侧栏支持列表项新增的 `data-slot-item` 包装，会话金额使用常态和悬停插槽，共用一份按会话缓存。旧宿主仍可通过原行操作插槽读取金额。
- 浏览器用宿主的媒体查询判断侧栏宽度。脚本与样式隔离开启时，主模块和按需模块通过 `meta().stylesheets` 向实际渲染文档提供 CSS；费用弹层使用宿主文档或触发控件所属的文档。
- SQLite 后台计费直接读取宿主的持久化会话。列出会话不会解冻归档，读取完整事件会由宿主解冻。归档损坏后，插件不会把迁移标记为完成，下次可以重试；恢复归档后按完整事件计费。

测试覆盖已发布包的 Web 安装、合成模型调用、JSONL 和 SQLite 历史、归档损坏后重试，以及 Chromium 中脚本和样式隔离的四种组合。[官方发布说明](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3) · [上游迁移指南](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.2.3-alpha.3/docs/upgrade-guide/v0.2.3-alpha.2)

更早版本见 [0.2.2 验证与修复记录](dsh-0.2.2-compatibility.md)。下方的 0.1.x 记录仅供查阅，当前插件不再支持 0.1.x。

## 2026-11-01：模块加载兼容（#452）

[@3-yanyupingsheng](https://github.com/3-yanyupingsheng) 在 [#452](https://github.com/Han-1413141/dsh-cost-meter/issues/452) 报告 DSH NEXT 2.0.20-next 的重复注册。该桌面壳按[发布说明](https://github.com/anywhere-labs/dsh-desktop/releases/tag/v2.0.20-next)使用核心 0.2.1-rc.3；桌面壳版本与核心版本分别记录，不把 `2.0.20-next` 写入核心 `dshReleases`。

| 核心模块包 | 测试组合 | 结果 |
| --- | --- | --- |
| dsh-client-modules 0.2.0-rc.2 | 原生；dsh-loader 1.3.5 在主入口前／后启用 | 通过 |
| dsh-client-modules 0.2.1-rc.3 | 同上，对应所报桌面版的核心 | 通过 |
| dsh-client-modules 0.2.1-rc.5 | 同上 | 通过 |

`test/client-chunk-loader.mjs` 执行实际 npm 包的模块系统和 dsh-loader 客户端工厂。先复现丢失 `chunk` 的重复注册与丢失 `require.async`，再验证发布产物的主入口和 13 个分块；覆盖 HTTPS／`dsh-app://`、并发加载、缓存复用、包级失效、带新修订号重载，以及其他插件别名不变。这里验证的是模块集成，未运行完整 Electron 桌面端；完整宿主安装与 RPC 的既有记录保留如下。

## 已验证宿主：DSH 0.2.1-rc.2（2026-10-17）

> 发布版本说明：v1.8.36 沿用本节的 rc.2 兼容结论——该版本只包含 #300/#302 的账本与对账修复及文档更新，未改动宿主兼容声明、依赖范围与运行时导入面。v1.9.0 同样沿用本节 rc.2 结论——该版本新增订阅插件兼容（Codex / ChatGPT）、better-session SQLite 会话存储适配、dsh-pocket 手机端适配与 OpenDesign preflight 回退，未改动宿主兼容声明、依赖范围与运行时导入面。

插件版本：1.8.35（PR #301 合并后的兼容跟进分支 `codex/pr301-followups`）。适配目标为 npm `next` 标签的 `0.2.1-rc.2`；最低兼容要求仍为 0.2.0。

- **宿主准入**：用真实 `@deepseek-ai/dsh-app-boot@0.2.1-rc.2` 的 `evaluatePluginCompatibility` 对 `package.json` 实测——接受 `0.2.0-rc.1`、`0.2.0-rc.2`、`0.2.0`、`0.2.1-alpha.1`、`0.2.1-alpha.5`、`0.2.1-rc.1`、`0.2.1-rc.2`、`0.2.1`，拒绝 `0.1.0-rc.5`、`0.1.5-alpha.1`、`0.1.7-rc.2`、`0.2.0-alpha.1`、`0.2.0-rc.0`、`0.3.0-alpha.1`、`0.3.0`。rc.2 的 `dsh-app-boot` 与 rc.1 逐字节一致：`engines.dsh` 存在时 peer 不参与判定；`test/host-peer-compatibility.mjs` 在 rc.2 夹具下通过。
- **打包产物端到端**：隔离 `DSH_HOME` 下 `npm pack` → 真实 `dsh plugin --profile web add <tgz>`（无版本豁免，配置图出现 `dsh-cost-meter`）→ 启动 Web 并运行兼容探针：`hostVersion=0.2.1-rc.2`、`pluginVersion=1.8.35`、两个宿主 peer 均复用宿主同一模块文件、三次合成调用共 300 输入 tokens、SCNet 快照与损坏回退通过，`passed: true`。
- **全量回归与适配器**：`node test/verify.mjs` 在 rc.2 宿主下退出码 0、240 个 `[ok]`、0 个 `[fail]`、0 个 `[skip]`；`test/host-peer-compatibility.mjs`、`test/market-hot-install.mjs`、`test/next-host-install.mjs`、`test/native-search-host.mjs`、`test/web-request-host.mjs`、`test/context-costs.mjs --host` 通过；`statistics-dialog-titlebar.mjs` 在无头 Edge 下 PASS 203 条断言；`npm run build` 重建后 `lib` 无差异。
- **宿主侧变更核对**：rc.1→rc.2 的 `dsh-app-boot`、`dsh-client-modules`（含客户端 loader）、`dsh-client-ui-layout`、`dsh-credentials`、`dsh-home-paths`、`dsh-web-frontend`（含 `Tooltip` 所在 seed 表与全部 `--dsw-*` token）实现文件逐字节一致，只有版本号/内嵌提交号变化；`dsh-web` 的内部 provider 取配置方式改为响应式，`native-search-host.mjs` 与 `web-request-host.mjs` 在 rc.2 真机通过。依赖闭包相对 rc.1 新增 2 个 `@deepseek-ai/*` 包（`dsh-client-ui-deepseek-model-label-1017`、`dsh-web-deepseek-api`）、移除 0 个，本插件 0 引用。
- **覆盖面与边界**：未验证 DSH Desktop 整个桌面外壳、真实付费请求与其他第三方插件的账单查询；合成数据只写入仓库内临时 Profile，测试进程清除了继承的 API 凭据，未发起真实模型请求。CI 通用作业仍按 npm `latest`（`0.2.0-rc.2`）运行，rc.2 由 next-host 夹具作业做真机覆盖；statistics / sidebar 的 jsdom 套件本轮未在 rc.2 上单独重跑。

## 已验证宿主：DSH 0.2.1-rc.1（2026-10-17）

插件版本：1.8.35（PR #301 分支 `feat/dsh-021rc1-compat`）。当时适配目标为 npm `next` 标签的 `0.2.1-rc.1`；该轮同时把最低兼容要求提到 0.2.0。

- **宿主准入**：用真实 `@deepseek-ai/dsh-app-boot@0.2.1-rc.1` 的 `evaluatePluginCompatibility` 对最终 `package.json` 实测——接受 `0.2.0-rc.1`、`0.2.0-rc.2`、`0.2.1-alpha.5`、`0.2.1-rc.1`，拒绝 `0.1.0-rc.5`、`0.1.5-alpha.1`、`0.3.0`（修复了此前 peer 里的 `^0.1.5-0` 会放行 `0.1.5-alpha.1` 的缺口）。`engines.dsh` 存在的宿主上 peer 不再参与判定；`0.2.0-rc.x` 宿主尚无该分支，改由收紧后的 peer 准入——两条路径都在 `test/host-peer-compatibility.mjs` 里覆盖并实测。
- **打包产物端到端**：隔离 `DSH_HOME` 下 `npm pack` → 真实 `dsh plugin --profile web add <tgz>`（无版本豁免，配置图出现 `dsh-cost-meter`）→ 启动 Web 并运行兼容探针：`hostVersion=0.2.1-rc.1`、`pluginVersion=1.8.35`、两个宿主 peer 均复用宿主同一模块文件、三次合成调用共 300 输入 tokens、SCNet 快照与损坏回退通过，`passed: true`。
- **全量回归**：`node test/verify.mjs` 在 0.2.1-rc.1 宿主下退出码 0、239 个 `[ok]`、0 个 `[fail]`；`test/host-peer-compatibility.mjs`、`test/market-hot-install.mjs` 通过；`statistics-dialog-titlebar.mjs` 在真实浏览器（Edge）下 A/B/C 三条不变式全绿；构建产物两次重建哈希一致。
- **宿主侧变更核对**：`dsh-credentials`、`dsh-home-paths`、`dsh-web`、`dsh-client-ui-primitives`（`Tooltip`）在本版无破坏性变化；相对 `0.2.0-rc.2`，0.2.1-rc.1 的 npm 依赖闭包少了 11 个 `@deepseek-ai/*` 包，其中 `dsh-client-ui-primitives` 仍由随包发布的 `dsh-web-frontend` 前端 bundle 提供并导出 `Tooltip`（实测可用），其余 10 个本插件 0 引用；前端 `--dsw-*` 设计令牌无消失项。
- **覆盖面与边界**：未验证 DSH Desktop 整个桌面外壳、真实付费请求与其他第三方插件的账单查询；合成数据只写入仓库内临时 Profile，测试进程清除了继承的 API 凭据，未发起真实模型请求。低于 0.2.0 下限的宿主会在准入阶段被拒绝，不再进入运行时。

## 已验证宿主：DSH 0.2.0-rc.1（2026-09-28）

插件版本：1.7.44。本地环境：Windows、Node.js 24.19.0；CI 新增 Ubuntu / Node.js 24 的同版本宿主验证。

- 安装官方 `@deepseek-ai/dsh@0.2.0-rc.1`，使用隔离 `DSH_HOME`，通过真实 `dsh plugin --profile web add <tgz>` 安装当前打包产物；无需版本豁免。配置图包含 `dsh-cost-meter`。
- Web 启动后，探针确认两个宿主 peer 都复用宿主实际模块。三次合成调用（主会话、子会话、无会话）入账，输入合计 300 tokens；SCNet 快照显示 40.6%，损坏文件回退且不改变日统计。
- 完整回归及费用 RPC 的冷启动、热加载、延迟注册和卸载通过。真实会话恢复、fork 计费及普通/压缩 v4 日志修复通过；测试保留旧宿主 v3 支持。
- 真实兼容检查以旧范围作为失败对照，确认原声明会拒绝安装并跳过启动 bundle；修改后正常加载。范围仍排除 `0.2.0-rc.0`、更早的 0.2 alpha 和 0.3。

复现：按 `test/fixtures/next-host/package.json` 安装宿主，把 `DSH_TEST_NODE_MODULES` 指向其 `node_modules`，运行 `test/host-peer-compatibility.mjs`、`test/verify.mjs`、`test/market-hot-install.mjs`；执行 `npm pack` 后，将 tarball 路径传给 `node test/next-host-install.mjs <tgz>`。具体 CI 步骤见 `.github/workflows/install-smoke.yml`。

测试进程移除继承的 API 凭据，合成数据只写入临时 Profile，没有发起真实模型请求。本次未验证 Desktop 外壳、0.2 宿主卸载、其他第三方服务的在线账单或未发布的 0.2 稳定版本。`0.2.0` / `0.2.1` 仅用于版本范围边界断言；精确 `compatible` 记录只新增实测的 `0.2.0-rc.1`。

## 历史验证：DSH 0.1（2026-09-09，已不在声明范围内）

插件版本：1.7.17。验证日期：2026-09-09。环境：Windows、Node.js 24.19.0。

| 官方 DSH 版本 | 安装方式 | Web 启动 | 宿主模块复用 | 隔离服务合成计费 | SCNet 快照/坏文件回退 | 卸载后保留账本 |
| --- | --- | --- | --- | --- | --- | --- |
| 0.1.2-rc.1 | 本地 npm 包 | 通过 | 通过 | 3 次 / 300 输入 tokens | 通过 | 通过 |
| 0.1.3-alpha.2 | 本地 npm 包 | 通过 | 通过 | 3 次 / 300 输入 tokens | 通过 | 通过 |
| 0.1.3-alpha.2 | 当前仓库本地链接 | 通过 | 使用仓库开发依赖，未共享 | 3 次 / 300 输入 tokens | 通过 | 未测 |
| 0.1.5-alpha.1 | 本地 npm 包 | 通过 | 通过 | 3 次 / 300 输入 tokens | 通过 | 通过 |

每个宿主使用独立的 `DSH_HOME`，测试进程清除了继承的 API 凭据。探针核对实际加载插件为 1.7.17，通过真实 Cordis 隔离服务发送主会话、子会话、无会话三条合成 usage；没有发起模型请求。快照读入后百分比为 40.6%，保留采集时间；损坏后回退为本地 0 / 60,000 Credits，日统计保持不变。

安装包的 `@deepseek-ai/dsh-credentials` 与 `@deepseek-ai/dsh-home-paths` 均解析到宿主的同一个文件。当前仓库本地链接解析到开发依赖，探针如实记录 `sharedHostModules: false`；实际服务及 Web 页面验证通过。这个结论仅覆盖本插件当前使用的宿主 API，不能推导其他插件或任意依赖版本组合都兼容。

alpha.2 的浏览器检查覆盖本地链接与安装包：侧栏出现今日费用，费用菜单正常注册。链接版本的概览显示 3 次调用、输入 300、输出 60，主/子会话各有一行；额度页显示 SCNet 回退状态。费用面板实际截图排版正常，两个测试页面未记录浏览器 warning/error。安装包停止服务后卸载，依赖、bundle 和包目录移除，账本保留。

补测 `0.1.5-alpha.1`：安装、配置图、Web 启动、宿主模块复用和探针全部通过；实际费用概览显示相同的 3 次合成调用及两条会话记录，浏览器未记录 warning/error。停止后卸载，依赖、bundle 与包目录移除，账本保留。清单新增该版本的精确 `compatible` 记录，两个宿主 peer 范围增加 `^0.1.5-0`，以接纳实测宿主的预发布依赖。没有为未测试的其他预发布版本添加精确兼容记录。

复现步骤沿用[此前兼容验证](host-compatibility-v1.7.14.md#复现)，把安装包改为 `dsh-cost-meter-1.7.17.tgz`，使用新的隔离 `DSH_HOME`。探针源码为 `test/host-compatibility-probe.mjs`。本地链接验证使用 `dsh plugin --profile web add <仓库绝对路径>` 并设置进程变量 `CM_COMPAT_INSTALL_MODE=linked`；默认 `packed` 模式仍强制断言宿主模块复用。探针限制测试目录，合成数据不得写入日常 Profile。

本版回归与项目审查见[审查记录](project-audit-v1.7.17.md)。未运行 Desktop 整个桌面外壳、真实付费请求或其他第三方插件的账单查询。`0.1.3-alpha.1` 在前次核查中没有可获取的 npm 版本，本次未新增证据，继续保留 `unknown`；历史 alpha.3/4/5 声明未重测。其他操作系统的实际宿主启动不在本机验证范围内。

#109 尚未提供模型配置和调用日志；此前修复有独立回归，不能将原截图视为已完成逐笔对账。
