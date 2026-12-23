# Progress

**Where things stand on 23 December 2026:** every page is built and passes its tests locally. Nothing is deployed, and no paid service has been created.

## Phases

| Phase | State |
| --- | --- |
| 1. Design system, sign-in, shell, database | Done locally |
| 2. Toolkit, findings, engagements, reports | Done locally |
| 3. Operations, network, forensics, intelligence | Done locally. NVD, MSRC and NCSC not tried live |
| 4. Academy, labs, knowledge base | Done locally |
| 5. Forge AI, automation, Microsoft | Done locally. No real AI key or tenant used |
| 6. Deployment and hardening | Files and instructions ready. **Waiting for the owner's approval** |

## Last full check

| Check | Result |
| --- | --- |
| API tests | 184 passed |
| Toolkit tests | 123 passed |
| Web unit tests | 66 passed |
| Browser tests against the production build | 47 passed |
| Type checks, lint, production build | Clean |
| HawkScan | Not run. It needs `HAWK_API_KEY` |

## Continue from here

1. Get the owner's approval and accounts, then follow [DEPLOYMENT.md](DEPLOYMENT.md).
2. Repeat the browser tests against the deployed address, then try each item marked Unverified in [FEATURES.md](FEATURES.md).
3. Work through section 2 of the [roadmap](ROADMAP.md).

## Things to know

- Migrations run from 0001 to 0008. All are applied by `python -m blackforge.cli migrate`.
- A local database created before 0008 can report a broken audit log, because older events were stored out of order. Start a fresh one with `scripts/ci-seed.sh` after removing `.local`.
- Run one worker only: the NVD rate limit is counted per process.
- Browser tests must open `http://localhost:3000`, not `127.0.0.1`. The app refuses requests from any other origin.
- GitGuardian flags one line in `engines/logs.py`. It is a list of Linux command names, not a secret.
