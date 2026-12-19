# Incident notifications

Delivery is off by default. Configure it only for approved destinations. Start in staging with a test project or channel. Each new incident in **Operations → Operational checks** receives a reference. Use it to find the evidence locally. The notification includes the incident type and reference. Some formats include the detection time. The site is opt-in. No IP, MAC, hostname, reported user or raw evidence is copied into a notification by the server. Choose site labels appropriate for sharing.

## Setup

Add only the needed entries to the top-level incidentRoutes array in config.json. The following example shows four independent formats.

~~~json
{
  "incidentRoutes": [
    {"name":"soc","type":"json","urlEnv":"SOC_URL","authEnv":"SOC_AUTH"},
    {"name":"service","type":"servicenow","urlEnv":"SN_URL","authEnv":"SN_AUTH","sites":["HQ"]},
    {"name":"tickets","type":"jira","urlEnv":"JIRA_URL","authEnv":"JIRA_AUTH","project":"NET","issueType":"10001"},
    {"name":"operations","type":"teams","urlEnv":"TEAMS_URL","includeSite":true}
  ]
}
~~~

Supply the named environment variables to the server process. For Compose, pass only the required names through an environment block in a local override file. Keep credential values out of Git. URL variables hold full HTTPS endpoints. Authorization variables hold a complete Authorization header value including its scheme. No redirects are followed. Restart after changes.

- **JSON** sends source, id, kind and at (Unix seconds) to an HTTP receiver. Deduplicate using id. Map it into your SIEM using your receiver's schema.
- **ServiceNow** targets an authorized Table API incident creation endpoint such as /api/now/table/incident with short_description, description and correlation_id. Verify mandatory fields and permissions with your instance administrator.
- **Jira Cloud** targets [create issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post). Set the project key and issue type ID. Additional required fields need an intermediary.
- **Teams** targets a [Teams Workflows webhook](https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook) accepting an Adaptive Card envelope. Protect its URL as a secret.

## Delivery behavior

A route without sites covers all sites. The server queues incident starts in the same SQLite transaction as incident capture. No historical backfill or automatic resolution messages are sent. The first report on a new installation can report missing feeds. Stage collectors before enabling delivery.

The worker polls every five seconds, processes up to 20 due items per batch, and accepts HTTP 2xx as success. It makes up to eight attempts with exponential delays starting at 30 seconds and capped at one hour. Failed entries stay until the 24-hour expiry. Changing the route definition or endpoint URL discards outstanding deliveries for that route on restart. Rotating only the authorization value preserves them. A crash after remote acceptance can cause duplicates. Restoring an older database can replay outstanding deliveries. Deduplicate by the reference or Idempotency-Key where supported.

Viewer metrics expose leasewatch_notifications_queued (including exhausted entries) and leasewatch_notifications_failed. Protect the metrics endpoint. Delivery tests use simulated receivers. Validate real authentication, required fields, rate limits and workflow behavior before enabling production delivery.
