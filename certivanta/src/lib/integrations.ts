import "server-only";
import { decrypt, encrypt } from "./crypto";
import { asService } from "./db";
import { configured, m365Scopes, refresh } from "./oauth";

export type Check = { key: string; label: string; value: string; status: "good" | "warn" | "bad" | "unknown"; detail: string };
export type Integration = { key: string; name: string; group: "Microsoft" | "Google" | "Business"; purpose: string; permissions: string[]; licence: string; limits: string; /** live: working code that needs credentials. demo: labelled sample data only. planned: neither. */ state: "live" | "demo" | "planned" };
export const catalogue: Integration[] = [
  { key: "microsoft-365", name: "Microsoft 365 security checks", group: "Microsoft", state: "live", purpose: "Reads Secure Score, MFA registration and managed device compliance from Entra ID, Defender and Intune through Microsoft Graph.", permissions: m365Scopes.map((s) => `${s} (delegated, read only)`), licence: "MFA registration needs Entra ID P1 or P2. Device checks need Intune. The person connecting needs a role such as Security Reader and, for devices, Intune read access.", limits: "Reads on request, never writes. A check that Microsoft refuses is shown as not available, not as a pass." },
  { key: "sharepoint", name: "SharePoint and OneDrive", group: "Microsoft", state: "planned", purpose: "Pick evidence from a document library.", permissions: ["Files.Read (delegated)"], licence: "SharePoint Online", limits: "Selected files only. No background crawling." },
  { key: "outlook", name: "Outlook calendar", group: "Microsoft", state: "planned", purpose: "Put audits and reviews in people's calendars.", permissions: ["Calendars.ReadWrite (delegated)"], licence: "Exchange Online", limits: "Needs write access, so it stays separate from the read-only security connection." },
  { key: "teams", name: "Microsoft Teams", group: "Microsoft", state: "planned", purpose: "Post reminders to a channel.", permissions: ["ChannelMessage.Send (delegated)"], licence: "Teams", limits: "Reminders only. Evidence is never posted." },
  { key: "power-automate", name: "Power Automate and webhooks", group: "Microsoft", state: "live", purpose: "Sends a signed event to your own flow when a finding, incident or critical risk is recorded.", permissions: ["None in Microsoft 365. You supply the flow's HTTPS address."], licence: "The HTTP trigger in Power Automate is a premium connector.", limits: "Sends the record reference, type and link only. No record contents." },
  { key: "dynamics", name: "Dynamics 365", group: "Microsoft", state: "planned", purpose: "Sync clients and opportunities.", permissions: ["user_impersonation (Dataverse)"], licence: "Dynamics 365 Sales", limits: "To be agreed." },
  { key: "google-workspace", name: "Google Workspace security checks", group: "Google", state: "demo", purpose: "Would read two-step verification and admin account status.", permissions: ["admin.directory.user.readonly"], licence: "Any Google Workspace edition with Admin SDK access", limits: "Sample data only. The live connection has not been built." },
  { key: "stripe", name: "Stripe", group: "Business", state: "live", purpose: "Subscription checkout in test mode.", permissions: ["Restricted test key: Checkout Sessions write, Customers write, Subscriptions read"], licence: "Stripe account", limits: "Live keys are refused by the code until payments are authorised." },
  { key: "xero", name: "Xero", group: "Business", state: "planned", purpose: "Push invoices to accounting.", permissions: ["accounting.transactions", "accounting.contacts"], licence: "Xero subscription", limits: "Export invoices to Excel or CSV in the meantime." },
  { key: "calendly", name: "Calendly", group: "Business", state: "planned", purpose: "Replace the built-in booking calendar.", permissions: ["Personal access token"], licence: "Calendly plan with API access", limits: "Built-in booking already works without it." },
  { key: "zoom", name: "Zoom", group: "Business", state: "planned", purpose: "Create a meeting for each booking.", permissions: ["meeting:write"], licence: "Zoom account", limits: "Paste a meeting link into the booking notes in the meantime." },
  { key: "slack", name: "Slack", group: "Business", state: "planned", purpose: "Post reminders to a channel.", permissions: ["chat:write"], licence: "Slack workspace", limits: "Reminders only." },
];
export const integration = (key: string) => catalogue.find((i) => i.key === key);
export const liveReady = (key: string) => (key === "microsoft-365" ? configured("microsoft") : key === "stripe" ? !!process.env.STRIPE_SECRET_KEY : key === "power-automate");

/** Fixed sample results. Everything they produce is stored with is_mock = true and labelled in the interface. */
export const sampleChecks: Record<string, Check[]> = {
  "microsoft-365": [
    { key: "secure-score", label: "Secure Score", value: "58%", status: "warn", detail: "Sample figure. A score is a prompt for investigation, not proof that a control works." },
    { key: "mfa-all", label: "People registered for MFA", value: "36 of 40", status: "bad", detail: "Sample figure. Four accounts have not registered." },
    { key: "mfa-admins", label: "Administrators registered for MFA", value: "3 of 3", status: "good", detail: "Sample figure." },
    { key: "devices", label: "Managed devices meeting policy", value: "39 of 42", status: "warn", detail: "Sample figure. Three devices need attention." },
  ],
  "google-workspace": [{ key: "two-step", label: "People using two-step verification", value: "5 of 6", status: "bad", detail: "Sample figure." }],
};
const GRAPH = "https://graph.microsoft.com/v1.0";
async function pages(url: string, token: string, max = 20) {
  const out: any[] = []; let next: string | undefined = url;
  for (let i = 0; next && i < max; i++) {
    if (!next.startsWith(GRAPH)) throw new Error("Unexpected address");
    const r: Response = await fetch(next, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(r.status === 403 ? "Microsoft refused this check. The account may lack the role or licence it needs." : `Microsoft returned an error (${r.status}).`);
    const j: any = await r.json(); out.push(...(j.value ?? [])); next = j["@odata.nextLink"];
  }
  return { rows: out, complete: !next };
}
const share = (n: number, of: number): Check["status"] => (of === 0 ? "unknown" : n === of ? "good" : n / of >= 0.9 ? "warn" : "bad");
export async function graphChecks(token: string): Promise<Check[]> {
  const out: Check[] = [], attempt = async (key: string, label: string, fn: () => Promise<void>) => { try { await fn(); } catch (e) { out.push({ key, label, value: "Not available", status: "unknown", detail: (e as Error).message }); } };
  await attempt("secure-score", "Secure Score", async () => { const { rows: [s] } = await pages(`${GRAPH}/security/secureScores?$top=1`, token, 1); if (!s?.maxScore) throw new Error("No Secure Score has been calculated yet."); const n = Math.floor((s.currentScore / s.maxScore) * 100); out.push({ key: "secure-score", label: "Secure Score", value: `${n}%`, status: n >= 80 ? "good" : n >= 50 ? "warn" : "bad", detail: "A prompt for investigation, not proof that a control works." }); });
  await attempt("mfa-all", "People registered for MFA", async () => { const { rows, complete } = await pages(`${GRAPH}/reports/authenticationMethods/userRegistrationDetails`, token); const n = rows.filter((u) => u.isMfaRegistered).length, a = rows.filter((u) => u.isAdmin), an = a.filter((u) => u.isMfaRegistered).length, note = "Registered is not the same as enforced. Check your sign-in policy too." + (complete ? "" : " Only the first pages were read."); out.push({ key: "mfa-all", label: "People registered for MFA", value: `${n} of ${rows.length}`, status: complete ? share(n, rows.length) : "unknown", detail: note }, { key: "mfa-admins", label: "Administrators registered for MFA", value: `${an} of ${a.length}`, status: complete ? share(an, a.length) : "unknown", detail: note }); });
  await attempt("devices", "Managed devices meeting policy", async () => { const { rows, complete } = await pages(`${GRAPH}/deviceManagement/managedDevices?$select=id,complianceState`, token); const n = rows.filter((d) => d.complianceState === "compliant").length; out.push({ key: "devices", label: "Managed devices meeting policy", value: `${n} of ${rows.length}`, status: complete ? share(n, rows.length) : "unknown", detail: "Only devices enrolled in Intune are counted." }); });
  return out;
}
export async function syncIntegration(orgId: string, provider: string) {
  const [row] = await asService((q) => q("select mode, secret from integrations where org_id = $1 and provider = $2", [orgId, provider]));
  if (!row) throw new Error("Not connected");
  let checks: Check[], error: string | null = null;
  if (row.mode === "mock") checks = sampleChecks[provider] ?? [];
  else if (provider !== "microsoft-365") return [];
  else try {
    const t = await refresh("microsoft", decrypt(row.secret));
    if (t.refresh_token) await asService((q) => q("update integrations set secret = $3 where org_id = $1 and provider = $2", [orgId, provider, encrypt(t.refresh_token)]));
    checks = await graphChecks(t.access_token);
  } catch (e) { checks = []; error = (e as Error).message; }
  await asService(async (q) => {
    for (const c of checks) await q("insert into integration_checks (org_id, provider, check_key, label, value, status, detail, is_mock) values ($1,$2,$3,$4,$5,$6,$7,$8)", [orgId, provider, c.key, c.label, c.value, c.status, c.detail, row.mode === "mock"]);
    await q("update integrations set last_sync_at = case when $3::text is null then now() else last_sync_at end, last_error = $3, status = case when $3::text is null then 'connected' else 'error' end where org_id = $1 and provider = $2", [orgId, provider, error]);
  });
  if (error) throw new Error(error);
  return checks;
}
