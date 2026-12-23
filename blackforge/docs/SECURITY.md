# Security

## What protects the workspace

| Area | Control |
| --- | --- |
| Accounts | Invitation only. Public sign-up is off. Invitations are single use, expire, and are stored as hashes |
| Sign-in | Password of 12 or more characters plus an authenticator app. Neither the API nor the database accepts a session without the second factor |
| Sessions | httpOnly, Secure, SameSite=Strict cookies. Sessions can be listed and revoked, and revocation takes effect on the next request |
| Permissions | Owner, admin, analyst and viewer roles, enforced by the API and again by row-level security |
| Requests | Origin check on writes, per-session and per-route rate limits, body size limits, strict input models that refuse unknown fields |
| Browser | Content Security Policy with a fresh nonce per page, no framing, no referrer, no sniffing |
| Files | Private storage, random names, size and type limits, one-time upload tickets, download links that last 60 seconds and always download |
| Parsing | Child process with resource limits. See ARCHITECTURE.md |
| Logs | Method, route pattern, status and duration only. Never query strings, bodies, tokens or email addresses |
| Audit | Append-only and hash-chained. Settings → Audit checks the chain |
| Offline cache | The app's own static files and the offline page only |
| Exports | Cells that a spreadsheet would run as a formula are written as text |

## Limits you should know about

- The hash chains show that a record was altered. Someone with full control of the database could rebuild a chain, so keep exported copies of important evidence logs. BLACKFORGE does not claim forensic certification or legal admissibility.
- Redaction finds common patterns. It can miss names and unusual formats. Preview before sending.
- Rate limits are kept in each API process, so they reset on restart and are per instance.
- Process isolation is weaker than a virtual machine. Network isolation depends on the host allowing user namespaces. If the interface says network isolation was not available, avoid uploading live malware samples to that deployment.
- Uploaded files are not scanned by an antivirus product.
- The GitHub repository is public. It contains no secrets, and it must stay that way.

## Secrets

Keep keys in the Vercel and Railway settings. `.env` files are ignored by git. If a key leaks, replace it at the provider first, then update the setting and redeploy. Replacing `BF_SIGNING_KEY` cancels every outstanding upload ticket and download link.

## Reporting a problem

Use GitHub's private vulnerability reporting on the repository. Don't open a public issue.
