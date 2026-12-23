# Roadmap

Nothing on this page is built or verified unless it says so. It lists what comes
next, in order. [FEATURES.md](FEATURES.md) says what works today.

## 1. Before real use

These need the owner's accounts, keys or approval.

| Item | Why it matters | Needs |
| --- | --- | --- |
| Create the Supabase project and apply the migrations | Nothing is hosted yet | Approval, account |
| Deploy the API and web app, then repeat the browser tests there | Only local runs have been tested | Approval, accounts |
| Connect file storage and email delivery | Neither has been tried against a live provider | Accounts, keys |
| Try Forge AI with a real provider key | Only the offline path has been exercised | Key, spending limit |
| Check the NVD, CISA, MSRC and NCSC feeds live | Tested with saved samples only | Network access |
| Run a dynamic security scan and an independent review | HawkScan has not been run | `HAWK_API_KEY` |
| Rehearse a restore from backup on the hosted project | A backup is unproven until restored | Hosted project |

## 2. Close known gaps

- Test in Safari, on iPhone and iPad, and in Firefox. Only Chromium is tested.
- Share feed rate limits between workers, so more than one worker can run.
- Resolve object groups and address translation in the firewall review tool.
- Add detection rules for firewall and web server logs, which are only parsed.
- Verify token signatures and certificate trust where the user supplies the keys.
- Check the Cyber Essentials content against the current published requirements.

## 3. Later

- Read-only Microsoft 365 connection, only with the tenant owner's approval.
- VirusTotal lookups, sent one at a time and only when the user chooses to.
- Shared workspaces for several analysts, building on the existing roles.

## Not planned

Automated scanning of other people's systems, exploitation, credential attacks
and remote command execution. These are outside the purpose of the product.
