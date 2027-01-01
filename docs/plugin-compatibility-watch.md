# 兼容插件监控

GitHub Actions 工作流 `plugin-compatibility-watch` 每日北京时间 08:23 检查，支持手动运行。GitHub 排队可能延迟实际开始时间。

监控 `billion-context`、`dsh-codex-subscription`、`dsh-codex-connect` 的 npm `latest` 发布包。检查包名与版本、SHA-512 完整性、导出入口、DSH 兼容范围、宿主依赖，以及接入函数的语法指纹和额度接口标记。billion-context 额外运行本项目实际使用的原版源码兼容检查，覆盖代理和原生传输。

检查只下载和读取公开包，不安装或执行上游代码，不查询用户账户。新版本、接口变化、契约不匹配或检查失败时，由 `github-actions[bot]` 创建对应插件的跟踪 issue。后续变化更新同一条未关闭的机器人 issue；相同结果不重复通知。报告和指纹保存在该次 Actions 的 artifact 中。

静态契约匹配不能证明上游运行行为完全一致。出现变更后，先查看报告中的函数变化，运行本项目对应兼容回归；确认后执行 `node scripts/watch-plugin-compatibility.mjs --record` 更新基线，并随修复提交。基线不会由机器人自动接受，也不会自动升级插件。

本地查看：`node scripts/watch-plugin-compatibility.mjs`。本地默认不创建 issue。单元检查：`node test/plugin-compatibility-watch.mjs`。

2026-10-20 已验证并接受 `billion-context@0.1.202` 与 `dsh-codex-subscription@3.1.2`。前者通过实际发布包的代理、原生传输、重试、摘要、历史回放与原版 CLI 自动接入检查，后者通过实际额度解析和 RPC 的单周、双窗口、刷新、失败回退检查。测试使用合成数据与本机服务器，未查询用户账户或调用外部模型。两者接入接口指纹均未变化，v1.9.16 无需修改运行时代码即可兼容；对应版本已加入持续集成。

2026-10-22 已验证并接受 `billion-context@0.1.204` 与 `dsh-codex-subscription@3.1.4`（监控 issue [#379](https://github.com/Han-1413141/dsh-cost-meter/issues/379)、[#380](https://github.com/Han-1413141/dsh-cost-meter/issues/380)）。前者使用实际发布包验证代理、原生传输、重试、压缩、父子会话、历史回放和无配套包的 CLI 自动接入；后者验证发布包的单周、双窗口、强制刷新与失败回退。3.1.4 的 RPC 分发变化涉及语音功能，额度接口保持兼容。两版均加入持续集成，本次只接受已验证的两个版本，保留 `dsh-codex-connect` 原基线。

2026-10-24 处理 `github-actions[bot]` 在 [#392](https://github.com/Han-1413141/dsh-cost-meter/issues/392)、[#393](https://github.com/Han-1413141/dsh-cost-meter/issues/393)、[#394](https://github.com/Han-1413141/dsh-cost-meter/issues/394) 报告的版本与接口指纹变化。实际接入检查通过，费用插件运行时代码无需调整；持续集成保留旧版本并加入本次验证版本。

| 上游插件 | 已验证版本 | 变化与验证范围 |
| --- | --- | --- |
| billion-context | 0.1.205、0.1.206 | `handle` 为增量探测增加 conversation 参数，两版的接入函数指纹相同。用实际发布包验证四种协议、缓存计费、摘要压缩、重试、父子会话、API/Plan 分类、回放、重启及原版 CLI 自动接入。 |
| dsh-codex-subscription | 3.1.6 | 宿主依赖约束变化，额度接入函数指纹未变。用原版解析器和 RPC 载体验证单周、双窗口、强制刷新及失败回退。 |
| dsh-codex-connect | 0.2.0-alpha.10 | 宿主依赖与状态路由变化，状态读取使用同一账号快照。新增实际发布包检查，执行原版额度解析器、公开状态类与 GET 路由，覆盖读取期间切换账号、下一次刷新、登录失效、额度失败、401/403 拒绝、405 方法限制与卸载清理。 |

基线更新为 `0.1.206 / 3.1.6 / 0.2.0-alpha.10`，保存对应发布包的 SHA-512 完整性。Connect 的账号、认证和额度服务使用本地模拟对象；原版插件初始化、OAuth 登录与外部模型请求没有执行。检查入口为 `test/codex-connect-published.mjs`，通过 `DSH_TEST_CONNECT_PACKAGE` 指定已下载的 npm 压缩包。

2026-10-26 已验证 `billion-context@0.1.208` 与 `dsh-codex-subscription@3.1.7`，处理 `github-actions[bot]` 的 [#416](https://github.com/Han-1413141/dsh-cost-meter/issues/416)、[#417](https://github.com/Han-1413141/dsh-cost-meter/issues/417)。前者接口指纹未变，实际发布包的四协议计费、压缩、重试、父子会话、历史回放与原版 CLI 自动接入检查通过。后者 RPC 分发变化涉及语音取消、错误分类及切换账号后的模型目录初始化，`usage/read` 分支未变；实际发布包的单周、双窗口、强制刷新与失败回退检查通过。两版加入 CI，保留旧版本及 Connect 基线。

## 2026-10-28：Codex Subscription 实际发布包复核

复核 `github-actions[bot]` 在 [#430](https://github.com/Han-1413141/dsh-cost-meter/issues/430) 报告的接入指纹变化。Issue 最后报告 `3.1.9`，处理时 [npm 官方 latest 元数据](https://registry.npmjs.org/dsh-codex-subscription/latest) 已是 `3.2.0`。下载并逐包核对官方 SHA-512，保留 `3.1.7` 对照，同时验证 `3.1.8`、`3.1.9` 和 `3.2.0`；通过运行回归后才把 Subscription 基线提升为 `3.2.0`，不改其他插件基线。

| 版本 | 与前版的接入差异 | 运行结论 |
| --- | --- | --- |
| [3.1.8](https://registry.npmjs.org/dsh-codex-subscription/3.1.8) | 宿主依赖范围变化；四个被监控函数的语法指纹不变。新增默认推理强度等功能不改变 `usage` → `usageReader.read`。 | 额度接入兼容。 |
| [3.1.9](https://registry.npmjs.org/dsh-codex-subscription/3.1.9) | 传输和 RPC 分发新增 native-voice 路由及本机 Origin 限制；额度路径仍为同源 `/api/codex-subscription/usage`。 | 额度解析、读取和失败回退兼容；无需修改费用插件运行时代码。 |
| [3.2.0](https://registry.npmjs.org/dsh-codex-subscription/3.2.0) | RPC 新增输入预测；额度解析器及 `usage` 分发分支不变，但实际 reader 改成按调用方管理共享请求的取消。 | 两个调用方中一个取消不会影响另一个；全部取消或清缓存会中止旧请求，后续读取不接收旧缓存。 |

监控额外纳入 `createCodexUsageReader` 指纹，并用合成回归确认：即使额度字段、解析器和 RPC 均未改变，reader 单独变化也会报告。它仍是变更提示，不能替代运行测试。

原测试把发布包的所有函数声明放进 VM；`3.1.9` 新增的、与额度无关的 remote-history 函数包含 `import.meta`，导致测试脚本先报语法错误。现仅运行审阅过的额度相关原版声明，不改写上游函数，不执行插件初始化、登录、模型、语音或远程控制功能。

`test/codex-subscription-published.mjs` 现在覆盖：

- 原版解析器的默认时间、单周、5h/周双窗口、0%/100%、缺失和非法字段、未知窗口，以及敏感字段不进入浏览器投影。
- 原版 `createCodexUsageReader`、RPC 分发和传输直至本插件解析：默认缓存、强制刷新、缓存过期、结果克隆、并发共享、切换账号清缓存，以及认证与凭据快照不一致时重读。
- 缺失登录、过期登录、401/403、429 `Retry-After`、错误正文脱敏；强制刷新不会绕过上游失败冷却。凭据仅为测试字符串，费用插件调用载荷只有 `{ force }`，不转发 Bearer 或账号 ID。
- 真实宿主 `HostConnectionService` 的认证/Origin 拒绝、POST 路由、非法 JSON/信封/批量请求、卸载与部分注册失败清理；支持独立 Peer 的宿主另验非 owner 拒绝。
- `subscription` 数据源从配置保存、宿主 schema 到浏览器解析的往返，以及默认 `auto` / 关闭状态。另跑现有客户端回归确认失败后的自动回退与旧来源竞态隔离。

本地矩阵：`3.1.2 / 3.1.4 / 3.1.6 / 3.1.7 / 3.1.8 / 3.1.9 / 3.2.0` × 真实 `dsh-client-connection@0.2.0-rc.1 / 0.2.1-rc.3`，共 14 次通过。CI 两个既有宿主任务均保留旧版本并加入三个新版本。测试在 Linux 执行，验证的是跨平台的原版 JavaScript 额度接入，不宣称实际 Windows 桌面/OAuth 已端到端验证。实际账户及付费模型请求均为 0；这不是对上游插件其他功能的完整认证。

复现（`DSH_TEST_NODE_MODULES` 指向已安装的测试宿主，`DSH_TEST_CODEX_PACKAGE` 指向核对完整性的官方 npm 压缩包）：

```sh
DSH_TEST_NODE_MODULES=/path/to/host/node_modules \
DSH_TEST_CODEX_PACKAGE=/path/to/dsh-codex-subscription-3.2.0.tgz \
node test/codex-subscription-published.mjs
```

## 2026-10-29：billion-context 0.1.209 与 Codex Subscription 3.2.1

处理 github-actions[bot] 在 [#441](https://github.com/Han-1413141/dsh-cost-meter/issues/441)、[#442](https://github.com/Han-1413141/dsh-cost-meter/issues/442) 报告的版本及接入函数变化。实际 npm 发布包的 SHA-512 已与官方元数据匹配。

- billion-context 0.1.209：代理增加插件渲染路由；原生传输增加代理重启等待、直连前的超长请求检查和模式变化日志。实际发布包通过四协议计费、缓存用量、压缩、重试、父子会话、API/Plan 分类、回放、重启、取消、隐私及原版 CLI 自动接入检查。
- dsh-codex-subscription 3.2.1：RPC 增加默认模型重置分支，额度解析器及 reader 指纹保持一致。实际发布包通过单周／双窗口、默认缓存、强制刷新、账号切换、共享请求取消、登录失效与真实宿主传输拒绝检查。

费用插件运行时代码无需调整。仅更新上述两个基线，保留 Connect 基线，并在 CI 中保留旧版本、加入两个新版本。测试使用合成数据与本机服务器，外部账户及模型请求为 0。

### 2026-11-01：Codex Subscription 3.2.2 / 3.2.3

针对 `github-actions[bot]` 的 [#444](https://github.com/Han-1413141/dsh-cost-meter/issues/444)，验证两个实际 npm 发布包的额度解析、单周／双窗口、缓存、强制刷新、账号切换、共享请求取消和宿主传输拒绝。两版通过，外部请求数为 0；基线更新至处理时的 latest 3.2.3，并保存官方包完整性值，CI 保留两版。未改变其他插件基线。

### 2026-11-01：billion-context 0.1.210 / 0.1.211

响应 github-actions[bot] 的 [#451](https://github.com/Han-1413141/dsh-cost-meter/issues/451)。两个实际 npm 发布包通过代理／原生计费、四协议、压缩、重试、缓存、父子会话、API/Plan、历史回放、重启及原版 CLI 自动接入检查；仅使用合成数据与本机服务，外部模型请求为 0。无需修改运行时代码，基线更新至处理时的 0.1.211，CI 保留两版并继续验证旧版。

### 2026-11-03 billion-context 0.1.212

处理 github-actions[bot] 在 [#462](https://github.com/Han-1413141/dsh-cost-meter/issues/462) 报告的原生请求拦截变化。0.1.211 与 0.1.212 的实际发布包均通过 SHA-512 校验。新版原生拦截器在代理请求中添加预填充进度请求头，并从成功响应学习下一次请求所需的序号。

实际发布包的原生及代理计费、四种协议、压缩、重试、缓存用量、父子会话、API/Plan、历史回放、重启和原版 CLI 自动接入检查通过。新增连续原生请求检查，验证成功响应中的 x-bili-pf-seq 被下一次 Request 输入转换为 x-bili-pf-count，同时保留请求体、会话标识、费用关联和两次费用确认。测试使用合成数据与本机服务器，外部请求数为 0。

兼容基线更新为 0.1.212，并将该版本加入现有 CI 矩阵。

### 2026-11-03 Codex Subscription 3.2.4

处理 github-actions[bot] 在 [#465](https://github.com/Han-1413141/dsh-cost-meter/issues/465) 报告的 RPC 与额度 reader 变化。3.2.3 和 3.2.4 的实际发布包均通过官方 SHA-512 校验与既有额度回归。

3.2.4 新增权限限制的公开错误分类，在登录完成后清理账号额度缓存，并在失败冷却结束后重新获取额度。新增检查覆盖普通 403、设备及购买限制说明经 RPC 传递、错误正文脱敏、登录未完成及完成后的缓存处理，以及缓存仍在有效期内时强制刷新失败、冷却结束后的正常重读。所有输入使用合成数据，外部请求数为 0。

兼容基线更新为 3.2.4，两个既有宿主的 CI 矩阵均加入该实际发布包。

### 2026-11-16：billion-context 0.1.215、dsh-codex-subscription 3.2.17 / 3.2.18

两类插件接口指纹保持一致。billion-context 0.1.215 的原生与代理计费、原版 CLI 自动接入、重试、摘要、子代理、回放和重启检查通过。dsh-codex-subscription 3.2.17、3.2.18 的发布包 RPC、额度解析、刷新、账号缓存切换、认证错误和取消检查通过。测试使用本机服务与合成数据，外部请求为 0。基线和 CI 更新至 0.1.215、3.2.18。

### 2026-11-15：billion-context 0.1.214

处理 github-actions[bot] 在 [#504](https://github.com/Han-1413141/dsh-cost-meter/issues/504) 报告的五个接入函数变化。新版拆分首字节与响应体超时，调整摘要日志、错误响应清理，以及原生请求的代理选项和预填充请求头处理。

SHA-512 校验、静态契约检查和实际发布包回归通过：原生及代理计费、四种协议、摘要、重试、缓存、父子会话、API/Plan、历史回放、重启、取消、预填充及本地拒绝请求，另验证原版 CLI 自动接入。测试仅使用合成数据和本机服务，外部模型请求为 0，上游源文件保持原样。本版无需修改计费适配器，基线和 CI 增加 0.1.214。

### 2026-11-17：Codex Subscription 3.2.19 与 Connect 0.2.0-alpha.15

处理 github-actions[bot] 的 [#520](https://github.com/Han-1413141/dsh-cost-meter/issues/520)、[#521](https://github.com/Han-1413141/dsh-cost-meter/issues/521)。两个官方 npm 包的 SHA-512 与元数据一致，静态契约匹配；实际发布包的额度解析、单周和双窗口、账号切换、刷新、失败处理及只读 HTTP/RPC 检查通过。Connect 的记录类型判断函数由打包器重新编号，测试按发布包中的原始声明读取，不改写函数。费用插件运行时代码无需调整。基线与 CI 保留旧版本并加入上述版本，外部账户及模型请求为 0。

### 2026-11-17：billion-context 0.1.216

处理 github-actions[bot] 在 [#524](https://github.com/Han-1413141/dsh-cost-meter/issues/524) 报告的版本变化。官方发布包 SHA-512 校验通过，接入函数指纹未变。实际发布包的原生与代理计费、四种协议、压缩、重试、缓存、父子会话、API/Plan 分类、回放、重启、取消及原版 CLI 自动接入检查通过。检查使用合成数据和本机服务，外部模型请求为 0。现有 v1.9.71 运行时代码已兼容；本次更新兼容基线并将 0.1.216 加入 CI。

### 2026-11-18：Codex Subscription 3.2.21

官方发布包 SHA-512 校验通过，四个额度接入函数语法指纹及静态契约未变。实际发布包的额度解析、单周和双窗口、默认缓存、强制刷新、账号切换、共享请求取消、登录失效及只读 HTTP/RPC 检查通过；测试仅使用合成数据与本机服务，外部账户及模型请求为 0。兼容基线更新至 `3.2.21`，两个既有宿主的 CI 矩阵均保留旧版本并加入 `3.2.21`。

### 2026-11-18：Codex Subscription 3.2.24

[#531](https://github.com/Han-1413141/dsh-cost-meter/issues/531) 报告 `3.2.23`，核对时 npm 最新版为 `3.2.24`。两个发布包均通过额度解析、缓存、账号切换、授权失败恢复和宿主 RPC 回归。新版 `createSubscriptionRpcHandler` 的语法指纹有变化，静态契约检查通过。兼容基线和 CI 更新至 `3.2.24`。

### 2026-11-19：Codex Subscription 3.2.25

[#539](https://github.com/Han-1413141/dsh-cost-meter/issues/539) 报告 `3.2.25` 发布。npm 发布包 SHA-512 与登记值一致，四个额度接口函数的指纹与 `3.2.24` 一致。使用发布包在 DSH `0.2.0-rc.2` 和 `0.2.2-alpha.3` 上验证了两种额度窗口、强制刷新、账号切换、授权失效恢复和宿主 RPC。回归使用本机测试数据，兼容基线和两个 CI 矩阵均已加入 `3.2.25`。

### 2026-11-20：Codex Subscription 3.2.26 与 Connect 0.2.0-alpha.16

[#551](https://github.com/Han-1413141/dsh-cost-meter/issues/551) 与 [#552](https://github.com/Han-1413141/dsh-cost-meter/issues/552) 的 npm 发布包 SHA-512 校验通过。Subscription 移除了 `dsh-home-paths` 依赖。Connect 调整了宿主版本范围并移除了 `./invariant` 导出，其当前宿主声明不再包含 DSH `0.2.0-rc.2`。额度相关的函数指纹一致。Subscription 在两套宿主传输上通过额度解析、刷新和授权失效回归，Connect 通过发布包的额度解析及只读 HTTP 回归。测试使用本机数据。

### 2026-11-21：Codex Subscription 3.2.27

[#560](https://github.com/Han-1413141/dsh-cost-meter/issues/560) 报告 `3.2.27` 发布。npm 发布包 SHA-512 校验通过，静态契约匹配。`createSubscriptionRpcHandler` 仅在 `preferences/update` 分支新增了 `customInstructions` 校验，`usage` 额度分支及 `registerSubscriptionTransport`、`parseCodexUsage`、`createCodexUsageReader` 三个额度函数与 `3.2.26` 一致。使用发布包在 DSH `0.2.0-rc.2` 和 `0.2.2-alpha.3` 上通过额度解析、强制刷新、账号切换、授权失效恢复与宿主 RPC 回归；兼容基线与两套 CI 矩阵已加入 `3.2.27`。测试仅使用本机数据，外部请求为 0。

### 2026-11-22：Codex Subscription 3.2.28

`dsh-codex-subscription@3.2.28` 的 npm 发布包通过 SHA-512 校验，四个额度接口函数的指纹与 `3.2.27` 相同。在 DSH `0.2.0-rc.2` 和 `0.2.2-alpha.3` 的宿主传输组件上，用本地数据验证了额度窗口、强制刷新、账号切换和授权失效恢复。两套 CI 均已加入这个版本。[#569](https://github.com/Han-1413141/dsh-cost-meter/issues/569)

### 2026-11-23：Codex Subscription 3.2.29

`dsh-codex-subscription@3.2.29` 更新了宿主依赖声明，四个额度接入函数与 3.2.28 一致。在 DSH `0.2.0-rc.2` 和 `0.2.2-alpha.3` 的原版传输组件上，实际 npm 发布包通过了单周与双窗口解析、强制刷新、账号切换及授权失效恢复验证。两套 CI 均保留旧版本并加入 3.2.29。[#575](https://github.com/Han-1413141/dsh-cost-meter/issues/575)

### 2026-11-25：Codex Subscription 3.2.30

3.2.30 更新了宿主依赖声明，费用插件使用的额度读取函数指纹与 3.2.29 一致。使用 npm 原包与 DSH `0.2.2-rc.1` 传输组件验证了单周和双窗口额度、手动刷新、账号切换与凭据失效后的恢复。两个既有宿主兼容性任务均保留 3.2.29，并加入 3.2.30。[监控报告 #592](https://github.com/Han-1413141/dsh-cost-meter/issues/592)

### 2026-11-28：Codex Subscription 3.2.33 和 3.2.35

使用两个 npm 发布包和 DSH 0.2.2-alpha.3 的传输组件验证了额度窗口、强制刷新、账号切换和授权失效恢复。3.2.35 将账号切换后的缓存清理移入独立函数，回归测试现执行该版本自带的清理逻辑。监控基线更新至 3.2.35。[监控报告 #602](https://github.com/Han-1413141/dsh-cost-meter/issues/602)

### 2026-11-29：billion-context 0.1.217、0.1.218 与 Codex Subscription 3.2.36

`billion-context` 0.1.217、0.1.218 的 npm 发布包均通过原生与代理计费回归，覆盖摘要、重试、缓存、父子会话、重启后的账本恢复和原版 CLI 自动接入。用 DSH 0.2.0-rc.2 和 0.2.2-alpha.3 的传输组件验证了 `dsh-codex-subscription` 3.2.36 的单周和双窗口额度、强制刷新、账号切换与授权失效处理。测试使用本地数据。兼容基线更新至 0.1.218 和 3.2.36。[#614](https://github.com/Han-1413141/dsh-cost-meter/issues/614) · [#615](https://github.com/Han-1413141/dsh-cost-meter/issues/615)

### 2026-12-03：Codex Subscription 3.2.38

与 3.2.36 相比，监控到的变化来自宿主依赖声明，四个受监控函数的指纹相同。使用经 SHA-512 核对的 3.2.38 npm 包和 DSH 0.2.2-alpha.3 传输组件验证了额度读取、缓存、强制刷新、账号切换、共享请求取消及授权失效处理，全部请求使用本地测试数据。[监控报告 #629](https://github.com/Han-1413141/dsh-cost-meter/issues/629)

### 2026-12-07：Codex Subscription 3.2.39

3.2.39 与 3.2.38 的额度接口指纹一致。使用 3.2.39 的 npm 发布包与 DSH 0.2.2-alpha.3 的传输组件验证了单周和双窗口额度、强制刷新、账号切换、共享请求取消及授权失效恢复。[监控报告 #641](https://github.com/Han-1413141/dsh-cost-meter/issues/641)

### 2026-12-07：billion-context 0.1.219

0.1.219 将原先集中在两个入口文件中的请求处理、传输、摘要和原生发送函数拆成四个模块。适配器根据入口的导入关系查找对应函数。使用原版 npm 包验证了四种协议、摘要压缩、重试、缓存用量、子代理、重启后的账本恢复，以及两种插件启动顺序。测试结束后核对了原包模块的哈希。[监控报告 #647](https://github.com/Han-1413141/dsh-cost-meter/issues/647)

### 2026-12-13：Codex Subscription 3.3.0

3.3.0 将 `usage` 请求分发改为调用公共的响应和错误处理函数。测试按新版分发器实际使用的函数加载发布包代码。额度解析器和读取器的指纹变化来自打包时的局部标识符重命名，原有 `codex-subscription/usage` 请求和返回字段保持兼容。

使用 DSH 0.2.2-alpha.3 的传输组件和 3.2.39、3.3.0 两个 npm 发布包，验证了单周和双窗口额度、缓存与强制刷新、账号切换、共享请求取消、授权失效恢复和错误信息过滤。3.3.0 还通过了 DSH 0.3.0-rc.1 传输组件的同一组测试，该版本通过 Cordis 注册认证服务。测试使用本地数据，外部请求为 0。两组 DSH 0.2 任务和 0.3.0-rc.1 任务已加入 3.3.0 回归。[监控报告 #675](https://github.com/Han-1413141/dsh-cost-meter/issues/675)

### 2026-12-17 Codex Subscription 3.4.0

[监控报告 #710](https://github.com/Han-1413141/dsh-cost-meter/issues/710) 中的两个函数都有变化。新版解析器增加了普通额度是否可用、附加模型标识和个人限额单位等字段。读取器会根据宿主凭据决定是否添加 FedRAMP 请求头。费用插件仍只读取 `codex` 的五小时和每周额度，浏览器请求只传递刷新选项。

使用 DSH 0.3.0-rc.3 的传输组件和 3.3.3、3.4.0 两个 npm 发布包验证了额度解析、刷新、缓存、账号切换、认证失败和取消。新版另测了附加额度、Chat Pass 和两种请求头分支。测试使用模拟凭据和本地响应。3.4.0 已加入 DSH 0.2 与 0.3 的持续集成测试。

### 2026-12-26 Codex Subscription 3.6.4

[监控报告 #739](https://github.com/Han-1413141/dsh-cost-meter/issues/739) 提醒上游发布了 3.6.4。新版修复了同一步骤多次切换账号或原地重试时的会话日志序号问题。3.6.3 和 3.6.4 的 npm 包均通过官方 SHA-512 校验，四个额度接入函数的指纹相同，费用插件无需调整运行时代码。

两个发布包分别搭配 DSH `0.2.2-alpha.3`、`0.3.0-rc.5` 和 `0.4.0-alpha.1` 的传输组件，六组测试均通过。测试用模拟凭据和本地响应验证了单周与双窗口额度、重置券、强制刷新、账号切换、共享请求取消和认证失败恢复。客户端另测了订阅 RPC 超时后自动回退到宿主登录的行为。未访问真实账户或调用外部模型。

### 2026-12-27 Codex Subscription 3.6.5

[监控报告 #752](https://github.com/Han-1413141/dsh-cost-meter/issues/752) 标记了 `createSubscriptionRpcHandler` 的变化。3.6.5 新增了推理账号、连接器路由和账号别名管理，调整了模型目录刷新时对凭据撤销的处理。`usage` 分支仍向额度读取器传递刷新标志和取消信号，额度解析器、读取器和传输注册函数的指纹均未变。费用插件无需修改运行时代码。

3.6.4 和 3.6.5 的 npm 原包均通过官方 SHA-512 校验。两个版本分别搭配 DSH `0.2.2-alpha.3`、`0.3.0-rc.5` 和 `0.4.0-alpha.2` 的传输组件，六组测试均通过，覆盖额度窗口、重置券、强制刷新、账号切换、共享请求取消和认证失败恢复。新增回归验证了 3.6.5 移除账号时即使别名清理失败，下次读取也能取得当前账号的额度。测试使用模拟凭据和本地响应，未访问真实账号或调用外部模型。

### 2026-12-28 Codex Subscription 3.6.9

[监控报告 #762](https://github.com/Han-1413141/dsh-cost-meter/issues/762) 标记了 `createSubscriptionRpcHandler` 的变化。3.6.6 新增按会话查询额度的 `usage/session`，3.6.7 新增手动探测 `usage/probe`，3.6.9 新增音频分块读取 `sound/chunk`。费用插件仍通过 `usage` 读取当前账号的额度，只传递刷新选项。普通查询和强制刷新均未触发新路由，移除账号时支持手动探测的版本还会取消探测。无需调整费用插件的运行时代码。

3.6.5 至 3.6.9 五个 npm 发布包均通过官方 SHA-512 校验。分别搭配 DSH `0.2.0-rc.2`、`0.2.2-alpha.3`、`0.3.0-rc.5`、`0.4.0-alpha.2` 和 `0.4.0-rc.1` 的传输组件，25 组回归均通过，覆盖额度窗口、重置券、路由校验、账号切换、共享请求取消和认证失败恢复。测试使用模拟凭据与本地响应，未访问真实账号或调用外部模型。已将 3.6.9 加入持续集成，保留 3.6.5 对照。

### 2026-12-29 Codex Subscription 3.7.0 与 Connect 0.2.0-alpha.28

[监控报告 #771](https://github.com/Han-1413141/dsh-cost-meter/issues/771) 标记了 Subscription 的 RPC 分发变化。3.7.0 新增 Skydive 和原生活动查询、停止等操作，普通额度查询和强制刷新仍只走 `usage`。向该路径发送其他操作的请求会返回 400。使用 3.6.9 和 3.7.0 的 npm 发布包，分别搭配 DSH `0.2.0-rc.2`、`0.2.2-alpha.3`、`0.3.0-rc.5`、`0.4.0-alpha.2` 和 `0.4.0-rc.1` 的传输组件，10 组回归通过，覆盖额度窗口、重置券、缓存、账号切换、共享请求取消及认证失败恢复。

[监控报告 #772](https://github.com/Han-1413141/dsh-cost-meter/issues/772) 标记了 Connect 的认证路由变化。alpha.17 开始支持宿主已认证的 owner Peer，仍兼容旧版连接校验。alpha.23 调整了打包后的 JSON 响应函数名，测试现在按状态路由实际调用的函数加载原版代码。使用 alpha.10、alpha.15 至 alpha.28 共 15 个 npm 发布包验证了只读 HTTP 状态、额度解析和切换账号时的快照一致性。支持 Peer 的版本还验证了 owner 正常读取，以及 Peer 缺失、已取消、非 owner 和不可信来源均在读取账号前被拒绝。

上述发布包均通过 SHA-512 校验。测试使用模拟凭据、本地响应和本机 HTTP 服务，Connect 的宿主身份由测试提供。未执行真实登录或外部模型请求。两个新版均已加入 CI，保留旧版对照，费用插件运行时代码无需调整。

### 2026-12-30 Codex Subscription 3.7.1

[监控报告 #780](https://github.com/Han-1413141/dsh-cost-meter/issues/780) 检测到新版本。3.7.1 与 3.7.0 的额度接口指纹一致。使用这两个版本的 npm 发布包，分别搭配 DSH `0.4.0-rc.2` 和 `0.4.1-alpha.1` 的传输组件，4 组回归均通过。验证范围包括额度请求、单窗口与双窗口、强制刷新、账号切换、缓存、重置券、共享请求取消及认证失败恢复。测试使用本地模拟的账号与额度数据，没有发起外部模型请求。

### 2027-01-01 Codex Subscription 3.7.4 与 Connect 0.2.0-alpha.29

[监控报告 #820](https://github.com/Han-1413141/dsh-cost-meter/issues/820) 涉及 Subscription 的三处变化。3.7.3 开始按传入的时间判断余额是否到期。3.7.4 新增内部额度回调，并在账号状态中返回可选的自动切换阈值。费用插件仍只请求 `usage`。新增回归确认内部回调收到的模拟凭据和账号 ID 不会出现在额度响应中，命中缓存时也不会再次触发回调。

使用 3.7.1 至 3.7.4 的 npm 发布包，分别搭配 DSH `0.2.0-rc.2`、`0.3.0-rc.5`、`0.4.0-rc.2` 和 `0.4.1-alpha.1` 的传输组件，16 组回归均通过。覆盖普通查询与强制刷新、单周和双窗口额度、重置券、账号切换、共享请求取消、认证失败与恢复。

[监控报告 #821](https://github.com/Han-1413141/dsh-cost-meter/issues/821) 的指纹变化来自 Connect 的宿主依赖声明新增 DSH `0.4.0-rc.2`。状态路由和额度解析函数的指纹未变。alpha.28 和 alpha.29 均通过本机 HTTP 回归，覆盖只读状态查询、切换账号时的快照一致性、额度查询失败和 owner Peer 校验。

六个发布包均通过 npm SHA-512 校验。测试使用模拟账号和本地响应，Connect 的宿主身份由测试提供，未登录真实账号或调用外部模型。两个新版已加入 CI 并保留旧版对照，费用插件运行时代码无需调整。
