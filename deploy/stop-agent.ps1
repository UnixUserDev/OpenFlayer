$ErrorActionPreference = 'Continue'
$found = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*src\index.js*' -and $_.CommandLine -notlike '*node_modules*' }
foreach ($p in $found) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; Write-Output "Stopped agent pid $($p.ProcessId)" }
if (-not $found) { Write-Output 'No agent process found' }
Remove-Item 'C:\Bots\MineflayerAgent\data\agent.pid' -ErrorAction SilentlyContinue
