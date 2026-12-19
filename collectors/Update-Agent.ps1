#Requires -RunAsAdministrator
[CmdletBinding(SupportsShouldProcess)]
param([Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedSha256)
$ErrorActionPreference='Stop'
$root=Join-Path $env:ProgramFiles 'Leasewatch'
$current=Join-Path $root 'Collect.ps1'
$source=Join-Path $PSScriptRoot 'Collect.ps1'
foreach ($path in @($root,$current)) {
    $item=Get-Item -LiteralPath $path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected installation path'}
}
$task=Get-ScheduledTask -TaskName LeasewatchAgent -TaskPath '\'
if ($task.Actions.Count -ne 1 -or !$task.Actions[0].Arguments.Contains('"' + $current + '"')) { throw 'Check the installed task and script location' }
if ((Get-FileHash -LiteralPath $current -Algorithm SHA256).Hash -eq $ExpectedSha256) {Write-Output 'Already current';return}
if ((Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $ExpectedSha256) {throw 'Unexpected release digest'}
if (!$PSCmdlet.ShouldProcess($current,'Update installed Windows agent and restart its task')) {return}
$id=[guid]::NewGuid().ToString('N')
$staged=Join-Path $root "$id.ps1"
$backup=Join-Path $root "$id.previous.ps1"
Copy-Item -LiteralPath $source -Destination $staged
if ((Get-FileHash -LiteralPath $staged -Algorithm SHA256).Hash -ne $ExpectedSha256) {throw 'Staging digest mismatch'}
$errors=$null
[void][System.Management.Automation.Language.Parser]::ParseFile($staged,[ref]$null,[ref]$errors)
if ($errors) {throw 'Invalid staged PowerShell script'}
$running=$task.State -eq 'Running'
if ($running) { Stop-ScheduledTask -InputObject $task }
try {
    [IO.File]::Replace($staged,$current,$backup)
    if ($running) {
        Start-ScheduledTask -InputObject $task
        Start-Sleep -Seconds 4
        if ((Get-ScheduledTask -TaskName LeasewatchAgent -TaskPath '\').State -ne 'Running') {throw 'Agent did not remain running'}
    }
} catch {
    if (Test-Path -LiteralPath $backup) { [IO.File]::Replace($backup,$current,$staged) }
    if ($running) {Start-ScheduledTask -InputObject $task}
    throw
}
Write-Output "Updated. Backup at $backup. Verify the next report in Sources."
