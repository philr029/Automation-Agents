# Privacy

Engineering summary. This is not a legal privacy policy; one is needed before App Store submission.

## What Horizon stores, and where

| Data | Where | Leaves the device? |
| --- | --- | --- |
| Favourites, collections, history, offline list | App support folder (`library.json`) | No |
| Onboarding choices, settings, saved prompts and prompt history | `UserDefaults` | No |
| Offline wallpapers | App support folder | No |
| Optional AI install token | Keychain, this device only | Sent only to your own backend |
| Prompts | — | Only when you generate, to your configured backend |
| Reference photo | Memory only | Only when you generate, after you agree |

## What Horizon does not do

- No account, no sign-in.
- No analytics, crash reporting or advertising SDKs. No tracking; no App Tracking Transparency prompt is needed.
- No reading of your photo library. Access is add-only.
- No network requests at all in demo mode. The catalogue and images are in the app.

## Consent

The first time you generate with a reference photo, Horizon asks before uploading and names the service. The permission can be withdrawn in Settings. The service enforces this in code, not only in the UI.

## Control

Settings › Privacy offers **Export my data** (a JSON file you can share) and **Erase all Horizon data**. Images already saved to Photos belong to you and are not touched.

## Sync

iCloud sync is not implemented. When it is, it will be off by default and use the person's private iCloud database.

## App Store privacy label (expected)

"Data Not Collected", provided no backend is configured. If you connect an AI backend, prompts and reference images become "User Content" processed by you; update the label and policy to match what your backend retains.
