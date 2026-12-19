# Standalone self-service diagnostics. No server, elevation, network probes or upload.
[CmdletBinding()]
param([Parameter(Mandatory)][ipaddress]$Target,[switch]$PrivateReport)
$ErrorActionPreference='Stop'
$route=$null
try { $route=Find-NetRoute -RemoteIPAddress $Target.IPAddressToString | Where-Object IPAddress | Select-Object -First 1 }
catch { Write-Warning 'No route was selected for this destination.' }
$addresses=@(Get-NetIPAddress | Where-Object AddressState -eq 'Preferred')
$index=0
foreach ($nic in Get-NetAdapter) {
    $index++
    $ips=@($addresses | Where-Object { $_.InterfaceIndex -eq $nic.ifIndex -and $_.IPAddress -notmatch '^(fe[89ab]|169\.254\.|127\.|::1$)' })
    $preferred=($null -ne $route -and $nic.ifIndex -eq $route.InterfaceIndex)
    $note=if ($nic.Status -ne 'Up') {'Link down. An old lease can remain valid.'}
        elseif (!$ips.Count) {'No usable address. Check cable, Wi-Fi association and DHCP.'}
        elseif ($preferred) {'Selected route. Check the application and DNS if access still fails.'}
        else {'Up. Windows selected another route or no route for the target.'}
    [pscustomobject]@{
        Adapter=if ($PrivateReport) { "Adapter $index" } else { $nic.Name }
        State=$nic.Status
        Address=if ($PrivateReport) { "$($ips.Count) usable" } else { $ips.IPAddress -join ', ' }
        Preferred=$preferred
        Guidance=$note
    }
}
