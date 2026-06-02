param(
  [string]$OutputRoot = "",
  [string]$RestoreRoot = ""
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($OutputRoot)) {
  $OutputRoot = Join-Path $Root ".runtime\restore-check-backups"
}
if ([string]::IsNullOrWhiteSpace($RestoreRoot)) {
  $RestoreRoot = Join-Path $Root ".runtime\restore-check-restored"
}

$OutputRoot = [System.IO.Path]::GetFullPath($OutputRoot)
$RestoreRoot = [System.IO.Path]::GetFullPath($RestoreRoot)
$RuntimeRoot = [System.IO.Path]::GetFullPath((Join-Path $Root ".runtime"))

if (-not $OutputRoot.StartsWith($RuntimeRoot) -or -not $RestoreRoot.StartsWith($RuntimeRoot)) {
  throw "restore_check.ps1 only writes inside .runtime by default. Pass a .runtime path or review the script before changing this."
}

New-Item -ItemType Directory -Force -Path $OutputRoot | Out-Null
if (Test-Path -LiteralPath $RestoreRoot) {
  Remove-Item -LiteralPath $RestoreRoot -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $RestoreRoot | Out-Null

Write-Host "==> Create backup"
powershell.exe -ExecutionPolicy Bypass -File (Join-Path $Root "scripts\backup.ps1") -OutputRoot $OutputRoot
if ($LASTEXITCODE -ne 0) {
  throw "backup.ps1 failed."
}

$BackupDir = Get-ChildItem -LiteralPath $OutputRoot -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $BackupDir) {
  throw "No backup directory was created."
}

$ManifestPath = Join-Path $BackupDir.FullName "backup-manifest.json"
$BackupDb = Join-Path $BackupDir.FullName "deep_reservation.db"
$BackupFloorplans = Join-Path $BackupDir.FullName "floorplans"

if (-not (Test-Path -LiteralPath $ManifestPath)) {
  throw "Backup manifest is missing."
}
if (-not (Test-Path -LiteralPath $BackupDb)) {
  throw "Backup database is missing."
}

Write-Host "==> Simulate restore"
$RestoredBackend = Join-Path $RestoreRoot "backend"
$RestoredStatic = Join-Path $RestoredBackend "static"
New-Item -ItemType Directory -Force -Path $RestoredStatic | Out-Null
Copy-Item -LiteralPath $BackupDb -Destination (Join-Path $RestoredBackend "deep_reservation.db") -Force
if (Test-Path -LiteralPath $BackupFloorplans) {
  Copy-Item -LiteralPath $BackupFloorplans -Destination (Join-Path $RestoredStatic "floorplans") -Recurse -Force
}

Write-Host "==> Verify restored database"
$RestoredDb = Join-Path $RestoredBackend "deep_reservation.db"
$Python = @"
import sqlite3
import sys
db_path = sys.argv[1]
conn = sqlite3.connect(db_path)
try:
    integrity = conn.execute("PRAGMA integrity_check").fetchone()[0]
    if integrity != "ok":
        raise SystemExit(f"integrity_check failed: {integrity}")
    conn.execute("SELECT COUNT(*) FROM rooms").fetchone()
finally:
    conn.close()
"@
$Python | python - $RestoredDb
if ($LASTEXITCODE -ne 0) {
  throw "Restored database verification failed."
}

Write-Host "==> Verify restored floorplans"
$OriginalFloorplans = Join-Path $Root "backend\static\floorplans"
$RestoredFloorplans = Join-Path $RestoredStatic "floorplans"
if (Test-Path -LiteralPath $OriginalFloorplans) {
  if (-not (Test-Path -LiteralPath $RestoredFloorplans)) {
    throw "Restored floorplan directory is missing."
  }
  $OriginalFiles = @(Get-ChildItem -LiteralPath $OriginalFloorplans -File)
  $RestoredFiles = @(Get-ChildItem -LiteralPath $RestoredFloorplans -File)
  if ($RestoredFiles.Count -lt $OriginalFiles.Count) {
    throw "Restored floorplan file count is lower than the source."
  }
}

Write-Host "Restore check passed."
Write-Host "Backup directory: $($BackupDir.FullName)"
Write-Host "Restored copy: $RestoreRoot"
