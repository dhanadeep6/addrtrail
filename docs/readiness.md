# AddrTrail v0.6 operational readiness

Use a staging instance first. Back up data and configuration separately. Restart after changing config.json. The new settings below are optional. Leave them out to keep the previous defaults. Keep private files outside source control. Mount each required file read-only if using Docker.

## Investigate an address

Open **Operations → IP investigation**, pick a local time, and search for an IPv4 or IPv6 address. For the demo, compare 10.20.4.101 with 10.20.4.102 before and after the handoff. Demo samples are synthesized. Live samples are saved approximately once a minute. The result includes the sample time, evidence times and network segment. A preferred route applies to the monitored destination only.

Viewer API example using Unix seconds

    GET /api/trace?ip=10.20.4.101&at=1750000000&site=HQ&vrf=Office&vlan=20

Use URL encoding for identifiers. An omitted segment filter returns every matching segment the reader can see. A gap means no archive frame in the preceding 90 seconds. An empty result with gap false means no visible matching address in the sample. Neither proves disconnection. The older history API returns changes and can contain much older information. Avoid recording query strings at proxies.

**Digital twin** previews the affected addresses, devices, reported users and observed alternatives for selected paths. A username may represent multiple sessions. Check forwarding and failover separately before maintenance.

## Capture and minimize evidence

Open **Operational checks** for the last 200 incident starts across the server, filtered to visible sites. The first observation of a missing collector, disputed address or fresh pool at least 90% utilized creates a record. A condition can trigger again after it clears. The log holds 2,000 records and includes up to 12 source details for each disputed record. Startup before the first feed can produce a missing feed incident. Investigate this history alongside live status.

Optional top-level config settings

~~~json
{
  "retentionDays": 14,
  "omitUsers": true,
  "audit": true
}
~~~

- retentionDays accepts 1–365. Startup and periodic reporting prune older snapshots, frames, transitions, bindings, changes, incidents, scope samples and events by server record time. Count limits and shorter existing lifetimes still apply. Repeated observations can create new records. This is logical deletion. Backups, filesystem remnants, logs, directory files and exports need separate handling. Enabling this option can permanently remove existing history.
- omitUsers removes incoming user fields before saving new snapshots. This disables new directory correlations and comparisons of conflicting usernames. Existing archives and stored snapshots remain unchanged. Hostnames, addresses, locations and free text can identify people. For a clean privacy boundary start with a new database.
- audit writes JSON request summaries to stdout on response completion. Only role, allowlisted route, status, timestamp and elapsed milliseconds are included. Ship logs to a protected destination if needed. Shared tokens cannot establish the individual reader. The audit stream is not tamper evident.

## Delegate site access

For bearer mode add siteReaders as an array of objects with a unique token and sites, for example an object with sites set to ["East","West"]. Generate a different random token per reader using the same process as viewer tokens. Use HTTPS. Keep the global viewer token separate. An empty list of assigned sites is rejected. Site viewers can browse current data, history, replay, trace and the bundled catalog. Global metrics, readiness, impact and model queries are denied. Archive timing and global retention settings are shared. The latest-event limits apply before site filtering. Reader certificate mode still uses global viewer and monitor roles. Restart to rotate or revoke.

## Import AD and Entra records

Use a reviewed offline JSON export for one domain. Acceptable fields are ObjectGUID as a string, UserPrincipalName and SamAccountName for AD, or id, userPrincipalName and onPremisesSamAccountName for Microsoft Graph. Combine all pages into one array first. Keep this file private.

    npm run directory -- private/users.json CONTOSO

Review private/directory.json and set directoryFile to its path. The command refuses to overwrite a file. An optional third argument specifies a new output path. Omit the domain to import only UPNs. Entries contain an id and aliases such as alex@example.org. Case-insensitive matches require a qualified alias. Duplicate aliases with different IDs are marked ambiguous. Only observed records receive a directory reference. The saved reference reflects the import at sample time. Reimport on changes. This is enrichment from exported records, with no live directory synchronization or SSO.

## Detect source drift

Run **npm run baseline** on a reviewed configuration. Set baselineFile to private/baseline.json. Restart after changes and compare in Operational checks. The baseline uses source names, type, site, VRF, VLAN, router, switch, AP and platform. It excludes tokens. To propose a replacement, run **npm run baseline -- private/proposed.json** and review the differences independently. This covers AddrTrail source configuration. Device running configurations require separate collection.

## Monitor multiple installations

Use monitor tokens in protected environment variables. Create private/fleet.json

~~~json
[{"name":"East","url":"https://east.example.org:8443","tokenEnv":"EAST_MONITOR"}]
~~~

Run **npm run fleet**. It returns per-installation site counts in JSON. Exit code 1 means a missing, empty, unhealthy or unreachable installation. This read-only overview requires bearer monitor mode. For an individual installation use authenticated GET /api/ready with a global reader. HTTP 503 means a missing or stale feed or no configured feeds. This checks evidence freshness. Do not tie process restarts to it. Demo mode always returns ready.

## Maintain a second copy

- In the branch JSON add a second HTTPS server URL under secondary and a separate secondaryEnv variable name for each job. Provision equivalent sources on both servers. Delivery is concurrent. A failed destination is logged and --once exits nonzero. The next poll sends fresh observations. This covers branch jobs only. The two databases retain independent histories. Direct Windows uploads still use one destination.
- Schedule **npm run standby -- PATH** against the native installation with a protected destination. Each invocation produces a new checkpoint. Manage disk space and expire obsolete copies separately. Do not share a live SQLite file between servers.
- Run **npm run restore -- PATH/TO/watch.db** on trusted copies. A new staged file appears under private/restore after integrity, JSON and archive checks succeed. In an isolated installation with the same source identifiers and version, stop the service, preserve the old data directory and place the staged copy in a fresh data directory as watch.db. Restore credentials separately, start it, test replay, and check current feed freshness. To roll back, stop it and restore the original directory. Never mix journal files from different copies.
- Measure recovery time and last recoverable sample during a staging drill. Failover, DNS changes, backup rotation and promotion are manual.

## Offline deployment and verification

Run **npm run offline** from a reviewed Git checkout. It packages the committed HEAD with a SHA-256 checksum under private. Review tracked files before distribution. Verify the digest through an independent trusted channel before extraction. Supply Node.js 24 separately on the isolated machine. Run **npm run demo** or follow the native setup guide. The application has no npm runtime dependencies. Docker base images, optional models and external collector tools must be transferred separately if needed.

Run **npm run lab** for synthetic plugin cases, or supply a suite path after -- using plugins/lab.json as a template. Use anonymized captures only. Each case checks normalized IP, MAC and state or an exact expected error at Unix time 1700000000. No device requests are made.

For a two-reader trial with periodic updates, run **npm run pilot-load -- 60 2**. Choose 1–604800 seconds and 1–16 readers. Each request parses 10,000 rows. Run on an isolated test host and record hardware, p95 latency and failures. Cumulative JSON summaries report read latency, completed uploads and SQLite file size roughly once per minute. Only the final summary has complete set to true. Capture output to a restricted log and monitor disk space. The temporary database is removed after the test. A short test does not establish production capacity. For a controlled recovery drill run **node --test tests/recovery-drill.test.js**. It backs up a synthetic live database and starts an isolated replacement to verify replay, trace and route history.

With cloud access disabled and an installed local Ollama model, run **node scripts/ai-check.js MODEL**. Review the answer against the synthetic handoff. A generated explanation cannot establish attribution.

## Before a stable release

Record hardware and firmware combinations, identity false positives, stale-data behavior, privacy approvals, certificate rotation, network interruption, restore time, supported upgrade paths, sustained performance and independent security review. Establish release signing and provenance, vulnerability response ownership and support periods. Track these against [NIST SSDF](https://csrc.nist.gov/pubs/sp/800/218/final). No compliance certification or service-level guarantee is claimed.
