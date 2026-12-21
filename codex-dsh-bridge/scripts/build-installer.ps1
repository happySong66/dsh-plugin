$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$wails = Get-Command wails3 -ErrorAction SilentlyContinue
if (-not $wails) {
    $wails = Get-Command (Join-Path $env:USERPROFILE 'go\bin\wails3.exe') -ErrorAction SilentlyContinue
}
if (-not $wails) { throw 'wails3 not found. Install: go install github.com/wailsapp/wails/v3/cmd/wails3@v3.0.0' }

Write-Host 'Building desktop app...'
& $wails.Source task windows:build
if ($LASTEXITCODE -ne 0) { throw 'desktop app build failed' }

Write-Host 'Building command line bridge...'
go build -trimpath -o (Join-Path $root 'bin\codex-dsh-bridge.exe') ./cmd/codex-dsh-bridge
if ($LASTEXITCODE -ne 0) { throw 'command line bridge build failed' }

$appExe = Join-Path $root 'bin\CodexDSHBridge.exe'
$cliExe = Join-Path $root 'bin\codex-dsh-bridge.exe'
$assetDir = Join-Path $root 'cmd\codex-dsh-bridge-setup\assets'
$appAsset = Join-Path $assetDir 'CodexDSHBridge.exe'
$cliAsset = Join-Path $assetDir 'codex-dsh-bridge.exe'
Copy-Item -LiteralPath $appExe -Destination $appAsset -Force
Copy-Item -LiteralPath $cliExe -Destination $cliAsset -Force

try {
    Write-Host 'Building installer...'
    go build -trimpath -o (Join-Path $root 'bin\CodexDSHBridge-Setup.exe') ./cmd/codex-dsh-bridge-setup
    if ($LASTEXITCODE -ne 0) { throw 'installer build failed' }
}
finally {
    if (Test-Path -LiteralPath $appAsset) { Remove-Item -LiteralPath $appAsset -Force }
    if (Test-Path -LiteralPath $cliAsset) { Remove-Item -LiteralPath $cliAsset -Force }
}

Write-Host 'Created: bin\CodexDSHBridge-Setup.exe'
