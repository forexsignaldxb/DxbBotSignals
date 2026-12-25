$ErrorActionPreference = "Stop"
$BridgeDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Python = Join-Path $BridgeDir ".venv\Scripts\python.exe"
$TaskName = "DXB BOT SIGNALS - Personal MT5 Bridge"
$StartScript = Join-Path $BridgeDir "start_personal_bridge.ps1"
Write-Host "DXB personal bridge setup" -ForegroundColor Cyan
if (-not (Get-Command py -ErrorAction SilentlyContinue)) { throw "Python Launcher (py) not found. Install Python 3.11 or 3.12 64-bit." }
if (-not (Test-Path $Python)) { & py -3 -m venv (Join-Path $BridgeDir ".venv") }
if (-not (Test-Path $Python)) { throw "Could not create .venv. Check Python installation." }
& $Python -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw "pip upgrade failed." }
& $Python -m pip install -r (Join-Path $BridgeDir "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Bridge package installation failed." }
if (-not (Test-Path (Join-Path $BridgeDir ".env.personal")) -and -not (Test-Path (Join-Path $BridgeDir ".env"))) { Write-Warning "No .env.personal or .env file found. Add your personal bridge token before starting." }
$PowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$Action = New-ScheduledTaskAction -Execute $PowerShell -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$StartScript`"" -WorkingDirectory $BridgeDir
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$Principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Description "Starts the read-only DXB personal MT5 reporting bridge at Windows sign-in and retries after failure." -Force | Out-Null
Write-Host "Setup complete. Bridge starts at next Windows sign-in." -ForegroundColor Green
Write-Host "Start now: Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "Logs: $BridgeDir\logs"
