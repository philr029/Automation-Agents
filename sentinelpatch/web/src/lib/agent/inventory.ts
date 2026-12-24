import { z } from "zod";
/** What an agent may send. Anything not listed here is dropped before it is stored. */
const s = (n: number) => z.string().max(4000).transform((v) => v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n)), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().catch(null), when = z.iso.datetime({ offset: true });
const control = z.object({ state: z.enum(["on", "off", "partial", "unknown", "unsupported"]), detail: s(300).default("") });
export const update = z.object({ key: s(200).refine(Boolean), title: s(400), kb: s(20).nullish(), severity: s(20).nullish(), security: z.boolean().default(false), cves: z.array(z.string().regex(/^CVE-\d{4}-\d{4,}$/)).max(400).default([]), releasedOn: date, installedOn: date });
export const inventory = z.object({
  schema: z.literal(1), collectedAt: when, agentVersion: s(40), hostname: s(120).refine(Boolean),
  os: z.object({ platform: z.enum(["windows", "macos", "linux"]), name: s(120), version: s(60), build: s(60), arch: s(20), server: z.boolean().default(false) }),
  hardware: z.object({ manufacturer: s(120).default(""), model: s(120).default(""), serial: s(120).default(""), cpu: s(160).default(""), memoryMb: z.number().int().min(0).max(1e9).default(0), diskGb: z.number().int().min(0).max(1e8).default(0) }),
  posture: z.object({ diskEncryption: control, firewall: control, antivirus: control, secureBoot: control }),
  software: z.array(z.object({ name: s(300), version: s(120), publisher: s(200).default(""), source: s(20), arch: s(20).default(""), installedOn: date })).max(10_000),
  installedUpdates: z.array(update).max(5000), missingUpdates: z.array(update).max(5000), updateScan: z.object({ ok: z.boolean(), detail: s(300).default("") }),
  lastRestartAt: when.nullish(), pendingRestart: z.boolean().nullish(), notes: z.array(s(300)).max(50).default([]),
});
export type Inventory = z.infer<typeof inventory>;
export const enrol = z.object({ token: z.string().min(20).max(200), csrPem: z.string().max(4000), hostname: s(120).refine(Boolean), platform: z.enum(["windows", "macos", "linux"]), machineHash: z.string().regex(/^[0-9a-f]{64}$/), agentVersion: s(40) });
