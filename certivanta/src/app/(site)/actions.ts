"use server";
import { z } from "zod";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { clientInfo } from "@/lib/auth";
import { bookingSlots } from "@/lib/booking";
import { brand, appUrl } from "@/lib/brand";
import { framework } from "@/lib/content";
import { asService } from "@/lib/db";
import { queueEmail } from "@/lib/email";
import { addMonths, fmtDateTime, today } from "@/lib/format";
import { nextId } from "@/lib/ids";
import { rateLimit } from "@/lib/ratelimit";
import { UserError } from "@/lib/records";
import { score, type Answers } from "@/lib/scoring";
import { freeTools } from "@/lib/services";
import { shortQuestions } from "@/lib/short-check";
import { leadScore } from "@/lib/tools";
async function contact(f: FormData, needCompany = false) {
  // Bots fill the hidden field. People never see it.
  if (str(f, "website")) throw new UserError("Not sent. Please try again.");
  const name = str(f, "name", 120), email = str(f, "email", 200).toLowerCase(), company = str(f, "company", 160), phone = str(f, "phone", 40), n = Number(str(f, "employees")), errors: Record<string, string> = {};
  if (name.length < 2) errors.name = "Enter your name"; if (!z.email().safeParse(email).success) errors.email = "Enter an email address, like name@example.co.uk"; if (needCompany && company.length < 2) errors.company = "Enter your organisation";
  await rateLimit(`form:${(await clientInfo()).ip}`, 12, 3600); return { name, email, company, phone, employees: n > 0 && n < 1e6 ? Math.round(n) : null, marketing: !!f.get("marketing"), errors };
}
type C = Awaited<ReturnType<typeof contact>>;
const lead = (c: C, source: string, interest: string, message: string | null, assessment: object | null) => asService(async (q) => (await q("insert into leads (ref, name, email, company, phone, employees, source, interest, message, score, marketing_consent, consent_at, assessment, delete_after) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id", [await nextId(q, null, "L"), c.name, c.email, c.company || null, c.phone || null, c.employees, source, interest, message, leadScore({ ...c, source }), c.marketing, c.marketing ? new Date() : null, assessment ? JSON.stringify(assessment) : null, addMonths(today(), 24)]))[0]!.id);
export async function sendContact(f: FormData): Promise<FormState> { return run(async () => { const c = await contact(f), message = str(f, "message", 5000), topic = str(f, "topic", 160) || "General enquiry"; if (message.length < 10) c.errors.message = "Tell us what you need help with"; if (Object.keys(c.errors).length) return { errors: c.errors }; await lead(c, "Contact form", topic, message, null); await queueEmail(brand.email, `New enquiry: ${topic}`, `A new enquiry is waiting in the admin portal.\n\n${appUrl()}/admin/leads`); return { ok: "Thank you. Your message is with us, and we aim to reply within one working day." }; }); }
export async function book(f: FormData): Promise<FormState> {
  return run(async () => { const c = await contact(f), at = str(f, "slot"), topic = str(f, "topic", 160) || "General", slots = await bookingSlots(); if (!slots.slots.includes(at)) c.errors.slot = "Choose a time that is still free"; if (Object.keys(c.errors).length) return { errors: c.errors };
    const ok = await asService(async (q) => (await q("insert into bookings (ref, name, email, company, service, starts_at, minutes, notes) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning id", [await nextId(q, null, "B"), c.name, c.email, c.company || null, topic, at, slots.minutes, str(f, "notes", 3000) || null])).length); if (!ok) return { errors: { slot: "Someone has just taken that time. Choose another" } };
    await lead(c, "Booking", topic, str(f, "notes", 3000) || null, null); await queueEmail(c.email, "We have your consultation request", `Hello ${c.name},\n\nYou asked for ${fmtDateTime(at)} (UK time) to talk about ${topic}. We will confirm shortly.\n\nIf you did not make this request, ignore this message.`); return { ok: `Requested for ${fmtDateTime(at)}, UK time. We will confirm by email.` }; });
}
const answers = z.record(z.string().max(40), z.enum(["yes", "partial", "no", "unknown", "na"]));
/** Results are worked out again here, so a stored result never depends on numbers sent by the browser. */
export async function emailResult(slug: string, payload: unknown, f: FormData): Promise<FormState> {
  return run(async () => { const t = freeTools.find((x) => x.slug === slug); if (!t) throw new UserError("Unknown tool."); const c = await contact(f); if (!f.get("consent")) c.errors.consent = "Tick this so we can send your report"; if (Object.keys(c.errors).length) return { errors: c.errors };
    let title = t.name, lines: string[] = [], keep: object = { title };
    if (t.framework) { const fw = framework(t.framework)!, qs = shortQuestions(fw.questions), p = answers.safeParse(payload); if (!p.success) throw new UserError("Finish the questions first."); const a: Answers = Object.fromEntries(Object.entries(p.data).map(([k, v]) => [k, { answer: v }])), r = score(qs, a); title = t.name; keep = { title, framework: fw.code, score: r.score, headline: r.headline, answers: p.data }; lines = [`Your result: ${r.score}%. ${r.headline}`, r.blockers.length ? `Fix these first:\n${r.blockers.map((b) => `- ${b.title}`).join("\n")}` : "No blockers in the questions you answered.", "This was a short check, not an official assessment. No certification body has reviewed it."]; }
    else { const rows = z.array(z.tuple([z.string().max(80), z.string().max(80)])).max(20).safeParse(payload); if (!rows.success) throw new UserError("Finish the tool first."); keep = { title, lines: rows.data }; lines = [rows.data.map(([a, b]) => `${a}: ${b}`).join("\n"), "These figures come from the numbers you entered. They are estimates, not a quote."]; }
    await lead(c, t.name, title, null, keep); await queueEmail(c.email, `Your result: ${title}`, `Hello ${c.name},\n\n${lines.join("\n\n")}\n\nIf you would like to talk it through: ${appUrl()}/book`); return { ok: "Your report is on its way. We only use your details to send it, unless you asked for updates." }; });
}
