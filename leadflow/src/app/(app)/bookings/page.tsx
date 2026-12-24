import { desc } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { anonymiseBookingAction, decideBookingAction, removePortalAccessAction, savePortalAccessAction, setSitePortalAction } from "@/app/catalog-actions";
import { Badge, Card, Field, Notice, PageHeader, Stat, Table, fmt } from "@/components/ui";
import { can, requireUser } from "@/lib/session";

export const metadata = { title: "Booking Requests" };
export const dynamic = "force-dynamic";
const TONE: Record<string, string> = { pending_review: "warn", accepted: "ok", declined: "muted", unavailable: "muted", unverified: "bad" };
const LABEL: Record<string, string> = { pending_review: "waiting", accepted: "accepted", declined: "declined", unavailable: "no places", unverified: "not placed" };

export default async function Bookings({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("review"), admin = can(user, "admin"), sp = await searchParams, db = await getDb();
  const rows = await db.select().from(schema.bookingRequests).orderBy(desc(schema.bookingRequests.createdAt)).limit(200);
  const sites = await db.select().from(schema.wpSites), access = admin ? await db.select().from(schema.portalAccess) : [];
  const site = (id: string) => sites.find((s) => s.id === id)?.name ?? "Unknown site", count = (s: string) => rows.filter((r) => r.status === s).length;
  return (
    <>
      <PageHeader title="Booking Requests" description="Requests for places made on your websites. A request is never a confirmed booking: the website tells the customer so. Accepting one re-checks places with the booking system first. Connect does not write the booking to Dynamics or email the customer — you do that, then the request shows as accepted." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Waiting for a decision" value={count("pending_review")} tone={count("pending_review") ? "warn" : "ok"} basis="observed" />
        <Stat label="Accepted" value={count("accepted")} basis="observed" />
        <Stat label="Refused: no places" value={count("unavailable")} basis="observed" />
        <Stat label="Not placed: availability unknown" value={count("unverified")} tone={count("unverified") ? "bad" : undefined} hint="The booking system could not be asked" basis="observed" />
      </div>
      <Card title="Requests" className="mb-4">
        <Table head={["Reference", "Course date", "Places", "Contact", "Availability when asked", "State", ""]} empty={!rows.length}>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="td text-sm"><code>{r.reference}</code><div className="text-xs text-ink-3">{fmt(r.createdAt)} · {site(r.siteId)}</div></td>
              <td className="td text-sm text-ink">{r.courseTitle ?? "Unknown course"}<div className="text-xs text-ink-3">{r.startsAt ? fmt(r.startsAt) : "—"}</div></td>
              <td className="td text-sm tabular-nums">{r.places}</td>
              <td className="td text-sm">{r.contact.name}<div className="text-xs text-ink-2">{r.contact.email}{r.contact.phone ? ` · ${r.contact.phone}` : ""}</div>{(r.organisation ?? r.contact.company) && <div className="text-xs text-ink-3">{r.organisation ? `Organisation: ${r.organisation}` : `Says: ${r.contact.company}`}</div>}</td>
              <td className="td text-xs text-ink-2">{r.availability.authoritative ? `${r.availability.placesLeft ?? "?"} left` : "Could not be checked"}{r.availability.reason && <div className="text-ink-3">{r.availability.reason}</div>}</td>
              <td className="td"><Badge tone={TONE[r.status]}>{LABEL[r.status] ?? r.status}</Badge>{r.decidedBy && <div className="text-xs text-ink-3">{r.decidedBy}</div>}</td>
              <td className="td">
                {r.status === "pending_review" ? (
                  <div className="flex flex-wrap justify-end gap-1">
                    <form action={decideBookingAction} className="flex gap-1"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="accept" /><input name="organisation" className="input h-8 w-32 text-xs" placeholder="Organisation" aria-label="Organisation (optional, for the portal)" maxLength={160} /><button className="btn btn-sm btn-primary">Accept</button></form>
                    <form action={decideBookingAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="decision" value="decline" /><button className="btn btn-sm">Decline</button></form>
                  </div>
                ) : admin && r.contact.email !== "removed@invalid" && <form action={anonymiseBookingAction} className="flex justify-end"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm">Remove details</button></form>}
              </td>
            </tr>))}
        </Table>
        {!rows.length && <p className="p-4 text-center text-sm text-ink-2">No booking requests yet. They arrive from the Availability and Booking plugin.</p>}
        <p className="mt-2 text-xs text-ink-3">Requests are removed after one year. “Organisation” is set by staff, never taken from what the customer typed, and decides who else can see the request in the customer portal.</p>
      </Card>
      {admin && (
        <Card title="Customer portal access">
          <p className="mb-3 text-sm text-ink-2">The portal is off for every site until you switch it on, and only the people listed here can see anything. Each person sees requests made with their own email address, plus requests you assigned to their organisation.</p>
          <Table head={["Site", "Portal", ""]} empty={!sites.length}>
            {sites.map((s) => <tr key={s.id}><td className="td text-sm">{s.name}<div className="text-xs text-ink-3">{s.url}</div></td><td className="td"><Badge tone={s.portalEnabled ? "ok" : "muted"}>{s.portalEnabled ? "on" : "off"}</Badge></td>
              <td className="td"><form action={setSitePortalAction} className="flex justify-end"><input type="hidden" name="id" value={s.id} /><input type="hidden" name="enabled" value={String(!s.portalEnabled)} /><button className="btn btn-sm">{s.portalEnabled ? "Switch off" : "Switch on"}</button></form></td></tr>)}
          </Table>
          <div className="mt-4"><Table head={["Email", "Organisation", ""]} empty={!access.length}>
            {access.map((a) => <tr key={a.email}><td className="td text-sm">{a.email}</td><td className="td text-sm text-ink-2">{a.organisation ?? "— (own requests only)"}</td><td className="td"><form action={removePortalAccessAction} className="flex justify-end"><input type="hidden" name="email" value={a.email} /><button className="btn btn-sm">Remove</button></form></td></tr>)}
          </Table></div>
          <form action={savePortalAccessAction} className="mt-3 grid max-w-2xl gap-3 sm:grid-cols-3">
            <Field label="Email"><input name="email" type="email" className="input" required maxLength={254} placeholder="person@example.org" /></Field>
            <Field label="Organisation" hint="Optional"><input name="organisation" className="input" maxLength={160} /></Field>
            <div className="flex items-end"><button className="btn btn-primary">Give access</button></div>
          </form>
        </Card>)}
    </>
  );
}
