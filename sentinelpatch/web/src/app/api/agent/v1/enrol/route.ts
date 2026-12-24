import { AgentError, agentRoute, json, readBody } from "@/lib/agent/auth";
import { issue } from "@/lib/agent/ca";
import { enrol } from "@/lib/agent/inventory";
import { hashToken } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { rateLimit } from "@/lib/ratelimit";
/** Exchanges a one-time enrolment code for a device certificate. */
export const POST = agentRoute(async (req) => {
  await rateLimit(`enrol:${(req.headers.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim() || "local"}`, 100, 3600);
  const p = enrol.safeParse(await json(req, await readBody(req))); if (!p.success) throw new AgentError(400, "The enrolment request is not valid."); const b = p.data;
  return asService(async (q) => {
    const [t] = await q("update enrolment_tokens set uses = uses + 1 where token_hash = $1 and revoked_at is null and expires_at > now() and uses < max_uses returning id, org_id, group_id, label", [hashToken(b.token)]);
    if (!t) throw new AgentError(403, "This enrolment code is wrong, used up or expired.");
    // The same machine enrolling again keeps its history. Its old certificates stop working at once.
    const [had] = await q("select id from devices where org_id = $1 and machine_hash = $2 and status = 'active' for update", [t.org_id, b.machineHash]);
    const id: string = had?.id ?? (await q("insert into devices (org_id, group_id, hostname, machine_hash, platform, agent_version) values ($1,$2,$3,$4,$5,$6) returning id", [t.org_id, t.group_id, b.hostname, b.machineHash, b.platform, b.agentVersion]))[0]!.id;
    const c = await issue(b.csrPem, id); if (!c) throw new AgentError(400, "The certificate request is not valid.");
    await q("update device_certs set revoked_at = now(), revoked_reason = 'enrolled again' where device_id = $1 and revoked_at is null", [id]);
    await q("insert into device_certs (serial, org_id, device_id, public_key, not_before, not_after) values ($1,$2,$3,$4,$5,$6)", [c.serial, t.org_id, id, c.publicKey, c.notBefore, c.notAfter]);
    await q("insert into audit_log (org_id, actor, action, entity, entity_id, detail) values ($1,$2,$3,'device',$4,$5)", [t.org_id, "Endpoint agent", had ? "device.enrolled_again" : "device.enrolled", id, JSON.stringify({ hostname: b.hostname, code: t.label })]);
    return { deviceId: id, serial: c.serial, certificatePem: c.pem, caPem: c.caPem, notAfter: c.notAfter.toISOString(), intervalMinutes: 240 };
  });
});
