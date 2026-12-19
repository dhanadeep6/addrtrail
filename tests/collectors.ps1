$ErrorActionPreference='Stop'
Get-ChildItem collectors/*.ps1 | ForEach-Object {
    $errors=$null
    [void][System.Management.Automation.Language.Parser]::ParseFile($_.FullName,[ref]$null,[ref]$errors)
    if ($errors) { throw $errors[0] }
}
. ./collectors/Bridge.ps1
function snmpwalk {
    $global:LASTEXITCODE=0
    '.1.3.6.1.2.1.17.4.3.1.2.2.0.0.0.0.16 1'
    '.1.3.6.1.2.1.17.4.3.1.2.2.0.0.0.0.17 5'
}
$rows=@(Get-BridgeRows (Get-Content collectors/bridge.json -Raw | ConvertFrom-Json))
if ($rows.Count -ne 1 -or $rows[0].mac -ne '02-00-00-00-00-10') { throw 'Bridge mapping failed' }
$temp=New-TemporaryFile
try {
    (Get-Content collectors/ports.csv) | Set-Content $temp.FullName
    $profile=Get-Content collectors/switch.json -Raw | ConvertFrom-Json
    $profile.csv=$temp.FullName
    $profile | ConvertTo-Json | Set-Content ($temp.FullName+'.json')
    $result=./collectors/Collect.ps1 -Server http://localhost -Mode Network -Profile ($temp.FullName+'.json') -Preview | ConvertFrom-Json
    if ($result.rows.Count -ne 1 -or $result.rows[0].ip -ne '10.20.4.102') {throw 'CSV filter failed'}
} finally {
    Remove-Item -LiteralPath $temp.FullName,($temp.FullName+'.json') -ErrorAction SilentlyContinue
}
'Collector checks passed'
