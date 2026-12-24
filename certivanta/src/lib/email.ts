import "server-only";
import { brand } from "./brand";
import { asService } from "./db";
/** Every message goes to the outbox first. Nothing leaves the system unless EMAIL_API_KEY and EMAIL_FROM are both set. */
export async function queueEmail(to: string, subject: string, body: string, orgId: string | null = null) {
  await asService((q) => q("insert into outbox (org_id, recipient, subject, body) values ($1,$2,$3,$4)", [orgId, to, subject, body]));
  // Send after the response, so timing never reveals whether an address exists. The scheduled job retries anything missed.
  if (emailLive()) try { const { after } = await import("next/server"); after(() => deliverOutbox().catch(() => null)); } catch { /* outside a request */ }
}
export const emailLive = () => !!(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Plain, table-based HTML that survives email clients. */
export function emailHtml(subject: string, body: string) {
  const parts = body.split(/\n{2,}/).map((p) => { const u = /https?:\/\/\S+/.exec(p)?.[0]; return u && p.trim() === u ? `<p style="margin:24px 0"><a href="${esc(u)}" style="background:#2563EB;color:#fff;padding:13px 20px;border-radius:6px;text-decoration:none;font-weight:600">Continue</a></p><p style="font-size:13px;color:#4B5A70;word-break:break-all">Or paste this into your browser: ${esc(u)}</p>` : `<p style="margin:0 0 16px">${esc(p).replaceAll("\n", "<br>")}</p>`; }).join("");
  return `<!doctype html><html lang="en-GB"><body style="margin:0;background:#EEF2F7"><table role="presentation" width="100%"><tr><td align="center" style="padding:32px 16px"><table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:10px"><tr><td style="background:#081426;color:#F8FAFC;padding:20px 28px;font:600 18px Arial,sans-serif;border-radius:10px 10px 0 0">${brand.name}</td></tr><tr><td style="padding:28px;font:16px/1.6 Arial,sans-serif;color:#081426"><h1 style="font-size:22px;line-height:1.25;margin:0 0 18px">${esc(subject)}</h1>${parts}</td></tr><tr><td style="padding:0 28px 26px;font:13px/1.5 Arial,sans-serif;color:#4B5A70">${brand.name}. ${brand.tagline}</td></tr></table></td></tr></table></body></html>`;
}
export async function deliverOutbox() {
  if (!emailLive()) return { sent: 0, captured: true };
  let sent = 0;
  for (const m of await asService((q) => q("update outbox set attempts = attempts + 1 where id in (select id from outbox where status = 'captured' and attempts < 3 and created_at > now() - interval '1 day' order by created_at limit 50 for update skip locked) returning *"))) {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${process.env.EMAIL_API_KEY}`, "content-type": "application/json", "idempotency-key": m.id }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [m.recipient], subject: m.subject, text: m.body, html: emailHtml(m.subject, m.body) }) }).catch(() => null);
    await asService((q) => q("update outbox set status = $2 where id = $1", [m.id, r?.ok ? "sent" : m.attempts >= 3 ? "failed" : "captured"])); if (r?.ok) sent++;
  }
  return { sent, captured: false };
}
