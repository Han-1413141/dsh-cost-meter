#Requires -Version 5.1
<#
.SYNOPSIS
  dsh-cost-meter 一键安装 / 更新脚本(DeepSeek Harness 插件)。

.DESCRIPTION
  无需克隆仓库:经 dsh plugin 把插件装进指定 Profile，默认 web。
  Desktop 使用自带的 dsh 命令和 pnpm；先启动一次并完全退出 Desktop，再传入 -Profile desktop。
  默认查询 npm 当前稳定版，不限制 DSH 版本。
  -Repair 只修复已有安装。自动识别 desktop 或 web，同时安装时请指定 -Profile。
  需要装其它 rev 时用 -Rev 参数覆盖(如 CI 冒烟装被测提交):
   - git 源固定到 tag:  github:Han-1413141/dsh-cost-meter#v1.9.120
   - 无 git 时用 tag 打包直链(内容与 tag 一一对应)
   - pnpm 固定版本:     11.21.0(corepack prepare / npm i -g pnpm@11.21.0)
  已安装时重跑本脚本即可更新到当前稳定版。

  一键用法(复制整行到 PowerShell 粘贴回车;先审阅再运行):
    irm https://raw.githubusercontent.com/Han-1413141/dsh-cost-meter/v1.9.120/install.ps1 | iex

  手动用法(先下载本文件审阅):
    powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Profile desktop
#>
[CmdletBinding()]
param(
  [string]$Profile = 'web',
  # 显式指定 Git tag 或 commit SHA 时才从 GitHub 安装。
  # CI 冒烟用它安装被测提交(发版链刚合入、固定 tag 尚未推送的窗口期)。
  [string]$Rev = '',
  [switch]$Repair
)

$ErrorActionPreference = 'Stop'

$Package      = 'dsh-cost-meter'
$Owner        = 'Han-1413141'
$Repo         = 'dsh-cost-meter'
$ScriptRev    = 'v1.9.120'
$InstallRev   = $Rev
$PnpmVersion  = '11.21.0'   # 固定 pnpm 版本,保证安装链可复现
$GitSpec = "github:$Owner/$Repo#$InstallRev"
$TarSpec = "https://github.com/$Owner/$Repo/archive/$InstallRev.tar.gz"

function Info([string]$msg) { Write-Host "[$Package] $msg" -ForegroundColor Cyan }
function Ok([string]$msg)   { Write-Host "[$Package] $msg" -ForegroundColor Green }
function Fail([string]$msg) { Write-Host "[$Package] $msg" -ForegroundColor Red; throw $msg }
function Has([string]$name) { return $null -ne (Get-Command $name -ErrorAction SilentlyContinue) }

function Get-DesktopCommand {
  # npm 全局安装的同名命令不能管理 Desktop 的保留 Profile。
  $desktopCli = Get-Command dsh.cmd -All -CommandType Application -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -like '*\resources\runtime\cli\bin\dsh.cmd' } |
    Select-Object -First 1
  if ($desktopCli) { return $desktopCli.Source }
  foreach ($hive in 'HKCU:', 'HKLM:') {
    $key = "$hive\Software\Microsoft\Windows\CurrentVersion\Uninstall\1bf39983-50d0-5fe0-9ef4-cece76f67c5e"
    $entry = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
    if ($entry.DisplayName -ne 'DeepSeek Harness' -or -not $entry.InstallLocation) { continue }
    $cli = Join-Path $entry.InstallLocation 'resources\runtime\cli\bin\dsh.cmd'
    if (Test-Path -LiteralPath $cli -PathType Leaf) { return $cli }
  }
  Fail '找不到桌面端自带的 dsh 命令。请先在 DeepSeek Harness Desktop 中安装命令，再重新打开终端。'
}

function Read-PluginManifest([string]$directory) {
  $path = Join-Path $directory 'package.json'
  if (Test-Path -LiteralPath $path -PathType Leaf) {
    return Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
  }
}

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
if ($Repair) {
  if ($Rev) { Fail '修复模式使用 npm 稳定版，请不要同时传入 -Rev。' }
  if (-not $PSBoundParameters.ContainsKey('Profile')) {
    $found = @('desktop', 'web') | Where-Object {
      Test-Path -LiteralPath (Join-Path $dshHome "profiles\$_\node_modules\$Package\package.json")
    }
    if (@($found).Count -gt 1) {
      Fail '桌面端和 Web 端都装了插件。请指定 -Profile desktop 或 -Profile web，只修复出现红字的一端。'
    }
    if (-not $found) { Fail '没有找到现有插件，请核对 DSH_HOME 和安装环境。' }
    $Profile = $found
  }
  if ($Profile -notin 'web', 'desktop') { Fail '修复模式只处理 desktop 或 web。' }
}
$profileDir = Join-Path $dshHome "profiles\$Profile"
$pluginDir = Join-Path $profileDir "node_modules\$Package"
$manifest = Read-PluginManifest $profileDir
$dep = $manifest.dependencies.$Package
$before = Read-PluginManifest $pluginDir
if ($dep -like 'link:*' -or ($Repair -and (Test-Path -LiteralPath $pluginDir) -and
    ((Get-Item -LiteralPath $pluginDir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint))) {
  $message = "检测到 $Profile 使用本地链接，已保留开发目录。请更新链接指向的源码。"
  if ($Repair) { Fail $message }
  Info $message
  return
}
if ($Repair -and $before.name -ne $Package) { Fail "在 $Profile 未找到已安装的 $Package，请核对安装环境。" }
Info "目标环境 $Profile（安装脚本 $ScriptRev）"
if ($before) { Info "原版本 $($before.version)，DSH 要求 $($before.engines.dsh)" }
$restartHint = if ($Profile -eq 'desktop') { '完全退出并重新打开 DeepSeek Harness Desktop' } else { "重启 dsh --profile $Profile" }
$verifyHint = if ($Profile -eq 'desktop') { '打开 Desktop 的设置 → 费用，确认费用面板出现' } else { "dsh --profile $Profile --dump-config | findstr $Package" }

$cli = 'dsh'
if ($Profile -eq 'desktop' -and $env:OS -eq 'Windows_NT') {
  $cli = Get-DesktopCommand
} elseif (-not (Has 'dsh')) {
  Fail '未找到 dsh 命令，请先安装对应的 DeepSeek Harness CLI。'
}

# 1. 前置:pnpm(dsh plugin 底层转发给 pnpm;版本固定,保证可复现)
if ($Profile -ne 'desktop' -and -not (Has 'pnpm')) {
  if ($Repair) { Fail '未找到 pnpm。请使用启动 DSH 的终端运行修复。' }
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

# 2. 仅在显式指定 Git 修订时使用 GitHub。按包名安装时 pnpm 可能选到旧版。
if ($Rev) {
  $spec = if (Has 'git') { $GitSpec } else { $TarSpec }
} else {
  $spec = $Package
  $InstallRev = 'npm'
  try {
    $release = Invoke-RestMethod -Uri "https://registry.npmjs.org/$Package/latest" -TimeoutSec 15
    if ($release.name -ne $Package -or $release.version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') {
      throw 'npm latest 没有返回稳定版本号'
    }
    $InstallRev = $release.version
    $spec = "$Package@$InstallRev"
  } catch {
    if ($Repair) { Fail '无法确认 npm 当前稳定版。为避免装回旧版，已停止。请检查网络或用已确认的版本号安装。' }
    Info '无法确认 npm 当前稳定版，改由 DSH 按包名解析。'
  }
}

# 3. 由 DSH 原位更新，核对选中环境的真实清单和已注册的插件。
if ($Repair -and $before.version -match '^[0-9]+\.[0-9]+\.[0-9]+$' -and
    [version]$before.version -gt [version]$InstallRev) {
  Fail "已安装的 $($before.version) 高于查询到的 $InstallRev，已保留当前版本。"
}
Info "安装来源 $spec"
& $cli plugin --profile $Profile add $spec
if ($LASTEXITCODE -ne 0) { Fail '安装失败，请查看上方 DSH 的错误信息。' }
$after = Read-PluginManifest $pluginDir
if (-not $Rev -and $InstallRev -ne 'npm' -and
    ($after.name -ne $Package -or $after.version -ne $InstallRev)) {
  Fail "目标版本 $InstallRev，但 $Profile 实际为 $($after.version)。请核对 dsh 命令与 DSH_HOME。"
}
if ($Repair) {
  $updated = Read-PluginManifest $profileDir
  if ($updated.dsh.profile.bundles -notcontains $Package) {
    Fail "已写入插件，但没有在 $Profile 中注册。请核对 DSH 的插件列表。"
  }
  Info "修复后版本 $($after.version)，DSH 要求 $($after.engines.dsh)"
}
Ok @"
$Package 已安装到 $Profile（$($after.version)）

  生效方式  $restartHint
  验证方法  $verifyHint
  如果之前关闭过插件，请在插件管理器中重新启用。
"@
