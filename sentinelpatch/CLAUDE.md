# SentinelPatch: guide for coding sessions

Read `README.md`, `docs/ARCHITECTURE.md` and `TASKS.md` first.

## Do not undo

1. The agent has no command channel. Never add remote commands, exploit tests, credential collection or network scanning.
2. "Confirmed" needs a recognised name and publisher, a vendor range and versions that compare with certainty. Anything less is "potential". Unknown is never a pass.
3. Never invent a finding, a customer, a certification or a working integration.
4. Every customer table has `org_id`, row-level security that is enabled and forced, and a case in `web/tests/integration/tenancy.test.ts`.
5. People's requests use `dbFor` (restricted role). `asService` is only for sign-in, devices and jobs.
6. Release and authority keys never go in the repository or on the web server, except `AGENT_CA_KEY` in the secret store.
7. Readiness text is in our own words. It is not certification. Check changes against NCSC and IASME.
8. The assistant gets redacted facts, has no tools and is off by default.
9. Migrations go forward only.

## Before saying it is done

In `web/`: `npm run check`, `npm run build`, `npm run test:e2e`. In `agent/`: `gofmt -l .`, `go vet ./...` for all three systems, `go test ./...`. Use plain UK English in the interface, and keep `docs/` in step.
