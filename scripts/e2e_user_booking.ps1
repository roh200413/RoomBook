param(
  [string]$ApiBase = "http://127.0.0.1:8000/api/v1",
  [string]$FrontendBase = "http://127.0.0.1:5174"
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Runner = Join-Path $Root "scripts\browser_e2e.mjs"
node $Runner booking --api-base $ApiBase --frontend-base $FrontendBase
if ($LASTEXITCODE -ne 0) {
  throw "Browser user booking E2E failed."
}
