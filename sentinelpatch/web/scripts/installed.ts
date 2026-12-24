import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadEnv } from "./env";
/** Checks a normally installed agent against a running server.
 *    npm run installed -- service AGENT   enrols it, then waits for the background service to check in by itself
 *    npm run installed -- removed         run after uninstalling: the server must no longer trust the device */
loadEnv();
const [step, agent] = process.argv.slice(2), url = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""), fail = (m: string): never => { console.error("FAILED:", m); process.exit(1); };
const { asService } = await import("../src/lib/db"), { hashToken, newToken } = await import("../src/lib/crypto"), { loadSample } = await import("../src/lib/demo"), slug = "installed-check";
if (step === "service") {
  const code = `spe_${newToken()}`, tmp = mkdtempSync(path.join(tmpdir(), "sp-")), file = path.join(tmp, "code"); writeFileSync(file, code, { mode: 0o600 });
  const org: string = await asService(async (q) => { await loadSample(q); await q("delete from organisations where slug = $1", [slug]); const [o] = await q("insert into organisations (name, slug) values ('Installed check',$1) returning id", [slug]); await q("insert into enrolment_tokens (org_id, label, token_hash, expires_at) values ($1,'check',$2, now() + interval '1 hour')", [o!.id, hashToken(code)]); return o!.id; });
  const r = spawnSync(agent!, ["enrol", "--server", url, "--code-file", file], { encoding: "utf8" }); rmSync(tmp, { recursive: true }); if (r.status !== 0) fail(`enrol: ${r.stdout}${r.stderr}${r.error ?? ""}`); console.log("ok  ", r.stdout.trim());
  const start = Date.now(); let d: any;
  while (!d?.inventory_at) { if (Date.now() - start > 8 * 60_000) fail("the service did not check in within 8 minutes"); await new Promise((ok) => setTimeout(ok, 3000)); [d] = await asService((q) => q<any>("select os_name, os_build, compliance, posture->'notes' collection_notes, (select max(received_at) from assessments a where a.device_id = devices.id) inventory_at, (select count(*)::int from software s where s.device_id = devices.id) software, (select count(*)::int from device_updates u where u.device_id = devices.id and state = 'installed') installed, (select count(*)::int from device_updates u where u.device_id = devices.id and state = 'missing') missing from devices where org_id = $1", [org])); }
  console.log(`ok   the service checked in by itself after ${Math.round((Date.now() - start) / 1000)}s\n     ${d.os_name} ${d.os_build}: ${d.software} programs, ${d.installed} installed updates, ${d.missing} missing updates`); for (const c of d.compliance) console.log(`     ${c.state.padEnd(7)} ${c.label}: ${c.detail}`); if (d.collection_notes) console.log("     notes:", JSON.stringify(d.collection_notes)); if (!d.software) fail("no programs were reported"); if (process.platform === "win32" && d.compliance.some((c: any) => c.label === "Security updates" && c.state === "unknown")) fail("the service could not find out which updates are missing");
} else if (step === "removed") {
  const [d] = await asService((q) => q<any>("select status, (select count(*)::int from device_certs c where c.device_id = devices.id and revoked_at is null) live from devices where org_id = (select id from organisations where slug = $1)", [slug])); if (!d) fail("run the service step first"); if (d.status === "active" || d.live) fail(`the server still trusts the device: ${JSON.stringify(d)}`); console.log("ok   uninstalling told the server, and the device is no longer trusted"); await asService((q) => q("delete from organisations where slug = $1", [slug]));
} else fail("use service or removed");
process.exit(0);
