import "server-only";
import { assessCompliance, assessFindings, recordPosture } from "./assess";
import { asService } from "./db";
import { runFeed, type Feed } from "./feeds";
export async function reassessAll() {
  const list = await asService((q) => q("select id, org_id from devices where status = 'active' and last_seen_at is not null")); let failed = 0;
  for (const d of list) await asService(async (q) => { await q("select 1 from devices where id = $1 for update", [d.id]); await assessFindings(q, d.org_id, d.id); await assessCompliance(q, d.id); }).catch((e) => { failed++; console.error("reassess failed", d.id, (e as Error).message); });
  for (const o of new Set(list.map((d) => d.org_id))) await asService((q) => recordPosture(q, o));
  return { devices: list.length, failed };
}
/** Reopens expired exceptions, applies each organisation's retention period and clears short-lived records. */
export const housekeeping = () => asService(async (q) => {
  const back = await q("update findings set status = 'open', note = coalesce(note || ' ', '') || 'The exception ended.' where status = 'accepted' and exception_until < current_date returning id, org_id, device_id");
  for (const f of back) await q("insert into finding_events (org_id, finding_id, device_id, actor, kind, note) values ($1,$2,$3,'SentinelPatch','reopened','The agreed exception has ended.')", [f.org_id, f.id, f.device_id]);
  const n: Record<string, number> = { exceptionsEnded: back.length }, del = async (k: string, sql: string) => { n[k] = (await q(`${sql} returning 1`)).length; };
  await del("assessments", "delete from assessments a using organisations o where o.id = a.org_id and a.received_at < now() - make_interval(days => o.retention_days)");
  await del("software", "delete from software a using organisations o where o.id = a.org_id and a.removed_at < now() - make_interval(days => o.retention_days)");
  await del("findings", "delete from findings a using organisations o where o.id = a.org_id and a.status = 'resolved' and a.resolved_at < now() - make_interval(days => o.retention_days)");
  await del("devices", "delete from devices a using organisations o where o.id = a.org_id and a.status <> 'active' and coalesce(a.last_seen_at, a.enrolled_at) < now() - make_interval(days => o.retention_days)");
  await del("auditLog", "delete from audit_log where at < now() - interval '7 years'");
  await del("nonces", "delete from device_nonces where seen_at < now() - interval '1 hour'");
  await del("sessions", "delete from sessions where expires_at < now() - interval '30 days'");
  await del("rateLimits", "delete from rate_limits where window_start < now() - interval '2 days'");
  return n;
});
export async function runAll(list: Feed[] = ["kev", "cve", "msrc", "nvd"]) { const feeds = []; for (const f of list) feeds.push(await runFeed(f)); return { feeds, housekeeping: await housekeeping(), reassessed: await reassessAll() }; }
