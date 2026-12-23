# Running costs

Prices in US dollars before tax, checked on 23 December 2026. Anthropic's were read on its pricing page. The others came from search results quoting the providers' own pages, because those sites could not be opened from the build environment. Confirm them before you subscribe.

| Service | Free option | Paid option |
| --- | --- | --- |
| [Supabase](https://supabase.com/pricing) | $0: 500 MB database, 5 GB transfer. Pauses after a week without use. No backups | Pro from $25 a month: 8 GB, daily backups kept 7 days, never pauses |
| [Railway](https://docs.railway.com/pricing/plans) | – | Hobby $5 a month including $5 of usage. Memory about $10 per GB, CPU about $20 per vCPU, per month of use |
| [Vercel](https://vercel.com/pricing) | Hobby $0, personal and non-commercial use only | Pro $20 a month including $20 of usage |
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) | 10 GB storage, 1 million writes, 10 million reads, no transfer charge | $0.015 per GB a month |
| [Anthropic](https://platform.claude.com/docs/en/about-claude/pricing), optional | No free tier | Claude Opus 5.6: $4 per million input tokens, $20 per million output tokens |
| GitHub Actions | Free for public repositories | – |

## What to expect each month

| Setup | Estimate | Good for |
| --- | --- | --- |
| Free database, Railway Hobby | about $5 to $10 | Trying it with demo data |
| Supabase Pro, Railway Hobby, Vercel Hobby | about $30 to $37 | One person, personal use, real records |
| Supabase Pro, Railway Hobby, Vercel Pro | about $50 to $57 | Any commercial use, including paid client work |

These assume the API and worker use around 0.5 to 1 GB of memory and little CPU. That is an estimate, not a measurement from a live deployment. Point-in-time recovery adds about $100 a month and is not needed to start.

**AI.** A question with a long attachment (6,000 tokens in, 1,000 out) costs about $0.04, so the default $10 monthly budget allows roughly 225 of them. When the budget is used up, Forge AI falls back to searching your library.

## Keeping it down

Set a hard usage limit in Railway, keep Supabase's spend cap on, and set a monthly limit in the Anthropic Console. The ATT&CK import briefly needs about 340 MB of memory, so run it monthly rather than daily.
