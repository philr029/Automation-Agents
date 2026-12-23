# Architecture

```mermaid
flowchart LR
  B["Browser or installed app"] -->|"HTTPS, httpOnly cookies"| W["Next.js on Vercel"]
  W -->|"access token"| A["FastAPI on Railway"]
  W -->|"sign-in, MFA"| S["Supabase Auth"]
  B -->|"one-time ticket: upload and download"| A
  A --> P[("Supabase Postgres, row-level security")]
  A --> R[("Cloudflare R2, private bucket")]
  K["Worker and scheduler"] --> P
  K --> R
  K -->|"parses untrusted files"| X["Isolated child process, no network"]
  K -->|"only when switched on"| F["NVD, CISA KEV, ATT&CK, NCSC, MSRC"]
  A -->|"only when a key is set"| M["Anthropic or OpenAI"]
```

## Decisions

**The browser never holds a token.** Next.js keeps the session in httpOnly, SameSite=Strict cookies and adds the access token when it forwards `/api/bf/*` to the API. Writes also need a matching Origin header.

**The database enforces access.** Each request runs as the `authenticated` role with the caller's claims, so row-level security applies even if a query forgets a filter. Policies require a second factor (`aal2`). Only workers use `service_role`, and each job carries its organisation.

**Postgres is the queue.** Jobs are claimed with `FOR UPDATE SKIP LOCKED`, leased, retried with back-off and recovered if a worker dies. This avoids running and paying for Redis. Run one worker: the NVD rate limiter is per process.

**Untrusted files are parsed in a child process** with limits on memory, CPU, file size and time, and no network where the host allows a separate network namespace. Every result records which protections were active, and the interface shows it. Nothing extracted from a file is ever executed.

**Tools run on the device.** Each run gets its own Web Worker that is ended on completion or timeout. Its network functions are blocked. Only the tool's name is recorded.

**The AI assistant has no tools.** It receives text and returns text. Attached records are wrapped as untrusted data, personal details are replaced with placeholders, and the exact text can be previewed. A monthly budget stops new requests. Without a key it searches your own library instead.

**Evidence originals are write-once.** Triggers refuse changes to a registered file's hash, size or storage key, custody events are append-only and hash-chained, and working copies are separate files.

## Request path

`page → /api/bf/... (cookie check, Origin check) → /v1/... (token, session and permission check, rate limit) → transaction as the user → row-level security`
