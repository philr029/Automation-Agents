/**
 * SYNTHETIC DATA — every person, company, address and identifier in this file is invented.
 * Mock connectors serve these records so the whole pipeline (parsing, correlation, reconciliation,
 * reporting) can be exercised without credentials. Nothing here is fetched from a real system.
 */
import type { CrmAccount, CrmContact, CrmLead, CrmOwner, CrmTask } from "@/domain/types";
import type { MailMessage } from "@/engine/emailParse";
import type { WpSubmission } from "@/connectors/wordpress";

export const gid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const OWNERS = { sarah: gid(1), james: gid(2), integration: gid(3), commercialTeam: gid(4), leaver: gid(5) };
export const MAIN_SITE = "www.northfield-example.co.uk";
export const TRADE_SITE = "trade.northfield-example.co.uk";

type Ticket = { id: number; subject: string; description_text: string; status: number; priority: number; source: number; type?: string; tags?: string[]; spam?: boolean; created_at: string; updated_at: string; responder_id?: number | null; group_id?: number; requester: { name: string; email: string; phone?: string } };

export type Scenario = {
  mail: MailMessage[]; flamingo: WpSubmission[]; cf7: WpSubmission[]; tickets: Ticket[];
  leadpages: Record<string, string>[]; webhook: Record<string, string>[];
  crm: { leads: CrmLead[]; contacts: CrmContact[]; accounts: CrmAccount[]; tasks: CrmTask[]; owners: CrmOwner[] };
};

type Person = { name: string; email: string; phone: string; company?: string };
const P = (name: string, company?: string, n = 0): Person => {
  const slug = name.toLowerCase().replace(/[^a-z]+/g, ".");
  return { name, company, email: `${slug}@${company ? company.toLowerCase().replace(/[^a-z]+/g, "") + "-example.co.uk" : "mail-example.com"}`, phone: `07700 900${String(100 + n).slice(-3)}` };
};

export function buildScenario(base: Date): Scenario {
  const at = (hoursAgo: number, plusMin = 0) => new Date(base.getTime() - hoursAgo * 3600_000 + plusMin * 60_000);
  const iso = (hoursAgo: number, plusMin = 0) => at(hoursAgo, plusMin).toISOString();
  const s: Scenario = { mail: [], flamingo: [], cf7: [], tickets: [], leadpages: [], webhook: [], crm: { leads: [], contacts: [], accounts: [], tasks: [], owners: [
    { id: OWNERS.sarah, name: "Sarah Lindqvist", type: "systemuser", businessUnit: "Commercial" },
    { id: OWNERS.james, name: "James Oyelaran", type: "systemuser", businessUnit: "Residential" },
    { id: OWNERS.integration, name: "Web Integration User", type: "systemuser" },
    { id: OWNERS.commercialTeam, name: "Commercial Sales Team", type: "team" },
    { id: OWNERS.leaver, name: "Former Employee", type: "systemuser", disabled: true },
  ] } };
  let seq = 100;
  const next = () => ++seq;

  const flamingo = (p: Person, msg: string, h: number, o: { form?: string; site?: string; hash?: string; status?: string } = {}) => {
    const id = next();
    s.flamingo.push({ id, hash: o.hash ?? `h${id}`, channel: o.form ?? "Contact form", form_title: o.form ?? "Contact form", submitted_at: iso(h), status: o.status ?? "mail_sent",
      from_name: p.name, from_email: p.email, subject: "Website enquiry", url: `https://${o.site ?? MAIN_SITE}/contact/`,
      fields: { "your-name": p.name, "your-email": p.email, "your-phone": p.phone, ...(p.company ? { "your-company": p.company } : {}), "your-message": msg }, consent: { "privacy-policy": "Accepted" } });
    return id;
  };
  const cf7Mail = (p: Person, msg: string, h: number, form = "Contact form") => s.mail.push({
    id: `mock-msg-${next()}`, internetMessageId: `<${seq}@${MAIN_SITE}>`, subject: `[Northfield] ${form}`, fromAddress: `wordpress@${MAIN_SITE.replace("www.", "")}`, fromName: "Northfield Website",
    receivedAt: at(h, 1), webLink: `https://outlook.office.com/mail/mock/${seq}`,
    bodyText: `From: ${p.name} <${p.email}>\nPhone: ${p.phone}\n${p.company ? `Company: ${p.company}\n` : ""}Subject: Website enquiry\n\nMessage Body:\n${msg}\n\n-- \nThis e-mail was sent from a contact form on Northfield (https://${MAIN_SITE})` });
  const lead = (p: Person, h: number, plusMin: number, o: Partial<CrmLead> = {}) => {
    const id = gid(next());
    s.crm.leads.push({ id, fullName: p.name, email: p.email, phone: p.phone, company: p.company, subject: "Website enquiry", createdOn: iso(h, plusMin), ownerId: OWNERS.sarah, ownerType: "systemuser", state: "open", ...o });
    return id;
  };
  const task = (leadId: string, h: number, plusMin: number, o: Partial<CrmTask> = {}) => s.crm.tasks.push({
    id: gid(next()), subject: "Follow up website enquiry", regardingId: leadId, regardingType: "lead", ownerId: OWNERS.sarah, createdOn: iso(h, plusMin), scheduledEnd: iso(h - 24, plusMin), state: "open", priority: 1, category: "Sales follow-up", ...o });
  const lp = (p: Person, msg: string, h: number, page: string, campaign: string) => {
    const id = `lp-sub-${next()}`;
    s.leadpages.push({ event: "form.submitted", submission_id: id, timestamp: iso(h), page_name: page, form_name: "Request a quote", name: p.name, email: p.email, phone: p.phone, ...(p.company ? { company: p.company } : {}), message: msg, utm_source: "google", utm_medium: "cpc", utm_campaign: campaign, consent: "Yes — contact me about my enquiry" });
    return id;
  };
  const ticket = (p: Person, subject: string, body: string, h: number, o: Partial<Ticket> = {}) => {
    const id = 48000 + next();
    s.tickets.push({ id, subject, description_text: body, status: 2, priority: 2, source: 1, created_at: iso(h, 2), updated_at: iso(h, 2), responder_id: null, group_id: 7, requester: { name: p.name, email: p.email, phone: p.phone }, ...o });
    return id;
  };

  // 1. Leadpages submission missing from Dynamics (plus its notification email — one enquiry, two events).
  const amara = P("Amara Okafor", "Okafor Interiors", 1);
  const m1 = "We are fitting out a new showroom in Leeds and need a quote for flooring across roughly 300 square metres. Please call me this week.";
  lp(amara, m1, 6, "Commercial Flooring Quote", "commercial-flooring-q4");
  s.mail.push({ id: `mock-msg-${next()}`, internetMessageId: `<${seq}@leadpages-example.net>`, subject: "New lead from Commercial Flooring Quote", fromAddress: "notifications@leadpages-example.net", fromName: "Leadpages", receivedAt: at(6, 1),
    bodyText: `You have a new lead!\n\nPage: Commercial Flooring Quote\nName: ${amara.name}\nEmail: ${amara.email}\nPhone: ${amara.phone}\nCompany: ${amara.company}\nMessage: ${m1}` });

  // 2. Flamingo submission whose notification email never arrived, and no CRM record.
  flamingo(P("Tomasz Zielinski", undefined, 2), "Could someone advise on the best option for a damp-proof floor in a garage conversion? Budget is around four thousand pounds.", 5, { status: "mail_failed" });

  // 3. Freshdesk sales enquiry with no CRM record.
  ticket(P("Priya Raman", "Raman Dental Group", 3), "Quote for 40 units", "Hello, we are interested in pricing for 40 treatment-room floors across our practices. Could you send a quotation and lead time?", 8, { type: "Sales enquiry" });

  // 4. One WordPress submission visible in four systems, correctly processed in Dynamics.
  const grace = P("Grace Whitfield", "Whitfield & Sons", 4);
  const m4 = "Please can you quote for replacing the reception flooring at our Harrogate office, about 85 square metres, ideally before the end of January.";
  const g = flamingo(grace, m4, 30, { hash: "c0ffee01" });
  const gs = s.flamingo.find((f) => f.id === g)!;
  s.cf7.push({ ...gs, id: "c0ffee01", origin: "cf7" });
  cf7Mail(grace, m4, 30);
  ticket(grace, "[Northfield] Contact form", `From: ${grace.name} <${grace.email}>\n\n${m4}`, 30, { type: "Sales enquiry", status: 3 });
  task(lead(grace, 30, 12), 30, 15, { scheduledEnd: iso(-20) });

  // 5. Lead created but nobody was given a task.
  const daniel = P("Daniel Mbeki", "Mbeki Property", 5);
  const m5 = "Looking for a supplier for a block of twelve flats in Sheffield. Can somebody ring me to discuss availability and pricing?";
  flamingo(daniel, m5, 10); cf7Mail(daniel, m5, 10); lead(daniel, 10, 20);

  // 6. Two legitimate, different enquiries from the same customer. Only the first reached Dynamics.
  const helen = P("Helen Carter", undefined, 6);
  const h1 = "I would like a price for oak flooring in my hallway and lounge, approximately 40 square metres.";
  flamingo(helen, h1, 50); cf7Mail(helen, h1, 50);
  task(lead(helen, 50, 9, { ownerId: OWNERS.james }), 50, 11, { ownerId: OWNERS.james, state: "completed", completedOn: iso(40) });
  const h2 = "Separate request: we also need the conservatory tiled, could you arrange a survey visit next month?";
  flamingo(helen, h2, 3, { form: "Book a survey" }); cf7Mail(helen, h2, 3, "Book a survey");

  // 7a. Commercial enquiry assigned to the Residential owner.  7b. Lead still owned by the integration user.
  const omar = P("Omar Haddad", "Haddad Logistics", 7);
  lp(omar, "Warehouse mezzanine flooring, 1,200 square metres, need a site visit and a quote.", 28, "Commercial Flooring Quote", "commercial-flooring-q4");
  task(lead(omar, 28, 6, { ownerId: OWNERS.james }), 28, 8, { ownerId: OWNERS.james, scheduledEnd: iso(-30) });
  const ines = P("Ines Duarte", undefined, 8);
  const m7 = "Do you fit vinyl flooring in kitchens? Looking for a quote for a 15 square metre room.";
  flamingo(ines, m7, 20); cf7Mail(ines, m7, 20);
  lead(ines, 20, 4, { ownerId: OWNERS.integration });

  // 10. A referral partner's webhook delivered the same event twice.
  const ref = { id: "partner-7781", submitted_at: iso(12), name: "Callum Fraser", email: "callum.fraser@fraserbuild-example.co.uk", phone: "07700 900190", company: "Fraser Build", message: "Referred by Hartley Architects: needs a quote for sports hall flooring at a secondary school.", campaign: "hartley-referrals" };
  s.webhook.push(ref, { ...ref });

  // 11. Brand-new enquiry: Dynamics has not caught up yet (lead appears 40 minutes after submission).
  const yuki = P("Yuki Tanaka", "Tanaka Studio", 11);
  const m11 = "Interested in polished concrete for a studio space, around 120 square metres. What is your lead time?";
  flamingo(yuki, m11, 0.3); cf7Mail(yuki, m11, 0.3);
  task(lead(yuki, 0.3, 40), 0.3, 45);

  // Overdue follow-up: task due two days ago and still open.
  const ben = P("Ben Ashworth", "Ashworth Cafés", 12);
  const m12 = "We are opening two new cafés and want non-slip flooring quotes for both kitchens.";
  flamingo(ben, m12, 96); cf7Mail(ben, m12, 96);
  task(lead(ben, 96, 10), 96, 12, { scheduledEnd: iso(48) });

  // Field mapping problem: lead created with a mistyped email address.
  const nadia = P("Nadia Rahman", "Rahman Estates", 13);
  const m13 = "Requesting a quotation for communal hallway flooring across three buildings.";
  flamingo(nadia, m13, 26); cf7Mail(nadia, m13, 26);
  task(lead(nadia, 26, 7, { email: nadia.email.replace("rahman@", "rahmann@") }), 26, 9, { scheduledEnd: iso(-10) });

  // Existing customer writing in directly (no template: heuristic extraction).
  const lewis = P("Lewis Grant", "Grant Hotels", 14);
  s.crm.accounts.push({ id: gid(next()), name: "Grant Hotels", email: "accounts@granthotels-example.co.uk" });
  s.crm.contacts.push({ id: gid(next()), fullName: lewis.name, email: lewis.email, phone: lewis.phone, accountId: s.crm.accounts[0].id });
  s.mail.push({ id: `mock-msg-${next()}`, internetMessageId: `<${seq}@granthotels-example.co.uk>`, subject: "Flooring for the new wing", fromAddress: lewis.email, fromName: lewis.name, receivedAt: at(15),
    bodyText: `Hi team,\n\nFollowing the work you did for us last year, we would like to discuss pricing for the new wing — 60 bedrooms. Could someone call me on ${lewis.phone}?\n\nThanks,\nLewis` });

  // Freshdesk tickets that are NOT sales leads, and one ambiguous ticket.
  ticket(P("Ruth Bennett", undefined, 15), "Invoice copy needed", "Please could you send a copy of invoice 20418 and update our billing address? Thank you.", 22);
  ticket(P("Marcus Bell", undefined, 16), "Very disappointed", "The floor fitted last month is already lifting. This is unacceptable and I want a refund.", 18, { priority: 4 });
  ticket(P("Growth Hackers", undefined, 17), "Increase your ranking", "We offer SEO services and backlinks to increase your traffic. Unsubscribe here.", 16, { spam: true });
  ticket(P("Sofia Petrov", undefined, 18), "Question", "Hello, I sent something last week, has anybody seen it?", 14);

  // Incomplete: a form with no usable contact method.
  s.flamingo.push({ id: next(), hash: `h${seq}`, form_title: "Quick question", channel: "Quick question", submitted_at: iso(9), status: "mail_sent", from_name: "J", subject: "Quick question", url: `https://${MAIN_SITE}/`, fields: { "your-name": "J", "your-message": "do you deliver to Hull" } });

  // Background volume: routine enquiries over the past fortnight, all processed correctly.
  const names = ["Alice Morton", "Kwame Asante", "Eleni Pappas", "Rhys Powell", "Fatima Noor", "Connor Walsh", "Mei Chen", "Oliver Stone", "Zainab Hussain", "Patrick Doyle", "Hannah Brooks", "Ivan Kolar"];
  names.forEach((n, i) => {
    const p = P(n, i % 3 === 0 ? `${n.split(" ")[1]} Holdings` : undefined, 30 + i), h = 34 + i * 25;
    const msg = `Enquiry ${i + 1}: please quote for ${20 + i * 7} square metres of ${["engineered oak", "luxury vinyl", "carpet tiles", "polished concrete"][i % 4]} flooring at our ${["office", "home", "shop", "clinic"][i % 4]}.`;
    if (i % 3 === 1) lp(p, msg, h, "Home Flooring Offer", "home-flooring-autumn");
    else { flamingo(p, msg, h); cf7Mail(p, msg, h); }
    task(lead(p, h, 5 + i, { ownerId: i % 3 === 1 ? OWNERS.james : OWNERS.sarah }), h, 9 + i, { state: "completed", completedOn: iso(h - 6), ownerId: i % 3 === 1 ? OWNERS.james : OWNERS.sarah });
  });

  // Task-monitor examples: an orphan task, a duplicate task, and a task owned by a disabled user.
  s.crm.tasks.push({ id: gid(next()), subject: "Call back re quote", createdOn: iso(70), state: "open", ownerId: OWNERS.sarah, scheduledEnd: iso(-5) });
  const graceLead = s.crm.leads.find((l) => l.email === grace.email)!.id;
  task(graceLead, 29, 0, { scheduledEnd: iso(-20) });
  const benLead = s.crm.leads.find((l) => l.email === ben.email)!.id;
  task(benLead, 90, 0, { ownerId: OWNERS.leaver, subject: "Send brochure", scheduledEnd: iso(-40) });
  return s;
}
