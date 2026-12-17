# Entra ID app registration

How to register the application in Microsoft Entra ID so that people can sign in and the
background jobs can call Microsoft Graph and Dataverse.

**Status.** The sign-in flow and the token code are built and unit-tested. **Neither has been
exercised against a real tenant** (see [TESTING](TESTING.md#not-tested--be-clear-about-this)). Treat
this guide as the intended procedure, to be carried out first in a test tenant or with a test
registration. Portal wording changes; where this guide does not give an exact click path, the step is
marked *to confirm with your Microsoft 365 / Dynamics administrator against current Microsoft
documentation*.

## What the code expects

| Item | Value | Where it comes from |
| --- | --- | --- |
| Tenancy | Single tenant. The ID token's tenant id must equal `ENTRA_TENANT_ID` or sign-in is refused (`wrong_tenant`) | `src/lib/entra.ts` |
| Authority | `https://login.microsoftonline.com/{ENTRA_TENANT_ID}` | `src/lib/tokens.ts` |
| Client type | Confidential client (MSAL Node `ConfidentialClientApplication`) | `src/lib/tokens.ts` |
| Sign-in flow | Authorization code with PKCE (S256), `prompt=select_account` | `src/lib/entra.ts` |
| Sign-in scopes | `openid`, `profile`, `email` | `src/lib/entra.ts` |
| Redirect URI (Web) | `{APP_BASE_URL}/api/auth/callback`, for example `https://leadflow.example.com/api/auth/callback` | `src/lib/entra.ts`, [DEPLOYMENT](DEPLOYMENT.md) |
| Role claim | `roles` in the ID token, mapped by `APP_ROLE_MAP` | `src/lib/session.ts` |
| Background tokens | Client credentials, scope `https://graph.microsoft.com/.default` or `{Dataverse environment URL}/.default` | `src/lib/tokens.ts`, `src/connectors/` |

### Two registrations: one for people, one for the service

The code reads two sets of variables:

1. **Sign-in registration** — `ENTRA_CLIENT_ID` and its credential. A person signs in; only an ID
   token is used; no Microsoft token is kept in the browser. This registration needs **no application
   permissions** once the second one exists.
2. **Service registration** — `ENTRA_SERVICE_CLIENT_ID` with `ENTRA_SERVICE_CERT_THUMBPRINT_SHA256` and
   `ENTRA_SERVICE_CERT_PRIVATE_KEY` (or `ENTRA_SERVICE_CLIENT_SECRET`). The scheduler uses it for
   app-only tokens to read the mailbox, send reports and alerts, and call Dataverse. It has no
   redirect URI and nobody signs in with it.

If `ENTRA_SERVICE_CLIENT_ID` is not set, the sign-in registration is used for both, as before. That is
acceptable for development; use two registrations in test and production, and a **separate pair per
environment** ([DEPLOYMENT](DEPLOYMENT.md#environments), [SECURITY](SECURITY.md#environment-separation)).
Grant the permissions in step 5 to the service registration, not the sign-in one. This split has not
been exercised with real tokens.

### Department app roles (optional)

To limit managers, reviewers and read-only users to their department, add one app role per department
to the sign-in registration (for example value `Dept.Commercial`), assign it to people or groups
alongside their LeadFlow role, and map the value to the department name in Settings →
`access.departmentRoles`. App roles arrive in the `roles` claim; Microsoft recommends them over the
`groups` claim for in-app authorisation (learn.microsoft.com/security/zero-trust/develop/configure-tokens-group-claims-app-roles).
Administrators, automation administrators and auditors are never restricted.

## Rules that are not negotiable

- **A Global Administrator account must never be used as a runtime credential.** Administrator
  consent is needed once, to grant the application permissions; after that the application runs as
  its own identity ([SECURITY](SECURITY.md#application-identities-least-privilege)).
- Do **not** grant tenant-wide `Mail.Read` to the registration as an Entra API permission. Mailbox
  access is granted through Exchange Online instead — see [GRAPH-PERMISSIONS](GRAPH-PERMISSIONS.md).
- The Dataverse application user must **never** hold System Administrator — see
  [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md).
- Access to the application is by app-role assignment only. There is no self-registration, and a
  user with no recognised role is refused (`no_role`).

## Steps

### 1. Register the application

1. In Entra ID, register a new application named **LeadFlow** (or your chosen name), **single
   tenant**.
2. Add a **Web** redirect URI: `https://<host>/api/auth/callback`, where `https://<host>` is exactly
   the value you will set as `APP_BASE_URL`.
3. Record the tenant id and the application (client) id. They become `ENTRA_TENANT_ID` and
   `ENTRA_CLIENT_ID`.

### 2. Add the app roles

Create these app roles. The **value** must match exactly; any other value is ignored.

| App role value | Application role | Permissions held (`PERMISSIONS` in `src/lib/session.ts`) |
| --- | --- | --- |
| `LeadFlow.Viewer` | viewer | view |
| `LeadFlow.Auditor` | auditor | view, export, audit |
| `LeadFlow.Reviewer` | reviewer | view, review |
| `LeadFlow.Manager` | manager | view, review, export |
| `LeadFlow.AutomationAdmin` | automation_admin | view, review, automation |
| `LeadFlow.Admin` | admin | all, including admin |

What each permission covers, from the comments in that file:

| Permission | Covers |
| --- | --- |
| view | Read the pages |
| review | Approve, reject and resolve; run a reconciliation; import CSV; acknowledge alerts |
| export | Download customer data as CSV |
| audit | Read the audit log |
| automation | Rules, workflows, agents, test cases, SLA and allocation policy; engage the emergency stop |
| admin | Sources, credentials, integrations, settings, Dynamics write enablement, releasing the emergency stop |

This table was taken from the working tree when this guide was written. **`src/lib/session.ts`
(`APP_ROLE_MAP` and `PERMISSIONS`) is the authoritative list** — check it before creating the roles.
DEPLOYMENT, SECURITY and ADMIN-GUIDE list the same six roles.

The role's display name, description and "allowed member types" are not set by the repository —
*to confirm with your Microsoft 365 administrator against current Microsoft documentation*. The
roles must be assignable to the people (or groups) who sign in.

### 3. Assign people and require assignment

1. Entra ID → Enterprise applications → LeadFlow → Users and groups: assign each user or group to a
   role ([RUNBOOK](RUNBOOK.md#routine-changes)).
2. Set **Assignment required** on the enterprise application ([DEPLOYMENT](DEPLOYMENT.md#entra-id)).
3. Make sure the leavers process covers these assignments
   ([PRODUCTION-READINESS](PRODUCTION-READINESS.md#go-live-checklist)).

Whether your licence allows assigning groups to app roles is *to confirm with your Microsoft 365
administrator*.

### 4. Add the client credential

A certificate is preferred; a client secret is supported only as a fallback.

| Credential | Environment variables | Notes |
| --- | --- | --- |
| Certificate (preferred) | `ENTRA_CLIENT_CERT_THUMBPRINT_SHA256`, `ENTRA_CLIENT_CERT_PRIVATE_KEY` | Upload the public certificate to the registration. Both variables must be set or the certificate is not used. The private key is PEM text; literal `\n` sequences are converted to line breaks |
| Client secret (fallback) | `ENTRA_CLIENT_SECRET` | Used only when no certificate is configured |

If neither is present the application reports "No application credential configured". Store the
private key or secret in Key Vault and supply it as a Key Vault reference
([DEPLOYMENT](DEPLOYMENT.md#configuration)). How to generate the certificate and obtain its SHA-256
thumbprint is *to confirm with your Microsoft 365 administrator against current Microsoft
documentation*.

### 5. Grant the background identity its access

These are granted to the same registration's service principal, outside the Entra "API permissions"
blade where the existing documents say so:

| Resource | How access is granted | Guide |
| --- | --- | --- |
| Approved mailbox (read) and report sender mailbox (send) | Exchange Online RBAC for Applications, scoped to named mailboxes | [GRAPH-PERMISSIONS](GRAPH-PERMISSIONS.md) |
| Dataverse environment | Application user with a custom, least-privilege security role | [DATAVERSE-PERMISSIONS](DATAVERSE-PERMISSIONS.md) |

Sign-in itself needs only the `openid`, `profile` and `email` scopes. Whether your tenant requires
administrator consent for those is *to confirm with your Microsoft 365 administrator*.

### 6. Configure the application

| Variable | Value |
| --- | --- |
| `LEADFLOW_ENV` | `test` or `production` |
| `APP_BASE_URL` | Public https URL; must match the redirect URI host |
| `AUTH_MODE` | `entra` (the default in production). `dev` is a local role picker and start-up fails if it is combined with `LEADFLOW_ENV=production` |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` | From step 1 |
| Credential variables | From step 4 |
| `SESSION_SECRET` | At least 32 random characters; required in production |

## Verify (in the test environment)

None of this has been run against a real tenant; record the outcome of each check.

1. Sign in as a user in each role; confirm the pages each can and cannot open.
2. Sign in as a user with **no** role: expect refusal and an `auth.denied` entry (`no_role`) in
   Audit Logs.
3. Attempt sign-in with an account from another tenant: expect refusal (`wrong_tenant`).
4. Confirm an `auth.signed_in` audit entry lists the roles granted.
5. Monitoring → *Check now* on the Dynamics and mailbox sources to prove the client-credentials
   tokens are issued. A failure reads "Microsoft Entra ID did not issue a token for …".

## What sign-in does and does not do

- The session is a signed (HS256) cookie named `lf_session`: `HttpOnly`, `SameSite=Lax`, `Secure`
  when `APP_BASE_URL` is https, valid for 8 hours. Roles are fixed for the life of the session, so a
  role change takes effect at the next sign-in.
- The sign-in start route is rate-limited (20 requests a minute per client address, per instance).
- Signing out clears the application's own session. It does not sign the user out of Microsoft.
- Rotating `SESSION_SECRET` signs everyone out ([RUNBOOK](RUNBOOK.md#secret-rotation)).

## Not established by the repository

- Conditional Access, MFA and device policy for the application — an organisational decision.
- Token lifetime or sign-in frequency settings in Entra ID.
- Exact portal navigation for app roles, certificates and consent.

Each is *to confirm with your Microsoft 365 administrator against current Microsoft documentation*.
