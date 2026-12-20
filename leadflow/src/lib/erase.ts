import { and, eq, inArray, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { audit } from "./store";

const { enquiries, sourceEvents, eventRefs, actions, workflowRuns, workflowRunSteps, notifications } = schema;

/**
 * Erase one enquiry from this application (for example after a data subject's erasure request).
 * Removes the enquiry, its proposals, workflow run history and alerts, and reduces its source events to
 * identifier-only tombstones so the same record is not ingested again at the next poll.
 * Nothing in Dynamics 365 or in the source systems is touched: those must be handled there.
 * The audit entry records the reference only. Earlier audit entries about the enquiry remain (they hold ids and
 * decisions, not contact details); free-text reviewer notes in them are the exception and are listed in DATA-RETENTION.md.
 */
export async function eraseEnquiry(db: Db, id: string, actor: string, reason: string): Promise<{ ref: number; events: number } | null> {
  const [e] = await db.select({ id: enquiries.id, ref: enquiries.ref }).from(enquiries).where(eq(enquiries.id, id));
  if (!e) return null;
  const events = await db.transaction(async (tx) => {
    const tomb = await tx.update(sourceEvents).set({
      enquiryId: null, emailNorm: null, phoneNorm: null, link: null, correlation: null,
      data: sql`jsonb_build_object('sourceRecordId', ${sourceEvents.data}->'sourceRecordId', 'originalSource', ${sourceEvents.data}->'originalSource', 'ingestionChannel', ${sourceEvents.data}->'ingestionChannel', 'occurredAt', ${sourceEvents.data}->'occurredAt', 'contact', '{}'::jsonb, 'redacted', true, 'erased', true)`,
    }).where(eq(sourceEvents.enquiryId, id)).returning({ id: sourceEvents.id });
    await tx.delete(eventRefs).where(eq(eventRefs.enquiryId, id));
    await tx.delete(actions).where(eq(actions.enquiryId, id));
    const runs = (await tx.select({ id: workflowRuns.id }).from(workflowRuns).where(eq(workflowRuns.enquiryId, id))).map((r) => r.id);
    if (runs.length) { await tx.delete(workflowRunSteps).where(inArray(workflowRunSteps.runId, runs)); await tx.delete(workflowRuns).where(inArray(workflowRuns.id, runs)); }
    await tx.delete(notifications).where(and(eq(notifications.entityType, "enquiry"), eq(notifications.entityId, id)));
    // Merge proposals on other enquiries that point at this one no longer make sense.
    await tx.delete(actions).where(and(eq(actions.type, "merge_enquiries"), sql`${actions.payload}->>'intoEnquiryId' = ${id}`));
    await tx.delete(enquiries).where(eq(enquiries.id, id));
    return tomb.length;
  });
  await audit(db, actor, "enquiry.erased", { type: "enquiry", id }, { ref: e.ref, sourceEventsReduced: events, reason: reason.slice(0, 200) });
  return { ref: e.ref, events };
}
