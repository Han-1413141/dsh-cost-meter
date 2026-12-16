# Run without network access or a real DSH installation.
$ErrorActionPreference = 'Stop'
$installer = Join-Path $PSScriptRoot '../install.ps1'
$root = Join-Path ([IO.Path]::GetTempPath()) ('cm-repair-' + [guid]::NewGuid().ToString('N'))
$originalHome = $env:DSH_HOME
$originalOS = $env:OS
$env:DSH_HOME = $root
$env:OS = 'test'
$repairFixture = @{ commands = @(); mode = 'success' }

function Set-FixturePlugin([string]$name, [string]$version, [string]$dependency = '1.9.113') {
  $dir = Join-Path $root "profiles/$name"
  $plugin = Join-Path $dir 'node_modules/dsh-cost-meter'
  New-Item -ItemType Directory -Path $plugin -Force | Out-Null
  $items = @('dsh-cost-meter')
  if ($repairFixture.mode -eq 'unregistered') { $items = @() }
  @{ dependencies = @{ 'dsh-cost-meter' = $dependency }; dsh = @{ profile = @{ bundles = $items } } } |
    ConvertTo-Json -Depth 5 | Set-Content -LiteralPath "$dir/package.json" -Encoding utf8
  @{ name = 'dsh-cost-meter'; version = $version; engines = @{ dsh = '*' } } |
    ConvertTo-Json | Set-Content -LiteralPath "$plugin/package.json" -Encoding utf8
}
function Invoke-RestMethod {
  if ($repairFixture.mode -eq 'offline') { throw 'offline' }
  return @{ name = 'dsh-cost-meter'; version = '1.9.117' }
}
function pnpm { throw 'unexpected direct pnpm call' }
function dsh {
  $repairFixture.commands += $args -join ' '
  if ($repairFixture.mode -ne 'stale') { Set-FixturePlugin $args[2] '1.9.117' }
  Set-Variable -Name LASTEXITCODE -Value 0 -Scope 1
}
function Assert-RepairStopped([string]$mode, [int]$expectedCalls, [string]$target = '') {
  $repairFixture.mode = $mode
  $repairFixture.commands = @()
  $parameters = @{ Repair = $true }
  if ($target) { $parameters.Profile = $target }
  $failed = $false
  try { & $installer @parameters } catch { $failed = $true }
  if (-not $failed -or $repairFixture.commands.Count -ne $expectedCalls) { throw "Failed case $mode" }
}
try {
  Assert-RepairStopped 'missing' 0
  Set-FixturePlugin 'desktop' '1.9.113'
  Assert-RepairStopped 'offline' 0
  Assert-RepairStopped 'stale' 1
  Assert-RepairStopped 'unregistered' 1
  $repairFixture.mode = 'success'
  Set-FixturePlugin 'desktop' '1.9.113'
  $repairFixture.commands = @()
  & $installer -Repair
  if ($repairFixture.commands -join ',' -ne 'plugin --profile desktop add dsh-cost-meter@1.9.117') { throw 'wrong profile' }
  Set-FixturePlugin 'web' '1.9.113'
  Assert-RepairStopped 'ambiguous' 0
  Set-FixturePlugin 'web' '1.9.113' 'link:../repo'
  Assert-RepairStopped 'development' 0 'web'
  Set-FixturePlugin 'web' '1.9.118'
  Assert-RepairStopped 'downgrade' 0 'web'
  Set-FixturePlugin 'web' '1.9.113'
  $repairFixture.mode = 'success'
  & $installer -Repair -Profile web
  if ($repairFixture.commands -join ',' -ne 'plugin --profile web add dsh-cost-meter@1.9.117') { throw 'wrong explicit profile' }
  Write-Host '[ok] automatic and explicit repair, stale versions, registration, network and development links'
} finally {
  $env:DSH_HOME = $originalHome
  $env:OS = $originalOS
  if ((Test-Path -LiteralPath $root) -and ((Resolve-Path -LiteralPath $root).Path -eq [IO.Path]::GetFullPath($root))) {
    Remove-Item -LiteralPath $root -Recurse -Force
  }
}
