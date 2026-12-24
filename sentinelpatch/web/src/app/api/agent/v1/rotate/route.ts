import { AgentError, agentRoute, json, readBody, verifyDevice } from "@/lib/agent/auth";
import { issue } from "@/lib/agent/ca";
import { asService } from "@/lib/db";
/** Replaces a certificate before it expires. The old one keeps working until the new one is first used, so a lost reply cannot lock a device out. */
export const POST = agentRoute(async (req) => {
  const raw = await readBody(req), d = await verifyDevice(req, raw), b = await json(req, raw), c = await issue(String(b?.csrPem ?? "").slice(0, 4000), d.deviceId);
  if (!c) throw new AgentError(400, "The certificate request is not valid.");
  await asService(async (q) => {
    await q("delete from device_certs where device_id = $1 and first_used_at is null and serial <> $2", [d.deviceId, d.serial]);
    await q("insert into device_certs (serial, org_id, device_id, public_key, not_before, not_after) values ($1,$2,$3,$4,$5,$6)", [c.serial, d.orgId, d.deviceId, c.publicKey, c.notBefore, c.notAfter]);
    await q("insert into audit_log (org_id, actor, action, entity, entity_id) values ($1,'Endpoint agent','device.certificate_rotated','device',$2)", [d.orgId, d.deviceId]);
  });
  return { serial: c.serial, certificatePem: c.pem, caPem: c.caPem, notAfter: c.notAfter.toISOString() };
});
