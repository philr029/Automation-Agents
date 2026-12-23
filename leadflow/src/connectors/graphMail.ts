import { ConnectorError, httpJson, netFetch } from "@/lib/http";
import { parseEmail, type MailMessage } from "@/engine/emailParse";
import type { NormalisedEvent } from "@/domain/types";
import type { Connector, SyncContext, SyncResult } from "./types";

const GRAPH = "https://graph.microsoft.com/v1.0";
const SCOPE = "https://graph.microsoft.com/.default";
const SELECT = "id,internetMessageId,subject,from,receivedDateTime,body,webLink,isDraft";

type GraphMessage = {
  id: string; internetMessageId?: string; subject?: string; receivedDateTime?: string; webLink?: string; isDraft?: boolean;
  from?: { emailAddress?: { address?: string; name?: string } }; body?: { contentType?: string; content?: string };
  "@removed"?: unknown;
};
type Page = { value: GraphMessage[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string };

/**
 * Microsoft 365 mailbox ingestion (read-only).
 *   GET /users/{mailbox}/mailFolders/{folder}/messages/delta   — application permission Mail.Read,
 *   scoped to the approved mailboxes with Exchange Online RBAC for Applications.
 * Messages are never moved, deleted or marked as read: this connector issues GET requests only.
 */
export const graphMailConnector: Connector = {
  describe: () => ({
    live: true,
    config: [
      { key: "mailbox", label: "Mailbox address", help: "User principal name or address of the approved (shared) mailbox" },
      { key: "folders", label: "Folder ids", help: "Comma-separated folder ids or well-known names (default: inbox)" },
    ],
    secrets: [],
    notes: "Uses the application identity (ENTRA_* settings). Requires Mail.Read granted through Exchange Online RBAC for Applications, limited to this mailbox.",
  }),

  async sync(ctx: SyncContext): Promise<SyncResult> {
    const mailbox = String(ctx.source.config.mailbox ?? "").trim();
    if (!mailbox) throw new ConnectorError("config", "No mailbox configured");
    const folders = String(ctx.source.config.folders ?? "inbox").split(",").map((s) => s.trim()).filter(Boolean);
    if (!ctx.getToken) throw new ConnectorError("config", "No token provider");
    const token = await ctx.getToken(SCOPE);
    const headers = { Authorization: `Bearer ${token}`, Prefer: 'IdType="ImmutableId", outlook.body-content-type="text"' };
    const links: Record<string, string> = { ...((ctx.source.checkpoint as Record<string, string> | null) ?? {}) };
    const events: NormalisedEvent[] = [];
    let skipped = 0;

    for (const folder of folders) {
      const base = `${GRAPH}/users/${encodeURIComponent(mailbox)}/mailFolders/${encodeURIComponent(folder)}/messages/delta`;
      const since = ctx.range?.from ?? new Date(ctx.now.getTime() - 7 * 86400_000);
      const first = `${base}?$select=${SELECT}&$filter=${encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`)}`;
      let url: string | undefined = ctx.range ? first : links[folder] ?? first;
      let guard = 0;
      while (url && guard++ < 200) {
        let page: Page;
        try {
          page = (await httpJson<Page>(url, { headers, fetchImpl: ctx.fetchImpl })).data;
        } catch (e) {
          // An expired delta token (410 / syncStateNotFound) means: start a fresh sync, do not skip.
          if (e instanceof ConnectorError && e.kind === "protocol" && url !== first) { url = first; delete links[folder]; continue; }
          throw e;
        }
        for (const m of page.value ?? []) {
          if (m["@removed"] || m.isDraft || !m.receivedDateTime) continue;
          if (ctx.range && new Date(m.receivedDateTime) > ctx.range.to) continue;
          const mail: MailMessage = {
            id: m.id, internetMessageId: m.internetMessageId, subject: m.subject, webLink: m.webLink,
            fromAddress: m.from?.emailAddress?.address, fromName: m.from?.emailAddress?.name,
            receivedAt: new Date(m.receivedDateTime),
            ...(m.body?.contentType?.toLowerCase() === "html" ? { bodyHtml: m.body.content } : { bodyText: m.body?.content }),
          };
          const ev = parseEmail(mail, ctx.settings.emailTemplates);
          if (ev) events.push(ev); else skipped++;
        }
        if (page["@odata.deltaLink"]) { if (!ctx.range) links[folder] = page["@odata.deltaLink"]; url = undefined; }
        else url = page["@odata.nextLink"];
      }
    }
    return { events, checkpoint: ctx.range ? undefined : links, skipped };
  },
};

/** Send the daily report: POST /users/{sender}/sendMail (application permission Mail.Send, RBAC-scoped to the sender mailbox). */
export async function sendMail(opts: { sender: string; to: string[]; subject: string; html: string; getToken: (s: string) => Promise<string>; fetchImpl?: typeof fetch }) {
  const token = await opts.getToken(SCOPE);
  const res = await (opts.fetchImpl ?? netFetch)(`${GRAPH}/users/${encodeURIComponent(opts.sender)}/sendMail`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ message: { subject: opts.subject, body: { contentType: "HTML", content: opts.html }, toRecipients: opts.to.map((address) => ({ emailAddress: { address } })) } }),
  });
  if (res.status !== 202) throw new ConnectorError(res.status === 401 || res.status === 403 ? "auth" : "unavailable", `Microsoft Graph sendMail returned HTTP ${res.status}`);
}
