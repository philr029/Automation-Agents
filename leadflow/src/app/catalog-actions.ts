"use server";

/**
 * Server actions for catalogue publishing, booking requests and the customer portal.
 * Same contract as the other action files: authorise on the server, validate, do the work, audit.
 * Nothing here writes to Dynamics or to a website: approval changes what the site API serves.
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/db/client";
import { rateLimit } from "@/lib/ratelimit";
import { requireUser, type Permission } from "@/lib/session";
import { audit } from "@/lib/store";
import { decidePublication, rollbackPublication, syncCatalog } from "@/modules/connect/catalog";
import { decideBooking } from "@/modules/connect/intake";
import { setSitePortal } from "@/modules/connect/sites";

async function gate(p: Permission) { const user = await requireUser(p); return { user, actor: user.email || user.id, db: await getDb() }; }
const back = (path: string, notice: string): never => { revalidatePath("/", "layout"); redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice.slice(0, 300))}`); };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const fail = (e: unknown) => ((e as { name?: string }).name === "ZodError" ? "That request was not valid." : (e as Error).message);
const uuid = z.string().uuid();

export async function syncCatalogAction(fd: FormData) {
  const { db, actor, user } = await gate("automation");
  const id = uuid.safeParse(str(fd, "sourceId"));
  if (!id.success) return back("/publishing", "Choose an environment.");
  if (!rateLimit(`catalog-sync:${user.id}`, 6, 60_000).ok) return back("/publishing", "The sync was run several times in the last minute. Wait a moment.");
  let r: Awaited<ReturnType<typeof syncCatalog>>;
  try { r = await syncCatalog(db, id.data, actor); } catch (e) { return back("/publishing", `Sync failed: ${fail(e)}`); }
  if (!r.mapped) return back("/publishing", "Nothing is mapped yet. Map Course, Price and Course date on the Dynamics 365 page first.");
  const bad = r.results.filter((x) => !x.ok);
  return back("/publishing", bad.length ? `Sync finished with failures — ${bad.map((b) => `${b.entity}: ${b.error}`).join("; ")}. Existing records were kept.` : `Sync read ${r.results.map((x) => `${x.read} ${x.entity} records`).join(", ")}. ${r.proposals ? "Changes are waiting for approval below." : "Nothing new to publish."}`);
}

export async function decidePublicationAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const decision = str(fd, "decision") === "approve" ? "approve" : "reject";
  // Approval is a deliberate act: the person types the number of changes they were shown.
  if (decision === "approve" && str(fd, "confirm") !== str(fd, "count")) return back("/publishing", "To approve, type the number of changes shown in the preview.");
  let r: Awaited<ReturnType<typeof decidePublication>>;
  try { r = await decidePublication(db, uuid.parse(str(fd, "id")), decision, actor, str(fd, "note")); } catch (e) { return back("/publishing", fail(e)); }
  return back("/publishing", r.status === "approved" ? `Approved as version ${r.version}. Websites receive it the next time they refresh.` : "Rejected. Nothing was published.");
}

export async function rollbackPublicationAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  if (str(fd, "confirm") !== "ROLLBACK") return back("/publishing", "Type ROLLBACK to confirm.");
  let r: Awaited<ReturnType<typeof rollbackPublication>>;
  try { r = await rollbackPublication(db, uuid.parse(str(fd, "id")), actor, str(fd, "reason")); } catch (e) { return back("/publishing", fail(e)); }
  return back("/publishing", `Version ${r.version} was rolled back. The undone changes are offered again below.`);
}

export async function decideBookingAction(fd: FormData) {
  const { db, actor } = await gate("review");
  const decision = str(fd, "decision") === "accept" ? "accept" : "decline";
  let r: Awaited<ReturnType<typeof decideBooking>>;
  try { r = await decideBooking(db, uuid.parse(str(fd, "id")), decision, actor, str(fd, "organisation")); } catch (e) { return back("/bookings", fail(e)); }
  return back("/bookings", r.status === "accepted" ? `${r.reference} accepted. Enter the booking in Dynamics and confirm it to the customer: Connect does not write bookings or send confirmations.` : `${r.reference} declined.`);
}

/** Remove the name and contact details from a request that is no longer needed. */
export async function anonymiseBookingAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return back("/bookings", "Unknown request.");
  const [r] = await db.select().from(schema.bookingRequests).where(eq(schema.bookingRequests.id, id.data));
  if (!r || r.status === "pending_review") return back("/bookings", "Decide the request before removing its details.");
  await db.update(schema.bookingRequests).set({ contact: { name: "[removed]", email: "removed@invalid" }, organisation: null }).where(eq(schema.bookingRequests.id, id.data));
  await audit(db, actor, "booking.anonymised", { type: "booking_request", id: id.data }, { reference: r.reference });
  return back("/bookings", `Personal details removed from ${r.reference}.`);
}

export async function savePortalAccessAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const email = z.string().trim().toLowerCase().max(254).email().safeParse(str(fd, "email"));
  if (!email.success) return back("/bookings", "Enter a valid email address.");
  const organisation = str(fd, "organisation").slice(0, 160) || null;
  await db.insert(schema.portalAccess).values({ email: email.data, organisation, createdBy: actor }).onConflictDoUpdate({ target: schema.portalAccess.email, set: { organisation, enabled: true } });
  await audit(db, actor, "portal.access_granted", { type: "portal_access", id: email.data }, { organisation });
  return back("/bookings", "Portal access saved.");
}

export async function removePortalAccessAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  const email = str(fd, "email").toLowerCase();
  await db.delete(schema.portalAccess).where(eq(schema.portalAccess.email, email));
  await audit(db, actor, "portal.access_removed", { type: "portal_access", id: email });
  return back("/bookings", "Portal access removed.");
}

export async function setSitePortalAction(fd: FormData) {
  const { db, actor } = await gate("admin");
  try { await setSitePortal(db, uuid.parse(str(fd, "id")), str(fd, "enabled") === "true", actor); } catch (e) { return back("/bookings", fail(e)); }
  return back("/bookings", str(fd, "enabled") === "true" ? "Customer portal switched on for that site." : "Customer portal switched off for that site.");
}
