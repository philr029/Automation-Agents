# Integrations

The integrations page in the app labels each one Live, Demo or Planned.

| State | Meaning |
|---|---|
| Live | Working code. Needs your credentials. Without them it offers clearly labelled sample data |
| Demo | Sample data only |
| Planned | Listed so customers can see the intent. Nothing connects |

**No live integration has been tested against a real account.** No credentials were available. Microsoft responses were tested with stand-in data shaped like Microsoft's documentation.

| Integration | State | Permission | Limits |
|---|---|---|---|
| Microsoft 365 checks | Live | See below | Read only |
| Microsoft and Google sign-in | Live | `openid profile email` | Joins by permanent ID |
| Power Automate and webhooks | Live | None. Customer gives an HTTPS address | Signed. Sends reference, type and link only. The HTTP trigger is a premium connector |
| Stripe | Live, test mode | Checkout, customers, subscriptions | Live keys are refused |
| Resend email | Live, off by default | Sending key | Messages stay in the outbox until set |
| Anthropic assistant | Live, optional | API key | Needs `AI_MODEL` and prices |
| Google Workspace | Demo | `admin.directory.user.readonly` | Connection not built |
| SharePoint, Outlook, Teams, Dynamics, Xero, Calendly, Zoom, Slack | Planned | Listed in the app | Not built |

## Microsoft 365

Checked on Microsoft Learn, 24 December 2026.

| Check | Request | Delegated permission | Needs |
|---|---|---|---|
| Secure Score | `GET /security/secureScores` | `SecurityEvents.Read.All` | Security Reader or similar |
| MFA registration, everyone and administrators | `GET /reports/authenticationMethods/userRegistrationDetails` | `AuditLog.Read.All` | Entra ID P1 or P2, and Reports Reader, Security Reader, Security Administrator or Global Reader |
| Device compliance | `GET /deviceManagement/managedDevices` | `DeviceManagementManagedDevices.Read.All` | Active Intune licence and Intune read access |

- The MFA report leaves out disabled users.
- `AuditLog.Read.All` alone can sometimes return a premium licence error, because Microsoft reads licence details that need `Directory.Read.All`. That wider permission is not requested. The check shows "Not available" instead.
- Registration is not the same as enforcement. The page says so.
- Admin role listing, inactive accounts and Defender endpoint detail are not built. They need wider permissions.

### Set up

1. In Entra admin centre, register an application for accounts in any organisation.
2. Add the redirect address `https://YOUR-DOMAIN/api/auth/microsoft/callback`.
3. Add the three delegated permissions above plus `openid profile email offline_access`.
4. Create a client secret. Set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`.
5. The customer's administrator connects from Integrations and approves the permissions.

## Google sign-in

Create an OAuth web client, add `https://YOUR-DOMAIN/api/auth/google/callback`, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## Stripe test mode

Set `STRIPE_SECRET_KEY` to an `sk_test_` or `rk_test_` key. Point a test webhook at `/api/stripe` and set `STRIPE_WEBHOOK_SECRET`. Going live needs a deliberate code change in `src/lib/billing.ts` and your authorisation.

## Webhooks

Requests are signed with HMAC SHA-256. Private network addresses are refused.
