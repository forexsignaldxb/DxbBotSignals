$ErrorActionPreference = "Stop"
$BridgeDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $BridgeDir
$Python = Join-Path $BridgeDir ".venv\Scripts\python.exe"
$LogDir = Join-Path $BridgeDir "logs"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir ("personal-bridge-" + (Get-Date -Format "yyyyMMdd") + ".log")
"[$(Get-Date -Format o)] Starting DXB personal bridge" | Out-File -FilePath $LogFile -Append -Encoding utf8
if (-not (Test-Path $Python)) {
    "[$(Get-Date -Format o)] ERROR: .venv Python not found. Run install_bridge.ps1 first." | Out-File -FilePath $LogFile -Append -Encoding utf8
    exit 2
}
& $Python -u (Join-Path $BridgeDir "personal_agent.py") *>> $LogFile
$ExitCode = $LASTEXITCODE
"[$(Get-Date -Format o)] Bridge process exited with code $ExitCode" | Out-File -FilePath $LogFile -Append -Encoding utf8
exit $ExitCode
