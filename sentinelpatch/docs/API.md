# API

## Device API

Base path `/api/agent/v1`. Bodies are JSON, at most 4 MB, or 24 MB once unpacked when sent with `content-encoding: gzip`. Errors look like `{"error": "message"}`.

### Signature

Every request except `enrol` and `release` carries:

| Header | Value |
|---|---|
| `x-sp-serial` | Certificate serial, 32 hexadecimal characters |
| `x-sp-timestamp` | Unix time in seconds, within 5 minutes |
| `x-sp-nonce` | 22 to 64 characters, `A-Z a-z 0-9 _ -`, used once |
| `x-sp-signature` | ECDSA P-256 with SHA-256, DER, base64 |

The signed text, joined with line feeds: `SP1`, method, path, timestamp, nonce, and the SHA-256 of the body in hexadecimal. The body is hashed as sent, so after compression.

### Routes

**`POST /enrol`** exchanges a code for a certificate. 100 an hour from one address.

```json
{ "token": "enrolment code", "csrPem": "-----BEGIN CERTIFICATE REQUEST-----...", "hostname": "PC-01",
  "platform": "windows", "machineHash": "64 hexadecimal characters", "agentVersion": "0.1.0" }
```

Returns `deviceId`, `serial`, `certificatePem`, `caPem`, `notAfter` and `intervalMinutes`. `403` means the code is wrong, used up or expired.

**`POST /inventory`** sends a check. Unknown fields are dropped. Returns `{ "ok": true, "findings": 3, "intervalMinutes": 240 }`.

```json
{ "schema": 1, "collectedAt": "2026-01-31T09:00:00Z", "agentVersion": "0.1.0", "hostname": "PC-01",
  "os": { "platform": "windows", "name": "Windows 11 Pro", "version": "23H2", "build": "22631.4602", "arch": "amd64", "server": false },
  "hardware": { "manufacturer": "", "model": "", "serial": "", "cpu": "", "memoryMb": 16384, "diskGb": 512 },
  "posture": { "diskEncryption": { "state": "on", "detail": "" }, "firewall": { "state": "on" }, "antivirus": { "state": "on" }, "secureBoot": { "state": "unknown" } },
  "software": [{ "name": "7-Zip 24.08 (x64)", "version": "24.08", "publisher": "Igor Pavlov", "source": "registry" }],
  "installedUpdates": [], "missingUpdates": [{ "key": "KB0000000", "title": "", "kb": "KB0000000", "security": true, "cves": [] }],
  "updateScan": { "ok": true }, "lastRestartAt": null, "pendingRestart": false, "notes": [] }
```

A state is `on`, `off`, `partial`, `unknown` or `unsupported`.

**`POST /rotate`** takes `{ "csrPem": "..." }` and returns a new certificate. The old one works until the new one is first used.

**`POST /unenrol`** ends the identity. **`GET /release`** returns the signed release list, or `404`.

| Status | Meaning |
|---|---|
| 400 | The body is not valid |
| 401 | Not recognised, wrong clock, or already used |
| 403 | Removed or expired. Enrol again. |
| 413 | Too large |
| 429 | More than 60 requests in an hour from one device |

## Browser routes

These use the signed-in session and apply the person's role.

| Route | Purpose |
|---|---|
| `GET /api/search?q=` | Devices, CVEs and software |
| `GET /api/reports/{type}.pdf` or `.csv` | Report download, recorded in the audit log |
| `GET /api/evidence/{id}` | Evidence download |
| `GET /api/auth/entra/start`, `/callback` | Microsoft sign-in |

Changes are made through Next.js server actions, not a public API.

## Operations

- `GET /api/health`: `200` when the app and database work.
- `POST /api/cron` with `Authorization: Bearer CRON_SECRET`: runs the feeds, matching and retention. Use it where a scheduled container is not available.
