# Field validation and recovery drills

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
