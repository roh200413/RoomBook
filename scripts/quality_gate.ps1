$ErrorActionPreference = "Stop"

function Invoke-CheckedCommand {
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

$Root = Split-Path -Parent $PSScriptRoot

Write-Host "==> PowerShell script syntax"
Get-ChildItem -LiteralPath "$Root\scripts" -Filter "*.ps1" | ForEach-Object {
  $null = [scriptblock]::Create((Get-Content -Raw -Encoding UTF8 -LiteralPath $_.FullName))
}

Push-Location "$Root\backend"
try {
  Invoke-CheckedCommand "Backend compile" { python -m compileall app }
  Invoke-CheckedCommand "Backend tests" { python -m unittest discover -s tests -p "test_*.py" -v }
}
finally {
  Pop-Location
}

Push-Location "$Root\frontend"
try {
  Invoke-CheckedCommand "Frontend build" { npm.cmd run build }
}
finally {
  Pop-Location
}

Write-Host "Quality gate passed."
