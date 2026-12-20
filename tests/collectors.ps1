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
    $trial=@{Server='https://primary.example';BackupServer='https://standby.example';Mode='Network';Token='synthetic';Profile=$temp.FullName+'.json'}
    $calls=[Collections.Generic.List[string]]::new()
    function Invoke-RestMethod {
        param($Uri,$Method,$MaximumRedirection,$Headers,$ContentType,$Body,$TimeoutSec)
        $ip=([Text.Encoding]::UTF8.GetString($Body) | ConvertFrom-Json).rows[0].ip
        $calls.Add($Uri.Host+' '+$ip)
        if ($calls.Count -eq 1) {throw 'Simulated disconnect'}
    }
    function Start-Sleep {
        if ($calls.Count -ne 1) {throw 'End of exercise'}
        (Get-Content collectors/ports.csv) -replace '10.20.4.102','10.20.4.103' | Set-Content $temp.FullName
    }
    try { ./collectors/Collect.ps1 @trial } catch { if ($_.Exception.Message -ne 'End of exercise') {throw} }
    if (($calls -join ',') -ne 'primary.example 10.20.4.102,standby.example 10.20.4.103') {throw 'Expected only a fresh sample on failover'}
} finally {
    Remove-Item -LiteralPath $temp.FullName,($temp.FullName+'.json') -ErrorAction SilentlyContinue
}
'Collector checks passed'
function snmpwalk {
    $global:LASTEXITCODE=0
    if($args[-1] -like '*.7'){'.1.0.8802.1.1.2.1.4.1.1.7.44.3.1 "Gi0/2"'}
    else {'.1.0.8802.1.1.2.1.4.1.1.9.44.3.1 "CORE-1"'}
}
$links=@(Get-ManagedNeighbors 'edge.example.org')
if($links.Count -ne 1 -or $links[0].remotePort -ne 'Gi0/2' -or $links[0].localPort -ne '3' -or $links[0].remote -ne 'CORE-1'){throw 'LLDP join failed'}
