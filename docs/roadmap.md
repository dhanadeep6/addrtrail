# AddrTrail v0.10 pilot

See [validation drills](validation.md) for route evidence, database promotion and upgrade tests.

Read the [enterprise guide](enterprise.md) for the current pilot. See [Notifications](notifications.md) for external delivery and the README for source provenance. See [Operational readiness](readiness.md) for the v0.6 features and remaining acceptance criteria.

The release numbers below refer to the requested roadmap. Some early features are already in this pilot. The project has not passed a production acceptance review.

| Goal | Available in the pilot | Remaining validation or work |
| --- | --- | --- |
| v0.3 setup and inventory | Local wizard, searchable dashboard and grouped devices | Test with operators and large inventories |
| v0.4 integrations and topology | JSON manifests, CSV, bridge ports, LLDP neighbors and reported paths | Device-specific certification and LLDP port validation |
| v0.5 replay and confidence | Archived samples, evidence labels and source outage preview | Long-running storage tests and retention policy review |
| v0.6 analytics | Capacity alerts, unusual lease rates and exhaustion estimates | Validate against real weekday cycles and changing pools |
| v0.7 enterprise and branches | OIDC, reader certificates, scoped access, batch enrollment, shared snapshots and connection failover | Live Entra trials, credential rollout and infrastructure redundancy |
| v0.8 assistant | Browser evidence lookup and optional local Ollama summaries and constrained triage | Broader natural-language queries and model evaluation |
| v0.9 hardening | Input bounds, TLS, compressed responses, automated tests and a local HTTP workload | Independent security review, sustained multi-user and outage testing |
| v1.0 stable | No stable release yet | Production trials, upgrades, disaster recovery, compatibility and support commitments |

## Dual-stack and network segments

Upgrade the Windows script on managed laptops for virtual interfaces, USB Ethernet and IPv6. It reads preferred IPv4 and IPv6 addresses, excludes loopback and link-local addresses and checks the selected route to one configured destination. Choose an IPv4 or IPv6 target. An adapter may have multiple addresses. Windows DHCP scope collection remains IPv4. The new IPv6 support is for endpoint and mapped network observations. A DUID is not assumed to be a MAC.

Every record is matched inside a site, VRF and VLAN. Set vrf and vlan on each applicable source in config.json or map them on individual network records. Untagged records remain separate. Use VLANs 1–4094, consistent VRF names and matching metadata on DHCP, agent and controller feeds. A per-source default applies to every untagged adapter, so avoid using one default on a device spanning several networks. A device may still group across segments when the same enrolled agent reports its adapters. The history CLI shows VRF and VLAN for each match.

Example network observation:

~~~json
{"rows":[{"mac":"02:00:00:00:00:01","ip":"2001:db8::20","vrf":"Office","vlan":20,"router":"R1","switchName":"SW2","ap":"AP3","location":"Staff","platform":"Aruba","category":"Printer"}]}
~~~

Topology shows only supplied paths. Expand the router, switch and AP to see linked endpoints. The fields router, switchName, ap and platform can also be supplied as source defaults. The SNMP collector optionally reads sysDescr from a configured bridge with Net-SNMP. Sources matches known platform text against vendor patterns and suggests integrations. Treat these as hints. They cannot establish compatibility with a specific firmware release.

## Identity evidence

- **VPN and virtual networking** use connected Windows VPN profile names when available and known adapter descriptions. The Devices tab groups VPN and corporate IPs reported by one enrolled agent. SYSTEM may not see user-specific VPN profiles. The agent cannot identify every third-party client, gateway session or guest VM.
- **Adapter log** records a change in the agent reporting a USB Ethernet MAC, and a change in Wi-Fi MAC for the same enrolled agent and interface GUID. It keeps the latest 10,000 changes and displays 500. Associations are pruned after 30 days during agent ingestion. A shared MAC, driver reset or passthrough configuration can mislead these heuristics. Do not infer a physical dock serial number, a person's movements or the identity of an unmanaged device from these events.
- **Device categories** use source labels when supplied. Accepted labels include Printer, IoT, Virtual, VPN, USB Ethernet, Workstation and Server. Hostname and description patterns can suggest printers, IoT devices and adapter types. Unknown devices stay unknown.
- **Simulate outage** recomputes current evidence for all sites with one source kind omitted. Compare the count of changes in status, confidence, location, preferred routes or user attribution. The first 25 changes are shown. The simulation never stops equipment, writes a new sample or changes DHCP.
- **Investigate** supports direct identifiers, selected topics and simple requests such as “Who is using 10.20.4.102?” It searches the selected site in the current or replayed snapshot. Results carry a timestamp and are refreshed by running the search again.

## Forecasts

Scopes estimates the time to exhaustion from the most recent six hours of minute-level scope usage. It needs at least six samples spanning 30 minutes. Capacity changes and gaps above 30 minutes restart the series. Only positive linear trends with R² of at least 0.70 give an estimate. The dashboard highlights estimated exhaustion within 24 hours. The current 90 percent warning remains available without a forecast. Minute samples are pruned after 24 hours during scope ingestion. The demo uses invented data. Recurrent peaks, failover and lease expiry can make extrapolation inaccurate. Verify with DHCP before changing a pool.

## Distributed collectors

Copy [the example](../plugins/branch.example.json) to private/branch.json on each branch management host. Set the HTTPS server and managed API URLs. Use a unique matching source at the central site for each job. Supply the named token variables from protected service settings, with separate API and upload credentials. Review the [plugin format](explore.md) and test each mapping locally.

~~~sh
node scripts/branch.js private/branch.json --once
node scripts/branch.js private/branch.json
~~~

The first command sends a real snapshot for each job. The second polls independently at 10–150 second intervals plus collection time. Errors cause a fresh poll at the next interval. Old records are never replayed as current after reconnection. No central job scheduler or offline queue is included.

## Reader certificate authentication

For an existing HTTPS installation, configure clientCA as the path to the trusted reader CA PEM file and readers as a JSON object mapping each explicitly allowed client certificate SHA-256 fingerprint to viewer or monitor. Use uppercase colon-delimited hex as printed by **openssl x509 -in reader.crt -noout -fingerprint -sha256**. Supply at least one viewer. Preserve the generated config keys. In Docker mount the CA read-only as an additional volume.

Start with a test server. Present a trusted, allowlisted certificate from the operator's browser. The server requests certificates, validates the chain and checks the fingerprint on reader routes. Shared viewer and monitor tokens stop working when clientCA is configured. Collector uploads still require their own bearer tokens, so the TLS listener permits clients without certificates. The CLI reader supports bearer mode only. Remove a reader's fingerprint and restart to revoke access. Protect client keys and plan certificate rotation. OIDC is available separately. Certificate lifecycle management remains external.

## Optional local summaries

On the same host as the server, run a trusted local Ollama installation with cloud access disabled. Set model in config.json to an installed local model and restart. The server calls 127.0.0.1:11434 and requires the model metadata to report a positive general.parameter_count no greater than 30 billion. Unknown sizes and reported remote models are rejected. A container needs its own reachable loopback runtime. The native CLI reads OLLAMA_MODEL instead.

Only the question and a fixed set of aggregate counts go to the model. The browser evidence search operates independently. Avoid sensitive prompts. The model cannot execute actions or verify a user's identity. Confirm generated answers against the underlying records.

## Production acceptance checklist

1. Reproduce wired, wireless, VPN, randomized MAC and shared-dock changes on representative hardware. Compare the recorded times and routes with endpoint observations.
2. Replay old leases, stale or conflicting controller entries, offline branches and overlapping segments. Record incorrect and unattributed matches separately.
3. Exercise certificate rotation, backups, restore and upgrades in staging. Review logs and personal-data retention.
4. Run **npm run pilot-load** for the isolated 10,000-address HTTP and SQLite check. Then measure sustained load with representative reader concurrency, site sizes and retention before committing to capacity targets.

See the [Operations workspace](operations-workspace.md) for snapshot comparison, segment coverage, privacy-preserving exports and current limitations.
