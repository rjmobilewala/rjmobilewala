# RJ AI Assistant launcher - local server chalu karke app apni window me kholta hai.
# "Hey RJ" mode khulte hi chalu hota hai (mic permission pehli baar Allow karna hoga).
$ErrorActionPreference = 'SilentlyContinue'
$port = 8765
$url = "http://127.0.0.1:$port/index.html?listen=1"
$alive = $false
try {
  $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/index.html" -TimeoutSec 2 -UseBasicParsing
  if ($r.StatusCode -eq 200) { $alive = $true }
} catch { }
if (-not $alive) {
  Start-Process powershell -WindowStyle Hidden -ArgumentList @(
    '-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $PSScriptRoot 'server.ps1'))
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 400
    try {
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/index.html" -TimeoutSec 2 -UseBasicParsing
      if ($r.StatusCode -eq 200) { break }
    } catch { }
  }
}
# Chrome sabse achha hai voice ke liye, phir Edge
$browsers = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browsers | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($browser) {
  Start-Process $browser -ArgumentList @("--app=$url", '--window-size=1100,820')
} else {
  Start-Process $url
}
