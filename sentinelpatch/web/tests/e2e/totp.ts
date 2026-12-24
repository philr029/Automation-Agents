import { createHmac } from "node:crypto";
/** A separate implementation of authenticator codes, so the test does not trust the code it is testing. */
export const totpStep = () => Math.floor(Date.now() / 30_000);
export function totp(secret: string, step: number) { let bits = ""; for (const c of secret) bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"); const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(m).digest(), o = h[19]! & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0"); }
