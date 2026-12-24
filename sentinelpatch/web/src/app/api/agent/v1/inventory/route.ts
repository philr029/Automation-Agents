import { AgentError, agentRoute, json, readBody, verifyDevice } from "@/lib/agent/auth";
import { ingest } from "@/lib/agent/ingest";
import { inventory } from "@/lib/agent/inventory";
import { asService } from "@/lib/db";
export const POST = agentRoute(async (req) => {
  const raw = await readBody(req), d = await verifyDevice(req, raw), p = inventory.safeParse(await json(req, raw));
  if (!p.success) throw new AgentError(400, `The inventory is not valid: ${p.error.issues[0]?.path.join(".") ?? ""}`);
  const r = await asService((q) => ingest(q, d.orgId, d.deviceId, p.data));
  return { ok: true, findings: r.found, intervalMinutes: 240 };
});
