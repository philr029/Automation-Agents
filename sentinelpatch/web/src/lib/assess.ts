import "server-only";
import type { Query } from "./db";
import { lookupKeys, matchOs, matchSoftware, type AdvisoryProduct, type Installed, type Match } from "./match";
export type Check = { id: string; label: string; state: "pass" | "fail" | "unknown"; detail: string };

/** Compares one device with the published advisories and updates its findings. The same code runs after an inventory and after new advisories arrive. */
export async function assessFindings(q: Query, orgId: string, deviceId: string) {
  const [d] = await q("select d.*, o.sla_critical, o.sla_high, o.sla_medium, o.sla_low from devices d join organisations o on o.id = d.org_id where d.id = $1", [deviceId]);
  const software = await q<Installed & Record<string, any>>("select name, version, publisher, source from software where device_id = $1 and removed_at is null", [deviceId]);
  const osKeys = d!.platform === "windows" ? await q("select distinct pkey from advisory_products where vkey = 'microsoft' and pkey like 'windows%'") : d!.platform === "macos" ? [{ pkey: "macos" }] : [];
  const keys = new Set(software.flatMap(lookupKeys)), list = async (k: string[], extra = "") => (k.length ? q<AdvisoryProduct>(`select p.cve_id, p.source, p.vendor, p.product, p.vkey, p.pkey, p.platforms, p.versions, a.published_at from advisory_products p join advisories a using (cve_id) where p.pkey = any($1) and not a.rejected ${extra}`, [k]) : []);
  const rows = await list([...keys]), by = Map.groupBy(rows, (r) => r.pkey), build = String(d!.os_build).split(".")[2] ?? "";
  const osRows = d!.platform === "windows" && /^\d+$/.test(build) ? await list(osKeys.map((k) => k.pkey), `and p.versions::text like '%.${build}.%'`) : d!.platform === "macos" ? await list(["macos"]) : [];
  const os = { platform: d!.platform, name: d!.os_name, build: d!.os_build ?? "", arch: d!.arch ?? "", server: !!d!.hardware.server };
  const all = new Map<string, Match>(); for (const m of [...matchOs(os, osRows), ...software.flatMap((s) => matchSoftware(s, lookupKeys(s).flatMap((k) => by.get(k) ?? [])))]) { const id = `${m.cveId}|${m.softwareKey}`, had = all.get(id); if (!had || had.confidence === "potential") all.set(id, m); }
  const json = JSON.stringify([...all.values()]), sla = [d!.sla_critical, d!.sla_high, d!.sla_medium, d!.sla_low];
  const changed = await q(`with m as (select * from jsonb_to_recordset($3::jsonb) x("cveId" text, "softwareKey" text, "softwareName" text, installed text, product text, range text, fixed text, confidence text, reason text, source text)),
    before as (select id, cve_id, software_key, status from findings where device_id = $2)
    insert into findings as f (org_id, device_id, cve_id, software_key, software_name, installed_version, affected_product, affected_range, fixed_version, confidence, reason, source, severity, due_on)
    select $1, $2, m."cveId", m."softwareKey", m."softwareName", m.installed, m.product, m.range, m.fixed, m.confidence, m.reason, m.source, a.severity,
      case when m.confidence = 'confirmed' then current_date + case when a.kev or a.severity = 'critical' then $4::int when a.severity = 'high' then $5::int when a.severity = 'medium' then $6::int else $7::int end end
    from m join advisories a on a.cve_id = m."cveId"
    on conflict (device_id, cve_id, software_key) do update set last_observed = now(), installed_version = excluded.installed_version, affected_product = excluded.affected_product, affected_range = excluded.affected_range, fixed_version = excluded.fixed_version, confidence = excluded.confidence, reason = excluded.reason, source = excluded.source, severity = excluded.severity,
      due_on = case when f.status = 'resolved' then excluded.due_on when f.due_on is null then excluded.due_on else f.due_on end, status = case when f.status = 'resolved' then 'open' else f.status end, resolved_at = null
    returning f.id, (select status from before b where b.id = f.id) was`, [orgId, deviceId, json, ...sla]);
  const gone = await q(`update findings set status = 'resolved', resolved_at = now() where device_id = $1 and status in ('open','in_progress','accepted') and not exists (select 1 from jsonb_to_recordset($2::jsonb) x("cveId" text, "softwareKey" text) where x."cveId" = findings.cve_id and x."softwareKey" = findings.software_key) returning id`, [deviceId, json]);
  const events = [...changed.filter((c) => !c.was).map((c) => [c.id, "found", "First seen on this device."]), ...changed.filter((c) => c.was === "resolved").map((c) => [c.id, "reopened", "Seen again after it had been resolved."]), ...gone.map((g) => [g.id, "resolved", "The latest check no longer finds an affected version."])];
  if (events.length) await q(`insert into finding_events (org_id, finding_id, device_id, actor, kind, note) select $1, (x->>0)::uuid, $2, 'SentinelPatch', x->>1, x->>2 from jsonb_array_elements($3::jsonb) x`, [orgId, deviceId, JSON.stringify(events)]);
  return { found: all.size, added: changed.filter((c) => !c.was).length, resolved: gone.length };
}
/** Six plain checks. "Unknown" is never counted as a pass. */
export async function assessCompliance(q: Query, deviceId: string) {
  const [d] = await q(`select d.posture, d.pending_restart, d.last_seen_at > now() - interval '14 days' seen, o.sla_high,
    (select count(*)::int from device_updates u where u.device_id = d.id and u.state = 'missing' and u.cleared_at is null and u.security and coalesce(u.released_on, u.first_seen_at::date) < current_date - o.sla_high) late,
    (select count(*)::int from findings f where f.device_id = d.id and f.status in ('open','in_progress') and f.confidence = 'confirmed' and f.severity in ('critical','high') and f.due_on < current_date) overdue
    from devices d join organisations o on o.id = d.org_id where d.id = $1`, [deviceId]);
  const p = d!.posture, of = (id: string, label: string, c: any): Check => ({ id, label, state: c?.state === "on" ? "pass" : c?.state === "off" || c?.state === "partial" ? "fail" : "unknown", detail: c?.detail || (c?.state === "on" ? "On" : c?.state === "off" ? "Off" : "The agent could not read this.") });
  const checks: Check[] = [of("encryption", "Disk encryption", p.diskEncryption), of("firewall", "Firewall", p.firewall), of("antivirus", "Malware protection", p.antivirus),
    { id: "updates", label: "Security updates", state: p.updateScan?.ok === false ? "unknown" : d!.late ? "fail" : "pass", detail: p.updateScan?.ok === false ? p.updateScan.detail || "The update check did not finish." : d!.late ? `${d!.late} security update${d!.late === 1 ? " is" : "s are"} more than ${d!.sla_high} days old.` : `No security update is more than ${d!.sla_high} days old.` },
    { id: "vulnerabilities", label: "Critical and high findings", state: d!.overdue ? "fail" : "pass", detail: d!.overdue ? `${d!.overdue} confirmed ${d!.overdue === 1 ? "finding is" : "findings are"} past the due date.` : "Nothing is past its due date." },
    { id: "checkin", label: "Recent check-in", state: d!.seen ? "pass" : "fail", detail: d!.seen ? "Seen in the last 14 days." : "Not seen for more than 14 days." }];
  const compliant = checks.some((c) => c.state === "fail") ? false : checks.some((c) => c.state === "unknown") ? null : true;
  await q("update devices set compliance = $2, compliant = $3 where id = $1", [deviceId, JSON.stringify(checks), compliant]);
  return { checks, compliant };
}
export async function recordPosture(q: Query, orgId: string) {
  await q(`insert into posture_daily (org_id, day, devices, online, compliant, critical, high, medium, low, missing, resolved)
    select o.id, current_date, (select count(*) from devices d where d.org_id = o.id and d.status = 'active'), (select count(*) from devices d where d.org_id = o.id and d.status = 'active' and d.last_seen_at > now() - make_interval(hours => o.offline_hours)), (select count(*) from devices d where d.org_id = o.id and d.status = 'active' and d.compliant),
      c.critical, c.high, c.medium, c.low, (select count(*) from device_updates u join devices d on d.id = u.device_id where u.org_id = o.id and d.status = 'active' and u.state = 'missing' and u.security and u.cleared_at is null), (select count(*) from findings f where f.org_id = o.id and f.resolved_at >= current_date)
    from organisations o, lateral (select count(*) filter (where f.severity = 'critical') critical, count(*) filter (where f.severity = 'high') high, count(*) filter (where f.severity = 'medium') medium, count(*) filter (where f.severity not in ('critical','high','medium')) low from findings f join devices d on d.id = f.device_id where f.org_id = o.id and d.status = 'active' and f.status in ('open','in_progress') and f.confidence = 'confirmed') c where o.id = $1
    on conflict (org_id, day) do update set devices = excluded.devices, online = excluded.online, compliant = excluded.compliant, critical = excluded.critical, high = excluded.high, medium = excluded.medium, low = excluded.low, missing = excluded.missing, resolved = excluded.resolved`, [orgId]);
}
