# Horizon AI backend

A small server that sits between the Horizon app and an image model, so the model provider's key never ships in the app. It implements the contract in [`../API_SETUP.md`](../API_SETUP.md).

**Status: deployed to a Supabase project (18 December 2026), without a provider key.** The migration is applied and the function is live; checked there: wrong method 405, unknown path 404, upscale 422, empty prompt 422, bad JSON 400, and a valid request 503 "not configured" because `OPENAI_API_KEY` is not set. No money spent. It has never called the real image provider, so the provider request format is unverified until someone runs it with a key.

## What it does

- `POST …/v1/generate` validates the request, checks limits, calls the provider and returns `{ "images": [{ "image": "<base64 JPEG>", "seed": null }] }`.
- `POST …/v1/upscale` replies `422` with "Upscaling is not available on this server"; the provider has no upscaler.
- Provider: OpenAI Images (`gpt-image-1` by default). A request with a reference photo uses the edits endpoint.
- The provider offers three canvas shapes, so a phone-sized request is generated at 1024×1536 and the app fills the screen from that.

## Limits and safety

| Guard | Default | Setting |
| --- | --- | --- |
| Images per day, all callers (the spending guard) | 40 | `DAILY_IMAGE_LIMIT` |
| Images per caller per hour | 6 | `CLIENT_HOURLY_LIMIT` |
| Variations per request | 2 | `MAX_VARIATIONS` |
| Quality | `medium` | `IMAGE_QUALITY` |
| Model | `gpt-image-1` | `OPENAI_IMAGE_MODEL` |
| Caller tokens (optional, comma-separated) | none | `ACCESS_TOKENS` |

- A failed provider call hands its allowance back.
- If the counters cannot be reached, nothing is generated.
- Prompts, images, tokens and addresses are never logged or stored. Callers are counted by a hash; counters are deleted after three days.
- Provider error text is not passed on to the app.

**Known gap: callers are not strongly authenticated.** Without `ACCESS_TOKENS`, anyone who learns the URL can use it, up to the daily limit. With it, the token has to reach the app's Keychain, and the app has no screen for that yet. App Attest is the proper fix and is not built. Until then, keep `DAILY_IMAGE_LIMIT` low and set a spending cap in the provider's dashboard.

## Deploying to Supabase (steps 1–3 done; the key in step 4 is not set)

1. Create or choose a Supabase project.
2. Apply `supabase/migrations/20261218000000_horizon_ai_usage.sql`.
3. Deploy `supabase/functions/horizon-ai` with JWT verification off (see `supabase/config.toml`).
4. Add the secret `OPENAI_API_KEY` in the project's function secrets, plus any limits from the table above.
5. Set `HORIZON_AI_PROXY_URL` in the app to `https://<project-ref>.supabase.co/functions/v1/horizon-ai` and rebuild.

## Tests

```sh
npm test          # 14 handler tests against a fake provider (Node 22.18+)
npm run test:db   # counters, permissions and a concurrency race on a throwaway PostgreSQL
```

`core.ts` uses only the Web Fetch API, so it can be hosted elsewhere by supplying another `UsageStore`.
