import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

function secret(purpose: string) {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 32) throw new Error("APP_SECRET must be set to at least 32 characters");
  return Buffer.from(hkdfSync("sha256", s, "sentinelpatch", purpose, 32));
}
const N = 1 << 15, R = 8, P = 2;
const derive = (pw: string, salt: Buffer, n = N, r = R, p = P) =>
  new Promise<Buffer>((ok, no) => scrypt(pw.normalize("NFKC"), salt, 32, { N: n, r, p, maxmem: 256 * n * r }, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${(await derive(pw, salt)).toString("base64")}`;
}
const dummy = hashPassword(randomBytes(12).toString("hex"));
/** Takes the same time whether or not the account exists. */
export async function verifyPassword(pw: string, stored: string | null | undefined) {
  const [, n, r, p, salt, key] = (stored ?? (await dummy)).split("$");
  const got = await derive(pw, Buffer.from(salt!, "base64"), Number(n), Number(r), Number(p));
  return timingSafeEqual(got, Buffer.from(key!, "base64")) && !!stored;
}
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

export function encrypt(plain: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", secret("at-rest"), iv);
  return Buffer.concat([iv, c.update(plain, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
export function decrypt(blob: string) {
  const b = Buffer.from(blob, "base64"), d = createDecipheriv("aes-256-gcm", secret("at-rest"), b.subarray(0, 12));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
}
export const sign = (purpose: string, value: string) => createHmac("sha256", secret(purpose)).update(value).digest("base64url");
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// RFC 6238 TOTP (SHA-1, 30 s, 6 digits), the profile every authenticator app supports.
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function newTotpSecret() {
  let bits = "", out = "";
  for (const b of randomBytes(20)) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
export function totp(secret32: string, step: number) {
  let bits = "";
  for (const c of secret32) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", key).update(msg).digest(), o = h[19]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const totpStep = (now = Date.now()) => Math.floor(now / 30_000);
/** Returns the matching step so callers can reject reuse of the same code. */
export function verifyTotp(secret32: string, code: string, lastStep: number | null, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  for (const s of [0, -1, 1]) {
    const step = totpStep(now) + s;
    if (step > (lastStep ?? 0) && safeEqual(totp(secret32, step), code)) return step;
  }
  return null;
}
export function encryptBytes(b: Uint8Array) { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", secret("evidence"), iv); return Buffer.concat([iv, c.update(b), c.final(), c.getAuthTag()]); }
export function decryptBytes(b: Buffer) { const d = createDecipheriv("aes-256-gcm", secret("evidence"), b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]); }
