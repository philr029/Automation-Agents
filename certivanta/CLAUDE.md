# Notes for Claude

Certivanta lives entirely in this folder. The Python project at the repository root is separate: leave it alone.

## Always

- Run `npm run check`, then `npm run build && npm run test:e2e`, before saying something works.
- Use `dbFor(session, fn)` for anything a signed-in person does. `asService` skips row-level security: justify it and filter by organisation.
- Never run queries in parallel inside one transaction.
- A mandatory requirement that is not met always leads. Never let an average hide it.
- Never claim certification, accreditation, customers, statistics or a working integration that has not been tested.
- UK English, plain words, short sentences, no em dashes. `npm run content:check` enforces part of this.
- Label fictional data. Keep test data synthetic.

## Never without the owner's approval

Publish, buy, send real email, accept a live Stripe key, or turn on `DEMO_MODE` beside real customers.

## Traps

- Files used by scripts must not import `next/*`. Scripts run with `tsx --conditions=react-server`.
- Next.js page files may export only what Next.js allows.
- Tests are type-checked by `next build`.
- `light-dark()` breaks inside `.on-navy` if the `browserslist` in `package.json` is lowered.
- Grid children need `min-width: 0`, which the base styles set. Check 320px after layout changes.
- New customer tables: use `make_register` or copy its policies, then extend `isolation.test.ts`. Add tables to `lib/erase.ts` if they do not cascade.
- After a migration run `npm run docs`.
- The business name is in `lib/brand.ts`. Do not hard-code it.

Start with PROGRESS.md for state and TASKS.md for what is next.
