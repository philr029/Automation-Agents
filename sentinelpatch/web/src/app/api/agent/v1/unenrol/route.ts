import { agentRoute, readBody, verifyDevice } from "@/lib/agent/auth";
import { asService } from "@/lib/db";
/** Called by the uninstaller. The device stops counting straight away and its history is kept until the retention period ends. */
export const POST = agentRoute(async (req) => {
  const d = await verifyDevice(req, await readBody(req));
  await asService(async (q) => {
    await q("update devices set status = 'retired' where id = $1", [d.deviceId]);
    await q("update device_certs set revoked_at = now(), revoked_reason = 'removed from device' where device_id = $1 and revoked_at is null", [d.deviceId]);
    await q("insert into audit_log (org_id, actor, action, entity, entity_id) values ($1,'Endpoint agent','device.removed_by_device','device',$2)", [d.orgId, d.deviceId]);
  });
  return { ok: true };
});
