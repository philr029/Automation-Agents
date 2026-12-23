import "reflect-metadata";
import * as x509 from "@peculiar/x509";
import { ToolInputError, type Block, type ToolResult, type Values } from "../types";
import { digest, fromBase64, readBytes, utf8Decode, type Bytes } from "../lib/bytes";
import { FS, S, check, checks, kv, notice, plural, table, type Check } from "../lib/util";
const EKU: Record<string, string> = { "1.3.6.1.5.5.7.3.1": "TLS server", "1.3.6.1.5.5.7.3.2": "TLS client", "1.3.6.1.5.5.7.3.3": "Code signing", "1.3.6.1.5.5.7.3.4": "Email protection", "1.3.6.1.5.5.7.3.8": "Time stamping", "1.3.6.1.5.5.7.3.9": "OCSP signing", "2.5.29.37.0": "Any purpose" };
const USE: [number, string][] = [[1, "Digital signature"], [2, "Non-repudiation"], [4, "Key encipherment"], [8, "Data encipherment"], [16, "Key agreement"], [32, "Certificate signing"], [64, "CRL signing"], [128, "Encipher only"], [256, "Decipher only"]];
export async function inspectCertificates(v: Values): Promise<ToolResult> {
  const f = FS(v, "file")[0]; let ders: Bytes[];
  const bytes = f ? await readBytes(f) : null, t = bytes ? (bytes[0] === 0x30 ? "" : (utf8Decode(bytes) ?? "")) : S(v, "input");
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) throw new ToolInputError("This contains a private key. Remove it and paste only the certificate. If the key was ever shared, replace it.", f ? "file" : "input");
  if (bytes && !t) ders = [bytes];
  else {
    const m = [...t.matchAll(/-----BEGIN (?:TRUSTED |X509 )?CERTIFICATE-----([\s\S]*?)-----END (?:TRUSTED |X509 )?CERTIFICATE-----/g)];
    if (!m.length) throw new ToolInputError(/BEGIN CERTIFICATE REQUEST/.test(t) ? "This is a certificate request, not a certificate." : "No certificate was found. Paste text that begins with -----BEGIN CERTIFICATE-----, or choose a PEM or DER file.", f ? "file" : "input");
    ders = m.map((x) => fromBase64(x[1]));
  }
  const total = ders.length, blocks: Block[] = [notice("info", "Trust is not checked", "This shows what each certificate says. It does not confirm who issued it or whether it was revoked.")];
  const certs = ders.slice(0, 20).map((d, i) => { try { const c = new x509.X509Certificate(d); void c.notAfter; return c; } catch { throw new ToolInputError(`Certificate ${i + 1} is damaged or is not an X.509 certificate. Copy it again from the source.`, f ? "file" : "input"); } });
  for (const [i, c] of certs.entries()) {
    const items: Check[] = [], now = Date.now(), left = (c.notAfter.getTime() - now) / 864e5, life = (c.notAfter.getTime() - c.notBefore.getTime()) / 864e5, self = c.subject === c.issuer;
    const san = c.getExtension(x509.SubjectAlternativeNameExtension)?.names.toJSON() ?? [], bc = c.getExtension(x509.BasicConstraintsExtension), ku = c.getExtension(x509.KeyUsagesExtension), eku = c.getExtension(x509.ExtendedKeyUsageExtension);
    const pk = c.publicKey.algorithm as { name: string; modulusLength?: number; namedCurve?: string }, sig = c.signatureAlgorithm as { name: string; hash?: { name: string } }, isCa = bc?.ca ?? false;
    items.push(left < 0 ? check("critical", "Expired", `Expired ${plural(Math.ceil(-left), "day")} ago.`, "Renew the certificate.") : c.notBefore.getTime() > now ? check("warning", "Not valid yet", `Starts on ${c.notBefore.toISOString()}.`) : left < 30 ? check("warning", "Expires soon", `${plural(Math.floor(left), "day")} left.`, "Renew it now.") : check("success", "Within its validity dates", `${plural(Math.floor(left), "day")} left.`));
    if (self) items.push(check(isCa ? "info" : "warning", "Self-signed", isCa ? "Normal for a root certificate." : "Subject and issuer are the same, so browsers will not trust it unless it is installed by hand."));
    if (pk.modulusLength && pk.modulusLength < 2048) items.push(check("critical", "Weak key", `${pk.modulusLength}-bit RSA can be broken.`, "Use RSA 2048 or more, or ECDSA P-256."));
    if (/^(SHA-1|MD5|MD2)$/i.test(sig.hash?.name ?? "") && !(self && isCa)) items.push(check("critical", "Weak signature", `${sig.hash!.name} signatures can be forged.`, "Reissue with SHA-256."));
    const server = !isCa && (!eku || eku.usages.some((u) => String(u) === "1.3.6.1.5.5.7.3.1"));
    if (server && !san.length) items.push(check("warning", "No subject alternative names", "Browsers ignore the common name, so this will not work for websites.", "Reissue with the names in the SAN extension."));
    if (server && life > 398.5) items.push(check("info", "Long validity", `${Math.round(life)} days. Browsers reject publicly trusted certificates over 398 days, and the limit is falling.`));
    const wild = san.filter((s) => s.value.startsWith("*.")); if (wild.length) items.push(check("info", "Wildcard names", `${wild.map((s) => s.value).join(", ")}. One stolen key affects every matching host.`));
    if (isCa) items.push(check("info", "Certificate authority", "This certificate can sign others."));
    const raw = new Uint8Array(c.rawData) as Bytes;
    const title = c.subjectName.getField("CN")[0] || san[0]?.value || `Certificate ${i + 1}`;
    blocks.push(checks(`${i + 1}. ${title}`, items), kv("Certificate details", [["Subject", c.subject], ["Issuer", c.issuer], ["Serial number", c.serialNumber.toUpperCase()], ["Valid from", c.notBefore.toISOString()], ["Valid to", c.notAfter.toISOString()], ["Public key", `${pk.name}${pk.modulusLength ? ` ${pk.modulusLength} bit` : pk.namedCurve ? ` ${pk.namedCurve}` : ""}`], ["Signature", `${sig.name}${sig.hash ? ` with ${sig.hash.name}` : ""}`], ["Certificate authority", isCa], ["Key usage", ku ? USE.filter(([b]) => (ku.usages as number) & b).map(([, n]) => n).join(", ") : null], ["Extended usage", eku ? eku.usages.map((u) => EKU[String(u)] ?? String(u)).join(", ") : null], ["SHA-256 fingerprint", (await digest("SHA-256", raw)).toUpperCase().match(/../g)!.join(":")], ["SHA-1 fingerprint", (await digest("SHA-1", raw)).toUpperCase().match(/../g)!.join(":")], ["Subject key identifier", (() => { const e = c.getExtension(x509.SubjectKeyIdentifierExtension); return e ? e.keyId : null; })()], ["DER size", raw.length]]));
    if (san.length) blocks.push(...table("Alternative names", ["Type", "Name"], san.map((s) => [s.type.toUpperCase(), s.value]), {}, 200));
    const next = certs[i + 1]; if (next) blocks.push(c.issuer === next.subject ? notice("info", "The next certificate is named as the issuer") : notice("warning", "The next certificate is not the issuer of this one", "The chain may be incomplete or in the wrong order."));
  }
  if (total > 20) blocks.push(notice("warning", `Only the first 20 of ${total} certificates were read`));
  return { blocks };
}
