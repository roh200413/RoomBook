param(
  [string]$ApiBase = "http://127.0.0.1:8000/api/v1",
  [string]$FrontendBase = "http://127.0.0.1:5174",
  [int]$RoomId = 0,
  [string]$Date = "2099-12-28",
  [switch]$SkipSmoke
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$BackendRoot = $ApiBase.TrimEnd("/") -replace "/api/v1$", ""

function Invoke-ReleaseStep {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Label,
    [Parameter(Mandatory = $true)]
    [scriptblock]$Command
  )

  Write-Host "==> $Label"
  & $Command
  if ($LASTEXITCODE -ne 0) {
    throw "$Label failed with exit code $LASTEXITCODE"
  }
}

function Assert-Endpoint {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Label,
    [Parameter(Mandatory = $true)]
    [string]$Uri
  )

  try {
    $Response = Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 8
    if ($Response.StatusCode -lt 200 -or $Response.StatusCode -ge 500) {
      throw "$Label returned HTTP $($Response.StatusCode)"
    }
  } catch {
    throw "$Label is not reachable at $Uri. Start servers with scripts\dev_start.ps1 before running release_check, or pass -SkipSmoke only for build-only checks."
  }
}

Invoke-ReleaseStep "Quality gate" {
  powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\quality_gate.ps1")
}

if ($SkipSmoke) {
  Write-Warning "Runtime smoke test skipped. This does not prove the full release checklist."
  Write-Host "Release build-only check passed."
  return
}

Write-Host "==> Runtime endpoints"
Assert-Endpoint "Backend" $BackendRoot
Assert-Endpoint "Frontend" $FrontendBase

$SmokeArgs = @(
  "-ApiBase", $ApiBase,
  "-FrontendBase", $FrontendBase,
  "-Date", $Date
)

if ($RoomId -gt 0) {
  $SmokeArgs += @("-RoomId", $RoomId)
}

Invoke-ReleaseStep "Runtime smoke test" {
  powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\smoke_test.ps1") @SmokeArgs
}

Invoke-ReleaseStep "Browser user booking E2E" {
  powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\e2e_user_booking.ps1") -ApiBase $ApiBase -FrontendBase $FrontendBase
}

Invoke-ReleaseStep "Runtime outage UI test" {
  powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\outage_ui_check.ps1")
}

Invoke-ReleaseStep "Backup restore check" {
  powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\restore_check.ps1")
}

Write-Host "Release check passed."
