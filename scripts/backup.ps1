param(
  [string]$OutputRoot = ""
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$DatabasePath = Join-Path $Root "backend\deep_reservation.db"
$FloorplanPath = Join-Path $Root "backend\static\floorplans"

if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
  $OutputRoot = Join-Path $Root ".backup"
}

$ResolvedOutputRoot = [System.IO.Path]::GetFullPath($OutputRoot)
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$BackupDir = Join-Path $ResolvedOutputRoot $Stamp

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null

$Copied = @()

if (Test-Path -LiteralPath $DatabasePath) {
  Copy-Item -LiteralPath $DatabasePath -Destination (Join-Path $BackupDir "deep_reservation.db") -Force
  $Copied += "backend/deep_reservation.db"
}
else {
  Write-Warning "Database file not found: $DatabasePath"
}

if (Test-Path -LiteralPath $FloorplanPath) {
  Copy-Item -LiteralPath $FloorplanPath -Destination (Join-Path $BackupDir "floorplans") -Recurse -Force
  $Copied += "backend/static/floorplans"
}
else {
  Write-Warning "Floorplan directory not found: $FloorplanPath"
}

$Manifest = [ordered]@{
  created_at = (Get-Date).ToString("s")
  project_root = $Root
  backup_dir = $BackupDir
  copied = $Copied
}

$Manifest | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 -Path (Join-Path $BackupDir "backup-manifest.json")

Write-Host "DeepReservation backup complete."
Write-Host "Backup directory: $BackupDir"
Write-Host "Copied: $($Copied -join ', ')"
