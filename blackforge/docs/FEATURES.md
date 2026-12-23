# Features and their real status

Last checked on 23 December 2026, on a local stack with real Postgres and real Supabase Auth. **Nothing has been deployed.**

| Label | Meaning |
| --- | --- |
| **Working** | Built, saved to the database where relevant, and used in a browser or covered by an automated test |
| **Sample only** | Works, but only with synthetic data, imports or saved samples |
| **Unverified** | Built, but never tried against the real outside service |
| **Not built** | Listed so nobody assumes it exists |

## Workspace

| Feature | Status | Notes |
| --- | --- | --- |
| Command centre | Working | Figures come from saved records. Widgets move by mouse or keyboard, and the layout is kept |
| Global search, command palette, shortcuts | Working | |
| Light and dark themes, reduced motion | Working | |
| Phone, tablet and desktop layouts | Working | 375 to 1920 px, in Chromium only |
| Installable app with an offline page | Unverified | Records are never cached. Installing on a real phone has not been tried |

## Assess

| Feature | Status | Notes |
| --- | --- | --- |
| Clients, projects, engagements, scope, authorisation | Working | An engagement cannot become active without a valid authorisation |
| Task board and method checklists | Working | Mouse, keyboard and menu. Dragging by touch not tried on a device |
| Findings, CVSS 3.1, retests, attachments | Working | |
| Import findings from CSV or JSON | Working | |
| Ten report templates as PDF, Word, CSV, JSON or print | Working | |

## Investigate

| Feature | Status | Notes |
| --- | --- | --- |
| Log import and detection rules | Working | Windows events as XML or exported text, sign-in, audit, endpoint and Linux authentication logs. Binary `.evtx` import has automated tests with sample files |
| Firewall and web server logs | Working | Parsed and searchable. No detection rules yet |
| Alerts, incidents, timeline, entity map, risks | Working | An alert is described as worth review, never as a confirmed compromise |
| Packet capture analysis | Working | Files you upload. No live capture |
| Cases, evidence, custody and integrity checks | Working | Originals are write-once. This is not a certification of admissibility |
| CISA known exploited list, MITRE ATT&CK | Working | Downloaded live from the publishers' GitHub copies |
| NVD, Microsoft MSRC and UK NCSC feeds | Unverified | Read correctly from saved samples. The build environment could not reach the live sites |
| VirusTotal | Not built | |

## Tools and Forge AI

| Feature | Status | Notes |
| --- | --- | --- |
| 60 tools | Working | Run on your device with network access blocked. Input is never saved |
| Forge AI without a key | Working | Searches your library and training content |
| Forge AI with Anthropic or OpenAI | Unverified | Streaming, redaction and budget tested with a stand-in provider, never with a real key |

Some tools explain rather than prove: JWT signatures and certificate trust are not verified, firewall review does not resolve object groups or address translation, and look-alike domain detection is partial.

## Develop

| Feature | Status | Notes |
| --- | --- | --- |
| Training paths, quizzes, flashcards, study plan | Working | Original material. It is not official certification content |
| 13 labs | Working | They use supplied files and need no network. Every lab passes in automated tests; two were completed by hand |
| Knowledge base with linked notes and history | Working | |

The Cyber Essentials lessons have not been compared with the current published requirements. MS-102 and AZ-500 are retired exams and are labelled as such.

## Operate

| Feature | Status | Notes |
| --- | --- | --- |
| Schedules, workflows, job history | Working | A fixed list of actions. No commands, scripts or web addresses |
| Microsoft posture review | Sample only | Works from reports you export, or synthetic data |
| Live Microsoft 365 connection | Not built | Would need the tenant owner's approval |
| Email | Unverified | In-app notifications work |

## Accounts and security

| Feature | Status | Notes |
| --- | --- | --- |
| Invitation-only sign-up, required two-step sign-in | Working | |
| Sessions, revocation, roles, workspace separation | Working | Tested between two organisations |
| Audit log that shows tampering | Working | |
| Data export and account deletion | Working | Deleting a workspace along with its only owner is tested automatically, not by hand |
| File storage on local disk | Working | |
| File storage on Cloudflare R2 | Unverified | |
| Restoring a backup on hosted Supabase | Unverified | |
