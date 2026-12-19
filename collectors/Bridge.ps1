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
