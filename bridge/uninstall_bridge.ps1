$ErrorActionPreference = "Stop"
$TaskName = "DXB BOT SIGNALS - Personal MT5 Bridge"
$BridgeDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue

$processes = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.CommandLine -and $_.CommandLine.Contains((Join-Path $BridgeDir "personal_agent.py"))
}
foreach ($process in $processes) {
    Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
}

foreach ($name in @(".env", ".env.personal")) {
    $file = Join-Path $BridgeDir $name
    if (Test-Path $file) { Remove-Item $file -Force }
}
foreach ($name in @(".venv", "logs", "__pycache__")) {
    $folder = Join-Path $BridgeDir $name
    if (Test-Path $folder) { Remove-Item $folder -Recurse -Force }
}

Write-Host "Personal MT5 bridge stopped. Scheduled startup removed. Local token files and bridge runtime removed." -ForegroundColor Green
Write-Host "You may now delete this bridge folder. Your MetaTrader 5 installation and broker account are not changed." -ForegroundColor Cyan
