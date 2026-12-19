# AI backend setup

Horizon ships in **demo mode**: AI Studio lets people write and save prompts but generates nothing. Connecting a backend is optional and **will incur costs with whichever image provider you choose**. Nothing here has been deployed or paid for.

A ready-to-deploy backend that implements this contract is in [`Backend/`](Backend/README.md). It is deployed to a Supabase project without a provider key, so it generates nothing yet; it has not been run against the real provider and the app is not pointed at it.

## Why a backend

An API key inside an app can be extracted. The key must stay on a server you control. The app only knows that server's HTTPS address.

```
Horizon app ──HTTPS──▶ your backend (holds the provider key) ──▶ image provider
```

## Contract

`POST {base}/v1/generate`

```json
{ "prompt": "…", "negativePrompt": "…", "width": 1290, "height": 2796,
  "variations": 1, "seed": null, "referenceImage": "<base64 or null>" }
```

`POST {base}/v1/upscale`

```json
{ "image": "<base64>", "factor": 2 }
```

Both reply `200`:

```json
{ "images": [ { "image": "<base64 JPEG, PNG, HEIC or WebP>", "seed": 123 } ] }
```

| Status | App behaviour |
| --- | --- |
| 400 / 422 with `{"message": "…"}` | Shows the message (first 200 characters) |
| 401 / 403 | "The image service rejected this app's access" |
| 429, optional `Retry-After` seconds | "Try again in N seconds" |
| other | Generic network error |

Images over 25 MB, over 8192 px on a side, or that are not images are rejected by the app.

## Configure the app

Set the build setting `HORIZON_AI_PROXY_URL` (in `project.yml` or an untracked `.xcconfig`) to your HTTPS base URL. It is written to Info.plist as `HorizonAIProxyURL`. A non-HTTPS or empty value keeps demo mode.

Optional per-install token: store it in the Keychain under `ai.proxy.token` (`ProxyProvider.tokenKey`); it is sent as `Authorization: Bearer …`. There is no UI for issuing tokens yet.

## Backend checklist

- Keep the provider key in the platform's secret store. Never commit it.
- Authenticate callers (App Attest is the right tool on iOS) and rate-limit per install.
- Apply the provider's content policy and your own; return 422 with a clear message.
- Do not log prompts or images beyond what you disclose. Delete reference images after use.
- Set a spending cap with the provider.

## Adding another provider

Conform to `ImageGenerationProvider` in `HorizonAI` and return it from `GenerationService.makeProvider`. Keep credentials off the device.
