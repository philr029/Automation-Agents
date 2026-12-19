# Progress

Live checklist against the 14 phases in the brief. ✅ done and verified here · 🟡 written but unverified, or partly done · ⬜ not started.

| # | Phase | State | Notes |
| --- | --- | --- | --- |
| 1 | Discovery: skills, integrations, brand assets | ✅ | SKILLS_INVENTORY.md. ChatGPT skills and logo files were not reachable |
| 2 | Brand | 🟡 | Temporary wordmark and icon; real logo pending |
| 3 | Figma design system | ✅ | Variables, styles, components, icons |
| 4 | Figma screens and prototype | ✅ | 10 iPhone screens, 26 interactions; iPad/Mac are concepts; 14 real renders placed |
| 5 | Content: 50+ wallpapers | ✅ | 62 rendered and reviewed |
| 6 | Architecture and core modules | ✅ | 13 modules, 56 tests passing on Linux |
| 7 | iPhone app: browse, search, viewer | 🟡 | Compiles; covered by simulator UI tests |
| 8 | Library, collections, offline | 🟡 | Logic tested; favourites UI tested in simulator, collections UI untested |
| 9 | Preview Studio and editor | 🟡 | Maths tested; both screens open in simulator tests, export untested |
| 10 | AI Studio | 🟡 | Demo mode and proxy contract tested with stubs; backend in `Backend/` deployed to Supabase without a provider key; app not yet pointed at it |
| 11 | Personalisation, settings, widget, intents | 🟡 | Themes and settings tested in simulator; widget and intents compile, untested at runtime |
| 12 | Accessibility | 🟡 | Implemented in code; no device audit |
| 13 | Testing | 🟡 | Unit tests only; no UI tests |
| 14 | Documentation and App Store preparation | 🟡 | All 16 documents written; store assets are drafts |

## Definition of done — where it stands

| Criterion | State |
| --- | --- |
| Figma file with tokens, components, screens, prototype | ✅ (logo outstanding) |
| Working iPhone app | ⬜ **Not yet demonstrated.** Needs a Mac to build and run |
| 50+ original wallpapers with licence record | ✅ |
| No hardcoded secrets | ✅ |
| No misleading functionality or fake data | ✅ in code and copy (demo mode, simulated previews, disabled sync, no trending) |
| Tests honest about what ran | ✅ TESTING.md |
| Documentation set | ✅ |

## Assumptions made

- Horizon lives in `PRAIHorizon/` inside this repository because that is the repository the session was given; the rest of the repo is unrelated and untouched.
- Bundle identifier `ai.pr.horizon`, version 0.1.0, minimum iOS 17.
- British English copy.
- JSON persistence now, SwiftData later (ARCHITECTURE.md).
- No paid services were used and no costs incurred.

## Waiting on the owner

1. PR AI logo files (export from ChatGPT).
2. A Mac build, or access to one.
3. An image-provider key added as the `OPENAI_API_KEY` function secret in Supabase, with a spending cap set at the provider (see `Backend/README.md`).
