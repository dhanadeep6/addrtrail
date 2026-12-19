# Operations workspace · v0.5 pilot

Start with **npm run demo** on Node 24. Open http://127.0.0.1:8787 and select **Operations**. The workspace captures the displayed snapshot and the selected site. Reopen it to refresh. A monitor account can see collector health only. The Operations workspace, incident data, metrics and plugin catalog require viewer access on a live server.

## Five-minute walkthrough

1. Open Overview. The sample intentionally mixes laptop handoffs, a busy DHCP pool and unconfirmed leases. Read the score components and coverage by segment.
2. Choose Compare and use the suggested earlier time in a fresh demo. The Wi-Fi and Ethernet addresses for FIN-014 swap states. Set both times to compare two archived samples. Missing samples are reported as gaps.
3. Open Device passports. Filter by FIN-014. Check both addresses, preferred route and evidence age. The incident timeline also combines address, route and adapter changes across devices.
4. In Digital twin choose a switch and an AP below it. Nested failures count each address once. Check how many devices have another observed attachment point.
5. Inspect Floor plan and select a numbered point. Check Traffic to see adapter rates. Then use Private export and open the resulting case on another computer with **npm run case -- path/to/case.json**. Review the report before sharing it.

## What the numbers mean

The health score averages the available fractions for fresh collectors, observed address records, records without a conflict, and fresh pools below 90 percent utilization. Missing groups are omitted. There is no score for a completely empty installation. A stale lease can lower the result even on a functioning network. This indicator does not measure uptime.

Coverage includes known addresses only. A device passport links one enrolled agent inside its site. Unmanaged devices use the site, VRF, VLAN and MAC. Never merge identities solely on a hostname. Timelines draw on the last 500 available entries from each of the three logs, up to the selected snapshot. Same-second changes and sampling gaps can limit reconstruction. Tables show up to 500 matching rows.

The digital twin models dependencies from reported router, switch, AP and port paths. It shows records that would lose their reported path and devices with other known paths. It does not calculate spanning trees, routing convergence, packet reachability or failover. The separate **Simulate outage** action models loss of monitoring evidence.

Lease planning uses duration in hours plus recent utilization and growth. It offers a small trial only when the pool is at least 85 percent used, the measured series is sufficient, growth is positive and the fit is strong. Check actual client churn and renewal capacity first. A suggested trial halves the current lease, down to four hours. It never modifies DHCP.

## Add live metadata

Update the PowerShell collector on the management host and agents. The DHCP collector sends leaseHours when available. Windows agents derive receive and send rates from consecutive byte counters, separated by at most 90 seconds. The first sample and resets have no rate. Map optional API or CSV fields as shown below.

~~~json
{
  "rows": [{
    "ip": "192.0.2.50",
    "mac": "02:00:00:00:00:50",
    "router": "R1",
    "switchName": "Switch 2",
    "ap": "AP 1",
    "location": "West office",
    "floor": "Floor 1",
    "x": 25,
    "y": 70,
    "rxBps": 1200000,
    "txBps": 420000
  }]
}
~~~

Use x and y percentages from the top left, from 0 through 100. The optional local PNG or JPEG floor image is stretched to a 2:1 canvas and stays in the browser until you change floor, switch tools or close the workspace. Pin placement is a supplied network attachment point. It cannot determine a person's position.

Both rate fields are bits per second from the endpoint perspective. A trusted feed should supply rates only when attributable to that specific interface. A trunk's combined rate is unsuitable. Dual-stack addresses on one adapter count once. VPN and underlying physical interfaces can overlap. A reported console user does not uniquely identify who generated traffic.

## Investigation and self-service

The dashboard flags stale collectors, disputed assignments, rapid handoffs, capacity pressure and retained leases. Investigate → Ask local AI uses only aggregate counts and these signal codes with the operator question. It asks for hypotheses and verification steps. The model can be wrong and cannot change leases. See [the setup guide](roadmap.md) for the local 30B ceiling. The rule-based analysis works without a model.

On Windows a user can run this locally without server credentials. Replace the documentation IP with an authorized internal destination. The command reads routes and interfaces without network probes.

~~~powershell
./collectors/Check-Connection.ps1 -Target 192.0.2.1 -PrivateReport
~~~

The private option replaces adapter names and IPs with numbers and counts. Omit it to inspect the actual local addresses. Diagnostic messages from the OS may still include details, so review output before sharing.

## Privacy, monitoring and open source

- Mask CSV is selected by default. It replaces identifiers, timestamps and free-text fields with per-file aliases. Numeric counts, statuses and ordering can still identify a small environment. Uncheck it only for authorized internal exports. This setting does not mask the dashboard or database.
- Private export creates a separate allowlisted JSON summary with numbered devices and relative minutes. It has no mapping back to names. Associations can still be sensitive. Review the preview before publishing any case.
- Scrape **GET /metrics** with a viewer bearer token or trusted viewer certificate over the existing protected connection. The Prometheus text output contains aggregate gauges only. Use a trusted scraper since a viewer credential can also access the dashboard data. Do not expose the endpoint publicly.
- Plugin catalog lists data-only community manifests bundled with the release. Downloads do not execute code. There is no tracking, public upload, automatic installation or remote update service. Use **npm run catalog** to test bundled examples. See [contribution steps](../CONTRIBUTING.md).

## Upgrade and limits

Back up the database and private configuration. Restart the server from the updated tree, refresh the browser and redeploy the revised collectors. Older snapshots remain readable, but they lack new rate, duration and floor data. Test profiles, forecasts and incident rules against representative equipment before relying on them. This version is a pilot.
