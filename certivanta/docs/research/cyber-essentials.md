# Cyber Essentials research note

Research date: 24 December 2026. Used by `content/frameworks/cyber-essentials.json` and `content/frameworks/cyber-essentials-plus.json`.

## How far this was verified

NCSC and IASME websites were blocked by the build environment's network settings. The facts below come from search tool summaries and excerpts restricted to those official domains. The full pages and PDFs were **not opened**. `verifiedOn` in the JSON is the date of that check. Before launch, a person should open each URL and confirm the wording, version and price.

## Facts established

| Fact | Source | Version or date |
|---|---|---|
| Requirements for IT Infrastructure v3.3 is current, effective 27 April 2026 | [1], [2] | v3.3, April 2026 |
| The Danzell question set was released 27 April 2026 and followed Willow | [4] | Danzell |
| Accounts opened before the change had 6 months to certify on the earlier version | [3] | February 2026 |
| 14 days from release applies where the vendor rates the flaw critical or high risk, CVSS v3 base score is 7 or above, or no severity is given. Mixed bundles containing one such fix are covered in full | [1] | v3.3 |
| Fixes include registry changes, configuration changes and vendor scripts, not only patches | [1] | v3.3 |
| Automatic failure: questions A6.4 (operating systems, router and firewall firmware) and A6.5 (applications), if the 14-day rule is not met | [3], [5] | February 2026; Danzell v16.3 |
| Automatic failure: MFA not used on a cloud service that offers it, whether free, included or paid | [3] | February 2026 |
| An unsupported operating system in scope prevents certification. Firewall and router firmware counts | [5] | Danzell v16.3 |
| Cloud services cannot be excluded. A scope with no end-user devices is not acceptable | [1] | v3.3 |
| Excluded areas must be described, justified and segregated by firewall or VLAN. All legal entities must be listed | [3], [5] | February 2026; Danzell v16.3 |
| Home and remote work devices are in scope. A router supplied by the organisation is in scope; other home routers are not, so device firewalls are needed | [1] | v3.3 |
| BYOD reaching organisational data or services is in scope, except devices used only for native voice, native text or MFA apps | [1] | v3.3 |
| Passwords: MFA with 8+ characters, or 12+, or 8+ with a deny list. Device-only unlock: 6+ | [1] | v3.3 |
| Passwordless means identity is established by a factor other than knowledge. FIDO2 authenticators are treated as MFA | [1] | v3.3 |
| Backups are strongly recommended but are not a formal technical requirement | [1] | v3.3 |
| Director declaration covers maintaining the controls throughout the certificate period | [3] | February 2026 |
| Validity is 12 months | [6], [7] | not stated |
| Fees excluding VAT: 0-9 staff £320, 10-49 £440, 50-249 £500, 250+ £600 | [6] | not stated |
| Insurance: £25,000 limit; whole organisation certified, UK or Crown Dependencies, turnover under £20m, opted in | [8] | not stated |
| Plus audit must be completed within 3 months of the last basic certification | [4], [10] | not stated |
| Plus sample is random and covers each operating system type, typically around 10 per cent. No fixed number in the test specification | [7], [9] | not stated; v3.2 |
| Plus MFA test needs at least one normal and one admin user for every cloud service | [9] | v3.2, April 2025 |
| Any failed Plus sub-test fails the overall assessment | [9] | v3.2, April 2025 |
| Update retest covers the original sample and a new random sample. A second failure revokes the self-assessment certificate | [3], [11] | February 2026; not stated |
| 30 days to remediate Plus problems | [10], [11] | not stated |
| The self-assessment is final before Plus testing and cannot be altered because of it | [3] | February 2026 |

## Conflicts and unconfirmed points

- **Start date wording.** One IASME article says accounts created after 26 April 2026, an earlier one says after 27 April. NCSC and the IASME preview page use 27 April, which is what the JSON says.
- **Complete automatic failure list.** Not confirmed. The JSON says failures "include" the items above. MFA question numbering also varied between sources.
- **Resubmission after a failed basic assessment.** The IASME FAQ says two working days; its terms say 48 hours from the failure notice. Left out of the JSON.
- **Plus test specification.** The latest found is v3.2. No v3.3 edition was found, and it is not confirmed that none exists.
- **Plus sample size table.** Not seen. IASME's sampling document should be checked.
- **30-day window.** It is unclear how it interacts with the 3-month deadline. The JSON tells users to confirm with their certification body.
- **Fees.** The pricing page has no confirmed date, and one search reported that IASME pages were inconsistent on the small and medium bands.
- **Plus cost.** An IASME page suggested roughly £2,000 to £3,000. Left out because the date and basis were unclear.
- **Exact publication day of v3.3.** Not confirmed beyond April 2026.

Review cadences in the remediation advice (monthly, quarterly, yearly) and the practice scans are Certivanta good-practice suggestions, not scheme requirements.

## Sources

All accessed through search excerpts on 24 December 2026.

1. NCSC, Requirements for IT Infrastructure v3.3: https://www.ncsc.gov.uk/files/cyber-essentials-requirements-for-it-infrastructure-v3-3.pdf
2. NCSC, Cyber Essentials resources: https://www.ncsc.gov.uk/cyberessentials/resources
3. IASME, Important Update, April 2026 changes: https://iasme.co.uk/articles/important-update-changes-to-cyber-essentials-for-april-2026/
4. IASME, Preview the self-assessment questions: https://iasme.co.uk/cyber-essentials/preview-the-self-assessment-questions-for-cyber-essentials/
5. IASME, Danzell question set v16.3: https://iasme.co.uk/wp-content/uploads/sites/2/confluence/2653028559/CE-2026_Danzell-Question-Set-v16-3.pdf
6. IASME, Cyber Essentials and pricing: https://iasme.co.uk/cyber-essentials/
7. IASME, FAQ: https://iasme.co.uk/cyber-essentials/frequently-asked-questions/
8. IASME, Cyber liability insurance: https://iasme.co.uk/cyber-essentials/cyber-liability-insurance/
9. NCSC, Plus Test Specification v3.2: https://www.ncsc.gov.uk/files/cyber-essentials-plus-test-specification-v3-2.pdf
10. IASME, How to certify to Cyber Essentials Plus: https://ce-knowledge-hub.iasme.co.uk/space/CEKH/4412801084/How+to+certify+to+Cyber+Essentials+Plus
11. IASME, Danzell Update, Plus remediation process: https://ce-knowledge-hub.iasme.co.uk/space/CEKH/4245947085/Danzell+Update+-+New+CE++Internal+Vulnerability+&+Remediation+Process
