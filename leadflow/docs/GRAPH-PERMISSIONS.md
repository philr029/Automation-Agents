# Microsoft Graph permissions

What the application asks Microsoft Graph to do, the least-privilege permissions for that, and how
access is restricted to named mailboxes.

**Status.** The Graph connector was written against Microsoft Learn and is unit-tested against
mocks. **It has never been run against a live mailbox**, and report email delivery has not been
tested ([INTEGRATIONS](INTEGRATIONS.md), [TESTING](TESTING.md)). The PowerShell below is reproduced
from [INTEGRATIONS](INTEGRATIONS.md#microsoft-365-mailbox-microsoft-graph); it has not been executed
as part of this build.

## Calls the code makes

All calls use an app-only token for scope `https://graph.microsoft.com/.default`, obtained with the
client credentials grant (`src/lib/tokens.ts`). Source: `src/connectors/graphMail.ts`.

| Purpose | Request | Permission |
| --- | --- | --- |
| Read new enquiry notification emails | `GET /v1.0/users/{mailbox}/mailFolders/{folder}/messages/delta` | Application `Mail.Read` |
| Send the daily report and internal notifications | `POST /v1.0/users/{sender}/sendMail` | Application `Mail.Send` |

Details of the read:

- Fields selected: `id`, `internetMessageId`, `subject`, `from`, `receivedDateTime`, `body`,
  `webLink`, `isDraft`. Nothing else is requested.
- Header `Prefer: IdType="ImmutableId", outlook.body-content-type="text"`, so ids survive folder
  moves and the body arrives as text.
- The first synchronisation of a folder covers the last 7 days; after that the stored delta link is
  the checkpoint. An expired delta token causes a fresh windowed sync, never a silent skip.
- Folders default to `inbox`; an administrator may list other folder ids or well-known names.
- Change notifications (push subscriptions) are **not** used.

No other Graph API is called by the lead module. The Integration Centre's Microsoft Graph check
only obtains an application token; it makes no further request.

## Mailboxes are read-only

The application never deletes, moves, flags, marks as read or replies to a message.

- The connector issues `GET` requests only against the configured folders of the approved mailbox.
  There is no code path, and no setting, that changes a message
  ([SECURITY](SECURITY.md#mailbox-safety), `leadflow/CLAUDE.md` rule 9).
- The only write to Graph is `sendMail`, used for the daily report and for approved internal
  notification or escalation actions. It sends to the configured internal recipients; it never
  replies to a customer.
- Messages that match no email template are skipped and their content is not stored.
- If changing messages is ever required it must be added deliberately, with authorisation.

## Least-privilege rationale

| Decision | Reason |
| --- | --- |
| `Mail.Read`, not `Mail.ReadWrite` | The connector only reads |
| Application permission, not delegated | Processing must run unattended, with no signed-in user |
| Scoped to one approved (shared) mailbox | The application has no need to see any other mailbox |
| `Mail.Send` scoped to the report sender mailbox only | Reports are sent from one address |
| No tenant-wide grant in Entra ID | An unscoped Entra grant applies to every mailbox and would defeat the scope |
| No directory, calendar, files or user permissions | Nothing in the code calls those APIs |

## Restricting access to named mailboxes

The existing documents specify **Exchange Online RBAC for Applications**
([INTEGRATIONS](INTEGRATIONS.md#microsoft-365-mailbox-microsoft-graph),
[SECURITY](SECURITY.md#application-identities-least-privilege)). The permission is assigned in
Exchange Online to the application's service principal with a management scope that names the
mailbox.

> [ROADMAP](ROADMAP.md#what-needs-credentials-licences-or-infrastructure) words this as "Exchange
> Online application access policy / RBAC scope". The only mechanism the repository documents with
> commands is RBAC for Applications. Which mechanism your tenant should use is *to confirm with your
> Microsoft 365 administrator against current Microsoft documentation*.

### Steps (run by an Exchange administrator, test mailbox first)

1. Complete [ENTRA-APP-REGISTRATION](ENTRA-APP-REGISTRATION.md) and note the application id and the
   enterprise application's object id.
2. Register the service principal in Exchange Online, create a scope naming the mailbox, assign the
   role, then test it:

```powershell
New-ServicePrincipal -AppId <app id> -ObjectId <enterprise app object id> -DisplayName "LeadFlow"
New-ManagementScope -Name "LeadFlow mailboxes" -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'enquiries@example.com'"
New-ManagementRoleAssignment -App <object id> -Role "Application Mail.Read" -CustomResourceScope "LeadFlow mailboxes"
Test-ServicePrincipalAuthorization -Identity <object id> -Resource enquiries@example.com
```

3. For daily reports, add `Application Mail.Send` **scoped the same way to the sender mailbox**.
   The repository states this requirement but does not give the commands for the second assignment —
   *to confirm with your Microsoft 365 administrator against current Microsoft documentation*.
4. Do **not** also grant `Mail.Read` (or `Mail.Send`) to the registration as an Entra API
   permission. That grant is tenant-wide and overrides the mailbox scope.
5. In the application: Source Connections → add *Microsoft 365 mailbox*, mode Live, with the mailbox
   address and folders. Then Administration → Settings → `reports.senderMailbox` and
   `reports.recipients`.

How to connect to Exchange Online PowerShell, the administrator role needed to run these cmdlets,
and how long an assignment takes to apply are not recorded in the repository — *to confirm with your
Microsoft 365 administrator*.

## Verify

From [TESTING](TESTING.md#testing-against-real-systems) step 2 and the go-live checklist:

1. `Test-ServicePrincipalAuthorization` shows the application is in scope for the approved mailbox.
2. Send sample notification emails from each form; each becomes a source event with the right
   fields; unrelated mail is ignored.
3. Point a test source at a mailbox **outside** the scope: expect HTTP 403, shown as an
   authentication failure on Monitoring. The application must not be able to read it.
4. Confirm there is no tenant-wide mail grant on the registration in Entra ID.
5. Daily Reports → *Generate* with "Also email it": the report arrives from the sender mailbox. A
   failure reads "Microsoft Graph sendMail returned HTTP …"; check the sender address and the
   Exchange role assignment.
6. After a few cycles, confirm in the mailbox that no message has been moved or marked as read.

## Behaviour worth knowing

| Situation | What happens |
| --- | --- |
| Token not issued, or 401/403 from Graph | Source marked failed with an authentication error; the checkpoint does not move; the count shows **unknown**, not 0 |
| 429 from Graph | Treated as throttling; `Retry-After` is honoured |
| No sender mailbox configured, or the mailbox source is in mock mode | The report is stored and marked as not emailed; no email leaves the application |
| Email body text | Treated as untrusted data: parsed by deterministic templates and rendered as text only |

## ⚠ To confirm during live testing

- The notification email formats used by your forms; adjust `emailTemplates` to match.
- Folder ids, if anything other than the inbox is used.
- That a shared mailbox behaves as expected with the scope above.
- Whether the Integration Centre's Graph connectivity check ("Entra app registration, admin
  consent") needs any consent beyond the Exchange role assignment in your tenant.
