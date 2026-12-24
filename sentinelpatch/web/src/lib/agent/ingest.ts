import "server-only";
import { sha256 } from "../crypto";
import type { Query } from "../db";
import { assessCompliance, assessFindings, recordPosture } from "../assess";
import type { Inventory } from "./inventory";
/** Stores one inventory. Everything happens in one transaction, so a failed upload leaves the previous picture untouched. */
export async function ingest(q: Query, orgId: string, deviceId: string, inv: Inventory) {
  await q("select 1 from devices where id = $1 and org_id = $2 for update", [deviceId, orgId]);
  const posture = { ...inv.posture, updateScan: inv.updateScan, notes: inv.notes };
  await q(`update devices set hostname=$2, os_name=$3, os_version=$4, os_build=$5, arch=$6, hardware=$7, posture=$8, agent_version=$9, last_restart_at=$10, pending_restart=$11, last_seen_at=now() where id=$1`,
    [deviceId, inv.hostname, inv.os.name, inv.os.version, inv.os.build, inv.os.arch, JSON.stringify({ ...inv.hardware, server: inv.os.server }), JSON.stringify(posture), inv.agentVersion, inv.lastRestartAt ?? null, inv.pendingRestart ?? null]);
  await q(`insert into software (org_id, device_id, name, version, publisher, source, arch, installed_on) select distinct on (name, version, publisher, source, arch) $1::uuid, $2::uuid, name, version, publisher, source, arch, "installedOn" from jsonb_to_recordset($3::jsonb) x(name text, version text, publisher text, source text, arch text, "installedOn" date) where name <> ''
    on conflict (device_id, name, version, publisher, source, arch) do update set last_seen_at = now(), removed_at = null, installed_on = coalesce(excluded.installed_on, software.installed_on)`, [orgId, deviceId, JSON.stringify(inv.software)]);
  await q("update software set removed_at = now() where device_id = $1 and removed_at is null and last_seen_at < now()", [deviceId]);
  const updates = [...inv.installedUpdates.map((u) => ({ ...u, state: "installed" })), ...(inv.updateScan.ok ? inv.missingUpdates.map((u) => ({ ...u, state: "missing" })) : [])];
  await q(`insert into device_updates (org_id, device_id, update_key, title, kb, severity, security, cves, state, released_on, installed_on) select distinct on (key) $1::uuid, $2::uuid, key, title, kb, severity, security, coalesce(cves,'{}'), state, "releasedOn", "installedOn" from jsonb_to_recordset($3::jsonb) x(key text, title text, kb text, severity text, security boolean, cves text[], state text, "releasedOn" date, "installedOn" date) order by key, state desc
    on conflict (device_id, update_key) do update set title = excluded.title, state = excluded.state, severity = coalesce(excluded.severity, device_updates.severity), security = excluded.security or device_updates.security, cves = case when cardinality(excluded.cves) > 0 then excluded.cves else device_updates.cves end, released_on = coalesce(excluded.released_on, device_updates.released_on), installed_on = coalesce(excluded.installed_on, device_updates.installed_on), last_seen_at = now(), cleared_at = null`, [orgId, deviceId, JSON.stringify(updates)]);
  // When the update check failed, keep the last known list rather than pretend nothing is missing.
  if (inv.updateScan.ok) await q("update device_updates set cleared_at = now() where device_id = $1 and state = 'missing' and cleared_at is null and last_seen_at < now()", [deviceId]);
  const findings = await assessFindings(q, orgId, deviceId), { compliant } = await assessCompliance(q, deviceId);
  await q(`insert into assessments (org_id, device_id, collected_at, sha256, agent_version, software_count, missing_count, open_critical, open_high, compliant, posture)
    select $1,$2,$3,$4,$5,$6,(select count(*) from device_updates where device_id=$2 and state='missing' and security and cleared_at is null), count(*) filter (where severity='critical'), count(*) filter (where severity='high'), $7, $8 from findings where device_id=$2 and confidence='confirmed' and status in ('open','in_progress')`,
    [orgId, deviceId, inv.collectedAt, sha256(Buffer.from(JSON.stringify(inv))), inv.agentVersion, inv.software.length, compliant, JSON.stringify(posture)]);
  await recordPosture(q, orgId);
  return { ...findings, compliant };
}
