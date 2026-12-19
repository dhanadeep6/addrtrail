# Security

Use this pilot only on authorized networks. Treat account names, MACs, IPs, port histories and backups as sensitive. Keep the server on a management network. Use HTTPS and separate collector tokens. A collector can assert incorrect mappings. Verify conflicts independently before taking action.

Keep secrets outside the checkout or in private/ with restricted filesystem permissions. Never upload production exports, screenshots, credentials, logs or database files to issues. Rotate a compromised token by replacing its value in config.json with a new 32-byte random hex string, restarting the server and updating only the affected client.

Report vulnerabilities privately through GitHub private vulnerability reporting when enabled. Otherwise open a public issue requesting a private contact channel without technical details.
