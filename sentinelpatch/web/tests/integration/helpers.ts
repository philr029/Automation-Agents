import "reflect-metadata";
import { createHash, generateKeyPairSync, randomBytes, sign as ecSign, webcrypto, type KeyObject } from "node:crypto";
import { gzipSync } from "node:zlib";
import * as x509 from "@peculiar/x509";
import { signingText } from "@/lib/agent/auth";
import { hashToken, newToken } from "@/lib/crypto";
import { asService, asUser, type Query } from "@/lib/db";
import { toInventory } from "@/lib/demo";
import { POST as enrolRoute } from "@/app/api/agent/v1/enrol/route";
x509.cryptoProvider.set(webcrypto as any);
export const svc = (sql: string, v: unknown[] = []) => asService((q) => q<any>(sql, v));
export const as = (userId: string, orgId: string | null, fn: (q: Query) => Promise<any>) => asUser({ userId, orgId }, fn);
let n = 0;
export async function makeOrg(provider: string | null = null) {
  const k = `${Date.now()}-${++n}`, org = (await svc("insert into organisations (name, slug, provider_id) values ($1,$1,$2) returning id", [`org-${k}`, provider]))[0].id as string, users: Record<string, string> = {};
  for (const role of ["org_admin", "technician", "auditor"]) { users[role] = (await svc("insert into users (email, name) values ($1,$2) returning id", [`${role}-${k}@test.example`, role]))[0].id; await svc("insert into memberships (org_id, user_id, role) values ($1,$2,$3)", [org, users[role], role]); }
  return { org, users: users as { org_admin: string; technician: string; auditor: string } };
}
export async function code(org: string, uses = 1, expires = "1 hour") { const t = `spe_${newToken()}`; await svc("insert into enrolment_tokens (org_id, label, token_hash, max_uses, expires_at) values ($1,'t',$2,$3, now() + $4::interval)", [org, hashToken(t), uses, expires]); return t; }
export async function csr() { const keys = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]), r = await x509.Pkcs10CertificateRequestGenerator.create({ name: "CN=device", keys: keys as any, signingAlgorithm: { name: "ECDSA", hash: "SHA-256" } as any }), { createPrivateKey } = await import("node:crypto"); return { pem: r.toString("pem"), key: createPrivateKey({ key: Buffer.from(await webcrypto.subtle.exportKey("pkcs8", keys.privateKey)), format: "der", type: "pkcs8" }) }; }
export const post = (route: string, body: Uint8Array | string, headers: Record<string, string> = {}) => new Request(`http://sp.test/api/agent/v1/${route}`, { method: "POST", body: body as any, headers: { "content-type": "application/json", ...headers } });
export type Agent = { id: string; serial: string; key: KeyObject; org: string };
export async function enrol(org: string, token?: string, machine: string = randomBytes(8).toString("hex")): Promise<Agent & { status: number; body: any }> { const c = await csr(), r = await enrolRoute(post("enrol", JSON.stringify({ token: token ?? (await code(org)), csrPem: c.pem, hostname: "PC-1", platform: "windows", machineHash: createHash("sha256").update(machine).digest("hex"), agentVersion: "0.1.0" }))), b = await r.json(); return { status: r.status, body: b, id: b.deviceId, serial: b.serial, key: c.key, org }; }
export function signed(a: { serial: string; key: KeyObject }, route: string, payload: unknown, o: { ts?: number; nonce?: string; swap?: unknown } = {}) { const raw = gzipSync(JSON.stringify(payload)), ts = String(o.ts ?? Math.floor(Date.now() / 1000)), nonce = o.nonce ?? randomBytes(18).toString("base64url"), sig = ecSign("sha256", Buffer.from(signingText("POST", `/api/agent/v1/${route}`, ts, nonce, raw)), { key: a.key, dsaEncoding: "der" }).toString("base64"); return post(route, o.swap ? gzipSync(JSON.stringify(o.swap)) : raw, { "content-encoding": "gzip", "x-sp-serial": a.serial, "x-sp-timestamp": ts, "x-sp-nonce": nonce, "x-sp-signature": sig }); }
export const pc = (apps: [string, string, string][] = [["7-Zip 24.08 (x64)", "24.08", "Igor Pavlov"]], extra: object = {}) => ({ ...toInventory({ host: "PC-1", os: "win11", apps }), ...extra });
export const wrongKey = () => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
