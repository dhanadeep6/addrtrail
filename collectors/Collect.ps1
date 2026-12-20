param(
    [Parameter(Mandatory)][uri]$Server,
    [ValidateSet('Agent','DHCP','Network')][string]$Mode='Agent',
    [string]$Target,
    [string]$DhcpServer=$env:COMPUTERNAME,
    [string]$Profile,
    [string]$Token=$env:LEASEWATCH_TOKEN,
    [int]$Interval=30,
    [switch]$Once,
    [switch]$Preview,
    [uri]$BackupServer
)
$ErrorActionPreference='Stop'
if ($Server.Scheme -ne 'https' -and !$Server.IsLoopback) { throw 'Use HTTPS' }
$destination=$Server
if ($BackupServer -and ($Server.Scheme -ne 'https' -or $BackupServer.Scheme -ne 'https' -or $BackupServer.UserInfo -or $BackupServer.Query -or $BackupServer.Fragment -or $BackupServer.AbsolutePath -ne '/' -or $Server.Authority -eq $BackupServer.Authority)) { throw 'Specify distinct HTTPS gateways for the same cluster' }
if (!$Token -and !$Preview -and $Mode -eq 'Agent' -and (Test-Path (Join-Path $PSScriptRoot 'agent.token'))) {
    $Token=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'agent.token') -Raw).Trim()
}
if (!$Preview -and !$Token) { throw 'Set LEASEWATCH_TOKEN' }
if ($Mode -eq 'Agent' -and !$Target) { throw 'Set Target to an internal IP destination' }

$script:TrafficCache=@{}
function Get-EndpointSnapshot {
    $sampleTime=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $counters=@{}
    try {
        foreach ($counter in Get-NetAdapterStatistics) { $counters[$counter.Name]=$counter }
    } catch { Write-Verbose 'Traffic counters unavailable' }
    $best = $null
    try { $best = Find-NetRoute -RemoteIPAddress $Target | Where-Object { $_.IPAddress } | Select-Object -First 1 }
    catch { Write-Warning 'Route unavailable' }
    $addresses = @(Get-NetIPAddress | Where-Object {
        $_.AddressState -eq 'Preferred' -and $_.IPAddress -notmatch '^(127\.|169\.254\.|fe[89ab][0-9a-f]:|::1$|::$|0\.0\.0\.0$)'
    })
    $adapters=@(Get-NetAdapter)
    $vpnNames=@()
    if (Get-Command Get-VpnConnection -ErrorAction SilentlyContinue) {
        foreach ($globalProfile in @($true,$false)) {
            try {
                $vpnNames+=@(Get-VpnConnection -AllUserConnection:$globalProfile | Where-Object ConnectionStatus -eq 'Connected' | Select-Object -ExpandProperty Name)
            } catch { Write-Verbose 'Unable to read VPN profiles' }
        }
    }
    $rows = foreach ($adapter in $adapters) {
        $mac=[string]$adapter.MacAddress
        if ($mac -notmatch '^([a-f0-9]{2}[-:]){5}[a-f0-9]{2}$' -or $mac -eq '00-00-00-00-00-00') { $mac='' }
        $id=[string]$adapter.InterfaceGuid
        if (!$id) { $id='if-'+$adapter.ifIndex }
        $rx=$null
        $tx=$null
        $counter=$counters[$adapter.Name]
        $last=$script:TrafficCache[$id]
        if ($counter -and $adapter.Status -eq 'Up') {
            $received=[double]$counter.ReceivedBytes
            $sent=[double]$counter.SentBytes
            if ($last -and $sampleTime -gt $last.at -and $sampleTime-$last.at -le 90000 -and $received -ge $last.rx -and $sent -ge $last.tx) {
                $rx=[Math]::Round(($received-$last.rx)*8000/($sampleTime-$last.at))
                $tx=[Math]::Round(($sent-$last.tx)*8000/($sampleTime-$last.at))
            }
            $script:TrafficCache[$id]=@{rx=$received;tx=$sent;at=$sampleTime}
        } else { $script:TrafficCache.Remove($id) }
        $description=[string]$adapter.InterfaceDescription
        $category=''
        $link = switch ([int]$adapter.NdisPhysicalMedium) {
            9 {'Wi-Fi'} 1 {'Wi-Fi'} 14 {'Ethernet'} default {$adapter.Name}
        }
        if ($adapter.Name -in $vpnNames -or $description -match 'WireGuard|AnyConnect|OpenVPN|GlobalProtect|VPN Adapter') {
            $link='VPN'; $category='VPN'
        } elseif ($link -ne 'Wi-Fi' -and ($adapter.PnPDeviceID -like 'USB\*' -or $description -match 'USB.*(Ethernet|GbE|LAN)|Dock.*Ethernet')) {
            $category='USB Ethernet'
        } elseif ($description -match 'Hyper-V|VMware|VirtualBox|VirtIO|vEthernet') {
            $category='Virtual'
        }
        if ($adapter.Status -in 'Disconnected','Disabled','Not Present') {
            @{mac=$mac;link=$link;up=$false;adapterId=$id;description=$description;category=$category}
        } elseif ($adapter.Status -eq 'Up') {
            foreach ($addr in $addresses) {
                if ($addr.InterfaceIndex -eq $adapter.ifIndex) {
                    @{mac=$mac;rxBps=$rx;txBps=$tx;adapterId=$id;description=$description;category=$category;link=$link;up=$true;ip=$addr.IPAddress;preferred=($addr.IPAddress -eq $best.IPAddress -and $addr.InterfaceIndex -eq $best.InterfaceIndex)}
                }
            }
        }
    }
    foreach ($addr in $addresses) {
        if ($addr.InterfaceAlias -in $vpnNames -and $addr.InterfaceIndex -notin $adapters.ifIndex) {
            $rows=@($rows)+@(@{adapterId='VPN-'+$addr.InterfaceAlias;category='VPN';link='VPN';up=$true;ip=$addr.IPAddress;preferred=($addr.IPAddress -eq $best.IPAddress -and $addr.InterfaceIndex -eq $best.InterfaceIndex)})
        }
    }
    @{agentVersion='0.9.0';target=$Target;host=$env:COMPUTERNAME;user=(Get-CimInstance Win32_ComputerSystem).UserName;rows=@($rows)}
}

function Get-LeaseSnapshot {
    $stats = @()
    $rows = foreach ($scope in Get-DhcpServerv4Scope -ComputerName $DhcpServer) {
        try {
            $usage=Get-DhcpServerv4ScopeStatistics -ComputerName $DhcpServer -ScopeId $scope.ScopeId
            $stats+=@{id=$scope.ScopeId.ToString();used=[long]$usage.InUse;free=[long]$usage.Free;leaseHours=$scope.LeaseDuration.TotalHours}
        } catch { Write-Warning "Statistics unavailable for $($scope.ScopeId)" }
        foreach ($lease in Get-DhcpServerv4Lease -ComputerName $DhcpServer -ScopeId $scope.ScopeId) {
            $mac=$lease.ClientId -replace '[-:]',''
            if ($mac -match '^[a-fA-F0-9]{12}$') {
                @{mac=$mac;ip=$lease.IPAddress.ToString();host=$lease.HostName}
            } else { Write-Warning "Skipped non-MAC client ID for $($lease.IPAddress)" }
        }
    }
    @{rows=@($rows);scopes=$stats}
}

function Get-MappedValue($Item,[string]$Path) {
    if (!$Path) { return $null }
    foreach ($part in $Path.Split('.')) { $Item=$Item.$part }
    return $Item
}

function Get-NetworkSnapshot {
    $cfg=Get-Content -LiteralPath $Profile -Raw | ConvertFrom-Json
    $stamp=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    if ($cfg.bridge) {
        . (Join-Path $PSScriptRoot 'Bridge.ps1')
        $bridgeRows=@(Get-BridgeRows $cfg)
        $platform=''
        if (Get-Command snmpget -ErrorAction SilentlyContinue) {
            $info=& snmpget -v3 -l authPriv -Oqv -t 3 -r 1 $cfg.bridge .1.3.6.1.2.1.1.1.0
            if ($LASTEXITCODE -eq 0) { $platform=([string]$info -replace '[\r\n]',' ') }
        }
        if ($platform.Length -gt 255) { $platform=$platform.Substring(0,255) }
        $report=@{rows=$bridgeRows;platform=$platform}
        if ($cfg.lldp -eq $true) {
            try { $report.neighbors=@(Get-ManagedNeighbors $cfg.bridge) }
            catch { Write-Warning 'LLDP unavailable. Sending forwarding records only.' }
        }
        return $report
    }
    if ($cfg.csv) {
        $stamp=([DateTimeOffset](Get-Item -LiteralPath $cfg.csv).LastWriteTimeUtc).ToUnixTimeSeconds()
        if ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()-$stamp -gt 180) { throw 'Stale CSV export' }
        $items=@(Import-Csv -LiteralPath $cfg.csv)
    } else {
        if (([uri]$cfg.url).Scheme -ne 'https') { throw 'HTTPS required' }
        $headers=@{}
        if ($cfg.header) {
            if (!$env:NETWORK_API_TOKEN) { throw 'Set NETWORK_API_TOKEN' }
            $headers[$cfg.header]=[string]$cfg.prefix+$env:NETWORK_API_TOKEN
        }
        $response=Invoke-RestMethod -Uri $cfg.url -Headers $headers -MaximumRedirection 0 -TimeoutSec 20
        $items=$response
        if ($cfg.path) { $items=Get-MappedValue $response $cfg.path }
        if ($null -eq $items) { throw 'Missing client list' }
    }
    $rows=foreach ($item in $items) {
        $include=$true
        foreach ($filter in $cfg.filters.PSObject.Properties) {
            if ((Get-MappedValue $item $filter.Name) -ne $filter.Value) { $include=$false }
        }
        if (!$include) { continue }
        $row=@{seen=$stamp}
        foreach ($field in $cfg.fields.PSObject.Properties) {
            $value=Get-MappedValue $item $field.Value
            if ($field.Name -eq 'seen') {
                if (!$value) { throw 'Missing observation time' }
                $row.seen=[long]$value
            } else { $row[$field.Name]=[string]$value }
        }
        if (!$row.mac) { throw 'Check MAC mapping' }
        if ($cfg.directoryServer -and $row.user) {
            $identity=($row.user -split '\\')[-1]
            $account=Get-ADUser -Identity $identity -Server $cfg.directoryServer
            if (!$account.Enabled) { $row.user='' }
            else { $row.user=$account.UserPrincipalName }
        }
        $row
    }
    @{rows=@($rows)}
}

$watch=$false
$eventName='Leasewatch-'+[guid]::NewGuid().ToString()
if ($Mode -eq 'Agent' -and !$Once -and !$Preview) {
    try {
        Register-ObjectEvent -InputObject ([System.Net.NetworkInformation.NetworkChange]) -EventName NetworkAddressChanged -SourceIdentifier $eventName | Out-Null
        $watch=$true
    } catch { Write-Warning 'Address change notifications unavailable. Using periodic polling.' }
}
try {
do {
    try {
        $body=switch ($Mode) {
            Agent {Get-EndpointSnapshot}
            DHCP {Get-LeaseSnapshot}
            Network {Get-NetworkSnapshot}
        }
        $json=ConvertTo-Json -InputObject $body -Depth 5 -Compress
        if ($Preview) { $json; break }
        try {
            Invoke-RestMethod -Uri ([uri]::new($destination,'/api/snapshot')) -Method Post -MaximumRedirection 0 -Headers @{Authorization="Bearer $Token"} -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) -TimeoutSec 20
        } catch {
            $status=[int]$_.Exception.Response.StatusCode
            if ($BackupServer -and !$Once -and ($status -eq 0 -or $status -ge 500)) {
                if ($destination -eq $Server) { $destination=$BackupServer } else { $destination=$Server }
                Write-Warning 'Gateway unavailable. Switching the next fresh sample to the other gateway.'
            }
            throw
        }
    } catch {
        if ($Once -or $Preview) { throw }
        Write-Warning $_.Exception.Message
    }
    if ($watch) {
        if (Wait-Event -SourceIdentifier $eventName -Timeout $Interval) {
            Start-Sleep -Milliseconds 1200
            Remove-Event -SourceIdentifier $eventName -ErrorAction SilentlyContinue
        }
    } elseif (!$Once) { Start-Sleep -Seconds $Interval }
} while (!$Once)

} finally {
    if ($watch) { Unregister-Event -SourceIdentifier $eventName }
}
