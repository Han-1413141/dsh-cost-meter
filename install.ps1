#Requires -Version 5.1
<#
.SYNOPSIS
  dsh-cost-meter 一键安装 / 更新脚本(DeepSeek Harness 插件)。

.DESCRIPTION
  无需克隆仓库:经 dsh plugin 把插件装进指定 Profile，默认 web。
  Desktop 使用自带的 dsh 命令和 pnpm；先启动一次并完全退出 Desktop，再传入 -Profile desktop。
  Desktop 默认安装与 $PinnedRev 对应的 npm 正式版；其他 Profile 固定到发布 tag。
  需要装其它 rev 时用 -Rev 参数覆盖(如 CI 冒烟装被测提交):
   - git 源固定到 tag:  github:Han-1413141/dsh-cost-meter#v1.9.100
   - 无 git 时用 tag 打包直链(内容与 tag 一一对应)
   - pnpm 固定版本:     11.21.0(corepack prepare / npm i -g pnpm@11.21.0)
  已安装时重跑本脚本即可对齐到当前脚本固定的版本。

  一键用法(复制整行到 PowerShell 粘贴回车;先审阅再运行):
    irm https://raw.githubusercontent.com/Han-1413141/dsh-cost-meter/v1.9.100/install.ps1 | iex

  手动用法(先下载本文件审阅):
    powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Profile desktop
#>
[CmdletBinding()]
param(
  [string]$Profile = 'web',
  # 安装 rev 覆盖(固定 tag 或 commit SHA)。缺省用脚本内固定发布 tag;
  # CI 冒烟用它安装被测提交(发版链刚合入、固定 tag 尚未推送的窗口期)。
  [string]$Rev = ''
)

$ErrorActionPreference = 'Stop'

$Package      = 'dsh-cost-meter'
$Owner        = 'Han-1413141'
$Repo         = 'dsh-cost-meter'
$PinnedRev    = 'v1.9.100'   # 固定发布 tag:发布新版本时同步更新此值与 README 中的安装行
$InstallRev   = if ($Rev) { $Rev } else { $PinnedRev }
$PnpmVersion  = '11.21.0'   # 固定 pnpm 版本,保证安装链可复现
$GitSpec = "github:$Owner/$Repo#$InstallRev"
$TarSpec = "https://github.com/$Owner/$Repo/archive/$InstallRev.tar.gz"

function Info([string]$msg) { Write-Host "[$Package] $msg" -ForegroundColor Cyan }
function Ok([string]$msg)   { Write-Host "[$Package] $msg" -ForegroundColor Green }
function Fail([string]$msg) { Write-Host "[$Package] $msg" -ForegroundColor Red; throw $msg }
function Has([string]$name) { return $null -ne (Get-Command $name -ErrorAction SilentlyContinue) }

Info "开始安装 $Package ..."
$restartHint = if ($Profile -eq 'desktop') { '完全退出并重新打开 DeepSeek Harness Desktop' } else { "重启 dsh --profile $Profile" }
$verifyHint = if ($Profile -eq 'desktop') { '打开 Desktop 的设置 → 费用，确认费用面板出现' } else { "dsh --profile $Profile --dump-config | findstr $Package" }

# 0. 前置:DeepSeek Harness
if (-not (Has 'dsh')) {
  if ($Profile -eq 'desktop') {
    Fail '未找到 Desktop 的 dsh 命令。请先在 DeepSeek Harness Desktop 中安装 dsh 命令，再重新打开终端。'
  }
  Fail "未找到 dsh 命令。请先安装 DeepSeek Harness:`n  npm install -g @deepseek-ai/dsh   (需要 Node.js >= 20)"
}
if ($Profile -eq 'desktop') {
  Info 'Desktop 安装请使用应用自带的 dsh 命令；首次启动过应用后，完全退出 Desktop 再安装。'
}

# 1. 前置:pnpm(dsh plugin 底层转发给 pnpm;版本固定,保证可复现)
if ($Profile -ne 'desktop' -and -not (Has 'pnpm')) {
  if (Has 'corepack') {
    Info "pnpm 不在 PATH 上,尝试 corepack 激活固定版本 pnpm@$PnpmVersion ..."
    $env:COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { corepack prepare "pnpm@$PnpmVersion" --activate 2>&1 | Out-Null } finally { $ErrorActionPreference = $prevEap }
  }
  if (-not (Has 'pnpm')) {
    Info "corepack 不可用,改用 npm 全局安装固定版本 pnpm@$PnpmVersion ..."
    npm install -g "pnpm@$PnpmVersion" | Out-Null
  }
  if (-not (Has 'pnpm')) {
    Fail "pnpm 安装失败,请手动执行 npm install -g pnpm@$PnpmVersion 后重试"
  }
  Ok "pnpm 就绪: $((Get-Command pnpm).Source)"
}

# 2. Desktop 正式版使用明确的 npm 包名，重复安装仍能被宿主管理器识别。
# 显式 -Rev 和其他 Profile 保留 Git / tarball 来源，供固定提交验证使用。
$useGit = Has 'git'
if (-not $useGit -and ($Profile -ne 'desktop' -or $Rev)) {
  Info "未检测到 git,改用 GitHub 发布包($InstallRev 打包直链)安装"
}
$spec = if ($Profile -eq 'desktop' -and -not $Rev) { "$Package@$($PinnedRev.TrimStart('v'))" } elseif ($useGit) { $GitSpec } else { $TarSpec }

# 3. 探测是否已装(profile 的 dependencies 里已有本包)
$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$profileManifest = Join-Path $dshHome "profiles\$Profile\package.json"
$installed = $false
$devLink = $null
if (Test-Path $profileManifest) {
  try {
    $manifest = Get-Content $profileManifest -Raw | ConvertFrom-Json
  } catch {
    Fail "profile 清单解析失败: $profileManifest"
  }
  if ($manifest.dependencies) {
    $dep = $manifest.dependencies.PSObject.Properties | Where-Object { $_.Name -eq $Package }
    if ($dep) {
      $installed = $true
      # link: 指向本地目录的开发安装:直接跑仓库代码,重新 add 固定版会要求
      # 跨盘 symlink(Windows 非管理员 EPERM),跳过对齐并提示重启即可。
      if ($dep.Value -is [string] -and $dep.Value.StartsWith('link:')) { $devLink = $dep.Value }
    }
  }
}
if ($devLink) {
  Ok @"
检测到开发模式安装:dependencies 里 $Package = $devLink(link: 指向本地目录)。
本脚本面向最终用户(从 GitHub 固定 tag 安装),已跳过版本对齐以免破坏 link: 结构。
  - 本地目录就是运行代码:git pull / 切换分支后，$restartHint 即生效
  - 如需改为正式固定版安装:先执行  dsh plugin --profile $Profile remove $Package,再重跑本脚本
"@
  exit 0
}

# 4. 安装或更新(更新 = 按本脚本固定的 $InstallRev 重新 add,保证只装到固定版本)
if ($installed) {
  Info "已安装,重新 add 以对齐版本 $InstallRev ..."
  dsh plugin --profile $Profile add $spec
  if ($LASTEXITCODE -ne 0) { Fail "add 失败(见上方输出)" }
} else {
  Info "安装来源: $spec"
  dsh plugin --profile $Profile add $spec
  if ($LASTEXITCODE -ne 0) { Fail "add 失败(见上方输出)" }
}

Ok @"
$Package 安装/更新完成!(版本:$InstallRev)

  生效:  $restartHint
  验证:  $verifyHint
  曾在市场关闭插件:请先在市场重新启用；重装会保留 profiles/$Profile/cordis.patch.yml 中的禁用记录
  更新:  发布新版后,用新版的 install.ps1 重跑(脚本内固定版本随之更新)
  卸载:  dsh plugin --profile $Profile remove $Package
"@
