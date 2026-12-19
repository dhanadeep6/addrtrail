# Read the forwarding table of a configured, managed bridge. Net-SNMP supplies authPriv settings.
function Get-BridgeRows($ProfileData) {
    $device=[string]$ProfileData.bridge
    if ($device -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.-]+$' -or !$ProfileData.edgePorts) { throw 'Specify a bridge and edgePorts' }
    $base='.1.3.6.1.2.1.17.4.3.1.2'
    $lines = & snmpwalk -v3 -l authPriv -On -Oq -t 3 -r 1 $device $base
    if ($LASTEXITCODE -ne 0) { throw 'SNMP collection failed' }
    foreach ($line in $lines) {
        if (!$line.StartsWith($base+'.')) { throw 'Missing BRIDGE-MIB forwarding table' }
        $parts=$line.Substring($base.Length+1) -split '\s+'
        if ($parts.Count -ne 2 -or $parts[1] -notmatch '^\d+$') { throw 'Unexpected SNMP response' }
        $port=[int]$parts[1]
        if ($port -notin $ProfileData.edgePorts) { continue }
        $octets=[byte[]]($parts[0] -split '\.')
        if ($octets.Count -ne 6) { throw 'Invalid bridge MAC' }
        @{mac=[BitConverter]::ToString($octets);switchName=$device;location="Bridge port $port"}
    }
}

function Get-ManagedNeighbors($Device) {
    if ($Device -notmatch '^[a-zA-Z0-9][a-zA-Z0-9.-]+$') { throw 'Invalid managed bridge' }
    $ports=@{}
    foreach ($column in 7,9) {
        $base=".1.0.8802.1.1.2.1.4.1.1.$column"
        $lines=& snmpwalk -v3 -l authPriv -On -Oq -t 3 -r 1 $Device $base
        if ($LASTEXITCODE -ne 0) { throw 'LLDP unavailable' }
        foreach ($line in $lines) {
            if (!$line.StartsWith($base+'.')) { continue }
            $suffix=$line.Substring($base.Length+1)
            if ($suffix -notmatch '^(\d+\.(\d+)\.\d+)\s+(.+)$') {continue}
            $index=$Matches[1]
            $local=$Matches[2]
            $value=$Matches[3].Trim('"').Trim()
            if (!$value -or $value.Length -gt 255) {continue}
            if ($column -eq 7) { $ports[$index]=$value }
            else { @{localPort=$local;remote=$value;remotePort=$ports[$index]} }
        }
    }
}
