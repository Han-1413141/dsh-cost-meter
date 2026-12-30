# MiniMax Token Plan 查询域名

接口明确返回 `current_weekly_status: 3` 时，周额度显示 **∞（无限制）**。缺失窗口或查询失败不会被视为无限量。展开的侧栏卡片直接显示 **5h 重置倒计时**，每分钟更新，不发起网络请求；悬停或键盘聚焦可查看具体重置时间和当前倒计时，收起的侧栏也保留此提示。倒计时需要接口返回重置时间；无限量窗口不参与每 1% 额度估计。

在「设置 → 费用 → 额度」展开 **MiniMax Token Plan**，编辑「查询域名（HTTPS）」。配置会随账本保存，更新插件后保留。

- **留空时**，默认账号优先使用通用凭据 `MINIMAX_API_KEY`。通用凭据和命名账号先查询 `https://api.minimaxi.com/v1/token_plan/remains`，再按需尝试 `www.minimax.io`、`www.minimax.cn`、`www.minimaxi.com` 和备用路径，包括国内 API 的 `/backend/account/token_plan/remains_percent`。若默认账号只有 `MINIMAX_CN_API_KEY`，则从 `api.minimax.cn` 开始，仅尝试国内官方站点。
- **使用国内模型路由时**，默认账号可填写 `https://api.minimax.cn`。该地址和 `https://www.minimax.cn`、`https://api.minimaxi.com`、`https://www.minimaxi.com` 优先使用国内凭据，缺少时才使用通用凭据。国际站及其他自定义地址不会使用国内凭据。国内凭据由 DSH 管理，插件内可单独管理通用凭据。命名账号只使用自己的密钥。
- **手动填写时**，可使用 `https://api.minimaxi.com` 或可信代理的 `https://quota.example:8443`。填写完整 HTTPS 地址，只含主机和可选端口。尾部 `/` 会去掉。不能填写 API 路径、账号密码、查询参数或片段。
- 手动模式仅尝试所填域名上的 `/v1/token_plan/remains` 和旧版 `/v1/api/openplatform/coding_plan/remains`。请求失败不会切换其他域名；清空输入框可恢复自动模式。
- **MiniMax Key 会发送到填写的域名**，请只使用你信任的服务。插件拒绝重定向；代理需返回 MiniMax 兼容的 JSON 用量响应。若部署环境另有出站域名限制，需在该环境中放行自定义域名。

对应配置字段：

```json
{
  "codingPlans": {
    "minimax": {
      "enabled": true,
      "baseUrl": "https://api.minimaxi.com"
    }
  }
}
```

修改域名后，下次查询使用新地址，旧缓存失效，在途旧请求被取消。关闭此来源或关闭显示也会取消请求。配置补丁中的非法地址会被拒绝；从磁盘读取到非法地址时禁用该来源，避免误向默认站点发送 Key。

如果看到错误码 `1004`、`1016` 或 `2049`，请核对订阅密钥和所属站点。国内站和国际站的密钥不互通。若同时提示部分域名无法连接，请先检查网络，或手动填写对应站点可访问的查询域名。

## English

When the MiniMax response explicitly reports `current_weekly_status: 3`, the weekly window displays **∞ (Unlimited)**. An absent window or a failed query is never treated as unlimited. The expanded sidebar card shows the **5h reset countdown**, updated every minute without a network request; hover or keyboard focus shows the reset timestamp and current countdown, including in the collapsed rail. Countdown display requires the API to return a reset time. Unlimited windows are excluded from per-1% quota estimates.

Open **Settings → Cost → Quota → MiniMax Token Plan** and edit **Quota origin (HTTPS)**. The setting persists in the ledger across plugin updates.

- With a blank origin, the default account prefers `MINIMAX_API_KEY`. Generic keys and named accounts start at `https://api.minimaxi.com/v1/token_plan/remains`. Fallbacks include `www.minimax.io`, `www.minimax.cn`, `www.minimaxi.com` and the mainland API's `/backend/account/token_plan/remains_percent` path. If only `MINIMAX_CN_API_KEY` is available, the default account starts at `api.minimax.cn` and stays on official mainland sites.
- On the default account, `https://api.minimax.cn`, `https://www.minimax.cn`, `https://api.minimaxi.com` and `https://www.minimaxi.com` prefer the mainland key when present. International and other custom origins never use it. DSH manages the mainland key. The plugin provides a separate editor for the generic key. Named accounts use only their own keys.
- Set a complete HTTPS origin, such as `https://api.minimaxi.com` or a trusted proxy at `https://quota.example:8443`. Omit the API path, credentials, query and fragment. A trailing slash is removed.
- Explicit origins use only `/v1/token_plan/remains` and `/v1/api/openplatform/coding_plan/remains` on that origin. Failures never fall back to another origin. Clear the field to restore automatic selection.
- **Your MiniMax Key is sent to the configured origin.** Use a trusted service returning MiniMax-compatible quota JSON. Redirects are refused. Environments with additional outbound restrictions must allow the custom origin separately.
- Changing the origin invalidates cached quota and cancels the old request; late results cannot overwrite the new source. Invalid updates are rejected. Invalid persisted origins disable the source.

For errors `1004`, `1016` or `2049`, check that the subscription key matches the mainland China or international site. If the message also lists unreachable origins, check connectivity or set `codingPlans.minimax.baseUrl` to a reachable origin for that site.
