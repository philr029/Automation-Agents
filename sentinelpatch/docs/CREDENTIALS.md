# Accounts and credentials you need

Everything else works without these. Each has a stated fallback, and nothing pretends to be connected.

| For | You need | Until then |
|---|---|---|
| Hosting | An Azure subscription, a registry and a domain | Runs locally or in Docker |
| Microsoft sign-in | An Entra app registration: `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, redirect `https://YOUR-ADDRESS/api/auth/entra/callback` | Password and two-step sign-in. The Microsoft button is hidden. |
| AI assistant | `ANTHROPIC_API_KEY` | Built-in summaries from the same evidence |
| Windows trust | A code-signing certificate: set `WINDOWS_CERT` and `WINDOWS_CERT_PASSWORD_FILE` | Windows warns about an unknown publisher |
| macOS trust | An Apple Developer account: set `MAC_APP_IDENTITY` and `MAC_INSTALLER_IDENTITY`, then notarise | macOS blocks a downloaded package unless a person allows it |
| Faster NVD updates | `NVD_API_KEY` (free) | NVD's lower request limit |
| Email | A mail service. None is connected. | Invitation links are shown on screen for you to send |

Agent updates have their own signature, separate from the Windows and Apple certificates, and that already works.
