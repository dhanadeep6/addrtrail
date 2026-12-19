# Leasewatch v0.3 operator guide

## Start with one site

Run **npm run wizard** from the checkout on the host that will run Leasewatch. Open the link on that machine. It contains a one-time secret, expires after ten minutes and is cleared from the address bar when loaded. Run the wizard again if you reload the page. Use one setup session at a time. Do not open the link through a proxy or send it to other people.

Pick a site, choose a collector type and give each collector a unique name. Agent names must match COMPUTERNAME. Save once. New entries go to config.json. Existing entries remain unchanged. Start or restart the server. On a new deployment the dashboard listens on http://127.0.0.1:8443. Follow [operations](operations.md) for TLS, tokens and actual collection. The wizard only creates the configuration.

## Reconstruct a handoff

Open the demo, click **Time machine**, then **View snapshot**. In a newly started demo, FIN-014 used Wi-Fi before the switch. Choose **Back to live** to see its wired route. The demo simulates the previous hour. Its event history is illustrative.

The live server archives the combined address, collector and capacity state about once a minute after the first collector reports. The display uses browser-local time. Select a date and time. It shows the latest sample at or before that time and pauses live updates. If the nearest earlier sample is over 90 seconds old, the dashboard reports a gap and leaves the current view unchanged. Compare the displayed sample timestamp with the requested time. Events and handoffs have independent record limits. A point-in-time sample cannot prove continuous traffic.

Frames are gzip-compressed inside SQLite. The default limit of 1,440 frames covers roughly a day under continuous operation. Change frameLimit in config.json to an integer from 1 to 10,080 and restart to adjust the number retained. Old frames are pruned on the next save. This is a count limit, so monitor disk usage and set an appropriate privacy policy. Event logs and snapshots are stored separately. Building large snapshots consumes CPU, memory and storage.

## Interpret evidence

- **Corroborated** means at least two distinct live source types reported the same MAC and IP. These sources may share upstream data. This describes the address association only.
- **Single feed** means one type of recent IP evidence.
- **Disputed** means the reports conflict. The result withholds the user and preferred route.
- **Unverified** includes disconnected interfaces, leases without fresh evidence and MAC-only observations.

Filter Addresses by evidence strength. Devices groups adapters only within a site and a uniquely reporting agent. A laptop without an agent can appear once per MAC. Topology uses reported locations. It cannot infer uplinks or physical cabling. A MAC-only location cannot establish current IP usage. Each topology page contains up to 50 address records.

Scopes consumes optional DHCP snapshot statistics in an array named scopes, for example [{"id":"192.0.2.0","used":91,"free":9}]. The collector uses Get-DhcpServerv4ScopeStatistics. A fresh scope warns at 90% of used plus free. This calculation is a current utilization indicator, not an exhaustion forecast. Zero-capacity and stale entries do not trigger warnings. Keep redundant servers separate when reviewing their scope totals.

**Export CSV** saves all matching rows from the selected view. Snapshot exports reflect the displayed sample. History and Handoffs use the latest 500 available changes each. CSV cells with common spreadsheet formula prefixes are escaped. Protect exported identities and avoid sharing production files in public issues.

## Create an integration without server changes

The Node.js plugin runner accepts data-only JSON manifests. Try it offline first.

~~~sh
node scripts/plugin.js plugins/wireless.json preview plugins/example.json
node scripts/plugin.js plugins/ports.json preview plugins/example.json
~~~

Copy a manifest into private/. Set version to 1 and kind to switch, wifi or radius. Specify path to select an array, or omit path for a root array. The filters object applies exact, case-sensitive typed matches. Use it to keep current sessions. The fields object maps normalized names to dotted paths. MAC is required. Map seen to Unix seconds when available. Omitting seen uses the fetch timestamp, so only use that with a current-state feed.

For paginated responses, next names a dotted path to a relative or absolute same-origin URL, ending in null or an empty string. Missing continuation fields, redirects, cross-origin URLs, cycles and more than 100 pages abort the import. The runner submits only after collecting a complete snapshot. An empty successful snapshot clears the source. The server determines the source type from the token. Match it to the manifest.

Provide NETWORK_API_URL, optional NETWORK_API_TOKEN for bearer authentication, LEASEWATCH_URL and the individual LEASEWATCH_TOKEN using your service environment. Run **node scripts/plugin.js private/your-plugin.json send** once per poll from a trusted machine. Schedule it within the 180-second freshness window. Keep the collector credentials separate from the management API credentials. For other authentication schemes or protocols use an external adapter.

## Back up and restore

On a native deployment run **npm run backup** from the live server directory. This creates a separate SQLite copy under private/ and checks it with PRAGMA quick_check. Restrict the directory to trusted operators. The database includes user and network history. Store encrypted backups and a separately protected copy of config.json and TLS material according to policy. This command does not access Docker named volumes.

To restore, stop the server and keep a copy of the current data directory. Place the verified backup as watch.db in a fresh data directory, restore matching configuration and permissions, then restart and check Sources and Time machine. Never overwrite the only remaining copy.
