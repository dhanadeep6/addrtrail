# AddrTrail v0.11 pilot validation

This prerelease brings the proposed v0.11–0.16 work together for testing. Keep [release evidence](readiness.md) tied to an exact commit. Never publish tenant identifiers, tokens, client data or unredacted logs.

## Reproduce the labs

Use Node 24, Git, OpenSSL and Docker Compose with Linux containers. Run from the checkout root. The Windows Keycloak test expects Git for Windows in Program Files.

```
npm ci --prefix integrations --ignore-scripts
npm run network-lab
npm run keycloak-lab
npm run ha-lab
```

* The network lab simulates vendor API responses. For a hardware trial, record switch and controller firmware, synchronize clocks, then attach Ethernet to a Wi-Fi laptop. Record the interface, default route, DHCP lease, switch and AP sessions at each change. Verify the disconnected Wi-Fi address stops counting as active even while leased. Reverse the handoff, disconnect the agent and repeat with an expired controller feed. Record convergence time and any false attribution for each vendor.
* Keycloak uses a temporary HTTPS realm, local test credentials and a random loopback port. It checks signed sign-in, site scope and denial. For Entra, configure a tenant-specific issuer in [OIDC settings](enterprise.md) and run `npm run entra-check -- config.json`. This reads public metadata only. In an authorized test tenant, register the HTTPS /auth/callback URL and exercise a mapped viewer, out-of-scope site, unmapped account and logout. Retain redacted outcomes. Discovery alone cannot validate a user session.
* The HA exercise kills the current writer in a disposable single-host Patroni cluster, confirms a write through HAProxy and checks the returning replica. For production require the database owner's isolated rehearsal with their actual fencing mechanism. Document isolation of the former writer, evidence it cannot accept writes, replication loss, recovery time and rollback. A stopped container cannot demonstrate partition safety.
* Validation runs on main, weekly and on demand. Review CodeQL alerts separately from workflow success. Supply the candidate, architecture, access roles and test data to an independent reviewer and track remediation and retest before sign-off.

## Endurance

Use a dedicated Docker project and keep the host awake. Reserve one CPU and 1 GiB for the container. No external network is used.

```
docker compose -p addrtrail-endurance -f compose.soak.yaml up --build -d
docker compose -p addrtrail-endurance -f compose.soak.yaml logs --no-log-prefix --tail 5
docker compose -p addrtrail-endurance -f compose.soak.yaml ps -a
```

Run up once. Rebuilding during a trial can reset progress. The default is seven days with 10,000 synthetic addresses and three paced readers. Set SOAK_SECONDS=259200 before starting for a three-day run. Save full logs and the image ID before cleanup. Check checkpointHours, a final complete=true, zero exit status, continuous timestamps, memory, database growth and response-time targets. Restart interrupted trials from zero. Repeat for the final candidate. After saving results remove only the lab with `docker compose -p addrtrail-endurance -f compose.soak.yaml down`.

## Deployment and monitoring

For the basic SQLite Compose service, back up the database and config, configure distinct monitor, viewer and source tokens, bind 0.0.0.0 on port 8443 and use private/server.crt and private/server.key. Restrict access at the firewall. Run `npm run deploy` to check settings, key pairing, dates and Compose syntax. Only `npm run deploy -- --apply` builds and starts it. Confirm hostname, trust chain and authenticated /api/ready before routing traffic. Roll back using the previous image and matching backup. Custom integrations need their own mounts and environment.

For [reader certificate deployments](roadmap.md) set requireClientCertificate to true only when every TLS client including collectors can present a trusted certificate. Collector bearer tokens and reader fingerprint checks still apply. The default allows token-only collectors while requiring authorized certificates for reader access.

Configure [fleet monitoring](readiness.md) with unique member names and monitor credentials. Schedule `npm run fleet -- private/fleet.json /var/lib/node_exporter/textfile_collector/addrtrail.prom` every minute on a host with the node_exporter textfile collector enabled for that directory. Supply the token environment variables through the scheduler. Output is atomically replaced even on unhealthy results. Exit status 1 signals an unhealthy fleet. The file contains member names and counts. Restrict access accordingly.

Example Prometheus alert expressions for a dedicated monitoring host

* `addrtrail_fleet_up == 0` for unreachable members
* `addrtrail_fleet_unhealthy > 0 or addrtrail_fleet_feeds == 0` for missing evidence
* `time() - addrtrail_fleet_last_run_seconds > 300 or absent(addrtrail_fleet_last_run_seconds)` for stalled collection

## Field validation and recovery drills

## Check Windows reporting locally

Run **npm run endpoint-check -- 192.0.2.1** in a Windows checkout. Replace the documentation address with the internal destination you monitor. The collector uses the Windows route table, reads local adapter state and passes a preview through the correlation engine. It does not submit the report. Output is limited to counts and the collector version. A missing preferred route, conflict or failed preview returns a nonzero exit code. This checks collection, not whether the server is reachable or a user generated traffic.

## Verify a real handoff

1. On a staging network configure DHCP, the agent, a controller and a switch source with matching segment metadata. Verify their timestamps in Sources.
2. Use the same enrolled laptop and monitored destination throughout the exercise. With Wi-Fi preferred, wait for a complete archived sample. Note the time.
3. Connect the wired adapter. Let the feeds refresh and take a second sample. Check the actual Windows route and whether the wireless interface went down.
4. In **Operations → Compare**, choose those samples. Match the device, preferred address, segment and observation times. Review a conflict before attributing a user. Repeat with wireless still active, a stale controller and a MAC-only switch feed.

The panel considers devices with a single enrolled preferred Wi-Fi address in the first sample, and excludes unchanged preferred addresses. It requires a different adapter, the same site, enrolled identity and monitored destination for a wired route change. **Handoff corroborated** additionally requires a fresh retained DHCP record with disconnected wireless state and no wireless user attribution, an exact wireless controller match before and an exact switch IP match after. A MAC-only entry cannot independently confirm an IP. Older archives missing the exact-match flag are treated as unconfirmed. **Both links observed** allows Wi-Fi to remain connected after Ethernet becomes preferred. A missing device or changed destination can appear as **Route unverified**.

Two snapshots do not establish what occurred between samples. Review the Handoffs log for intermediate changes. **Save counts only** omits device identifiers, usernames, addresses and timestamps. Small counts may still be sensitive. Record ground truth, firmware, clock offsets, incorrect matches and unknown results separately. The demo and automatic checks cannot certify equipment.

## Upgrade and rollback

In a full Git checkout with Node.js 24 and tar, run the following PowerShell commands.

~~~powershell
$env:ADDRTRAIL_UPGRADE_CHECK='1'
try { node --test tests/recovery-drill.test.js } finally { Remove-Item Env:ADDRTRAIL_UPGRADE_CHECK }
~~~

The test extracts the pinned v0.9.0 commit 7c9b26317b93616f1dc5c6d5bc00a7a736d08d81, creates synthetic data, restores a verified copy under the current server, tests new writes, then starts the old version against the pre-upgrade copy. It uses temporary directories and loopback ports. A rollback from backup loses later writes. Preserve those separately according to your recovery plan.

## Physical streaming replication drill

On a standalone test host with Docker and Node.js 24, install the optional packages and run the drill.

~~~sh
npm ci --prefix integrations --ignore-scripts --no-fund --no-audit
npm run promotion-check
~~~

The script uses two disposable PostgreSQL 17 containers with temporary storage, random local ports, a dedicated bridge network and synthetic credentials. It seeds a standby with pg_basebackup, verifies the wireless observation on the replica, stops and checks the original writer, checks that no writer is available, then promotes the replica. It sends a wired observation through the shared store and checks a fresh reader sees the new IP and exactly one handoff. The timer includes shutdown, promotion, connection selection and reader startup. No deployment settings are read.

This is a controlled single-host drill. It intentionally waits for replication before stopping the writer. It does not measure worst-case replication loss, configure automatic production promotion or test split-brain fencing. Use the [enterprise guide](enterprise.md) for deployment boundaries and independent acceptance requirements.
