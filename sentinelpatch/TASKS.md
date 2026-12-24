# Plan and status

## Phases

| Phase | Status |
|---|---|
| 1. Database, sign-in, tenant isolation, roles, audit | Done |
| 2. Windows agent and dashboard: enrolment, inventory, matching, report | Done |
| 3. macOS and Linux agents, installers, signed updates | Done |
| 4. Dashboard, devices, findings, tasks, reports | Done |
| 5. Cyber Essentials readiness | Done |
| 6. Provider portal, groups, customer reports | Done |
| 7. AI assistant with redaction | Done, not run with a real key |
| 8. Public website and Figma design system | Done |
| 9. Docker, Azure templates, CI, documentation | Done, Azure not deployed |
| 10. Launch: hosting, certificates, penetration test, legal review | Needs the owner |

## What is tested, and where

| Part | Tested | Where |
|---|---|---|
| Windows agent, MSI, both services, check-in, renewal, removal | Yes | A real Windows Server 2025 machine in CI |
| macOS agent and package | Yes | A real macOS machine in CI |
| Linux agent and .deb | Yes | A real Ubuntu 24.04 machine in CI |
| Signed updates: altered, unsigned and older releases refused | Yes | Automated tests |
| Tenant isolation, roles, sign-in, two-step codes, audit | Yes | Automated tests on PostgreSQL |
| Dashboard, devices, findings, tasks, readiness, provider portal, website | Yes | Browser tests, including accessibility and phone width |
| Live CISA, Microsoft, NVD and CVE Program data | Yes | Downloaded and matched on 24 December 2026 |
| Readiness criteria | Checked line by line | NCSC Requirements v3.3 and the IASME Danzell question set v16.3 |
| Docker environment | Yes | Started in CI |
| Azure templates | Compiled only | Not deployed: needs a subscription |
| Microsoft Entra sign-in | Against a local stand-in | Needs an app registration |
| AI assistant | With a stand-in model | Needs a Claude API key |
| Linux .rpm | Built, not installed | |
| Computers with BitLocker, FileVault or other antivirus switched on | No | CI machines have none |
| Windows on Arm, Intel Macs | Built only | |
| Windows and Apple code signing | No | Needs paid certificates |

The sample organisations, people and devices are made up and labelled as a demonstration.

## Next

1. Get the accounts in [docs/CREDENTIALS.md](docs/CREDENTIALS.md).
2. Deploy to a test resource group, and practise a rollback and a database restore.
3. Try the agent on ordinary business laptops with BitLocker, FileVault and third-party antivirus. CI machines have none of these switched on.
4. Notarise the macOS package and sign the Windows files.
5. Build an MSI for Windows on Arm.
6. Arrange an independent penetration test and a review of the privacy terms.
