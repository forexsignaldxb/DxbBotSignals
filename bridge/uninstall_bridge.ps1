$TaskName = "DXB BOT SIGNALS - Personal MT5 Bridge"
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Write-Host "Automatic startup task removed. Bridge files and token were not deleted." -ForegroundColor Green
