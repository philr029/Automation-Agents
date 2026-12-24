# Security

## What is in place

| Area | Control |
|---|---|
| Isolation | Row-level security on every application table, organisation-aware foreign keys, a restricted database role |
| Sign-in | scrypt passwords, email confirmation, lockout and rate limits, same answer for unknown emails |
| Two-step sign-in | Authenticator app and one-use recovery codes. Required for staff and organisation administrators |
| External sign-in | Microsoft and Google, matched on the provider's permanent ID, never on email |
| Sessions | Hashed tokens, HttpOnly and SameSite cookies, `__Host-` prefix on HTTPS, revocation, sign out everywhere |
| Requests | Origin checks from Next.js server actions, Zod and field validation, parameterised SQL |
| Browser | Per-request script nonce, no framing, HSTS, `nosniff`, tight permissions policy |
| Files | Type checked by content, no macros, SVG or HTML, 25 MB limit, random keys, short-lived signed links, download only. Large files arrive in parts that only the sender can see, are checked once joined, and are deleted after a day if unused |
| Malware | Scanner connection (`MALWARE_SCAN_URL`). Without one, files say "not scanned" |
| Secrets | Environment only. Integration tokens encrypted with a key from `APP_SECRET` |
| Audit | Append-only log of changes, exports, sign-ins and consultant access |
| Assistant | Uses the reader's own permissions, removes names and contact details, treats records as data, drops answers without a valid source, cannot change records |
| Payments | A live Stripe key is refused by the code |
| Dependencies | `npm audit` in CI. 0 known issues on 24 December 2026 |
| Errors | One structured line per server error. Optional webhook. No bodies, cookies or query strings |

## Proof of isolation

| Route | Test |
|---|---|
| Database | `tests/integration/isolation.test.ts`: reads, writes and forged settings across every organisation table |
| Pages | `tests/e2e/workspace.spec.ts`: a second organisation opens the first one's record links |
| Exports | Same file: module exports and the whole-organisation export |
| Files and reports | Same file: direct links return no data |
| Assistant | Same file and `services.test.ts`: another organisation's marker text never appears |

These prove the tested paths, not the absence of every flaw.

## Not done

- **No independent penetration test.** Commission one before real customer data goes in.
- **HawkScan was not run.** It needs a StackHawk key (`HAWK_API_KEY`).
- No malware scanner is connected.
- Encryption at rest comes from the database and file hosts. Confirm it when you choose them.
- `style-src` allows inline styles, which the chart and animation libraries need.
- Supabase Storage and live OAuth code has not run against real accounts.
- Rate limits use the client address passed by the host. Make sure the host overwrites `x-forwarded-for`.

## Backups

`npm run db:backup` writes one AES-256 encrypted file with the database and any locally stored files, plus a checksum. `npm run db:restore-test -- <file>` restores it to a scratch database, compares every table's row count and checks the security policies. The drill passed on 24 December 2026 and runs in CI. Files in Supabase Storage are not included: back up that bucket separately. Test a restore every quarter, and keep the passphrase away from the backups.

## If something goes wrong

1. Revoke sessions: `update sessions set revoked_at = now();`
2. Rotate the affected key. Changing `APP_SECRET` signs everyone out and makes stored integration tokens and two-step secrets unreadable, so plan for people to enrol again.
3. Save the logs and the audit trail before changing anything else.
4. Decide on notification. The ICO deadline for a reportable personal data breach is 72 hours from awareness.
5. Post on the status page from admin.

Report a weakness to the security address in `src/lib/brand.ts`, once it is real.
