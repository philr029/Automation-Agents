import { mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "./env";
/** Rebuilds db/sample/advisories.json: the real advisories that match the fictional demonstration computers. Needs a database with the feeds loaded. */
loadEnv();
const { resetDemo } = await import("../src/lib/demo"), { asService } = await import("../src/lib/db"); await resetDemo(false);
const out = await asService(async (q) => ({ advisories: await q("select * from advisories where cve_id in (select cve_id from findings) order by cve_id"), products: await q("select cve_id, source, vendor, product, vkey, pkey, platforms, versions from advisory_products p where cve_id in (select cve_id from findings) and (vkey in ('microsoft','google','mozilla','7zip','rarlab','winrargmbh','adobe','notepadplusplus','apple')) order by cve_id, id") }));
for (const a of out.advisories) { a.refs = a.refs.slice(0, 8); a.description = a.description.slice(0, 1500); }
mkdirSync("db/sample", { recursive: true }); writeFileSync("db/sample/advisories.json", JSON.stringify(out)); console.log(out.advisories.length, "advisories,", out.products.length, "product rows"); process.exit(0);
