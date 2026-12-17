---
name: documentation
description: Keeps WealthOS documentation accurate - wealthos/README.md, wealthos/docs (CALCULATIONS, SECURITY, DEPLOYMENT, LIMITATIONS) and the root CLAUDE.md - in plain British English. Use after any change to behaviour, formulas, security controls, environment variables, deployment steps, tests or known limitations, and when writing a summary of completed work.
---

# Documentation

## Purpose

Make the documents match the code at every commit, and make them honest: what exists, what was
tested, what was assumed, and what does not work yet.

## When to use

- A change alters behaviour, a formula, a data model, a security control, an environment
  variable, a command, a deployment step or a limitation.
- A feature is finished and needs its test status recorded.
- Writing a hand-over, a pull request description or a final summary.
- A document is found to disagree with the code.

## Workflow

1. List what the change touched, then map it to the documents that must change:
   - `wealthos/README.md`: what the app is, how to run it (demo mode and Supabase mode),
     commands, environment variables, project layout, what was tested and what was not.
   - `wealthos/docs/CALCULATIONS.md`: every formula, its conventions, inputs, units, sign
     conventions, what is not modelled, and the test file that checks it.
   - `wealthos/docs/SECURITY.md`: controls (session, MFA, RLS, `guarded()`, CSP, rate limits,
     CSV escaping, cron secret, AI consent and scopes), accepted risks and review results.
   - `wealthos/docs/DEPLOYMENT.md`: environment variables, migration order, cron schedules,
     health check, rollback, backups, and the record of deployments made.
   - `wealthos/docs/LIMITATIONS.md`: everything that is missing, approximate, unverified or
     untested, with the consequence for the user.
   - Root `CLAUDE.md`: how to work in this repository: layout, commands, conventions, the
     skills in `.claude/skills` and when each applies.
2. Read the code that the text describes before writing. Take names, paths, commands, defaults
   and limits from the source (`package.json`, `src/lib/env.ts`, `src/lib/data/schema.ts`,
   `src/lib/security/rate-limit.ts`), not from memory.
3. Write the change into each affected document in the same piece of work as the code.
4. For each feature, state its test status in one of three ways: tested (name the command or
   test file), partly tested (say which part was not), or not tested (say why).
5. Record assumptions and trade-offs where the decision lives: what was chosen, what was
   rejected, and why. Example: the rate limiter is in memory per instance because no shared
   store is provisioned.
6. Update `LIMITATIONS.md` whenever something is stubbed, simplified, unverified or blocked.
   Current entries must include: UK tax figures are marked `search` or `unverified` because
   GOV.UK was not reachable from the build sandbox; no live broker or bank connections exist;
   logo files are placeholders; the rate limiter is per instance; Scottish tax bands are not
   modelled.
7. Check every path, command and environment variable in the changed text by opening or
   running it.
8. Re-read the changed text against the Constraints, then complete the Validation list.

## Constraints

- Never describe an integration, provider, job, deployment, backup or feature as working
  unless it was run and observed working. Say "implemented, not tested against the live
  service" when that is the truth.
- Never present unverified figures as verified, placeholders as final, or demo data as real.
- State what was tested and what was not. Do not write "fully tested", "production ready",
  "secure" or "compliant" as bare claims; give the evidence or leave the claim out.
- Plain British English: "authorise", "colour", "programme of work", "enrol". Dates as
  16 December 2026; money as £1,234.56; tax years as "2026 to 2027" or `2026-27`.
- No marketing language: no "powerful", "seamless", "cutting-edge", "world-class",
  "effortless", no exclamation marks, no emojis.
- Short sentences, imperative for instructions, one idea per bullet. Define a term once and
  use it consistently. Use the product name "PR AI — WealthOS" exactly.
- Do not duplicate content between documents; link to the one place that owns it.
- No secrets, real email addresses, real balances or personal details in any document or
  example. Use obviously synthetic values.
- Describe projections as projections and tax output as educational estimates, not advice.
- Do not create new documentation files beyond those listed unless the user asks.
- Code comments explain why and state conventions; they do not restate the code. Keep the
  header comment of a module true when the module changes.
- Do not document Next.js behaviour from memory; check `wealthos/node_modules/next/dist/docs/`
  as `wealthos/AGENTS.md` requires.
- If the code and a document disagree and it is unclear which is right, ask rather than guess.

## Validation

- Every document named in step 1 that the change affects has been updated in the same change.
- Every file path mentioned exists; every command runs; every environment variable appears in
  `src/lib/env.ts` and `wealthos/.env.example`.
- Every formula in `CALCULATIONS.md` matches the function and names its test.
- Every feature has a stated test status, and the list of untested items is not empty unless
  that is true.
- `LIMITATIONS.md` contains each known gap, including any introduced by this change.
- Searching the changed text for "seamless", "powerful", "fully", "guarantee", "live",
  "connected" and American spellings finds nothing unjustified.
- No secret or personal data appears in the diff.
- A reader who has not seen the code could run the app in demo mode from the README alone.
