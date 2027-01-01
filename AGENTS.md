# AGENTS.md — 给 AI 助手的仓库须知

## UI 整齐度与回归验收

- 任何涉及 UI 的改动都要保证布局整齐。先确定同一行的文字基线、同一列的左右边缘和行间距。数值变长、某项隐藏或内容换行时，标题要跟随主值，不能悬在两行之间，也不能出现重叠、截字或异常空白。
- 用构建后的实际界面检查受影响的布局和设置预览。至少看常用宽度和窄宽度，覆盖深浅主题、长数字、缺少数据和相关开关组合。侧栏需检查 220、280、320 像素，尤其是开启同行后余额可见、隐藏和恢复的情况。预览用当前数据与实际界面对照，另检查示例数据。
- 修复对齐问题时，先用原报告的组合复现，再补浏览器回归，量取标签、金额和辅助文字的位置，检查换行及边界，并人工看截图。仅验证外框未溢出或文字存在无法证明内容对齐。参见 [#804](https://github.com/Han-1413141/dsh-cost-meter/issues/804)。

## Issue 与 PR 贡献署名

- 修复或实现他人提出的 issue、讨论或代码建议时，在 PR 正文注明其 GitHub 账号、原始链接和具体贡献；不能只写 `Fixes #编号`。
- 按实际情况区分问题报告、需求建议、复现、定位和代码贡献，不虚构署名或贡献。
- **有新贡献者就同步到 README 首页**。合入 PR 时核对 GitHub 关联的提交作者，包括机器人。运行 `npm run contributors:update`，将个人头像、机器人名称和各自的主页链接同步到 `README.md`、`README.zh-CN.md` 和 `README.en.md`。保留顶部入口，机器人单列。
- 准备合并的 PR 或 GitHub 统计尚未更新时，运行 `npm run contributors:update -- --pr 816`（换成实际编号，可重复指定 `--pr`）。核对变更并用相同参数运行 `npm run contributors:check`，随相应改动一并提交。发版前再核对一次。遇到账号消失或提交未关联 GitHub 账号时，先查原始记录，避免漏署名、猜测身份或误删。

## npm 发布令牌的位置

- npm 发布令牌存放在 **Windows 用户级环境变量 `NPM_TOKEN`** 中（经 `setx` 持久化于注册表 `HKCU\Environment\NPM_TOKEN`；新开终端 / 登录会话自动可用）。
- `%USERPROFILE%\.npmrc` 已配置为引用该变量：

  ```ini
  //registry.npmjs.org/:_authToken=${NPM_TOKEN}
  ```

- 因此发布时**无需再传任何凭据**；在已打开的旧终端里若读不到该变量，重启终端即可。
- npm 账号：`smallsun`（`npm whoami` 可自检）。

## npm 发布流程（dsh-cost-meter）

仅在用户授权发版时执行。先确认目标分支、工作树、远端提交、标签和 npm 已发布版本，保留已有的本地改动。

1. 按下方约定更新版本与发布说明，完成构建、测试及评审。在干净的发布分支上运行 `npm run release:npm`，检查文件清单、完整提交号和 SHA-512。默认只在临时目录打包。
2. 合入 master 后，在与官方仓库同步的干净 master 上运行 `node scripts/release.mjs --dry` 核对版本引用。按仓库流程推送对应标签并发布 GitHub Release。对最终提交重新运行 npm 预检，合并提交的 SHA 与分支可能不同。GitHub Release 与 npm 分别验收。
3. 用 `npm run release:npm -- --publish` 发布。脚本要求官方仓库 master、版本标签和当前提交一致，并检查 npm 账号。只上传在临时副本中写入并校验过 `gitHead` 的同一个压缩包。不要从源码目录直接 `npm publish`，也不要用 `--ignore-scripts` 绕过拦截或自行上传普通 `npm pack` 生成的包。
4. 以 npm 读回的版本、`gitHead`、`dist.integrity` 和 `latest` 为准。注册表可能延迟数分钟可见。超时、断线或状态不明时，在原发布提交、相同 npm 版本下运行 `npm run release:npm -- --verify` 只读复查。已存在的版本即使缺字段也不重发。
5. 认证失败时用 `-not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable('NPM_TOKEN','User'))` 只检查是否配置，再核对 `npm whoami` 与包权限。通过安全的凭据管理方式更新令牌，避免写入命令行、日志或历史记录。

## 版本号约定（用户要求，2026-10-18 起）

- 发版默认**只递增补丁号（第三位）**：如 `1.8.36 → 1.8.37`、`1.9.0 → 1.9.1`。新增功能、新插件适配、UI 改动等一律按补丁号发布。
- **不要**默认升次版本号（`1.x.0`）或主版本号（`2.0.0`）；只有用户明确要求，或存在无法向后兼容的破坏性变更（且已先询问用户）时才升位。
- 对齐 `package.json`、`install.ps1`、`README.md`、`README.zh-CN.md` 和 `README.en.md` 中的版本号，同步更新 `CHANGELOG.md` 与 `docs/UPDATE-HISTORY.md`。
- 参考：v1.9.0（多插件兼容大更新）是此约定之前发布的最后一例大版本；此后不再主动升次/主版本号。

## DSH 宿主兼容范围

- 从 v1.9.114 起，默认允许安装到新发布的 DSH 正式版和预发布版。`engines.dsh`、两处兼容声明和宿主 peer 依赖保留最低版本，不设上限。
- 用 `dshReleases` 单独记录实际验证过的版本。更新宿主测试矩阵时，保留对未来版本的安装检查。

## 安全约定

- **绝对不要**把令牌明文写入仓库文件、issue、PR、评论或命令输出——本仓库是公开的；
- 只允许记录指针位置（即本文件），令牌值只存在于用户环境变量中。
