# Deployment

Nothing is deployed. Publishing, domains and paid services wait for your approval.

## Suggested hosting

| Service | Plan | Listed price, December 2026 | Why |
|---|---|---|---|
| Vercel | Pro | $20 a month per member | The free plan is for non-commercial use, and runs scheduled jobs once a day at most |
| Supabase | Pro | $25 a month | Managed PostgreSQL, 8 GB disk, 7 days of daily backups, file storage |
| Resend | Free | $0 for 3,000 emails a month | $20 a month for 50,000 |
| Stripe UK | Per payment | 1.5% + 20p, standard UK cards | No monthly fee. The page found was dated, so check the rate |
| Assistant provider | Optional | By use | Built-in answers cost nothing |

**About $45 a month** before a domain, malware scanning, tax and professional fees. Prices come from search results, not a quote: [Vercel](https://vercel.com/pricing), [Supabase](https://supabase.com/pricing), [Resend](https://resend.com/pricing), [Stripe](https://stripe.com/gb/pricing).

A small server running Node and PostgreSQL also works and may cost less, but you would run backups and updates yourself.

## Large files

Hosts limit the size of one request. [Vercel's limit](https://vercel.com/docs/functions/limitations) is 4.5 MB, for requests and for responses that are not streamed. The browser therefore sends any file over 3 MB in 3 MB parts, and downloads are streamed. No setting is needed. The limits are in `src/lib/upload-limits.ts`.

The scheduled job deletes parts older than a day left by forms that were never saved, so `/api/cron` must be running. This has been tested on a Node host with local storage, not yet on Vercel or Supabase.

## Steps

1. Create a PostgreSQL 16 database in a UK or EU region. Create the role `certivanta_app` as `login nosuperuser nobypassrls`, with a strong password.
2. Set the variables in `.env.example`. Never set `DEMO_MODE=true` on a site with real customers.
3. Set `STORAGE_DRIVER=supabase` and create a **private** bucket. Local disk does not persist on serverless hosts.
4. Run `npm run db:migrate`, then `npm run db:seed` for prices and content. The seed adds demo data only in demo mode.
5. Set the project root to `certivanta`. `vercel.json` runs `/api/cron` every 15 minutes. Other hosts need a scheduler that sends `Authorization: Bearer CRON_SECRET`.
6. Create the first platform owner. Register normally, then run:
   `update users set platform_role = 'owner' where email = '...';`
   Two-step sign-in is then required.
7. Set real contact and company details in `src/lib/brand.ts`, and VAT status in admin.
8. Check `/api/health`, send a test email to yourself, and restore a backup.
9. Point uptime monitoring at `/api/health` and set `ERROR_WEBHOOK_URL`.

## Public demo

Run it as a separate deployment with its own database, `DEMO_MODE=true` and no other credentials. Search engines are blocked in demo mode. Reset it on a schedule with `npm run db:reset`.

## Undo a release

Migrations only add, so the previous version keeps working. Redeploy it, then restore a backup only if data was damaged.
