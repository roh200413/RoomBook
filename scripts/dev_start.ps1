$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $Root ".runtime"
$LogDir = Join-Path $RuntimeDir "logs"
$PidFile = Join-Path $RuntimeDir "dev-servers.json"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Test-PortOpen {
  param(
    [Parameter(Mandatory = $true)]
    [int]$Port
  )

  try {
    $connection = Test-NetConnection -ComputerName 127.0.0.1 -Port $Port -WarningAction SilentlyContinue
    return [bool]$connection.TcpTestSucceeded
  }
  catch {
    return $false
  }
}

function Wait-HttpOk {
  param(
    [Parameter(Mandatory = $true)]
    [string]$Url,
    [int]$TimeoutSeconds = 20
  )

  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  do {
    try {
      $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
      if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
        return $true
      }
    }
    catch {
      Start-Sleep -Milliseconds 500
    }
  } while ((Get-Date) -lt $deadline)

  return $false
}

if (Test-PortOpen -Port 8000) {
  throw "Port 8000 is already in use. Stop the existing backend first or run scripts/dev_stop.ps1."
}

if (Test-PortOpen -Port 5174) {
  throw "Port 5174 is already in use. Stop the existing frontend first or run scripts/dev_stop.ps1."
}

$BackendOut = Join-Path $LogDir "backend.out.log"
$BackendErr = Join-Path $LogDir "backend.err.log"
$FrontendOut = Join-Path $LogDir "frontend.out.log"
$FrontendErr = Join-Path $LogDir "frontend.err.log"

$Backend = Start-Process `
  -FilePath "python" `
  -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000") `
  -WorkingDirectory (Join-Path $Root "backend") `
  -WindowStyle Hidden `
  -RedirectStandardOutput $BackendOut `
  -RedirectStandardError $BackendErr `
  -PassThru

$Frontend = Start-Process `
  -FilePath "npm.cmd" `
  -ArgumentList @("run", "dev", "--", "--host", "127.0.0.1", "--port", "5174") `
  -WorkingDirectory (Join-Path $Root "frontend") `
  -WindowStyle Hidden `
  -RedirectStandardOutput $FrontendOut `
  -RedirectStandardError $FrontendErr `
  -PassThru

$State = [ordered]@{
  started_at = (Get-Date).ToString("s")
  backend = [ordered]@{
    pid = $Backend.Id
    url = "http://127.0.0.1:8000"
    log = $BackendOut
    error_log = $BackendErr
  }
  frontend = [ordered]@{
    pid = $Frontend.Id
    url = "http://127.0.0.1:5174"
    log = $FrontendOut
    error_log = $FrontendErr
  }
}

$State | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 -Path $PidFile

$BackendReady = Wait-HttpOk -Url "http://127.0.0.1:8000/"
$FrontendReady = Wait-HttpOk -Url "http://127.0.0.1:5174/"

Write-Host "DeepReservation development servers"
Write-Host "Backend  PID $($Backend.Id)  http://127.0.0.1:8000"
Write-Host "Frontend PID $($Frontend.Id)  http://127.0.0.1:5174"
Write-Host "State file: $PidFile"
Write-Host "Logs: $LogDir"

if (-not $BackendReady) {
  Write-Warning "Backend did not become ready within the timeout. Check $BackendErr"
}

if (-not $FrontendReady) {
  Write-Warning "Frontend did not become ready within the timeout. Check $FrontendErr"
}
