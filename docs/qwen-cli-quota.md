# 千问 Token Plan 订阅额度

在「设置 → 费用 → 额度 → 千问 Qwen Token Plan」展开卡片，启用后将「额度来源」切换为「官方 CLI」「百炼 CLI」或「阿里云 AccessKey」。默认仍为「本地估算」，已有配置无需迁移。

## 本地估算（#698）

按[实际套餐](https://help.aliyun.com/zh/model-studio/token-plan-personal-overview)选择月度 Credits 或手填额度，并填写[订阅起始日期](https://help.aliyun.com/zh/model-studio/token-plan-usage-quota)。升级后会保留原来的额度。若旧值为 500,000，请按当前套餐核对。

没有起始日期时仅显示自然月用量。缺少额度或模型抵扣率时，卡片会提示缺少的内容，暂不显示月度百分比。本地估算只统计本机账本中归为订阅的用量，跨设备用量请切换到官方查询。

## 阿里云 AccessKey（#666）

中国站个人版用户可以选择「阿里云 AccessKey」，直接查询额度，无需安装或登录 CLI。选择其他来源时，千问卡不会发起这项查询。

1. 在百炼控制台为 RAM 用户分配订阅套餐权限，并按[阿里云授权说明](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage)授予 `AliyunTokenPlanReadOnlyAccess` 和 `AliyunBSSReadOnlyAccess`。
2. 在千问卡填写 AccessKey ID 和 AccessKey Secret，或在 DSH 主机设置 `ALIBABA_CLOUD_ACCESS_KEY_ID` 和 `ALIBABA_CLOUD_ACCESS_KEY_SECRET`。使用 STS 时还需提供 `ALIBABA_CLOUD_SECURITY_TOKEN`。这三项与阿里云余额共用，修改或清除会同时影响两处。模型调用用的 `sk-sp-` 密钥无法查询额度。
3. 点击「刷新」。插件用 [ACS3 签名](https://help.aliyun.com/zh/model-studio/roa-style-request-body-signature-mechanism)向 `modelstudio.cn-beijing.aliyuncs.com` 申请临时令牌，再向 `bailian-cs.console.aliyun.com` 查询个人订阅用量。密钥和临时令牌均不写入账本，也不随查询结果下发。

卡片显示接口提供的各周期已用比例和重置时间。月度已用量和总额齐全时，卡片还会显示 Credits。只有百分比时保留百分比。账号用量涵盖其他客户端的调用，因此不参与本地账单和每 1% 额度等值估算。查询失败时可以在卡片上自行切换额度来源。

## 官方 CLI 的准备与使用

在**运行 DSH 的机器**上，以同一系统账号执行：

```sh
npm install -g @qianwenai/qianwen-cli
qianwen auth login
qianwen usage summary --format json
qianwen subscription status --format json
```

安装后重启 DSH，使宿主读取新的 `PATH`。远程 DSH、容器或服务账号需要在对应环境安装和登录；只在本地浏览器所在机器登录不生效。插件使用 CLI 自己保存的登录态，不要求复制模型 API Key、Cookie 或管理令牌。

选择 CLI 后可设置查询间隔（1–1440 分钟，默认 15），点击卡片刷新可立即重查。同一来源的并发刷新合并为一次查询；普通轮询复用缓存，失败也遵守查询间隔。关闭千问、关闭显示或切回本地估算后，不再启动 CLI；切换期间的旧结果不会覆盖新来源。

## 显示口径

- 优先读取 `usage summary --format json` 中的 `token_plan`：总 Credits、剩余 Credits、已用比例，以及可选加量包剩余量。已用量由总量减剩余量计算，小数 Credits 保留，标记 `(CLI)`。
- 若汇总命令成功但未提供有效额度（包括 `subscribed: false`），补查 `subscription status --format json`，只读取 `individual.status: active` 下明确返回的 `monthlyCredits`／`weeklyCredits`。`usedPct` 已是百分比，保留小数；`resetTime` 是该额度窗口的重置时间。月额度只有百分比时，插件用 `subscription tokenplan list --format json` 查当前个人套餐的月总额。月总额乘以剩余比例后四舍五入为整数，标记为“估算”。规格缺失或查询失败时保留百分比。原查询有效时不增加命令；认证失败、超时及无效 JSON 不触发补查。
- CLI 的 `resetDate` 在核验版本中来自订阅实例 `EndTime`，因此显示为「CLI 订阅到期」，不作为月度重置倒计时或采样边界。
- 官方快照包含该账号在其他工具中的用量；插件不会把这些总量写进 DSH 账本。CLI 未提供用于采样的完整额度周期边界，因此此模式不生成千问「每 1% / 满窗 Token」估算。
- 未登录、超时、异常 JSON 或无有效订阅额度时显示提示并清空本次额度。CLI 会把部分上游失败转换为 `subscribed: false`，补查也无有效额度时，插件仍不能据此断言账号没有订阅。可检查终端输出后刷新，或手动切回本地估算；不会自动用本地数值冒充官方数值。
- 本地估算的月度额度、起始日和抵扣率保留，切回后继续使用。`usage summary` 未提供可用主订阅额度、只有加量包时，当前显示无有效订阅额度提示。

在「显示」中选择千问套餐，可设置百分比、Credits 或两者。会话与每轮费用入口也可切换为 Credits，用本地用量和千问抵扣率估算。模型缺少抵扣率时显示“—”。

## 执行与验证

插件执行固定命令，不经过 shell，不接受自定义命令参数。Windows 的 npm 安装通过包内 Node 入口运行，避免执行 `.cmd` 包装脚本。只搜索绝对 `PATH` 目录；汇总查询限时 15 秒，订阅状态和规格查询各限时 60 秒，stdout/stderr 各不超过 1 MiB，stdin 关闭，窗口隐藏。错误不会包含 CLI 原始输出，登录凭据仍由 CLI 管理。

回归使用合成输出与真实子进程，覆盖小数和零额度、缺失字段、异常输出、登录失败、超时、并发、切源、关闭、持久化与 RPC codec；另有双语设置组件回归。未使用真实千问订阅账号验证额度。

## 百炼 CLI

「百炼 CLI」档使用阿里云官方 [modelstudioai/cli](https://github.com/modelstudioai/cli)（npm 包 `bailian-cli`，命令 `bl` / `bailian`）查询百炼账号的 Token Plan 与 Coding Plan 订阅额度。在**运行 DSH 的机器**上以同一系统账号执行：

```sh
npm install -g bailian-cli
bl auth login --console
bl usage token-plan --output json
bl usage coding-plan --output json
```

安装后重启 DSH 使宿主读取新的 `PATH`。已配置 OpenAPI AK/SK 且有额度查询权限的账号也可以直接查询，凭据由 CLI 管理。

### 从卡片登录（#235）

额度查询失败后，插件会用 `bl auth status --output json --quiet` 检查登录状态。CLI 未登录、缺少控制台和 OpenAPI 凭据或 CLI 返回认证失败（退出码 3）时，卡片按钮显示“登录”。单独配置模型 API Key 仍需为额度查询授权。检测本身失败时保留查询错误，不据此要求重新登录。

点击“登录”才会执行固定的 `bl auth login --console`，并在 **DSH 主机**打开授权浏览器。完成后重新检查控制台凭据，再刷新额度。登录成功但未返回有效订阅额度时，界面分别说明这两个结果。远程、容器或无界面主机请在对应环境以同一系统账号手动登录；按钮不能在访问 Web 页面的另一台机器上配置主机凭据。

Windows 上，插件给支持的 CLI 加上 `--no-browser`，从标准错误流识别[百炼控制台的本机授权链接](https://github.com/modelstudioai/cli/blob/v2.28.0/packages/commands/src/commands/auth/login-console.ts)，校验域名、路径和回调参数后交给系统默认浏览器。旧 CLI 不支持这个选项时沿用原来的登录命令。浏览器未弹出时，可以在 DSH 主机的终端运行 `bl auth login --console --no-browser`，在同一台机器打开终端给出的链接。请勿分享这条一次性链接。授权后点击刷新，若额度查询仍返回认证失败，卡片会继续提示登录。

Windows 用户目录含中文等非 ASCII 字符时，部分机器上的 `bl.exe 2.28.0` 即使用相对路径也会在创建配置锁时报告 `EPERM`。插件通过临时目录联接为原来的 `.bailian` 提供纯 ASCII 绝对路径，登录、状态检查和额度查询都访问原配置。每次操作结束后移除联接。已设置的 `BAILIAN_CONFIG_DIR` 优先，配置目录本身的名称含非 ASCII 字符时，只有控制台登录使用联接，查询沿用原路径，以兼容 CLI 对 OAuth 目录的检查。

系统不允许创建联接时，插件会让 CLI 直接访问原路径。如果保存凭据仍报 `EPERM`，或自定义目录末级名称含中文且 OAuth 续期失败，请检查临时目录和配置目录的权限。也可以把 `BAILIAN_CONFIG_DIR` 设为仅本人可访问的可写 ASCII 绝对路径，重启 DSH 后重新登录。新目录不会自动继承原配置。

登录最长等待 5 分钟。并发点击共用一次登录，切换来源、关闭显示或卸载插件会取消等待。凭据由 CLI 保存，插件不复制凭据文件，不把授权链接或 CLI 原始输出写入账本、日志或界面。

- 每次刷新依次执行 `usage token-plan` 与 `usage coding-plan` 两个只读子命令并合并：Token Plan 优先提供同名的 5 小时 / 周 / 月窗口，Coding Plan 补全其余窗口（`per5Hour` / `perWeek` / `perBillMonth`），另附「source」行标注实际应答的订阅与实例（如 `Coding Plan (pro) (CLI)`）。
- Token Plan 读取 `per5HourPercentage` / `per1WeekPercentage` / `per1MonthPercentage` 及对应的 `ResetTime`；Coding Plan 读取各窗口的 `percentage`（缺失时按 `usedQuota/totalQuota` 推算）。官方 CLI 返回比例值，乘以 100 后保留一位小数，例如 `0.5` 显示为 `50%`。重置时间以 epoch 毫秒转为 ISO。缺失的 Token Plan 窗口、无正额度上限的 Coding Plan 窗口不生成进度条。
- CLI 2.1.0 的 `usage token-plan` 输出会丢弃月额度字段。常规两路查询均无有效额度且 Token Plan 命令成功时，通过固定的 `console call --api zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage --data '{}'` 读取原始用量，兼容平铺字段和官方 `data` / `DataV2` 响应。正常已有额度时不追加查询。
- 单个子命令失败时以另一命令的结果作答；两者都失败时给出登录/失败提示，两者皆无有效额度时为软提示（无可识别数据不直接判定为未订阅）。与官方 CLI 档一致：不生成千问「每 1% / 满窗 Token」估算，账号总用量不写入 DSH 账本。
- 执行安全与 CLI 桥一致：固定参数、不经 shell、单命令 15 秒超时、stdout/stderr 各 1 MiB、窗口隐藏、错误不含子进程原始输出；Windows 下直接以 Node 运行包内 ESM 入口，不执行 npm 的 `.cmd` / `.ps1` 包装脚本。
- 查询间隔（1–1440 分钟）与并发合并同官方 CLI 档；回归见 `test/bailian-cli.mjs`（真实子进程、双命令合并、单边失败容错、超时/脱敏、缓存/并发/切源、账本三态与 codec），使用合成输出验证，未使用真实百炼订阅账号（`bl usage token-plan` 对未开通账号返回 `{}`）。

参考：[官方 CLI 文档](https://platform.qianwenai.com/docs/api-reference/preparation/cli#usage-summary)、[核验源码的 Token Plan 映射](https://github.com/QianWen-AI/qianwen-cli/blob/bb7f7151494f0ffaee5ecb77d40b1f979beb7005/src/services/tokenplan-service.ts)、[输出类型](https://github.com/QianWen-AI/qianwen-cli/blob/bb7f7151494f0ffaee5ecb77d40b1f979beb7005/src/types/usage.ts)。核验日期：2026-09-15。

## English

Expand **Settings → Cost → Quota → Qwen Token Plan**, enable it and select **Official CLI** as the quota source. Existing configurations keep **Local estimate**.

Install `@qianwenai/qianwen-cli` on the DSH host, run `qianwen auth login` as the same OS user, then verify `qianwen usage summary --format json`. Restart DSH after installation so it receives the updated PATH. Browser-side login alone does not configure a remote host or container.

The card first reads the current `token_plan` credits, computes used credits from total minus remaining, preserves fractional credits, and labels the result `(CLI)`. Optional add-on credits appear separately. The verified CLI maps `resetDate` from subscription `EndTime`; it is shown as subscription expiry, never a monthly reset. No account-wide totals are imported into the ledger, and this mode does not produce Qwen per-1% / full-window token estimates without a reliable billing period.

Refreshes share one child process and use the configured 1–1440 minute cache (15 by default), including failed attempts. Manual refresh retries immediately. Disabling the source or switching to local estimates cancels pending work. Errors clear the quota and provide a setup/retry hint. When summary succeeds without valid quota, the plugin reads `subscription status --format json` and accepts only active individual monthly/weekly windows. `usedPct` is already a percentage; fractional values and the explicit window reset time are preserved. Total Credits are displayed separately; missing used/remaining Credits are not inferred. Valid summaries avoid the second command, and command failures, invalid JSON and timeouts do not trigger it. An unavailable fallback still does not prove that the account is unsubscribed. Add-on-only results without a usable main subscription also show this hint. Select local estimates explicitly when needed; saved local settings remain available.

Execution uses fixed arguments without a shell, an absolute PATH entry, closed stdin, a hidden window, a 15-second timeout and 1 MiB limits for stdout/stderr. Windows npm installations run their Node entry directly. Credentials remain in the CLI's store; raw child output is never returned to the browser or saved in the ledger.

## Alibaba Cloud AccessKey (#666)

Select **Alibaba Cloud AccessKey** for a personal Token Plan on the China site. A CLI login is unnecessary. Follow the [RAM permission guide](https://help.aliyun.com/zh/model-studio/token-plan-permissions-and-usage) to grant read access to Token Plan and BSS plus the Subscribe Plan permission in Model Studio.

Enter the RAM AccessKey ID and secret on the card or set `ALIBABA_CLOUD_ACCESS_KEY_ID` and `ALIBABA_CLOUD_ACCESS_KEY_SECRET` on the DSH host. STS credentials also require `ALIBABA_CLOUD_SECURITY_TOKEN`. These settings are shared with Alibaba Cloud balance. Changing or clearing a key affects both. Use **Refresh** to obtain a temporary token from `modelstudio.cn-beijing.aliyuncs.com` and read usage from `bailian-cs.console.aliyun.com`. Secrets and temporary tokens stay out of the ledger and client snapshots.

The card shows reported percentages and reset times, plus monthly Credits when both used and total values are available. The account-wide reading is excluded from local billing and per-percent estimates. You can switch sources manually.

## Bailian CLI

The **Bailian CLI** source reads Token Plan and Coding Plan subscription quota through the official [modelstudioai/cli](https://github.com/modelstudioai/cli) (npm package `bailian-cli`, commands `bl` / `bailian`). On the DSH host, as the same OS user: `npm install -g bailian-cli`, then `bl auth login --console`. Restart DSH afterwards to refresh PATH; credentials stay in the CLI.

### Sign in from the card (#235)

After a generic quota query failure, the plugin checks `bl auth status --output json --quiet`. The button becomes **Login** only when the CLI is signed out, neither console nor OpenAPI credentials are present, or the CLI reports an authentication failure (exit code 3). OpenAPI AK/SK with quota permissions can query usage directly. A model API key alone still requires separate authorization for quota queries. A failed status check remains a query error.

Clicking **Login** runs the fixed `bl auth login --console` command and opens the authorization browser on the **DSH host**. After completion, the plugin verifies console credentials and refreshes quota; successful login and unavailable subscription quota are reported separately. For a remote host, container or headless service, sign in manually in that environment as the same OS user. The button cannot configure host credentials on a different browser machine.

On Windows the plugin requests `--no-browser` when supported, validates the console URL and loopback callback printed by the CLI, and opens the system browser. If the browser does not open, run `bl auth login --console --no-browser` on the DSH host, open the printed link on that machine and refresh quota. Keep this one-time URL private. If the quota service still rejects the session, the card continues to offer Login.

On some Windows hosts, `bl.exe 2.28.0` fails to create a lock under a non-ASCII home directory even with a relative path. A temporary directory junction gives the CLI an absolute ASCII path to the original `.bailian` for login, status checks and quota queries. The plugin removes the junction after each operation. An explicit `BAILIAN_CONFIG_DIR` takes precedence. If the final directory name itself contains non-ASCII characters, only console login uses the junction. Queries keep the original path for the CLI’s OAuth directory checks.

If junctions are blocked, the CLI uses the original path directly. If saving still fails with `EPERM`, or OAuth renewal fails with a non-ASCII final directory name, check the temp and configuration directory permissions. You can also set `BAILIAN_CONFIG_DIR` to a private, writable absolute ASCII path, restart DSH and log in again. Changing the directory does not transfer credentials.

Login waits up to five minutes. Concurrent logins share one process. Changing the source, hiding the quota display or unloading the plugin cancels pending login. The CLI manages credentials. The plugin never copies credential files or sends the authorization URL or raw output to the UI, log or ledger.

One query runs `usage token-plan` and `usage coding-plan` in sequence and merges the results: Token Plan wins shared 5-hour/week/monthly windows and Coding Plan fills missing windows, and a `source` row names the subscriptions that answered (e.g. `Coding Plan (pro) (CLI)`). Token Plan uses the flat `per5HourPercentage` / `per1WeekPercentage` / `per1MonthPercentage` fields and their reset times. Coding Plan uses nested `per5Hour` / `perWeek` / `perBillMonth` windows. CLI ratios are multiplied by 100 (0.5 becomes 50%); missing Coding Plan ratios are derived from used/total. Percentages retain one decimal, and reset times are epoch milliseconds. Missing Token Plan windows and Coding Plan windows without positive limits are skipped. When one subcommand fails the other answers; both failing shows the login/failure hint, and no recognized quota produces an actionable soft notice. If both normal responses have no valid quota and the Token Plan command succeeded, a fixed read-only console usage call recovers monthly fields stripped by CLI 2.1.0. Existing valid quota avoids this extra query; flat and official data/DataV2 envelopes are supported. Like the Official CLI source this mode creates no per-1%/full-window estimates and writes no account totals into the ledger. Execution uses the shared CLI bridge (fixed arguments, no shell, 15s timeout, 1 MiB caps, hidden window, no raw child output; Windows runs the package ESM entry directly via Node). Refresh interval and concurrency coalescing match the Official CLI source. Regression: `test/bailian-cli.mjs` with synthetic output and real child processes; no live Bailian subscription was used (`bl usage token-plan` returns `{}` for accounts without Token Plan).

Tests use synthetic output, real child processes and bilingual component callbacks. No live Qianwen subscription account was used.

Bailian source verification (2026-09-23): [Token Plan output](https://github.com/modelstudioai/cli/blob/72bc8fcce7f5ede6a5df81c1ce72d86de3f3ccd5/packages/commands/src/commands/usage/token-plan.ts), [Coding Plan output](https://github.com/modelstudioai/cli/blob/72bc8fcce7f5ede6a5df81c1ce72d86de3f3ccd5/packages/commands/src/commands/usage/coding-plan.ts), [ratio formatting](https://github.com/modelstudioai/cli/blob/72bc8fcce7f5ede6a5df81c1ce72d86de3f3ccd5/packages/commands/src/commands/usage/quota-box.ts). Tested with source-shaped fixtures and real local child processes; no live paid subscription was queried.

Login source verification (2026-10-05): [auth status](https://github.com/modelstudioai/cli/blob/8bbbbc722d70fb200641ef22b6f6d033aeae9f74/packages/commands/src/commands/auth/status.ts), [console login](https://github.com/modelstudioai/cli/blob/8bbbbc722d70fb200641ef22b6f6d033aeae9f74/packages/commands/src/commands/auth/login-console.ts), [exit codes](https://github.com/modelstudioai/cli/blob/8bbbbc722d70fb200641ef22b6f6d033aeae9f74/packages/core/src/errors/codes.ts).

#260 源码核验：[个人订阅额度映射](https://github.com/QianWen-AI/qianwen-cli/blob/054b874c985021ab4424dcf2d7e01c28aa99ad23/src/services/tokenplan-service.ts)、[订阅 JSON 输出](https://github.com/QianWen-AI/qianwen-cli/blob/054b874c985021ab4424dcf2d7e01c28aa99ad23/src/view-models/subscription/shared.ts)。新增回归覆盖 issue 中的 `0.00169%`、月／周窗口、到期与格式错误、补查失败／超时／脱敏及缓存并发；未查询真实付费订阅账号。

订阅兜底查询的默认超时为 60 秒（普通 usage summary 仍为 15 秒），用于兼容 qianwen-cli 1.10 的 30–36 秒响应。显式传入 timeoutMs 时仍覆盖两条命令。超时提示说明 CLI 响应耗时，不再直接归因于网络。
