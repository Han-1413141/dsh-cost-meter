# CLIProxyAPI、Antigravity-Manager 网关额度与 WorkBuddy 积分

## 中文

在“费用 → 额度”添加 CLIProxyAPI 来源，填写网关地址与 Management Key，即可按账号查看 Antigravity、Claude、Codex、Kimi、xAI 的可用额度窗口及重置时间。WorkBuddy 插件来源显示总积分、已用、剩余和套餐周期。

![网关账号额度](images/gateway.png)

Management Key 存入 DSH 凭据库，账号邮箱在界面脱敏。非本机来源需要配置 `allowedHosts`；局域网 HTTP 还需启用 `allowInsecureHttp`。请求不跟随重定向。

网关查询使用固定管理路径 `/v0/management/auth-files`、`/v0/management/api-call`、`/v0/management/plugins/workbuddy/credits`，只读取额度，不发送模型调用或执行积分消费操作。

勾选“只显示 Gemini 额度”可筛选该来源的 Antigravity 分组。WorkBuddy2API 与 dsh-xdpool 配置见[自定义余额](custom-balance-sources.md)。[CLIProxyAPI 项目](https://github.com/router-for-me/CLIProxyAPI)

### Antigravity ACP（`dsh-bundle-antigravity-acp`）

在「费用 → 额度」选择「添加 Antigravity ACP」，保存后即可按账号在侧栏和设置页查看通过官方 `agy` CLI 接入的 Antigravity 额度窗口、计数型余量及重置时间。勾选「只显示 Gemini 额度」可隐藏第三方模型分组。

本来源仅在宿主进程内只读调用 `dsh-bundle-antigravity-acp` 注册的 `antigravity` 服务（`listAccounts` / `readQuota`），复用其官方 `agy usage --json` 路径与缓存，不直连 Google 接口，也不读取任何凭据文件。最多展示 16 个账号，当前账号排在首位，邮箱自动脱敏。

### Antigravity-Manager

在“费用 → 额度”选择“添加 Antigravity-Manager”。同一台机器上的默认地址为 `http://127.0.0.1:8045`。使用远程实例时，填写实例地址并把主机及端口加入凭据白名单。保存来源后，展开卡片，点“编辑凭据”填写 Manager 的管理密码。如果 Manager 没有单独设置管理密码，使用它的代理 API Key。启用卡片后即可刷新。

插件通过 `GET /api/accounts` 读取 Manager 已缓存的额度，优先显示分组窗口，旧版响应按模型显示。账号卡片包含额度百分比和上游提供的重置时间，可在侧栏切换账号。停用账号和停用代理的账号会跳过。最多展示 16 个账号，当前账号排在首位。[上游接口实现](https://github.com/lbjlaq/Antigravity-Manager/blob/9b6dfc107df6076f114ad2bb516ba54c69aea784/src-tauri/src/proxy/server.rs)

### Magpie 网关

在「费用 → 额度」添加并启用 Magpie 网关。已配置 `dsh-magpie-connector` 时，地址留空会使用连接器的第一条有地址的线路及其凭据。手动指定线路时，填写完整地址（例如 `https://magpie.abworks.cn/v1`），并将远程主机及端口加入白名单。保存后可在卡片的「编辑凭据」中填写该地址的 Key，也可沿用连接器中地址完全相同的线路凭据。使用非本机 HTTP 地址时还须勾选允许明文 HTTP。Cloudflare Access 线路使用连接器中已保存的 Access 凭据并要求 HTTPS。

插件通过 `GET <地址>/magpie/quotas/cards` 读取该 Key 可见的全部卡片，按 `provider` 自动分组：每个 provider 或账号一张卡片，显示各窗口（如 5 小时、周、月）的已用百分比、上游给出的重置时间、套餐名与剩余额度。无需预先把提供商名单写死，网关新增上游后会自动出现；没有窗口和余额数据的卡片标记为未知。在「显示的额度账号」勾选要展示的账号，最多同时显示 16 张卡片。取消勾选可隐藏免费模型，「全部显示」可恢复。账号名称已脱敏。

勾选「合并同一供应商的账号积分」后，插件按网关返回的 `provider` 分别汇总已勾选账号。例如，两个 Trae 账号和三个 WorkBuddy 账号会显示为两张积分卡片。余额、令牌数和时间窗口仍在各自的账号卡片中显示，不计入积分。不同供应商即使账号同名也分开显示。只想合并 WorkBuddy 时，保留原来的「合并 WorkBuddy 账号积分」即可。若某个账号查询出错，或无法确认同一供应商下所有账号的剩余积分，该供应商仍按账号显示。

在「额度显示」选择「只显示剩余总积分」，每张有明确积分总数的卡片就只显示一行剩余值。例如已用 3855.59 / 3892 时，只显示剩余 36.41。此选项可单独使用，也可配合合并账号。上游已提供总积分时，套餐积分和额外积分不会再相加。切回原先的显示方式可恢复明细和排序。请求只读且不跟随重定向。

## English

Add a CLIProxyAPI source under Cost → Quotas with the gateway URL and Management Key. Cards show available quota windows and reset times for Antigravity, Claude, Codex, Kimi and xAI accounts. WorkBuddy sources show total, used and remaining credits plus package periods.

The key is stored through DSH credentials, and account emails are masked. Non-loopback sources require `allowedHosts`; LAN HTTP also requires `allowInsecureHttp`. Requests do not follow redirects.

Queries use the fixed management routes `/v0/management/auth-files`, `/v0/management/api-call` and `/v0/management/plugins/workbuddy/credits`. They read quotas without model calls or credit-consumption operations.

“Show Gemini quotas only” filters Antigravity groups within that source. See [custom balances](custom-balance-sources.en.md) for WorkBuddy2API and dsh-xdpool configuration.

### Antigravity ACP (`dsh-bundle-antigravity-acp`)

Under **Cost → Quotas**, select **Add Antigravity ACP** and save to view per-account quota windows, count-based remainders and reset times from `dsh-bundle-antigravity-acp` in the sidebar and Settings. Enable **Show Gemini quotas only** to filter out non-Gemini groups.

This source reads exclusively from the sibling Host Cordis service (`antigravity`, via `listAccounts` / `readQuota`), reusing its official `agy usage --json` path and cache without direct Google HTTP calls or credential access. Up to 16 accounts are shown, starting with the active account, with email labels masked.

### Antigravity-Manager

Under **Cost → Quotas**, select **Add Antigravity-Manager**. The default address is `http://127.0.0.1:8045`. For a remote instance, enter its origin and add its host and port to the credential allowlist. After saving the source, expand its card and use **Edit credential** to enter the Manager admin password. If no separate password is configured, use the Manager proxy API key. Enable the source and refresh.

The plugin reads cached quotas with `GET /api/accounts`. Cards show grouped windows or per-model quotas from older versions, with reset times when available. The sidebar account selector lists up to 16 enabled proxy accounts, starting with the current account. [Upstream implementation](https://github.com/lbjlaq/Antigravity-Manager/blob/9b6dfc107df6076f114ad2bb516ba54c69aea784/src-tauri/src/proxy/server.rs)

### Magpie gateway

Under **Cost → Quotas**, add and enable a Magpie gateway. Leave the address blank to use the first configured address and its credentials from `dsh-magpie-connector`. For a specific gateway, enter its full address (for example, `https://magpie.abworks.cn/v1`) and allowlist its remote host and port. Save the source and use **Edit credential** to enter its key, or reuse the connector credentials for an exact address match. Non-loopback HTTP also requires enabling insecure HTTP. Cloudflare Access lines require HTTPS and the Access credentials configured in the connector.

The plugin reads every card the key can see from `GET <address>/magpie/quotas/cards` and groups them by `provider`: one card per provider or account, showing the used percentage of each window (5-hour, weekly, monthly and so on), the upstream reset time, the plan name and remaining credits. No provider list has to be hard-coded — new upstreams appear automatically once the gateway reports them, and cards without readings or balances are marked unknown. Under **Visible quota accounts**, select the accounts to show. Up to 16 cards are displayed. Deselect a free-model card to hide it or choose **Show all** to restore the list. Account labels are masked.

Select **Combine account credits by provider** to group selected accounts by the exact `provider` returned by Magpie. For example, two Trae accounts and three WorkBuddy accounts produce two cards showing credit totals. Monetary balances, token counts and time windows stay on their individual account cards and do not count as credits. Matching account names across providers stay separate. To combine only WorkBuddy accounts, keep the previous **Combine WorkBuddy account credits** setting. If any selected account has an error or lacks a reliable credit count, the accounts for that provider stay separate.

Under **Quota display**, choose **Total remaining credits only** to show a single remaining amount on each card with a known credit total. For example, 3,855.59 used out of 3,892 leaves 36.41 credits. This works with individual and combined accounts. An upstream total already includes the plan and extra credits, so they are never added twice. Switching back restores the previous breakdown and order. Requests are read-only and do not follow redirects.
