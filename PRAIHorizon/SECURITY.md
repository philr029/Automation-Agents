# Security

## Summary of controls

| Requirement | How it is met | Evidence |
| --- | --- | --- |
| No hardcoded secrets | No keys anywhere in the repository. The AI backend URL is configuration, not a secret | grep; `project.yml` |
| Provider credentials server-side | App talks only to your backend; see API_SETUP.md | `ProxyProvider` |
| Secure credential storage | Optional install token in Keychain, `AfterFirstUnlockThisDeviceOnly` (not synced, not in backups to other devices) | `KeychainStore` |
| Minimal permissions | Photos **add-only**. No camera, location, contacts, tracking, notifications | `project.yml` |
| Validate downloaded files | Magic-byte format check, byte limit, pixel limit before decode or write | `ImageValidator`, tests |
| Size and memory limits | 25 MB, 8192 px per side, 40 MP; images decoded downsampled; 120 MB cache cap | `ImageValidator`, `ImagePipeline` |
| Secure network | HTTPS only, ephemeral session, no cookies or cache, response size cap, App Transport Security left at defaults | `URLSessionHTTPClient`, tests |
| Safe paths | Catalogue paths and file names cannot escape their folders | `SafePath`, tests |
| Uploaded images | Reference photos validated, held in memory, sent only with consent | `GenerationService`, tests |
| Log hygiene | `Redaction.redact` masks bearer tokens and key-like values | tests |
| Dependencies | **Zero** third-party Swift packages. Tooling only: numpy, Pillow | `Package.swift` |

## Threat notes

- **Malicious or malformed image from the AI backend.** Every returned image passes `ImageValidator`; anything else becomes `invalidResponse`.
- **Decompression bombs.** Dimensions are read from the header and rejected before decoding.
- **Tampered catalogue.** The catalogue ships inside the signed app bundle. The loader still rejects duplicate ids, unknown versions and unsafe paths.
- **Corrupt library file.** Moved aside to `library.json.corrupt`; the app starts clean instead of crashing.
- **Backend abuse.** Rate limiting, authentication and content policy belong on the backend. The app sends at most 4 variations and 600-character prompts.

## Not done

- No DAST scan: there is no web application to scan.
- No dependency scanner run: there are no dependencies to scan.
- No penetration test, no jailbreak or certificate-pinning hardening.
- Keychain and URLSession code paths are compiled only on Apple platforms and are untested here.

## Reporting

Report vulnerabilities privately to the repository owner. Do not open public issues for security problems.
