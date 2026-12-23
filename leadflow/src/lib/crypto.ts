import "@/lib/setup";
import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Key comes from LEADFLOW_ENCRYPTION_KEY (base64, 32 bytes) — in Azure, a Key Vault reference. */
function key(): Buffer {
  const raw = process.env.LEADFLOW_ENCRYPTION_KEY;
  if (raw) {
    const k = Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error("LEADFLOW_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
    return k;
  }
  if (process.env.LEADFLOW_ENV === "production") throw new Error("LEADFLOW_ENCRYPTION_KEY is required in production");
  return createHash("sha256").update("leadflow-development-only-key").digest();
}

export function encryptJson(value: Record<string, string>): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decryptJson(envelope?: string | null): Record<string, string> {
  if (!envelope) return {};
  const [v, iv, tag, body] = envelope.split(".");
  if (v !== "v1") throw new Error("Unknown secret envelope version");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8"));
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmacHex = (secret: string, payload: string) => createHmac("sha256", secret).update(payload).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a), B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

/**
 * LeadFlow signature scheme (used by the WordPress connector plugin and custom webhooks):
 *   X-LeadFlow-Signature: t=<unix seconds>,v1=<hex hmac-sha256(secret, `${t}.${rawBody}`)>
 * The timestamp bounds replay; the delivery id (X-LeadFlow-Delivery) is stored to reject repeats.
 */
export function verifyLeadflowSignature(header: string | null, rawBody: string, secret: string, now = Date.now(), toleranceSec = 300):
  { ok: true } | { ok: false; reason: string } {
  if (!header) return { ok: false, reason: "missing signature" };
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return { ok: false, reason: "malformed signature" };
  if (Math.abs(now / 1000 - t) > toleranceSec) return { ok: false, reason: "timestamp outside tolerance" };
  return safeEqual(hmacHex(secret, `${t}.${rawBody}`), parts.v1) ? { ok: true } : { ok: false, reason: "signature mismatch" };
}
export const signLeadflow = (rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${hmacHex(secret, `${t}.${rawBody}`)}`;
