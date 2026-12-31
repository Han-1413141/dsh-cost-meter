# 官方余额的凭据来源

DSH 的账号登录模式使用推理令牌，它与开放平台 API Key 是不同凭据：把推理令牌当作 `Authorization: Bearer` 发给 `/user/balance` 会返回 401。旧版插件只读取模型设置指定的凭据名，在该名称被宿主进程环境覆盖时无法选用凭据库里的开放平台 Key（[#201](https://github.com/Han-1413141/dsh-cost-meter/issues/201)）。

## 概览中的项目范围

打开「设置 → 费用 → 概览」，登录了 DeepSeek 官方账号的 DSH 默认汇总全部项目。用费用卡片右上方的下拉框切换到某个项目，今日、本月和累计三张卡会一起更新。选择「本机 DSH」可查看原来的本地统计。项目选择只影响当前概览，侧栏、会话、预算和对账仍使用本机数据。

浏览器会记住上次选择。选定某个项目后，重新打开设置、刷新页面或重启 DSH 都会恢复该项目，即使列表顺序有变。切换账号或找不到原项目时，概览回到「全部项目」。这项偏好只保存范围选项或由账号和项目编号生成的摘要，不保存原始编号、项目名或登录凭据。禁用本地存储后，仍可在当前页面切换范围。

项目视图使用当前 DSH 登录账号的开放平台账单，可能包含其他工具的调用。人民币和美元分别汇总。日期按 DSH 所在电脑的时区划分，累计卡标出本次统计的起点。历史范围不完整时，累计卡显示「—」。未登录、宿主不支持或本次读取失败时，选择器标明「本机 DSH」。

宿主端通过 `deepseekAccount.getPlatformSession()` 取得当前会话，仅向 `https://platform.deepseek.com` 请求项目列表、费用和用量。请求禁止跳转。登录凭据不写入插件配置或账本，不发给界面。共享同一 DSH 的使用者可以看到项目名和费用，界面不接收 API Key 名称、编号或密钥。余额查询仍按下文的独立规则选择账号。

## 已登录的官方账号

登录官方账号后，无需另行保存 API Key。未选择其他余额账号、未配置余额专用 Key 或模型 Key 时，插件通过宿主 `deepseekAccount` 服务读取与「设置 → 账号」同源的钱包，包含充值钱包与赠送钱包，再沿用插件自身的多币种挑选规则。凭据由宿主账号服务持有并负责鉴权，余额查询不接触 token，也不直接请求 `platform.deepseek.com`。账号服务缺席或明确退出时，该来源不可用；已登录账号的查询失败会显示错误。

模型 Key 与登录账号可以属于不同账户。自动模式下，未选择其他余额账号、也未配置专用 Key 时，模型 Key 优先于登录账号钱包。

从 1.9.67 起，可在「设置 → 费用 → 概览 → 官方账户余额 → 余额来源」选择“自动（模型 Key 优先）”或“DSH 登录钱包”。默认仍为自动；选择登录钱包后，未配置专用 Key 且未手选其他余额账号时，只读取宿主登录钱包，忽略模型 Key。未登录或钱包读取失败时显示错误，不改查模型 Key。手选账号和专用余额 Key 始终优先。选择会保存到配置，重启后保留；切换时取消旧请求并重建余额对账基准。登录钱包可能与模型实际计费账户不同。

## 余额专用 API Key

从 1.7.46 起，也可以在「设置 → 费用 → 官方账户余额」的「余额专用 API Key」中填写开放平台 Key，点击「保存」，再点击「刷新余额」。密钥通过现有凭据接口写入 DSH 凭据库中的 `DEEPSEEK_BALANCE_API_KEY`，不写入插件配置、账本或安装目录，不回传到浏览器。输入框保存后清空，只显示是否配置及来源。也可以在启动 DSH 的环境中设置同名变量；来源顺序由宿主决定。已验证的 DSH 0.2.2-rc.1 和 0.2.2-rc.3 优先读取凭据文件，文件未配置该引用时再读取环境变量；旧宿主的来源顺序可能不同。

Desktop 使用相同的费用设置页与宿主凭据接口。更新时使用 Desktop 自带 CLI 的 `--profile desktop`，然后完全退出并重新打开 Desktop；[桌面端安装步骤](install-troubleshooting.md#desktop-安装与更新)包含命令来源与重装禁用状态的处理。

## 查询规则

1. 手动选择了其他余额账号时，只使用所选账号的 Key 请求 `https://api.deepseek.com/user/balance`。Key 缺失或查询失败时直接显示错误。
2. 使用默认余额账号且配置了专用 Key 时，只使用该 Key 请求官方余额，与模型的 `baseURL`、`apiKeyEnv` 及账号登录状态无关。
3. 自动模式下，未配置专用 Key，但配置了模型 API Key 时，用模型 Key 查询余额。支持 DeepSeek 官方 HTTPS 根地址、版本路径以及 `/anthropic`、`/anthropic/v1`；实际余额请求始终发往 `/user/balance`。中转或代理地址不受支持，不发送请求，也不改查登录账号的钱包。
4. 未配置显式余额 Key 时，选择登录钱包会直接经宿主账号服务查询；自动模式则在没有模型 API Key 时使用账号钱包。两种情形都不依赖模型设置是否可读。账号服务缺席或明确退出时，该来源不可用；已登录但查询失败时显示账号侧错误，自动查询按刷新间隔重试。
5. 专用 Key 返回 401 时显示认证失败及配置方法，不改用其他账户重试。自动查询遵守刷新间隔，手动刷新可立即重试。
6. 保存或清除专用 Key 会作废旧余额、取消在途请求并重新建立对账基准；不修改模型凭据。清除后按上面的顺序重新选择来源。

当前余额凭据更换、清除，以及所用模型路由的 `apiKeyEnv` 或 `baseURL` 变化，会作废余额缓存、在途响应与对账基准。无关模型配置不影响手动选择的余额账号或专用 Key。账号退出、凭据失效及账号服务替换同样会清除旧状态。插件只读取宿主公开的配置描述与生命周期事件；重新挂载时，为所有余额来源重新建立对账基准。

## 已保存的 Key 返回 401

“已配置，来源为 file”表示 DSH 凭据库里有这个值，不表示开放平台仍接受它。HTTP 401 表示当前请求的凭据未通过官方认证；仅凭状态码无法区分 Key 被撤销、保存内容不完整或凭据类型不对。重新保存相同内容不会改变服务端认证结果，最小化窗口也不会使无效 Key 恢复。

请在 DeepSeek 开放平台确认 Key 状态。旧 Key 已丢失、无法核对时，创建新 Key，保存到“余额专用 API Key”，然后点击“刷新余额”。输入框保存后清空是隐藏密钥的正常行为，不是凭据丢失。不要在 issue 中上传 Key、凭据文件或请求头。

[#502](https://github.com/Han-1413141/dsh-cost-meter/issues/502#issuecomment-6877106296) 的报告者 @7WhiteChocolate 确认换用新建 Key 后恢复。旧 Key 未保留，具体失效原因没有得到验证；本次没有把该问题归因于窗口恢复或插件更新，该次排查没有改变余额来源顺序。

## 验证

验证使用合成凭据和 HTTP 响应，覆盖真实 DSH 凭据 provider 的来源优先级、保存/清除、缓存取消、迟到响应、对账基准以及 Host/Client codec。专项回归还覆盖账号与模型 Key 的来源优先级、旧版设置接口与新版配置描述、模型路由切换、官方 Messages 地址、账号异常脱敏、刷新节流、对账基准持久化及客户端错误渲染。

## English

DSH account login uses an inference token, which is not an Open Platform API key: sending it as `Authorization: Bearer` to `/user/balance` returns 401. Older plugin versions read only the credential name named by the model settings, so a host-provided environment variable of that name could shadow a stored Open Platform key ([#201](https://github.com/Han-1413141/dsh-cost-meter/issues/201)).

**Project scope in Overview.** When signed in to DeepSeek through DSH, open **Settings → Cost → Overview** to see all projects. Use the menu above the cards on the right to filter daily, monthly and cumulative charges by project. DeepSeek charges may include calls from other tools. The cards keep currencies separate and use the host computer's time zone. The cumulative card shows its starting date, or a dash if the history is incomplete. Choose **Local DSH** to see the original totals. Sessions, budgets, the sidebar and reconciliation continue to use local figures. The overview falls back to **Local DSH** if signed out, unsupported or temporarily unavailable.

This browser remembers your last choice. If you select a project, reopening Settings, reloading the page or restarting DSH restores that project even if the list order changes. If you switch accounts or the project is no longer available, the overview falls back to **All projects**. The preference stores only the scope option or a digest of the account and project IDs. It contains no raw IDs, project names or credentials. With browser storage blocked, you can still change the scope on the current page.

The plugin calls `deepseekAccount.getPlatformSession()` on the host to request project names, charges and usage only from `https://platform.deepseek.com`. Redirects are blocked. The plugin keeps credentials out of its configuration, ledger and UI. Users sharing the same DSH instance can see project names and costs. The UI does not receive API key names, identifiers or secrets. The balance query selects its account independently.

**Signed-in official account.** No additional API key is needed. When no other balance account is selected and no dedicated or model Key is configured, the plugin reads the same wallet as **Settings → Account** (topped-up plus bonus) through the host `deepseekAccount` service, then applies its multi-currency selection. The host handles wallet authentication. The balance query never sees the token or requests `platform.deepseek.com` directly. A missing account service or an explicit sign-out makes this source unavailable. A failed query for a signed-in account produces an error.

The model Key and the signed-in account can belong to different accounts. In Auto mode, when no other balance account is selected and no dedicated key is configured, a model key takes priority over the signed-in account’s wallet.

Since 1.9.67, **Settings → Cost → Overview → Account balance → Balance source** offers **Auto (model key first)** and **DSH account wallet**. Auto remains the default. The wallet choice bypasses model credentials and never falls back to them when the wallet is unavailable. Selected balance accounts and dedicated keys still take priority. The preference survives restart; changing it cancels pending requests and resets reconciliation. The signed-in wallet may belong to a different account from the model key.

Alternatively, since 1.7.46, enter an Open Platform key in **Settings → Cost → Account balance → Balance API key**, save it, then refresh the balance. DSH stores it as `DEEPSEEK_BALANCE_API_KEY`; the plugin never stores it in its config or ledger, or returns it to the browser. The same environment variable is supported under the host's normal credential priority rules.

In Auto mode, query priority is **manually selected balance account → dedicated Key → model Key → signed-in account**. A manually selected account or dedicated Key uses the fixed official HTTPS balance endpoint. A missing or invalid selected Key produces an error. Model settings support the official root, version paths, `/anthropic`, and `/anthropic/v1`. Balance requests use `https://api.deepseek.com/user/balance`. A relay or proxy `baseURL` produces an unsupported-endpoint error without sending the Key or querying the signed-in wallet. Account-query failures remain visible, and automatic retries follow the refresh interval. Saving or clearing the dedicated Key leaves model credentials intact. Account-login inference tokens cannot query the Open Platform balance endpoint directly.

Changes to the active balance credential or its model route (`apiKeyEnv` or `baseURL`) invalidate cached and in-flight balances and clear reconciliation baselines. Unrelated model changes leave manually selected accounts and dedicated Keys unchanged. Account sign-out, expiry, and account-service replacement also clear old state. The plugin reads public configuration descriptions and lifecycle events. Every balance source establishes a new reconciliation baseline when the plugin mounts again.

When no model API key is resolved, an unavailable model settings service does not block the signed-in account wallet. Manual refresh retries an unavailable route; a resolved model Key still requires a verified official endpoint.

**A stored key returns HTTP 401.** “Configured, source: file” only confirms that DSH has a stored value. HTTP 401 means that the official API rejected the credential; the status alone cannot distinguish a revoked key, an incomplete value or the wrong credential type. Check the key in the DeepSeek Open Platform. If the old value is unavailable, create a new key, save it as the dedicated balance key and refresh. Clearing the input after saving hides the secret; it does not delete the stored credential. Never post keys, credential files or request headers in an issue. In [#502](https://github.com/Han-1413141/dsh-cost-meter/issues/502#issuecomment-6877106296), @7WhiteChocolate confirmed that a new key restored the balance. The reason the old key stopped working was not established.
