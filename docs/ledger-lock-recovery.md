# Ledger lock recovery / 账本锁恢复

## English

### Configuration recovery after an abnormal shutdown

The ledger and its independent `ledger.json.config-bak` are written to temporary files in the same directory, flushed, and then renamed over their destinations. POSIX systems also flush the directory after replacement. The backup stores only configuration and migration markers, using the ledger's existing secret filtering; credentials remain in the DSH credential store and configuration placeholders are preserved. Usage-only updates do not rewrite an unchanged backup.

A healthy existing ledger creates or updates this backup when loaded. If the ledger is corrupt, the original `.corrupt-*` file is retained and settings are recovered from the backup. A missing ledger can also use the backup. The log reports successful restoration and the number of custom balance sources; an unreadable backup is reported and defaults are used. Usage history continues through the existing backfill mechanism. An already zeroed file from before this protection, with no backup, contains no settings to recover. See [#412](https://github.com/Han-1413141/dsh-cost-meter/issues/412).

Issue [#237](https://github.com/Han-1413141/dsh-cost-meter/issues/237) reports a startup failure with **Ledger is busy; preserving pending changes for retry**. The sidebar balance and quota widgets disappear because the cost-meter loader entry did not activate. An old lock can name a PID that now belongs to a different process; checking only whether that PID exists cannot identify the original owner.

### Update and recover

1. Update `dsh-cost-meter` in the affected Profile. Web users can run `dsh plugin --profile web add dsh-cost-meter`. Desktop users must use the application's own CLI and the `desktop` Profile; see the [Desktop guide](install-troubleshooting.md#desktop-安装与更新).
2. Restart that DSH host. For Desktop, fully exit the application including its tray process, then reopen it. The upgraded plugin recovers a proven stale lock before loading its ledger.
3. Confirm that the host logs contain `[dsh-cost-meter] 已加载` and that the Cost page and sidebar widgets return. Existing ledger amounts and history remain intact; this recovery does not reprice usage.

A previously failed loader entry is not necessarily retried when an unrelated configuration file changes. Restarting the affected host applies the installed fix; adding a dummy `balance.refreshMinutes` override is unnecessary. This plugin does not change DSH's loader/HMR retry policy.

### What changes

- Owner filenames retain their original `PID-UUID` format. Linux records the boot ID, PID namespace and process start ticks. Windows records the Node startup time in milliseconds and also reads older native timestamps.
- On macOS, the meter compares a recorded startup time with the UTC time reported by [Darwin ps](https://github.com/apple-oss-distributions/adv_cmds/blob/main/ps/print.c). A local hostname may gain or lose its `.local` suffix. For a reused PID, the previous startup time must precede the new one by more than two seconds. For a legacy v1 record with a local hostname and `identity: null`, the same margin applies to the file modification time. Desktop and Web query the process asynchronously during startup. A failed check or an incomplete record leaves the lock in place.
- On Windows a recycled PID may belong to a protected process that denies the liveness check or hides `StartTime` ([#749](https://github.com/Han-1413141/dsh-cost-meter/issues/749)). If `StartTime` is unavailable, the plugin checks [Win32_Process.CreationDate](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-process). Since [CIM timestamps](https://learn.microsoft.com/en-us/windows/win32/wmisdk/cim-datetime) have lower precision, this fallback requires the new process to have started more than two seconds after the recorded start. Both checks share a two-second timeout. Desktop and Web check asynchronously while waiting for the first snapshot.
- A lock is recovered when its process has exited, or when a comparable native identity confirms PID reuse. Linux locks with identity records from another host or PID namespace are not treated as local owners.
- Earlier versions wrote empty owner files. These are recovered only when the file predates the identified process's start, with a two-second margin for timestamp precision. The current process also has an uptime-based fallback. A lock is not expired just because it is old.
- Unknown ownership, inaccessible process information and incomplete owner writes remain locked. A genuine competing writer retains its lock. Only the identified owner file and empty lock directory are removed; the ledger is preserved.

If a genuine writer still holds the lock, let it finish and restart the affected host. If `EBUSY` persists, stop every DSH host and maintenance tool sharing that ledger. Only after confirming the original writer is gone, move `$DSH_HOME/storages/cost-meter/ledger.json.lock` aside and restart DSH. Leave `ledger.json` and its backup intact. If you cannot identify the owner, leave the lock in place. In a report, include the plugin and DSH versions, other installed plugins, the sanitized error, and lock filenames and timestamps. Remove personal paths, ledger contents and credentials.

Implementation references: [Linux process start ticks](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html), [Windows process StartTime](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.starttime).

## 简体中文

### 异常退出后的配置恢复

账本及独立的 `ledger.json.config-bak` 均先写入同目录临时文件，刷盘后再替换目标文件；POSIX 系统同时同步目录。备份只保存配置和迁移记录，沿用账本的脱敏规则，凭据仍由 DSH 凭据库保存，配置中的占位符保留。仅用量变化时不重写配置备份。

已有的正常账本加载时即建立或更新备份。账本损坏后保留原始 `.corrupt-*` 文件，并从备份恢复设置；账本缺失时同样读取备份。日志显示恢复结果及自定义余额源数量；备份也无法读取时记录错误并使用默认配置。用量历史继续由现有补录流程处理。启用此保护之前已经全零且没有备份的文件，没有可恢复的配置内容。问题来源：[#412](https://github.com/Han-1413141/dsh-cost-meter/issues/412)。

Issue [#237](https://github.com/Han-1413141/dsh-cost-meter/issues/237) 报告启动时出现 **Ledger is busy; preserving pending changes for retry**。费用插件未成功挂载，侧栏余额和额度卡片随之消失。旧锁中的 PID 可能已经被系统分配给另一个进程，仅检查 PID 是否存在不能确认原锁持有者。

### 升级与恢复

1. 更新受影响 Profile 中的 `dsh-cost-meter`。Web 用户可执行 `dsh plugin --profile web add dsh-cost-meter`。桌面端使用应用自带 CLI 和 `desktop` Profile，见 [Desktop 安装说明](install-troubleshooting.md#desktop-安装与更新)。
2. 重启该 DSH 宿主。桌面端完全退出应用（包括托盘）后重新打开。新版插件会在读取账本前回收已确认失效的锁。
3. 确认日志出现 `[dsh-cost-meter] 已加载`，费用页和侧栏卡片恢复。已有金额和历史记录保留，此过程不重新定价。

已经失败的加载器条目不一定会因无关配置文件变化而重试。重启受影响宿主即可加载已安装修复，无需添加临时 `balance.refreshMinutes` 配置。本插件不修改 DSH 加载器的热重载重试策略。

### 修复规则

- 锁文件名沿用 `PID-UUID` 格式。Linux 保存系统启动 ID、PID 命名空间和进程启动计数。Windows 以毫秒记录 Node 启动时间，兼容旧版原生时间戳。
- macOS 通过 `/bin/ps` 读取进程的 UTC 启动时间，允许本机名称增减 `.local` 后缀。当前进程的启动时间比锁内记录晚超过两秒时，才判定进程号已被复用。对于带本机名称且 `identity: null` 的旧版 v1 锁，改用文件修改时间比较，同样要求相差超过两秒。Desktop 和 Web 在启动等待期间异步查询进程。查询失败或记录不完整时保留锁。
- Windows 上，接手旧 PID 的受保护进程可能拒绝存活检查，也可能读不到 `StartTime`（[#749](https://github.com/Han-1413141/dsh-cost-meter/issues/749)）。读不到时，插件改查 [Win32_Process.CreationDate](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-process)。考虑到 [CIM 的时间精度](https://learn.microsoft.com/en-us/windows/win32/wmisdk/cim-datetime)，只有新进程比锁记录的启动时间晚超过两秒才据此回收。两种查询共用两秒超时。桌面端和 Web 端等待首次加载时异步查询。
- 进程已经退出，或原生启动身份能确认 PID 被复用时，回收旧锁。对于有身份记录的 Linux 锁，不会把其他主机或 PID 命名空间中的持有者误当成本机进程。
- 兼容旧版空锁文件。只有文件早于对应进程启动时间，并留出两秒精度余量时，才认定失效；当前进程还可用运行时长推算启动时间。锁的存放时间长短不是独立回收依据。
- 身份不明、进程信息不可读取或文件未写完整时，保留锁。真实并发写入者继续持锁。恢复只删除已确认的锁持有者文件和空锁目录，保留账本。

有进程正在写入时，等它完成后再重启受影响的宿主。如果持续出现 `EBUSY`，先退出共用此账本的所有 DSH 宿主和维护工具。确认原写入进程已退出后，才可移走 `$DSH_HOME/storages/cost-meter/ledger.json.lock` 目录并重启 DSH，保留 `ledger.json` 和备份。无法确认持锁者时请保留锁。反馈问题时请提供插件和 DSH 版本、其他已安装插件、脱敏错误，以及锁文件名和时间，隐去个人路径、账本内容和凭据。
