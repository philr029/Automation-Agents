import type { EmailTemplate } from "@/domain/settings";
import type { NormalisedEvent, OriginalSource } from "@/domain/types";
import { ORIGINAL_SOURCES } from "@/domain/types";
import { clip, htmlToText, normEmail, normPhone } from "@/lib/normalise";

export type MailMessage = {
  id: string; internetMessageId?: string; subject?: string; fromAddress?: string; fromName?: string;
  receivedAt: Date; bodyText?: string; bodyHtml?: string; webLink?: string; autoSubmitted?: boolean;
};

const MAX_BODY = 20_000;
const AUTOMATED = /^(mailer-daemon|postmaster|bounce|no-?reply-?bounce)@|^(out of office|automatic reply|undeliverable|delivery status notification)/i;

function rx(src: string): RegExp | null {
  try { return new RegExp(src, "im"); } catch { return null; }
}
const cap = (re: RegExp | null, text: string) => (re ? text.match(re)?.[1]?.trim() : undefined) || undefined;

/**
 * Turn a mailbox message into a normalised event.
 * Returns null for messages that are clearly not enquiries (bounces, auto-replies).
 * The email is only the *channel*: a template decides the original source.
 */
export function parseEmail(msg: MailMessage, templates: EmailTemplate[]): NormalisedEvent | null {
  const subject = (msg.subject ?? "").slice(0, 500);
  const body = (msg.bodyText ?? (msg.bodyHtml ? htmlToText(msg.bodyHtml) : "")).slice(0, MAX_BODY);
  const from = (msg.fromAddress ?? "").toLowerCase();
  if (msg.autoSubmitted || AUTOMATED.test(from) || AUTOMATED.test(subject)) return null;

  const base = {
    sourceRecordId: msg.internetMessageId || msg.id,
    ingestionChannel: "graph_mail",
    occurredAt: msg.receivedAt,
    link: msg.webLink,
    refs: { ...(msg.internetMessageId ? { internetMessageId: msg.internetMessageId } : {}) } as Record<string, string>,
    meta: { subject: clip(subject, 200), notificationSender: from },
  };

  for (const t of templates) {
    const m = t.match;
    const tests = [m.from && rx(m.from)?.test(from), m.subject && rx(m.subject)?.test(subject), m.body && rx(m.body)?.test(body)].filter((x) => x !== undefined && x !== "");
    if (!tests.length || !tests.every(Boolean)) continue;
    const f: Record<string, string | undefined> = {};
    for (const [field, pattern] of Object.entries(t.fields)) {
      const onSubject = pattern.startsWith("subject:");
      f[field] = cap(rx(onSubject ? pattern.slice(8) : pattern), onSubject ? subject : body);
    }
    const email = normEmail(f.email);
    const wanted = ["name", "email", "description"].filter((k) => k in t.fields);
    const got = wanted.filter((k) => f[k]).length;
    const confidence = wanted.length ? Math.round((0.55 + 0.4 * (got / wanted.length)) * 100) / 100 : 0.6;
    if (f.freshdeskTicketId) base.refs.freshdeskTicketId = f.freshdeskTicketId;
    if (f.submissionId) base.refs.submissionId = f.submissionId;
    const original = (t.originalSource in ORIGINAL_SOURCES ? t.originalSource : "unknown") as OriginalSource;
    return {
      ...base, originalSource: original,
      website: f.website?.replace(/^https?:\/\//, "") ?? t.website, formName: f.formName,
      contact: { name: f.name, email: email ?? f.email, phone: normPhone(f.phone) ? f.phone : undefined, company: f.company },
      description: clip(f.description ?? body, 5000), productService: f.productService,
      extraction: { method: "template", confidence, template: t.id },
    };
  }

  // No template: treat as a direct email from the sender. Lower confidence, flagged as heuristic.
  const phone = body.match(/(?:\+44\s?\d{2,4}|\(?0\d{2,4}\)?)[\s-]?\d{3,4}[\s-]?\d{3,4}/)?.[0];
  return {
    ...base, originalSource: "email",
    contact: { name: msg.fromName && msg.fromName.toLowerCase() !== from ? msg.fromName : undefined, email: normEmail(from), phone },
    description: clip(`${subject}\n\n${body}`.trim(), 5000),
    extraction: { method: "heuristic", confidence: 0.5 },
    inferred: ["contact.name", ...(phone ? ["contact.phone"] : [])],
  };
}
