# Architecture

```mermaid
flowchart LR
  subgraph Customer computers
    A[Agent<br/>Windows, macOS, Linux]
  end
  subgraph Service
    W[Web app and device API<br/>Next.js]
    J[Scheduled job<br/>feeds, matching, retention]
    D[(PostgreSQL<br/>row-level security)]
  end
  A -- signed requests over TLS --> W
  P[People in a browser] --> W
  W --> D
  J --> D
  J -- reads --> F[CISA KEV, CVE records, MSRC, NVD]
  W -. optional .-> E[Microsoft Entra ID]
  W -. optional, redacted .-> C[Claude API]
  K[Offline release key] -- signs --> R[Release list and agent files]
  R --> W --> A
```

## From computer to report

```mermaid
sequenceDiagram
  participant A as Agent
  participant S as Service
  participant D as Database
  A->>A: Make a private key
  A->>S: Enrolment code and certificate request
  S->>D: Use up the code, store the certificate
  S-->>A: Device certificate, 90 days
  loop Every 4 hours
    A->>S: Inventory, signed with the device key
    S->>D: Store inventory
    S->>D: Match against advisories, check compliance
  end
  S-->>S: Dashboard, tasks and reports read the result
```

## Matching

The rules are in `web/src/lib/match`. A finding is **confirmed** only when all of these are true:

1. The program name and publisher are recognised.
2. The affected range came from the vendor.
3. The versions can be compared with certainty.

Otherwise it is **potential**, kept apart, and left out of compliance figures. Windows and macOS are compared by build number within the same release. Linux packages are not compared with upstream versions, because distributions fix problems without changing to them. The distribution's own list of missing security updates is used instead.

A finding closes only when a later check shows a fixed version or that the program has gone.

## Data

- One PostgreSQL database. Every customer table has `org_id` and row-level security, forced.
- People's requests use the restricted `sentinelpatch_app` role. Sign-in, device messages, migrations and jobs use the owner role on the server.
- Migrations are numbered files in `web/db/migrations` and only go forward.
- Evidence files are encrypted with AES-256-GCM before they are stored.

## Main folders in `web/src`

| Path | Purpose |
|---|---|
| `app/(site)`, `app/app` | Public website, signed-in product |
| `app/api/agent/v1` | Device API |
| `lib/agent` | Device identity, certificate authority, inventory intake |
| `lib/match`, `lib/assess.ts` | Matching, findings and compliance |
| `lib/feeds` | Advisory sources |
| `lib/ce.ts` | Cyber Essentials readiness checks, in our own words |
| `lib/assistant.ts`, `lib/redact.ts` | AI assistant and redaction |
