# SCNet 账号用量与外部控制台额度快照

## 直接查看账号用量

从 1.9.127 起，在同一 DSH 配置中启用并登录 [dsh-scnet-plan](https://github.com/Ronnie-Young/dsh-scnet-plan)，开启其 `get_scnet_plan` 工具，再在「费用 → 额度 → SCNet」勾选「通过 dsh-scnet-plan 查询账号用量」。默认关闭。请确认登录账号与需要查询的主账号一致。此方式只读取该工具返回的控制台额度，不复制登录凭据，不把控制台用量累加到本地账本。副账号仍按各自渠道估算。

手动刷新会重新调用工具，对方可能复用其缓存。未登录、工具不可用、套餐失效、读数过期或返回公开套餐目录时，卡片会显示原因，并尝试读取外部文件。可在 [SCNet 控制台](https://www.scnet.cn/ui/console/index.html#/llm/token-plan)核对。

## 外部快照

未采用上述账号读数时，插件读取当前账本目录下的 `scnet_official.json`，通常为 `$DSH_HOME/storages/cost-meter/scnet_official.json`。缺失或无效时继续使用本地账本估算。此功能只影响 SCNet 额度显示，不修改账本用量、费用、订阅配置或其他提供商的统计。

外部采集器需要由用户另外提供。本插件不登录 SCNet 控制台、不采集浏览器 Cookie，也不负责自动生成此文件。文件名沿用 PR #114；本地 JSON 无法证明数据来自官方，所以界面标记为“外部控制台快照”，并保留采集时间。

## 数据格式

以下数值仅用于说明格式，不代表当前账号数据。接入时必须使用真实采集值和采集时间。

```json
{
  "used": 24338.72,
  "total": 60000,
  "fetchedAt": "2026-09-08T12:00:00Z",
  "resetsAt": "2026-10-01T00:00:00+08:00"
}
```

| 字段 | 约束 |
| --- | --- |
| `used` | 必填 JSON 数字，有限且 ≥ 0。超过总额时保留真实数值，进度条最高 100%。 |
| `total` | 必填 JSON 数字，有限且 > 0。有效快照中的总额优先于本地估算配置。 |
| `fetchedAt` | 必填采集时间，ISO 时间需显式携带 `Z` 或时区偏移；也接受 Unix 毫秒数。兼容 `at` 别名，两个字段都有时优先 `fetchedAt`。不能使用文件修改时间或每次读取时的当前时间替代。 |
| `resetsAt` | 可选，已知的真实重置时间，格式同上。缺失或空字符串时不显示重置时间；不能把采集时间填在这里。 |

数值字符串、`null`、布尔值、非有限数值、损坏 JSON 和大于 16 KiB 的文件不会被采用。文件不需要包含 API Key、Cookie、账号身份等数据。

## 有效期、刷新与回退

- 采集时间不能晚于当前时间，也不能超过 24 小时；采集器应按实际需要更频繁更新。24 小时是本插件接受外部快照的最长时限，不是官方数据的实时性保证。
- 如果提供 `resetsAt`，时间必须晚于采集时间和当前时间，到期立即回退。
- 如果没有 `resetsAt`，插件按配置的订阅起始日（留空为自然月）检查采集时刻与当前时刻是否在同一周期；跨周期回退，界面仍不推算或展示官方重置时间。
- 在文件回退路径中，每次组装状态或点击刷新都会重读已有文件，不会触发外部采集器或延长采集时间。
- 快照缺失、不可读、损坏、过期或跨周期时使用 `Credits (est.)` 本地估算。插件识别 `scnet`、`scnet-tp`、`scnet-tokenplan`、`scnet-token-plan` 及带 `llm-` 前缀的渠道，忽略大小写。明确按 API 计费和已归属其他套餐的调用不计入。
- 对 DSH 中使用 [SCNet 官方模型地址](https://www.scnet.cn/help/docs/mainsite/maas/tools/deepseek-harness.html)的渠道，插件在宿主内读取相应凭据引用，辨别套餐专属 Key 和按量 Key。只缓存渠道分类，不保存或向界面发送密钥。不同套餐 Key 需要分别绑定。同一个渠道更换账号后，旧账本无法按 Key 拆分，请以控制台读数为准。
- 使用专用自定义渠道时，先在 DSH 中使用一次，再展开额度卡选择「SCNet 主账号的自定义渠道」。取消选择可恢复自动识别。一个渠道下不同模型使用不同套餐时，在「用量 → 按模型统计 → 费用排行」为对应模型指定套餐。相同模型名本身不能证明套餐归属。
- 本地估算仅覆盖当前账本。本期没有匹配用量时显示「—」，账号或快照确认零用量时显示 0。若有模型缺少[分项抵扣率](https://www.scnet.cn/help/docs/mainsite/maas/plans/faq.html)，额度卡会说明已知部分，隐藏月度总占比。
- 快照文件应属于当前使用的 SCNet 账号和套餐。切换账号、套餐或订阅周期时同时替换或移除旧快照，插件不从文件内容鉴别账号归属。

建议采集器先将完整 JSON 写入同目录临时文件，再通过原子重命名替换 `scnet_official.json`，避免读到写入一半的内容。无效文件不会破坏账本，也不会使整个费用面板读取失败。

## English

As of 1.9.127, the optional “Read account usage from dsh-scnet-plan” setting uses the signed-in plugin’s `get_scnet_plan` tool for the primary account. Check the account in that plugin. Its own cache may apply. Failed reads fall back to the file below and then to local estimates. Extra accounts remain local.

The plugin supports an external SCNet console snapshot at `$DSH_HOME/storages/cost-meter/scnet_official.json`, next to the active ledger. A valid snapshot overrides only the SCNet quota display; it does not add external usage to the local ledger or billing totals. The user supplies the collector separately. The plugin does not log in to the console or collect cookies, and labels the source as an **external console snapshot** rather than a live verified API response.

The example above is illustrative. Replace it with actual values: `used` and `total` must be finite JSON numbers (`used >= 0`, `total > 0`); `fetchedAt` is the capture time, as timezone-qualified ISO text or Unix milliseconds. Legacy `at` is accepted when `fetchedAt` is absent. Optional `resetsAt` is the actual reset time, never the capture time. Preserve the capture timestamp on repeated reads. Missing reset times remain undisplayed.

Files must be regular files of at most 16 KiB. Future timestamps and captures older than 24 hours are rejected. Explicit reset times must be in the future; otherwise the capture must belong to the current configured subscription period. Missing, unreadable, malformed, expired or out-of-period snapshots fall back to the existing local `Credits (est.)` estimate. The configured credit limit continues to control that fallback. A manual refresh rereads the file without running the external collector. Use a temporary file and an atomic rename when updating. Replace/remove the snapshot when switching accounts or plans; the plugin cannot verify account ownership from this file. No credentials are required in the snapshot.

For official endpoints, the host checks the configured credential type locally. Only route classifications are cached. Bind distinct subscription keys to separate accounts. A dash indicates missing usage, while a confirmed zero remains zero. Local estimates recognize `scnet`, `scnet-tp`, `scnet-tokenplan`, `scnet-token-plan` and their `llm-` prefixes, case insensitive. For a dedicated custom provider, use it in DSH first and select it on the SCNet quota card. Clear the selection to remove the binding. For a shared provider, assign individual models to their subscription under Usage. Explicit API calls and other subscriptions are excluded. If a model lacks a [rate](https://www.scnet.cn/help/docs/mainsite/maas/plans/faq.html), the card labels any known subtotal and hides the total percentage. External snapshots are independent of these filters.
