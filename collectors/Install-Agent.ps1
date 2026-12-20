#Requires -RunAsAdministrator
[CmdletBinding()]
param([Parameter(Mandatory)][uri]$Server,[Parameter(Mandatory)][ipaddress]$Target,[uri]$BackupServer)
$ErrorActionPreference='Stop'
if ($Server.Scheme -ne 'https' -or $Server.UserInfo -or $Server.Query -or $Server.Fragment -or $Server.AbsolutePath -ne '/' -or $Target.ToString().Contains('%')) { throw 'Enter an HTTPS server origin and unscoped IP destination' }
if ($BackupServer -and ($BackupServer.Scheme -ne 'https' -or $BackupServer.UserInfo -or $BackupServer.Query -or $BackupServer.Fragment -or $BackupServer.AbsolutePath -ne '/' -or $Server.Authority -eq $BackupServer.Authority)) { throw 'Use a distinct HTTPS backup origin' }
if ($env:LEASEWATCH_TOKEN -notmatch '^[a-fA-F0-9]{64}$') { throw 'Supply the per-machine agent token in LEASEWATCH_TOKEN' }
$dir=Join-Path $env:ProgramFiles 'Leasewatch'
if (Test-Path -LiteralPath $dir) { throw 'Existing installation. Review it before reinstalling.' }
New-Item -Path $dir -ItemType Directory | Out-Null
& icacls.exe $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if($LASTEXITCODE -ne 0){throw 'Could not restrict installation directory'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Collect.ps1') -Destination $dir
$env:LEASEWATCH_TOKEN | Set-Content -LiteralPath (Join-Path $dir 'agent.token') -Encoding ascii
$arguments='-NoProfile -NonInteractive -File "'+$dir+'\Collect.ps1" -Mode Agent -Server "'+$Server.GetLeftPart([UriPartial]::Authority)+'" -Target '+$Target.ToString()
if ($BackupServer) { $arguments+=' -BackupServer "'+$BackupServer.GetLeftPart([UriPartial]::Authority)+'"' }
$action=New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $arguments
$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName LeasewatchAgent -Action $action -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtStartup) -User SYSTEM | Out-Null
Start-ScheduledTask -TaskName LeasewatchAgent
