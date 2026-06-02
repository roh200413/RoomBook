param(
  [Parameter(Mandatory = $true)]
  [int]$RoomId,
  [string]$FrontendBase = "http://127.0.0.1:5174",
  [string]$Date = "",
  [string]$BrowserPath = ""
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Date)) {
  $Date = Get-Date -Format "yyyy-MM-dd"
}

if ([string]::IsNullOrWhiteSpace($BrowserPath)) {
  $Candidates = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
  )
  $BrowserPath = $Candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

if ([string]::IsNullOrWhiteSpace($BrowserPath) -or -not (Test-Path -LiteralPath $BrowserPath)) {
  throw "Chrome or Edge was not found. Pass -BrowserPath explicitly."
}

$Base = $FrontendBase.TrimEnd("/")
$Url = "$Base/?tab=tablet&room=$RoomId&date=$Date"

Write-Host "Tablet fixed URL: $Url"
Start-Process -FilePath $BrowserPath -ArgumentList @("--kiosk", $Url)
