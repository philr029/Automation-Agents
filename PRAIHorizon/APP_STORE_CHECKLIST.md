# App Store checklist

Nothing has been submitted. No Apple Developer account was used.

## Before a first TestFlight build
- [ ] App compiles, runs, and passes the Xcode checklist in TESTING.md
- [ ] Apple Developer Program membership; bundle id `ai.pr.horizon` registered
- [ ] Signing team set in Xcode (not committed)
- [ ] Final app icon from the PR AI logo (replace `AppIcon-temporary.png`)
- [ ] Version and build numbers set
- [ ] Widget extension id `ai.pr.horizon.widget` registered

## Metadata
- [ ] Name: "Horizon: Wallpapers by PR AI" (check availability)
- [ ] Subtitle (30 characters): "A new perspective. Every day."
- [ ] Description, keywords, support URL, marketing URL
- [ ] Category: Graphics & Design (secondary: Lifestyle)
- [ ] Age rating questionnaire. If AI generation is enabled, declare user-generated content and describe moderation
- [ ] Screenshots: 6.9" and 6.5" iPhone (drafts on Figma page 13 must be re-shot from the real app); iPad only if iPad is supported

## Privacy and compliance
- [ ] Privacy policy URL (PRIVACY.md is an engineering summary, not a policy)
- [ ] Privacy nutrition label: "Data Not Collected" in demo mode; revise if a backend is connected
- [ ] `NSPhotoLibraryAddUsageDescription` present (it is, in `project.yml`)
- [ ] Privacy manifest: `App/Horizon/PrivacyInfo.xcprivacy` is included (UserDefaults CA92.1, file timestamps C617.1) — confirm it is in the built bundle and still accurate
- [ ] `ITSAppUsesNonExemptEncryption` = false (set; HTTPS only)
- [ ] Confirm ownership of all artwork (ASSET_LICENSES.md)

## Review guideline risks to pre-empt
- [ ] 2.3.1 / 2.3.7 accurate metadata: never say the app "sets" or "changes" your wallpaper
- [ ] 2.1 completeness: AI Studio in demo mode may be judged a placeholder. Either connect a backend before submission or hide the tab for release
- [ ] 2.1: iCloud sync switch is disabled; consider hiding it until it works
- [ ] 4.2 minimum functionality: the gallery, editor and widget should carry this
- [ ] 5.1.1 data: consent prompt before uploading a reference photo (implemented)
- [ ] 1.2 user-generated content: if generation is live, add reporting and filtering on the backend
- [ ] 4.5.x: SF Symbols must not appear in the app icon or logo

## Release
- [ ] TestFlight internal, then external testing
- [ ] Phased release on; crash-free threshold agreed
