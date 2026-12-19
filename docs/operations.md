## Connect a pilot network

1. Run the following once. Replace FIN-014 with the laptop's COMPUTERNAME. Each name must be unique. Omit unused sources and rerun with new names to add collectors.

~~~powershell
node configure.js dhcp:HQ switch:Floor2 wifi:Campus agent:FIN-014
~~~

2. Restrict config.json and data/ to the service account and administrators. The viewer token reads all records. Each source token can replace that source's data. Store tokens in a protected credential store. Never distribute the server config to laptops.
3. For local testing the default is http://127.0.0.1:8443. For LAN use, set bind to the server's LAN IP, cert to the trusted certificate chain PEM path and key to its private key PEM path in config.json. Use forward slashes in paths. Restrict inbound TCP 8443 to authorized devices. Use a DNS name matching the certificate.
4. Run `node server.js`. Open the server URL and enter the viewer token. Restart after config edits. SQLite keeps the latest snapshots and 10,000 change records. The UI shows the latest 500. Removed sources may remain in stored snapshots and history. Plan retention and secure backups accordingly.
5. Run each collector in a separate PowerShell process with its own LEASEWATCH_TOKEN supplied via the process environment. Use a trusted internal IPv4 or IPv6 destination for Target, such as the dashboard IP. Replace the sample values below. Use -Preview to inspect one report without submitting it or -Once to submit once.

~~~powershell
# On a management host with the DHCP Server PowerShell module and read access
./collectors/Collect.ps1 -Server https://watch.example.org:8443 -Mode DHCP -DhcpServer dhcp.example.org -Interval 120

# On the laptop, using the source token for this computer only
./collectors/Collect.ps1 -Server https://watch.example.org:8443 -Mode Agent -Target 10.20.0.10

# On a management host, after replacing the sample profiles with real sources
./collectors/Collect.ps1 -Server https://watch.example.org:8443 -Mode Network -Profile collectors/switch.json
./collectors/Collect.ps1 -Server https://watch.example.org:8443 -Mode Network -Profile collectors/wifi.json
~~~

For continuous operation run collectors at startup through Task Scheduler or GPO with absolute paths, per-machine credentials and restart on failure. Use least privilege and signed scripts under your organization's execution policy. No scripts alter DHCP or adapter settings. The default poll interval is 30 seconds, plus collection time. The UI refreshes every 10 seconds. History samples the combined state every 15 seconds and on dashboard reads. Very short changes can be missed and a restart records a fresh baseline.

## Adding vendors

Copy a profile per switch, controller or export. Register its kind as switch or wifi. Supported input is a complete current client list from one HTTPS GET or a refreshed comma-separated CSV file. Replace the bundled sample CSV path before connecting a live source. Use absolute CSV paths in scheduled tasks.

* url points to an HTTPS JSON API. Set header and prefix to match the provider and inject NETWORK_API_TOKEN separately. Omit path for a root array or use a dotted path to the client list.
* filters selects rows by exact field values. Only include currently connected clients. Map fields from normalized name to source field path. mac is required. ip is optional for network feeds. location, user, host and seen are optional. seen is Unix seconds UTC. If absent the collector uses CSV modification time or API fetch time. Never point this at historical data without filtering it. Synchronize system clocks.
* For a switch use current edge port data, preferably with IP bindings. Exclude trunks, AP uplinks and learned infrastructure addresses. A MAC-only row can corroborate an existing lease but cannot prove IP use. An IP-less MAC with no lease has no address row.
* meraki.json is an example for a single page of Cisco Meraki clients. Replace NETWORK_ID. For wired use Wired instead of Wireless and map location to switchport. Check API freshness and limits. See [Cisco documentation](https://developer.cisco.com/meraki/api-v1/get-network-clients/).
* For paginated APIs, SNMP, RADIUS or custom authentication use an external adapter that aggregates a complete snapshot and posts it directly. Never post individual pages to the same source. POST /api/snapshot with Authorization Bearer followed by the source token and JSON like the example below. Each successful post replaces the prior snapshot. Empty rows clears the source. Limit 8 MiB and 50,000 rows per source.

~~~json
{"rows":[{"mac":"02:00:00:00:00:01","ip":"10.20.4.102","location":"Floor 2 / Port 11"}]}
~~~

## Validate a handoff

Check Sources for fresh feeds. Connect Wi-Fi and verify the IP and MAC against ipconfig. Plug in Ethernet. If Wi-Fi goes down, the next agent report should mark the old lease disconnected. A controller still reporting that IP may cause a temporary conflict. If both adapters remain up, both may be observed. Preferred means Windows selected that interface for Target, not all traffic. VPN routes and virtual adapters may have no preferred physical row. Stop the agent and wait over 90 seconds. Agent-only observations should become unconfirmed if DHCP still lists them, or disappear otherwise. Network evidence expires after 180 seconds and DHCP is labelled stale after 300 seconds.

Assign a separate site to each overlapping address space. Matching uses MAC, address and network segment. Agent-only adapters without a MAC use the enrolled host and interface ID. DHCP client IDs that are not 6-byte MACs are skipped. Randomized MACs and docks can affect correlation. The console username may be blank or differ from an RDP or network identity. Reports are collector assertions, not proof of a person's identity or packet flow. Check conflicting records against the device before acting. Never release leases based on dashboard state.

## Investigating route changes

Select a linked IP address to inspect the source timestamps, reason for the status and other MACs reported by the same enrolled agent. Device grouping is based on the source token and enrolled computer name. Do not share tokens. Conflicting agent claims suppress attribution.

The agent listens for Windows address changes and waits 1.2 seconds for them to settle before reporting. Periodic polling covers missed events and metric-only changes. Handoffs are recorded at ingestion when consecutive reports within 90 seconds for the same destination select different adapters. Intermediate reports with no route, VPN transitions and a sleeping device can leave gaps. The ledger records agent claims independently of network confirmation. It keeps 10,000 transitions and displays the latest 500.


## Multiple sites and roles

Run **node configure.js switch:BR1:East wifi:WLC1:East agent:PC01:East** to create three sources at East. Give the DHCP feed the same site. Names must be unique across sites. Each source belongs to one site. Split a central DHCP export before ingestion if it spans overlapping networks. Unspecified sites use Default. A roaming endpoint requires reassignment. Stop the server before changing config and restart it afterwards.

The viewer sees all sites, identities and history. The monitor sees only collector names, types, sites, counts and timestamps. A source token can submit only its own snapshots. These are shared roles without per-user SSO. The monitor can infer computer names from agent source names.

## Live Docker server

Generate config.json with Node as above. Set bind to 0.0.0.0, port to 8443, cert to private/server.crt and key to private/server.key. Place your trusted PEM files in private/. Allow the container node user (UID 1000) to read the config and key without making either world-readable. Restrict the published port at the host. The live Compose stack uses a named volume for SQLite, separate from a native installation.

~~~sh
docker compose -f compose.live.yaml up --build -d
docker compose -f compose.live.yaml logs
docker compose -f compose.live.yaml down
~~~

## Install the optional agent

On the enrolled Windows machine, provision its unique LEASEWATCH_TOKEN via your normal secret management tooling. Review and sign the PowerShell scripts as required. From elevated PowerShell run the installer once.

~~~powershell
./collectors/Install-Agent.ps1 -Server https://watch.example.org:8443 -Target 10.20.0.10
Get-ScheduledTaskInfo -TaskName LeasewatchAgent
~~~

This creates a startup task running as SYSTEM. The script and token are stored in Program Files under Leasewatch with access limited to administrators and SYSTEM. Check the Sources page for a fresh report. For removal, stop and unregister LeasewatchAgent in Task Scheduler, remove the installation directory after verifying its contents and revoke the token on the server. For a trial use Collect.ps1 in the foreground instead.

## Optional network feeds

- **SNMPv3** uses the local Net-SNMP snmpwalk command with authPriv credentials supplied by your protected Net-SNMP configuration. Copy collectors/bridge.json, set the managed switch name and allowlist its edge bridge port numbers. Run the Network collector using that profile and a switch token. The collector reads the BRIDGE-MIB dot1dTpFdbPort table and optionally sysDescr for platform suggestions. Learned MACs may linger. Bridge numbers can differ from interface indices. VLAN contexts and Q-BRIDGE-MIB need equipment-specific profiles. See [RFC 4188](https://www.rfc-editor.org/rfc/rfc4188) and [Net-SNMP configuration](https://www.net-snmp.org/wiki/index.php/FAQ%3AApplications_11).
- **RADIUS** uses an active-session CSV export from your accounting server. Register a radius source, copy collectors/radius.json and point csv at a protected file. Map Active, Calling-Station-Id, User-Name, Framed-IP-Address, NAS-Identifier, Last-Update (Unix seconds) and Medium. Export one latest row per session, remove stopped sessions and refresh interim updates within 180 seconds. This is not a UDP RADIUS listener.
- **Active Directory** optionally add directoryServer with a domain controller name to a Network profile mapping user to a domain SAM account name. Requires the ActiveDirectory module and read access. It resolves enabled accounts to UPNs. Lookup errors abort that snapshot. Consistent user naming across feeds is important because mismatched identities can cause conflicts. Directory lookup does not verify a console session.

## Investigation commands

Run from the server project directory with config.json or supply LEASEWATCH_VIEWER and LEASEWATCH_URL. History returns up to 25 retained changes at or before the ISO timestamp. It cannot reconstruct unobserved intervals.

~~~sh
node scripts/investigate.js history 10.20.4.102 2026-12-19T10:00:00Z Default
~~~

For optional summaries, run [Ollama](https://docs.ollama.com/quickstart) locally with a downloaded local model of at most 30 billion parameters. Set OLLAMA_MODEL to the local model name. The CLI requires local metadata reporting a parameter count of 30 billion or less. Use a local-only model. The CLI sends aggregate counts and your question to the loopback chat API. Do not put sensitive data in prompts. The model cannot change leases or decide attribution.

~~~sh
node scripts/investigate.js ask "Explain the number of unconfirmed addresses" --demo
~~~
