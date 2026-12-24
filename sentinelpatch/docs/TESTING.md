# Testing

```
cd web
npm run check          # types, lint, unit and database tests
npm run build && npm run test:e2e
npm run roundtrip -- ../agent/dist/sentinelpatch-agent-linux-amd64    # needs a running server
cd ../agent && go vet ./... && go test ./...
```

| Suite | Covers |
|---|---|
| Unit | Matching, version comparison, feed parsing, redaction, two-step codes, evidence encryption |
| Database | Isolation on every customer table, roles, device identity attacks, replay, expiry, renewal, the life of a finding, compliance, retention, reports, Entra against a local stand-in, the assistant with a stand-in model |
| Browser | Sign-in, enrolment, tasks, readiness, provider portal, search, accessibility, phone width, console errors |
| Agent | Parsing, signing, refusing altered, unsigned and older releases |
| Live sources | Run by hand on 24 December 2026: CISA KEV, Microsoft and NVD downloaded and stored, and matching checked against real Windows builds, including hotpatched ones |
| Installed | On real Windows, macOS and Ubuntu machines: install, limited account, enrol, the service checking in by itself, update check, removal with nothing left behind |

GitHub Actions runs all of these from `.github/workflows/sentinelpatch.yml`, and also builds the Docker environment and compiles the Azure templates. [TASKS.md](../TASKS.md) lists what is not tested.
