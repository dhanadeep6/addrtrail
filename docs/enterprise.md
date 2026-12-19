# AddrTrail 0.8 staging guide

Start with a separate staging directory and an isolated database. Back up existing configuration, keys and data. These additions are opt-in. The default SQLite installation still runs with Node.js 24 alone.

## Optional dependencies

For OpenID Connect or PostgreSQL run the following in the checkout.

~~~sh
npm ci --prefix integrations --ignore-scripts --no-audit --no-fund
node integrations/login-check.js
~~~

The check uses an in-process synthetic issuer and ephemeral keys. For Docker build with **docker build --build-arg WITH_INTEGRATIONS=true -t addrtrail-integrations .** and configure your live Compose deployment to use that image. Pass secrets through protected service environment settings. For offline systems prepare the optional packages in advance. The source ZIP contains lockfiles only.

## OIDC and Microsoft Entra ID

Set up a confidential web application supporting authorization code, PKCE, client_secret_post and signed ID tokens. Register the exact HTTPS redirect URI ending in /auth/callback. Use a tenant-specific issuer from the [Entra discovery document](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc). The server needs outbound access to that provider. Keep the issuer and origin fixed. Client certificate reader mode and OIDC cannot run together.

Merge the following property into config.json. Replace all sample identifiers. Each account key must be the exact sub claim issued for this client, obtained from a verified login record at the identity provider. Usernames, email addresses and Entra object IDs are different fields. Select an issuer whose subject mapping you can provision.

~~~json
{
  "oidc": {
    "origin": "https://dashboard.example.org",
    "issuer": "https://login.microsoftonline.com/TENANT-GUID/v2.0",
    "clientId": "APPLICATION-GUID",
    "secretEnv": "ADDRTRAIL_OIDC_SECRET",
    "accounts": {
      "operator-subject": {"role":"viewer","sites":["HQ"]},
      "health-subject": {"role":"monitor"}
    }
  }
}
~~~

Enable TLS on AddrTrail itself. Set ADDRTRAIL_OIDC_SECRET using the exact capitalization shown in the JSON. Restart and choose **Sign in with your organization**. A viewer without sites can read all sites. A monitor gets global collector health. Existing viewer and collector tokens remain usable. Guard them independently. Verify a permitted account and a denied account and confirm site isolation. Sessions last at most an hour and end on restart or failover. Signing out clears the local session. Use the provider to end its session separately. Discovery failure can prevent startup. Keep a tested rollback config.

## Windows agent administration

Create private/plan.json with one change per machine. Run **npm run agents -- private/plan.json** in the server directory.

~~~json
[
  {"action":"enroll","name":"FIN-017","site":"HQ"},
  {"action":"rotate","name":"FIN-014"},
  {"action":"revoke","name":"OLD-003"}
]
~~~

Review the staged config and individual token files in the new private/agents-* folder. Apply restrictive operating system permissions. Distribute each machine's own token through your management system. Coordinate token rotation with server and agent restarts. Back up config.json, deploy the reviewed config to all nodes and restart them. Revocation stops future reports. Prior observations remain subject to retention. Distribution is operator managed.

For an existing Windows task, use an approved management platform to deliver Update-Agent.ps1 and Collect.ps1 from the verified release. Take the SHA-256 for collectors/Collect.ps1 from the attested source inventory. Use the original ZIP bytes. Git line-ending conversion can change the digest. Run elevated with **-ExpectedSha256 HASH -WhatIf** first. Remove -WhatIf after review. The updater checks the digest and task, stages the script and attempts rollback on startup failure. It preserves the credential. Confirm fresh data and the reported agent version in Sources. This is a Windows staging procedure. A running task alone cannot verify server delivery.

## PostgreSQL live store

Use a dedicated database with a least-privileged login able to create and maintain addrtrail_live in a trusted schema. Use a protected PostgreSQL password environment variable. Configure an appropriate CA. All servers need synchronized clocks, identical source names, credentials, site assignments, privacy settings and cluster ID. Use a unique cluster ID per deployment. Different IDs in the same database are logical namespaces only. Give every node its own data directory.

~~~json
{
  "postgres":{
    "host":"pg.example.org","port":5432,"database":"addrtrail","user":"addrtrail",
    "passwordEnv":"ADDRTRAIL_PG_PASSWORD","ca":"private/db-ca.pem","cluster":"office"
  },
  "retentionDays":14
}
~~~

Enabling this starts live reporting from the shared table. Existing local snapshots are not imported. Wait for fresh uploads before routing readers. A write updates one latest snapshot per source. Other nodes poll revisions every two seconds. Intermediate changes can be missed on standby. Archive frames, sessions, transitions, notifications and analytics stay local. Run external notifications on only one node to avoid duplicates. Switching back to SQLite uses the local copies available there. Never reuse retired source names for different devices.

The local health endpoint GET /healthz returns 503 after 12 seconds without successful shared synchronization. In shared mode the API stops serving on that node until it recovers. Monitor actual collector freshness separately via /api/ready. Use a managed highly available PostgreSQL service and arrange backups separately. Shared storage adds a database dependency and does not automatically replicate its own database server.

## Automatic application failover

Use an existing redundant load balancer or run **npm run gateway -- private/gateway.json** on a gateway host. Sample file follows.

~~~json
{
  "bind":"127.0.0.1","port":9443,"servername":"dashboard.example.org",
  "ca":"private/server-ca.pem",
  "nodes":[{"host":"node-a.example.org","port":8443},{"host":"node-b.example.org","port":8443}]
}
~~~

Set bind to the appropriate protected management interface. Both nodes must present trusted TLS certificates for the public servername. The gateway relays TCP and checks HTTPS health every three seconds. The first healthy server takes new connections. Failure to connect before forwarding bytes tries another server. In-flight requests are never replayed. Clients must reconnect and may need to sign in again. The gateway itself needs redundant deployment for service continuity. Session state and the selected history can change on failback.

**Lab only** — with an empty PostgreSQL test instance on 127.0.0.1:15483, database and user postgres and TRIAL_PASSWORD set, run **node integrations/cluster-check.js**. It creates synthetic reports under a random cluster identifier, starts local HTTP instances and tests primary loss through one front door. Dispose of the lab database afterward. Production TLS checks and database-provider failover require separate staging trials.

## Topology, analytics and triage

- Set lldp to true in a managed bridge profile. Read access to LLDP-MIB via the existing SNMPv3 configuration is required. Open **Operations → LLDP neighbors**. Peers are advertised names and ports. No follow-up connections are made. Validate indices against switch labels.
- **Lease planning** shows latest and typical per-minute changes. At least 12 fresh, comparable points are needed. A change must exceed or equal the largest of three leases per minute, 1% of capacity per minute or six median absolute deviations. Gaps over 15 minutes and pool resizing restart learning. Investigate maintenance and churn before responding.
- Browse [community profiles](../plugins/README.md) or search the bundled catalog. New entries come through reviewed repository changes.
- With a local model configured, enter **triage** in Investigate and click **Ask local AI**. The model receives counts and finding types. The app accepts only a complete ranking of existing findings. Invalid rankings fall back to the default order. Free-form answers still require verification. The 30-billion-parameter ceiling remains in effect.

## Production acceptance

Run **npm run readiness -- COMMIT_SHA private/evidence.json** from the deployment directory. Use a full 40-character commit ID. The command checks for TLS settings, audit, a retention window, sources, reader configuration and records for hardware, identity, securityReview, soak, failover, restore, upgrade, privacy and support. Each record follows this pattern.

~~~json
{"hardware":{"revision":"FULL_COMMIT_SHA","reviewer":"reviewer identifier","outcome":"pass","file":"private/hardware-report.pdf","sha256":"LOWERCASE_SHA256"}}
~~~

Missing or mismatched records give exit code 1. Reviewers must verify authenticity, independence and actual outcomes. A matching checksum alone cannot demonstrate compliance. Keep reports private. Validate real DHCP and controller transitions, OIDC policy, independent security review, multi-day workload, outages, recovery and upgrade rollback before considering a stable release.
