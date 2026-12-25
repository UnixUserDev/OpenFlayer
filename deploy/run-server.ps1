$ErrorActionPreference = 'Stop'
Set-Location 'C:\Bots\MineflayerAgent\mcserver'
$java = 'C:\MC-Server\jdk\bin\java.exe'
$listening = (Get-NetTCPConnection -LocalPort 25565 -State Listen -ErrorAction SilentlyContinue | Measure-Object).Count
if ($listening -gt 0) { Write-Output 'Minecraft server already running (port 25565 listening).'; exit 0 }
$procs = Get-CimInstance Win32_Process -Filter "Name='java.exe'"
$already = $procs | Where-Object { $_.CommandLine -like '*MineflayerAgent*mcserver*' -or $_.CommandLine -like '*server.jar nogui*' }
if ($already) { Write-Output 'Minecraft server process already running.'; exit 0 }
$log = 'C:\Bots\MineflayerAgent\mcserver\logs\server.log'
$err = 'C:\Bots\MineflayerAgent\mcserver\logs\server.err'
New-Item -ItemType Directory -Force -Path 'C:\Bots\MineflayerAgent\mcserver\logs' | Out-Null
$p = Start-Process -FilePath $java -ArgumentList '-Xmx2G','-Xms512M','-XX:+UseG1GC','-jar','server.jar','nogui' -WorkingDirectory 'C:\Bots\MineflayerAgent\mcserver' -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -WindowStyle Hidden
$p.Id | Out-File 'C:\Bots\MineflayerAgent\mcserver\server.pid'
Write-Output "Minecraft 1.21.4 server started (pid $($p.Id))"
