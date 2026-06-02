$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $Root ".runtime"
$PidFile = Join-Path $RuntimeDir "dev-servers.json"

if (-not (Test-Path -LiteralPath $PidFile)) {
  Write-Host "No development server state file found: $PidFile"
  return
}

$State = Get-Content -Raw -Encoding UTF8 -LiteralPath $PidFile | ConvertFrom-Json
$ProcessIds = @(
  $State.backend.pid
  $State.frontend.pid
) | Where-Object { $_ }

foreach ($ProcessId in $ProcessIds) {
  try {
    $Process = Get-Process -Id $ProcessId -ErrorAction Stop
    Stop-Process -Id $Process.Id -Force
    Write-Host "Stopped process $($Process.Id) ($($Process.ProcessName))"
  }
  catch {
    Write-Host "Process $ProcessId is not running."
  }
}

Remove-Item -LiteralPath $PidFile -Force
Write-Host "Removed state file: $PidFile"
