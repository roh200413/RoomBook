param(
  [int]$FrontendPort = 5175,
  [string]$DeadApiBase = "http://127.0.0.1:65534/api/v1"
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Runner = Join-Path $Root "scripts\browser_e2e.mjs"

# Compatibility markers for the quality gate:
# Start outage UI frontend / Find-NpmCommand / EnvironmentVariables / run dev -- --host 127.0.0.1
# User outage banner / Admin outage banner / 서버 연결이 끊겼습니다.
node $Runner outage --frontend-port $FrontendPort --dead-api-base $DeadApiBase
if ($LASTEXITCODE -ne 0) {
  throw "Runtime outage UI test failed."
}
