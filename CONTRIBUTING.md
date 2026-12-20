# Contributing

## Your first contribution

Try the [demo](README.md#try-the-demo) with Node.js 24. No network hardware or production credentials are needed.

- **Documentation** — follow the first investigation and improve a step that confused you. Check changed links and commands.
- **Tests** — run `npm run network-lab` and read [the five cases](labs/network.js). Add a synthetic case for a handoff you want to cover.
- **Hardware** — use the [field checklist](docs/validation.md#verify-a-real-handoff) privately. Share only a synthetic reproduction.

Fork the project, create a topic branch and open a pull request against main. Explain the problem and the expected result. For code changes run `npm test` and `pwsh -File tests/collectors.ps1`. Tell reviewers if your environment cannot run a check.

Use invented hosts, addresses and credentials. Add a regression test for each behavior change.
New vendor profiles should explain which API or export provides evidence, how stale entries are excluded and how to handle pagination.
Do not submit live network records or tokens.

## Publish a mapping in the plugin catalog

1. Fork the repository. Copy an existing version 1 JSON manifest in plugins/ and choose a unique lowercase filename containing only letters, digits and hyphens before the extension.
2. Map a fresh client feed using [the plugin guide](docs/explore.md). Keep all URLs, environment values, customer identifiers and secrets out of the manifest.
3. Add a synthetic sample to plugins/example.json. Include connected and disconnected clients and document pagination and timestamp units. Use reserved documentation addresses and invented labels.
4. Register the mapping in plugins/catalog.json with name, file and description. Add the file to the .dockerignore inclusion list so the Docker pilot receives it too.
5. Run **npm run catalog**, **npm test** and **node scripts/plugin.js plugins/your-manifest.json preview plugins/example.json**. Add a test for the expected normalized row and exclusions.
6. Open a pull request with the supported product and firmware, required read permissions and validation steps. A maintainer reviews changes before release. The dashboard serves bundled data files only.

## Report an issue safely

Use the demo to reproduce a problem. Prefer synthetic examples. Private export removes direct identifiers but timing patterns and counts can still reveal sensitive facts. Always inspect a file before voluntarily attaching it. Never post live configuration, source credentials, database files or raw controller exports.
