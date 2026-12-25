$ErrorActionPreference = 'Stop'
$root = 'C:\Bots\MineflayerAgent'
Set-Location $root
$node = 'C:\Tools\node\node-v24.24.0-win-x64\node.exe'
$dataDir = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$pidFile = Join-Path $dataDir 'agent.pid'
if (Test-Path $pidFile) {
  $old = (Get-Content $pidFile -Raw -ErrorAction SilentlyContinue)
  if ($old -and $old.Trim() -match '^\d+$') {
    $oldId = [int]$old.Trim()
    $oldProc = Get-Process -Id $oldId -ErrorAction SilentlyContinue
    if ($oldProc) {
      $cmd = (Get-CimInstance Win32_Process -Filter "ProcessId=$oldId" -ErrorAction SilentlyContinue).CommandLine
      if ($cmd -and $cmd -like '*MineflayerAgent*src*index.js*') { Write-Output "Agent already running (pid $oldId)"; exit 0 }
    }
  }
}
$log = Join-Path $dataDir 'agent.out.log'
$err = Join-Path $dataDir 'agent.err.log'
$p = Start-Process -FilePath $node -ArgumentList (Join-Path $root 'src\index.js') -WorkingDirectory $root -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -WindowStyle Hidden
$p.Id | Out-File $pidFile -Encoding ASCII
Write-Output "Agent started (pid $($p.Id))"
