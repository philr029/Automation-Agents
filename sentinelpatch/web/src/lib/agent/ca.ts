import "server-only";
import "reflect-metadata";
import * as x509 from "@peculiar/x509";
import { randomBytes, webcrypto } from "node:crypto";
/** The certificate authority that issues one short-lived identity to each device. The key comes from the environment (Key Vault in Azure) and is never stored in the database. */
x509.cryptoProvider.set(webcrypto as any);
const ALG = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" } as const;
export const CERT_DAYS = 90;
let ca: Promise<{ key: CryptoKey; cert: x509.X509Certificate }> | undefined;
const load = () => (ca ??= (async () => {
  const k = process.env.AGENT_CA_KEY, c = process.env.AGENT_CA_CERT;
  if (!k || !c) throw new Error("AGENT_CA_KEY and AGENT_CA_CERT are not set. Run npm run setup.");
  return { key: (await webcrypto.subtle.importKey("pkcs8", Buffer.from(k, "base64"), ALG, false, ["sign"])) as CryptoKey, cert: new x509.X509Certificate(Buffer.from(c, "base64")) };
})());
export async function newCa() {
  const keys = await webcrypto.subtle.generateKey(ALG, true, ["sign", "verify"]), now = Date.now();
  const cert = await x509.X509CertificateGenerator.createSelfSigned({ serialNumber: randomBytes(16).toString("hex"), name: "CN=SentinelPatch Device CA", notBefore: new Date(now - 3600_000), notAfter: new Date(now + 10 * 365 * 86400_000), signingAlgorithm: ALG, keys: keys as any, extensions: [new x509.BasicConstraintsExtension(true, 0, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign, true)] });
  return { key: Buffer.from(await webcrypto.subtle.exportKey("pkcs8", keys.privateKey)).toString("base64"), cert: Buffer.from(cert.rawData).toString("base64") };
}
/** Checks that the caller holds the private key, then signs a certificate naming the device. The subject in the request is ignored. */
export async function issue(csrPem: string, deviceId: string) {
  let csr: x509.Pkcs10CertificateRequest;
  try { csr = new x509.Pkcs10CertificateRequest(csrPem); if (!(await csr.verify())) throw 0; const a = csr.publicKey.algorithm as any; if (a.name !== "ECDSA" || a.namedCurve !== "P-256") throw 0; } catch { return null; }
  const { key, cert } = await load(), serial = (randomBytes(16).toString("hex")).replace(/^[89a-f]/, "4").replace(/^00/, "40"), notBefore = new Date(Date.now() - 300_000), notAfter = new Date(Date.now() + CERT_DAYS * 86400_000);
  const out = await x509.X509CertificateGenerator.create({ serialNumber: serial, subject: `CN=${deviceId}`, issuer: cert.subject, notBefore, notAfter, signingAlgorithm: ALG, publicKey: csr.publicKey, signingKey: key as any, extensions: [new x509.BasicConstraintsExtension(false, undefined, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true), new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.clientAuth])] });
  return { serial, notBefore, notAfter, pem: out.toString("pem"), caPem: cert.toString("pem"), publicKey: Buffer.from(csr.publicKey.rawData).toString("base64") };
}
