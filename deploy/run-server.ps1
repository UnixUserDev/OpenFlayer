param(
  [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
  [string]$Java = $env:OPENFLAYER_JAVA,
  [int]$Port = 25565,
  [string]$Memory = '2G'
)
$ErrorActionPreference = 'Stop'
if (-not $Java) { $Java = 'java' }
$mcDir = Join-Path $Root 'mcserver'
Set-Location $mcDir
$listening = (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Measure-Object).Count
if ($listening -gt 0) { Write-Output "Minecraft server already running (port $Port listening)."; exit 0 }
$procs = Get-CimInstance Win32_Process -Filter "Name='java.exe'"
$already = $procs | Where-Object { $_.CommandLine -like '*server.jar*nogui*' }
if ($already) { Write-Output 'Minecraft server process already running.'; exit 0 }
$logDir = Join-Path $mcDir 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'server.log'
$err = Join-Path $logDir 'server.err'
$p = Start-Process -FilePath $Java -ArgumentList "-Xmx$Memory",'-Xms512M','-XX:+UseG1GC','-jar','server.jar','nogui' -WorkingDirectory $mcDir -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -WindowStyle Hidden
$p.Id | Out-File (Join-Path $mcDir 'server.pid') -Encoding ASCII
Write-Output "Minecraft server started (pid $($p.Id))"
