# Security

## What we protect

An inventory says which computers have which weaknesses. It is sensitive customer information and is treated as such throughout.

| Threat | Protection |
|---|---|
| One customer sees another's data | Row-level security on every customer table, forced, plus an organisation check in the app. Tests try each table as the wrong organisation. |
| A stolen enrolment code | Codes expire, have a use limit, can be cancelled and are stored only as hashes. They are never put on the command line. |
| A copied device request | Each request is signed over its method, path, time, one-time value and body. A repeat is refused. |
| A cloned or stolen device | A lost device can be cut off at once. Certificates last 90 days and renew themselves. |
| A compromised web server pushing a bad agent | Releases are signed with an Ed25519 key kept offline. The server has no signing key. The agent refuses unsigned, altered or older versions. |
| Taking over the agent on a computer | It has no command channel. It runs as a limited account. Its folder is closed to ordinary users. On Windows, the one job that needs system rights, asking Windows Update what is missing, is a separate service with no input and no link to our server. |
| Guessed or stolen passwords | scrypt hashes, attempt limits, two-step sign-in (required for administrators), sessions that end after an hour without use. |
| Script injection | A content security policy with a fresh value for each request. |
| AI leaking customer data | Off by default. Names, emails, addresses and serial numbers are replaced before sending. The assistant has no tools and cannot change anything. |

## The agent never

- runs commands sent by the server
- tests exploits or scans the network
- reads files, documents, passwords, browsing history or keystrokes

`sentinelpatch-agent collect` prints exactly what would be sent, and sends nothing.

## Secrets

| Secret | Where it belongs | If it leaks |
|---|---|---|
| `APP_SECRET` | Key Vault | Replacing it makes existing two-step secrets and evidence unreadable. Export evidence first and have people set up two-step sign-in again. |
| `AGENT_CA_KEY` | Key Vault | Make a new authority with `npm run setup`, deploy it and enrol devices again. |
| Release signing key | An offline machine, with an offline backup | Build a release containing a new public key and install it by hand. Agents trust only the old key until then. |
| Database passwords | Key Vault | Change them, redeploy, then run the migrate job, which sets the app password. |

`npm run setup` makes fresh local values. `.env.local`, keys and built releases are ignored by git.

## Data retention

An administrator chooses 30 days to 7 years. The scheduled job deletes older checks, removed software, resolved findings and retired devices. The audit log is kept for 7 years.

## AI processing

The assistant uses the Claude API only when a key is set and an administrator turns it on for the organisation. The default model needs 30-day data retention at Anthropic. If a customer needs zero data retention, choose a model that allows it with `AI_MODEL`, or leave the assistant off. Built-in summaries still work.

## Known gaps

- No independent penetration test has been done.
- Release files are not yet signed with a Windows code-signing or Apple certificate, so both systems will warn. See [credentials](CREDENTIALS.md).
- An administrator of a computer can change what its agent reports. No agent can prevent that.
- Rate limits are per account and address. Put a web application firewall in front for large attacks.

## Reporting a problem

Choose a monitored address before launch and put it here. None has been invented.
