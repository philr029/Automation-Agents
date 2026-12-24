import "server-only";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { assessCompliance, recordPosture } from "./assess";
import { asService, type Query } from "./db";
import { ingest } from "./agent/ingest";
import { inventory, type Inventory } from "./agent/inventory";
import { controls } from "./ce";
/** Fictional organisations, people and computers. Their inventories go through the same code as a real agent's, and are matched against real published advisories. */
type App = [name: string, version: string, publisher: string];
const chrome = (v: string): App => ["Google Chrome", v, "Google LLC"], edge = (v: string): App => ["Microsoft Edge", v, "Microsoft Corporation"], firefox = (v: string): App => ["Mozilla Firefox (x64 en-GB)", v, "Mozilla"], zip = (v: string): App => [`7-Zip ${v} (x64)`, v, "Igor Pavlov"], rar = (v: string): App => [`WinRAR ${v} (64-bit)`, `${v}.0`, "win.rar GmbH"], reader = (v: string): App => ["Adobe Acrobat (64-bit)", v, "Adobe"], npp = (v: string): App => ["Notepad++ (64-bit x64)", v, "Notepad++ Team"];
const NOW = { chrome: "157.0.8103.60", edge: "154.0.4258.70", firefox: "150.0", win11: "26200.10300", win10: "19045.9999", srv22: "20348.9999", srv25: "26100.99999", mac: "26.9" };
type Spec = { host: string; os: "win11" | "win10" | "srv22" | "srv25" | "mac"; build?: string; apps: App[]; owner?: string; group?: string; seen?: number; enc?: string; fw?: string; av?: string; miss?: [string, string, number][]; restart?: number; pending?: boolean };
const larkfield: Spec[] = [
  { host: "LARK-FIN-01", os: "win11", build: "22631.3737", owner: "Priya Nair", group: "Finance", apps: [chrome("124.0.6367.60"), reader("24.002.20759"), zip("24.08")], miss: [["Cumulative Update for Windows 11 Version 23H2", "Critical", 46], ["Microsoft Defender Antivirus definitions", "", 2]], restart: 51 },
  { host: "LARK-FIN-02", os: "win11", owner: "Tom Ashdown", group: "Finance", apps: [chrome(NOW.chrome), reader("25.099.10000"), edge(NOW.edge)], restart: 4 },
  { host: "LARK-ENG-01", os: "win11", build: "22631.4317", owner: "Marta Kowalska", group: "Engineering", apps: [firefox("131.0"), npp("8.8.1"), rar("7.11")], miss: [["Cumulative Update for Windows 11 Version 23H2", "Critical", 21]], restart: 23, pending: true },
  { host: "LARK-ENG-02", os: "win11", owner: "Dele Okafor", group: "Engineering", apps: [chrome("137.0.7151.41"), zip("24.09"), npp("8.9.9")], restart: 6 },
  { host: "LARK-ENG-03", os: "win10", build: "19045.4529", owner: "Marta Kowalska", group: "Engineering", apps: [chrome(NOW.chrome), rar("6.11")], enc: "off", miss: [["Cumulative Update for Windows 10 Version 22H2", "Critical", 60]], restart: 70, seen: 90 },
  { host: "LARK-ENG-04", os: "win11", owner: "Sam Whitlock", group: "Engineering", apps: [chrome(NOW.chrome), firefox(NOW.firefox)], restart: 2 },
  { host: "LARK-OPS-01", os: "win11", owner: "Hannah Reid", group: "Operations", apps: [edge(NOW.edge), reader("25.099.10000")], restart: 8 },
  { host: "LARK-OPS-02", os: "win11", build: "22631.3155", owner: "Hannah Reid", group: "Operations", apps: [chrome("120.0.6099.199"), zip("23.01")], fw: "partial", miss: [["Cumulative Update for Windows 11 Version 23H2", "Critical", 90], ["Security Update for Microsoft Office", "Important", 35]], restart: 96 },
  { host: "LARK-MAC-01", os: "mac", build: "14.3", owner: "Ines Duarte", group: "Design", apps: [["Google Chrome", "137.0.7151.41", "Google LLC"], ["Firefox", "131.0", "Mozilla Corporation"]], restart: 40 },
  { host: "LARK-MAC-02", os: "mac", owner: "Ines Duarte", group: "Design", apps: [["Google Chrome", NOW.chrome, "Google LLC"]], restart: 3 },
  { host: "LARK-SRV-DC1", os: "srv22", build: "20348.2527", owner: "IT team", group: "Servers", apps: [], enc: "unknown", miss: [["Cumulative Update for Microsoft server operating system version 21H2", "Critical", 38]], restart: 61 },
  { host: "LARK-SRV-FS1", os: "srv25", owner: "IT team", group: "Servers", apps: [zip("26.01")], restart: 12 },
  { host: "LARK-HR-01", os: "win11", owner: "Beth Sumner", group: "Operations", apps: [chrome(NOW.chrome), edge(NOW.edge)], av: "partial", restart: 9 },
  { host: "LARK-SALES-01", os: "win11", owner: "Owen Price", group: "Sales", apps: [chrome(NOW.chrome), ["TeamViewer", "15.99.1", "TeamViewer"]], restart: 5 },
];
const thornbury: Spec[] = [
  { host: "THORN-REC-01", os: "win11", build: "22631.3880", owner: "Reception", apps: [chrome("125.0.6422.60")], miss: [["Cumulative Update for Windows 11 Version 23H2", "Critical", 30]], restart: 33 },
  { host: "THORN-REC-02", os: "win11", owner: "Reception", apps: [chrome(NOW.chrome)], restart: 3 },
  { host: "THORN-SURG-01", os: "win10", build: "19045.5011", owner: "Surgery 1", apps: [firefox("128.0")], enc: "off", miss: [["Cumulative Update for Windows 10 Version 22H2", "Critical", 20]], restart: 25 },
  { host: "THORN-SURG-02", os: "win11", owner: "Surgery 2", apps: [edge(NOW.edge)], restart: 7 },
];
const quayside: Spec[] = [{ host: "QUAY-WH-01", os: "win11", build: "22631.3737", owner: "Warehouse", apps: [chrome("124.0.6367.60")], restart: 30 }, { host: "QUAY-WH-02", os: "win11", owner: "Warehouse", apps: [chrome(NOW.chrome)], restart: 2 }];
const ago = (days: number) => new Date(Date.now() - days * 86400_000), day = (n: number) => ago(n).toISOString().slice(0, 10), at = (n: number) => ago(n).toISOString();
export function toInventory(x: Spec): Inventory {
  const meta = { win11: ["Windows 11 Pro", "10.0.", x.build?.startsWith("22631") ? "23H2" : "25H2"], win10: ["Windows 10 Pro", "10.0.", "22H2"], srv22: ["Windows Server 2022 Standard", "10.0.", "21H2"], srv25: ["Windows Server 2025 Standard", "10.0.", "24H2"], mac: ["macOS", "", "arm64"] }[x.os] as string[], mac = x.os === "mac", server = x.os.startsWith("srv"), build = meta[1] + (x.build ?? NOW[x.os]);
  const c = (state: string | undefined, on: string, off: string) => ({ state: (state ?? "on") as any, detail: !state || state === "on" ? on : state === "unknown" ? "Windows did not report this to the agent's limited account." : off });
  return inventory.parse({ schema: 1, collectedAt: at(0), agentVersion: "0.1.0", hostname: x.host, os: { platform: mac ? "macos" : "windows", name: mac ? `macOS ${build}` : meta[0], version: meta[2], build, arch: mac ? "arm64" : "amd64", server },
    hardware: { manufacturer: mac ? "Apple" : server ? "Example Servers" : "Example Computers", model: mac ? "MacBook Pro" : server ? "Rack 2" : "Laptop 14", serial: `DEMO-${createHash("sha256").update(x.host).digest("hex").slice(0, 8).toUpperCase()}`, cpu: mac ? "Apple M3" : "8-core processor", memoryMb: server ? 65536 : 16384, diskGb: server ? 2000 : 512 },
    posture: { diskEncryption: c(x.enc, mac ? "FileVault is on." : "BitLocker protects C:", "BitLocker is off on C:"), firewall: c(x.fw, "On for domain, private and public networks.", "Off for public networks."), antivirus: c(x.av, mac ? "Gatekeeper is on." : "Microsoft Defender Antivirus is on and up to date.", "Microsoft Defender Antivirus is on but its definitions are out of date."), secureBoot: mac ? { state: "unknown", detail: "macOS does not report this." } : { state: "on", detail: "Secure Boot is on." } },
    software: x.apps.map(([name, version, publisher]) => ({ name, version, publisher, source: mac ? "applications" : "registry", arch: mac ? "arm64" : "amd64", installedOn: day(120) })), installedUpdates: mac ? [] : [{ key: "kb:KB0000001", title: "Security Update (demonstration entry)", kb: "KB0000001", security: true, installedOn: day(100) }],
    missingUpdates: (x.miss ?? []).map(([title, severity, age]) => ({ key: `demo:${title}`, title, severity: severity || null, security: true, releasedOn: day(age) })), updateScan: { ok: true, detail: "From the Windows Update service on this computer." }, lastRestartAt: at(x.restart ?? 5), pendingRestart: x.pending ?? false, notes: [] });
}
export const demoSpecs = { larkfield, thornbury, quayside };
export const demoPeople = [
  { email: "provider@northgate.example", name: "Alex Moran", label: "Managed service provider", does: "Looks after two customers", provider: "msp_admin" },
  { email: "admin@larkfield.example", name: "Priya Nair", label: "Organisation administrator", does: "Full control of one organisation", org: "larkfield-engineering", role: "org_admin" },
  { email: "tech@larkfield.example", name: "Jo Bennett", label: "IT technician", does: "Works through findings and tasks", org: "larkfield-engineering", role: "technician" },
  { email: "auditor@larkfield.example", name: "Ruth Calder", label: "Read-only auditor", does: "Sees everything, changes nothing", org: "larkfield-engineering", role: "auditor" },
  { email: "admin@quayside.example", name: "Kit Marlowe", label: "Another organisation", does: "Shows that customers are kept apart", org: "quayside-logistics", role: "org_admin" },
] as const;
export const loadSample = (q: Query) => {
  const d = JSON.parse(readFileSync("db/sample/advisories.json", "utf8"));
  return (async () => {
    await q(`insert into advisories select * from jsonb_populate_recordset(null::advisories, $1::jsonb) on conflict (cve_id) do nothing`, [JSON.stringify(d.advisories)]);
    await q(`insert into advisory_products (cve_id, source, vendor, product, vkey, pkey, platforms, versions) select x.* from jsonb_to_recordset($1::jsonb) x(cve_id text, source text, vendor text, product text, vkey text, pkey text, platforms text[], versions jsonb) where not exists (select 1 from advisory_products p where p.cve_id = x.cve_id and p.source = x.source and p.vendor = x.vendor and p.product = x.product)`, [JSON.stringify(d.products)]);
  })();
};
/** Rebuilds the demonstration data. Only organisations marked as demonstrations are touched. */
export async function resetDemo(sample = true) {
  await asService(async (q) => {
    if (sample) await loadSample(q);
    await q("delete from organisations where is_demo"); await q("delete from providers where name = 'Northgate Managed IT'"); await q("delete from users where email = any($1)", [demoPeople.map((u) => u.email)]);
    const [p] = await q("insert into providers (name) values ('Northgate Managed IT') returning id"), users = new Map<string, string>();
    for (const u of demoPeople) users.set(u.email, (await q("insert into users (email, name) values ($1,$2) returning id", [u.email, u.name]))[0]!.id);
    await q("insert into provider_members values ($1,$2,'msp_admin')", [p!.id, users.get("provider@northgate.example")]);
    for (const [name, slug, provider, list] of [["Larkfield Engineering", "larkfield-engineering", p!.id, larkfield], ["Thornbury Dental Group", "thornbury-dental", p!.id, thornbury], ["Quayside Logistics", "quayside-logistics", null, quayside]] as [string, string, string | null, Spec[]][]) {
      const org: string = (await q("insert into organisations (provider_id, name, slug, is_demo) values ($1,$2,$3,true) returning id", [provider, name, slug]))[0]!.id, groups = new Map<string, string>();
      for (const u of demoPeople) if ("org" in u && u.org === slug) await q("insert into memberships (org_id, user_id, role) values ($1,$2,$3)", [org, users.get(u.email), u.role]);
      for (const g of new Set(list.map((x) => x.group).filter(Boolean) as string[])) groups.set(g, (await q("insert into device_groups (org_id, name) values ($1,$2) returning id", [org, g]))[0]!.id);
      for (const x of list) {
        const id: string = (await q("insert into devices (org_id, group_id, hostname, machine_hash, platform, owner_name, enrolled_at) values ($1,$2,$3,$4,$5,$6, now() - interval '75 days') returning id", [org, groups.get(x.group ?? "") ?? null, x.host, createHash("sha256").update(slug + x.host).digest("hex"), x.os === "mac" ? "macos" : "windows", x.owner]))[0]!.id;
        await ingest(q, org, id, toInventory(x));
        if (x.seen) await q("update devices set last_seen_at = now() - make_interval(hours => $2) where id = $1", [id, x.seen]);
      }
      // Spread first-seen dates so the demonstration has history. Two in five findings become older than their target.
      await q("update findings set first_observed = now() - make_interval(days => 3 + abs(hashtext(id::text)) % 45), due_on = case when due_on is null then null else due_on - (3 + abs(hashtext(id::text)) % 24) end where org_id = $1", [org]);
      await q("update finding_events e set at = f.first_observed from findings f where f.id = e.finding_id and e.org_id = $1", [org]);
      const [c0] = await q("select count(*) filter (where compliant)::int ok from devices where org_id = $1", [org]), ok = c0!.ok; const [t] = await q("select count(*) filter (where severity='critical')::int c, count(*) filter (where severity='high')::int h, count(*) filter (where severity='medium')::int m from findings where org_id=$1 and confidence='confirmed'", [org]), n = list.length;
      for (let i = 60; i > 0; i--) { const k = 1 + (i / 60) * 1.4, w = Math.sin(i / 5) * 0.08 + 1; await q("insert into posture_daily values ($1, current_date - $2::int, $3,$4,$5,$6,$7,$8,0,$9,$10)", [org, i, n, Math.max(1, n - (i % 7 === 0 ? 2 : 1)), Math.round(ok * (1 - i / 130)), Math.round(t!.c * k * w), Math.round(t!.h * k * w), Math.round(t!.m * k), Math.round(5 * k), i % 3]); }
      for (const d of await q("select id from devices where org_id = $1", [org])) await assessCompliance(q, d.id);
      await recordPosture(q, org);
      if (slug === "larkfield-engineering") {
        const tech = users.get("tech@larkfield.example"); let num = 0;
        for (const [title, due, status, like] of [["Update Windows on finance laptops", -3, "in_progress", "Windows%"], ["Update WinRAR or remove it", 5, "open", "WinRAR%"], ["Update Google Chrome everywhere", 2, "open", "Google Chrome%"]] as const) {
          const [k] = await q("insert into tasks (org_id, number, title, assignee_id, due_on, status, created_by) values ($1,$2,$3,$4,current_date + $5::int,$6,$4) returning id", [org, ++num, title, tech, due, status]);
          await q("update findings set task_id = $2, status = case when status = 'open' and $4 = 'in_progress' then 'in_progress' else status end where org_id = $1 and software_name like $3 and confidence = 'confirmed'", [org, k!.id, like, status]);
        }
        for (const [i, c] of controls.entries()) { if (i % 7 === 6) continue; const st = ["met", "met", "met", "partial", "met", "not_met"][i % 6]!; await q("insert into ce_answers (org_id, control_id, status, notes, verified_by, verified_at, review_on) values ($1,$2,$3,$4,$5,$6, current_date + 90)", [org, c.id, st, "Demonstration answer.", st === "met" && i % 4 ? "Priya Nair" : null, st === "met" && i % 4 ? at(10) : null]); }
        await q("insert into ce_actions (org_id, control_id, title, owner, due_on) values ($1,'UM4','Bring all Windows devices up to date','Jo Bennett', current_date + 7)", [org]);
      }
    }
  });
}
