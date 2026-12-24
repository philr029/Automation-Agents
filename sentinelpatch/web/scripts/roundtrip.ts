import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadEnv } from "./env";
/** Runs a real agent against a running server: enrol, check in, renew, check in again, leave. Usage: npm run roundtrip -- PATH_TO_AGENT [--installed]
 *  With --installed the agent's own data folder is used, as after a normal installation. */
loadEnv();
const agent = path.resolve(process.argv[2] ?? ""), installed = process.argv.includes("--installed"), url = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const { asService } = await import("../src/lib/db"), { hashToken, newToken } = await import("../src/lib/crypto"), { loadSample } = await import("../src/lib/demo");
const tmp = mkdtempSync(path.join(tmpdir(), "sp-")), data = installed ? [] : ["--data", path.join(tmp, "state")], fail = (m: string): never => { console.error("FAILED:", m); process.exit(1); };
const go = (args: string[], ok = true) => { const t = Date.now(), r = spawnSync(agent, [...args, ...(args[0] === "version" ? [] : data)], { encoding: "utf8", timeout: 600_000 }); if ((r.status === 0) !== ok) fail(`${args[0]} ended with ${r.status} ${r.error ?? ""}\n${r.stdout}${r.stderr}`); console.log(`ok   ${args[0]!.padEnd(8)} ${((Date.now() - t) / 1000).toFixed(1)}s  ${(r.stdout + r.stderr).trim().split("\n").at(-1)}`); return r.stdout; };
const code = `spe_${newToken()}`, codeFile = path.join(tmp, "code"); writeFileSync(codeFile, code, { mode: 0o600 });
const org: string = await asService(async (q) => { await loadSample(q); await q("delete from organisations where slug = 'roundtrip-check'"); const [o] = await q("insert into organisations (name, slug) values ('Round trip check','roundtrip-check') returning id"); await q("insert into enrolment_tokens (org_id, label, token_hash, expires_at) values ($1,'check',$2, now() + interval '1 hour')", [o!.id, hashToken(code)]); return o!.id; });
const one = (sql: string) => asService(async (q) => (await q<any>(sql, [org]))[0]!);
try {
  go(["version"]); go(["enrol", "--server", url, "--code-file", codeFile]); go(["status"]); go(["report"]);
  const d = await one("select id, hostname, platform, os_name, os_build, posture, compliance, hardware, last_seen_at, (select count(*)::int from software where org_id = $1) software, (select count(*)::int from device_updates where org_id = $1 and state = 'installed') installed, (select count(*)::int from device_updates where org_id = $1 and state = 'missing') missing from devices where org_id = $1");
  console.log(`     ${d.platform}: ${d.os_name} ${d.os_build}, ${d.hardware.manufacturer ?? "?"} ${d.hardware.model ?? ""}\n     ${d.software} programs, ${d.installed} installed updates, ${d.missing} missing updates`);
  for (const c of d.compliance) console.log(`     ${c.state.padEnd(7)} ${c.label}: ${c.detail}`);
  if (!d.last_seen_at || !d.os_build || d.software < 1) fail("the inventory is incomplete");
  const f = await asService((q) => q("select cve_id, software_name, installed_version, fixed_version, confidence from findings where org_id = $1 order by confidence, cve_id desc", [org])); console.log(`     ${f.length} findings against the sample advisories`); for (const x of f.slice(0, 8)) console.log(`     ${x.confidence} ${x.cve_id} ${x.software_name} ${x.installed_version}, fixed in ${x.fixed_version}`);
  const before = await one("select serial from device_certs where org_id = $1 and revoked_at is null"); go(["rotate"]); go(["report"]);
  const certs = await one("select count(*) filter (where revoked_at is null)::int live, count(*)::int n, bool_or(serial = '" + before.serial + "' and revoked_at is not null) old_gone from device_certs where org_id = $1"); if (certs.live !== 1 || certs.n !== 2 || !certs.old_gone) fail(`renewal left ${JSON.stringify(certs)}`); console.log("ok   the old certificate stopped working after renewal");
  go(["enrol", "--server", url, "--code-file", codeFile], false); go(["unenrol"]); const end = await one("select status, (select count(*)::int from device_certs where org_id = $1 and revoked_at is null) live from devices where org_id = $1"); if (end.status === "active" || end.live) fail("the device can still report"); go(["report"], false); console.log("ok   everything worked");
} finally { await asService((q) => q("delete from organisations where id = $1", [org])); rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
