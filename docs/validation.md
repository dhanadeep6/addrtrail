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
