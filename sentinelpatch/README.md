# SentinelPatch

SentinelPatch shows a business, or the IT provider looking after it, which computers need patching and why. A small agent on Windows, macOS or Linux reads what is installed. The service compares that with published advisories and gives the team a list to finish.

It only reads. It cannot run commands on a computer, install patches, test exploits, collect passwords or scan a network.

## What is here

| Folder | Contents |
|---|---|
| `web/` | Dashboard, public website, device API, matching, reports (Next.js, TypeScript, PostgreSQL) |
| `agent/` | Endpoint agent, installers and the release signing tool (Go) |
| `infra/azure/` | Azure templates (Bicep) |
| `docs/` | Guides, listed below |
| `compose.yml` | Docker development environment |
| `TASKS.md` | Plan, status and what is still untested |

## Start it

With Docker:

```
docker compose up --build
```

Without Docker, using a local PostgreSQL 16:

```
cd web
npm ci
npm run db:local      # starts a private PostgreSQL on port 54330
npm run setup         # writes .env.local with fresh local secrets
npm run db:migrate
npm run db:seed       # fictional organisations and devices
npm run dev
```

Open http://localhost:3000 and choose the demonstration. The people and devices are fictional. The advisories are real published records.

## Guides

- [Architecture](docs/ARCHITECTURE.md), with diagrams
- [Security](docs/SECURITY.md)
- [Install and remove the agent](docs/INSTALL.md)
- [Deployment and rollback](docs/DEPLOYMENT.md)
- [API](docs/API.md)
- [Testing](docs/TESTING.md)
- [Accounts and credentials you need](docs/CREDENTIALS.md)

Design system: https://www.figma.com/design/VazfRWWyAI0du7vdizOfMN (private to its owner until shared).

SentinelPatch helps an organisation prepare for Cyber Essentials. It does not certify anyone. Only a certification body can do that.
