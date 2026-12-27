param(
  [string]$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path,
  [string]$Node = $env:OPENFLAYER_NODE
)
$ErrorActionPreference = 'Stop'
if (-not $Node) { $Node = 'node' }
Set-Location $Root
$dataDir = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$pidFile = Join-Path $dataDir 'agent.pid'
if (Test-Path $pidFile) {
  $old = (Get-Content $pidFile -Raw -ErrorAction SilentlyContinue)
  if ($old -and $old.Trim() -match '^\d+$') {
    $oldId = [int]$old.Trim()
    $oldProc = Get-Process -Id $oldId -ErrorAction SilentlyContinue
    if ($oldProc) {
      $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$oldId" -ErrorAction SilentlyContinue).CommandLine
      if ($cmd -and $cmd -like '*src*index.js*') { Write-Output "Agent already running (pid $oldId)"; exit 0 }
    }
  }
}
$log = Join-Path $dataDir 'agent.out.log'
$err = Join-Path $dataDir 'agent.err.log'
$p = Start-Process -FilePath $Node -ArgumentList (Join-Path $Root 'src\index.js') -WorkingDirectory $Root -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -WindowStyle Hidden
$p.Id | Out-File $pidFile -Encoding ASCII
Write-Output "Agent started (pid $($p.Id))"
