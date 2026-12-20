# AddrTrail

**See which IP a laptop is using when DHCP still lists both Wi-Fi and Ethernet.**

[![Test](https://github.com/dhanadeep6/addrtrail/actions/workflows/test.yml/badge.svg)](https://github.com/dhanadeep6/addrtrail/actions/workflows/test.yml)
[Validation labs and deployment](docs/validation.md) · [MIT license](LICENSE) · [Collector setup](docs/operations.md) · [Security](SECURITY.md)

AddrTrail combines Windows DHCP leases, switch ports, wireless sessions and optional Windows agent reports in a self-hosted IPv4 and IPv6 dashboard. It never changes a lease.

| Example laptop | DHCP record | Endpoint evidence | Result |
| --- | --- | --- | --- |
| FIN-014 over Wi-Fi | 10.20.4.101 | Adapter down | Disconnected |
| FIN-014 over Ethernet | 10.20.4.102 | Selected for 10.20.0.10 | Preferred route |

Click either IP to inspect the source timestamps, linked adapters and recent handoffs. A lease alone is unconfirmed. A preferred route is destination-specific. Reports do not prove who generated individual packets.

![AddrTrail demo showing Fin-014 on Ethernet with its Wi-Fi address marked disconnected](docs/dashboard.png)

**Pilot release** · [Download v0.11.0](https://github.com/dhanadeep6/addrtrail/releases/tag/v0.11.0) · [Try the demo](#try-the-demo) · [Contribute](CONTRIBUTING.md)

## Try the demo

Download the [source ZIP](https://github.com/dhanadeep6/addrtrail/archive/refs/heads/main.zip) and extract it, or clone the repository.

~~~sh
git clone https://github.com/dhanadeep6/addrtrail.git
cd addrtrail
~~~

Choose **one** launch method and open [localhost:8787](http://127.0.0.1:8787). Sample data stays in memory.

| Environment | Start | Stop |
| --- | --- | --- |
| Windows with Node.js 24 | Double-click Start-Demo.cmd | Ctrl+C |
| Windows, macOS or Linux with Node.js 24 | node server.js --demo | Ctrl+C |
| npm with Node.js 24 | npm run demo | Ctrl+C |
| Docker with Compose | docker compose up --build -d | docker compose down |

No npm install, AI model or cloud account is required. If port 8787 is busy, use **node server.js --demo 8788** or set DEMO_PORT for Compose.

### Your first investigation

1. Search for **Fin-014**. Open **10.20.4.102** and check which sources saw the wired connection.
2. Open **10.20.4.101**. Find the evidence that explains why Wi-Fi is disconnected even though its lease remains.
3. Open **Handoffs** to see the change over time. Try **Simulate outage** to see how missing evidence affects the dashboard.

## Help improve AddrTrail

If the demo solves a problem you recognize, **star this repository** so you can find it again. For release updates, use **Watch → Custom → Releases**.

| I want to… | Start here |
| --- | --- |
| Report a confusing result or request an integration | [Open an issue with synthetic data](https://github.com/dhanadeep6/addrtrail/issues/new/choose) |
| Add a controller or switch mapping | [Plugin contribution guide](CONTRIBUTING.md#publish-a-mapping-in-the-plugin-catalog) |
| Test a real handoff privately | [Field validation guide](docs/validation.md#verify-a-real-handoff) |
| Evaluate the pilot for my team | [Readiness checklist](docs/readiness.md) |

## Guided local setup

Run **npm run wizard** and open the one-time local link printed by the terminal. Choose the site, add the collectors you have and save. Start the dashboard with **npm start**. The wizard adds sources without replacing existing names or displaying tokens. Close the terminal with Ctrl+C to cancel. See the [v0.3 feature guide](docs/explore.md) for replay, plugins and backup.

## Start a private pilot from the command line

Use Node.js 24. Replace the sample names and omit collectors you do not have.

~~~sh
node configure.js dhcp:HQ switch:Floor2 wifi:Campus agent:FIN-014
npm start
~~~

Open [localhost:8443](http://127.0.0.1:8443) on the server. Copy the viewer token from the locally generated **config.json** into the sign-in field. The monitor token only shows source health, including source names. A new live instance starts empty. Keep the file private. Configure trusted HTTPS before connecting remote clients.

Follow the [setup guide](docs/operations.md) for Windows DHCP, multi-site monitoring, Docker with TLS, agent installation and network profiles. The dashboard refreshes every 10 seconds. Windows address changes trigger a report with periodic polling as a fallback.

## What's new in v0.11

[Run the validation labs](docs/validation.md) for simulated handoffs, Keycloak login, PostgreSQL failover and endurance testing. The guide also covers Entra discovery, deployment checks and fleet monitoring. Physical hardware, live tenant policy, production fencing and independent review still need field validation.

<details>
<summary>Earlier releases and upgrade notes</summary>

Previously Leasewatch. For an existing checkout run `git remote set-url origin https://github.com/dhanadeep6/addrtrail.git`. Keep the existing data directory, LEASEWATCH_* settings, Windows task and Prometheus names. When upgrading with Compose, reuse the original project name to keep the same volumes.

## AddrTrail v0.10 validation pilot

Open **Operations → Compare → Show differences** in a fresh demo. The handoff panel checks the preferred route, old Wi-Fi lease, adapter state and controller and switch evidence. **Save counts only** exports a summary for the selected site and comparison. [Run the endpoint preview, database promotion drill and upgrade check](docs/validation.md).

## AddrTrail v0.9 reliability pilot

[Configure database and gateway failover](docs/enterprise.md#multiple-postgresql-routes) and follow the [recovery and load checks](docs/readiness.md). Cluster nodes can recover rapid Wi-Fi and Ethernet handoffs between polls. The new PostgreSQL routes and Windows backup gateway are optional. The SQLite-only demo still works without additional packages.

## AddrTrail v0.8 pilot

Open **Operations → LLDP neighbors** to see the demo switch links. See the [enterprise staging guide](docs/enterprise.md) for optional OpenID Connect, agent administration, shared PostgreSQL observations, application failover, DHCP usage alerts and local AI triage. Browse the [community catalog](plugins/README.md).

The default demo still requires only Node.js 24 or Docker. OIDC and PostgreSQL use separately locked packages. Shared live state preserves independent local history on each node. The [production acceptance check](docs/enterprise.md#production-acceptance) requires evidence from your own deployment.

## AddrTrail v0.7 pilot

[Incident notifications](docs/notifications.md) can send a reference to Jira, ServiceNow, Teams Workflows or a JSON receiver. They are disabled by default. Open **Operations → Operational checks** to inspect the local evidence.

Successful main builds publish an **addrtrail-source** workflow artifact containing a source ZIP, SHA256SUMS and a CycloneDX file inventory. Extract the workflow artifact first. For a downloaded release use the attached addrtrail ZIP. Verify that ZIP with the GitHub CLI using its actual file name.

~~~sh
gh attestation verify addrtrail-COMMIT.zip --repo dhanadeep6/addrtrail
~~~

The inventory covers tracked source files. Supply Node.js, optional external programs and container base images separately. GitHub's automatically generated repository downloads and locally generated ZIPs may differ from the attested archive.

## v0.6 pilot

Use **Operations → IP investigation** to inspect a saved address and **Operational checks** to see incident evidence and source drift. The [deployment and recovery guide](docs/readiness.md) covers directory exports, privacy, secondary delivery, fleet health, audit logs, offline bundles and restore drills.

</details>

## Operations workspace

Open **Operations** for a site-specific investigation workspace. Try **Compare** in a fresh demo to see the two sides of the Wi-Fi to Ethernet handoff. In **Digital twin**, select a reported switch or access point to see which endpoints depend on that path. No infrastructure changes are made.

- Explore device passports, incident timelines, segment coverage and the health score.
- Review floor plans, adapter traffic and DHCP lease planning suggestions.
- Share a masked case file with a contributor and inspect it offline with **npm run case -- path/to/case.json**.
- Try the self-service Windows checker, Prometheus gauges and bundled plugin catalog.

Read the [Operations walkthrough](docs/operations-workspace.md) for the data format, privacy boundaries and setup. CSV exports mask identifiers by default.

## Evidence and outage simulation

**Simulate outage** compares the current evidence with a selected source type excluded. Check which user identities, routes and locations would disappear without stopping any collectors. Try it with Windows agents, then open **Investigate** and search for VPN sessions or IPv6 addresses.

[Dual-stack setup, branch collectors, client certificates and release limits](docs/roadmap.md)

## What you can investigate

- **Addresses** shows the IP, MAC, reported user, adapter state and supporting sources. Conflicts suppress user attribution.
- **Topology** shows expandable groups of endpoints by site and reported attachment point. Click an address for evidence.
- **Devices** groups adapters by enrolled agent or MAC. **Scopes** shows usage and free capacity from Windows DHCP statistics.
- **Time machine** replays saved samples across all tabs. Export filtered results as CSV, including matches beyond the current page.
- **History** shows recent state changes. **Handoffs** tracks changes of the preferred physical adapter for a destination.
- **Sources** shows freshness. Warnings surface late collectors and conflicts.
- **Optional tools** include a historical query and local Ollama count summaries. See the [operations guide](docs/operations.md).

## Scope and validation

This is pilot software. Built-in profiles cover simple HTTPS JSON responses, fresh CSV files, selected SNMPv3 bridge tables and active RADIUS accounting exports. Equipment-specific APIs may require adapters. Windows collectors require Windows. No Internet-facing deployment is recommended.

~~~sh
npm test
pwsh -File tests/collectors.ps1
npm run benchmark
npm run pilot-load
~~~

The benchmark measures 10,000 synthetic lease and switch matches in memory. The pilot-load script also tests local HTTP ingestion, SQLite storage and replay. It does not establish production capacity or detection latency. See [contributing](CONTRIBUTING.md) for test and fixture guidelines.
