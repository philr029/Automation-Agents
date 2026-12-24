import { createServer, type Server } from "node:http";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterAll, beforeAll, expect, it } from "vitest";
import { authoriseUrl, challenge, redeem } from "@/lib/entra";
// A local stand-in for Microsoft's sign-in service. The real one needs an app registration.
const tid = "11111111-1111-1111-1111-111111111111", oid = "22222222-2222-2222-2222-222222222222"; let srv: Server, base: string, claims: any = {}, key: CryptoKey, form: URLSearchParams;
beforeAll(async () => {
  const k = await generateKeyPair("RS256"); key = k.privateKey; const jwk = { ...(await exportJWK(k.publicKey)), kid: "k", alg: "RS256", use: "sig" };
  srv = createServer(async (q, s) => { s.setHeader("content-type", "application/json"); if (q.url!.endsWith("/keys")) return s.end(JSON.stringify({ keys: [jwk] })); let b = ""; for await (const c of q) b += c; form = new URLSearchParams(b); const { exp, signer, ...p } = { tid, oid, nonce: "n", iss: `${base}/${tid}/v2.0`, aud: "client", preferred_username: "Sam@Tenant.example", name: "Sam", amr: ["pwd", "mfa"], exp: "5m", signer: key, ...claims }; s.end(JSON.stringify({ id_token: await new SignJWT(p).setProtectedHeader({ alg: "RS256", kid: "k" }).setIssuedAt().setExpirationTime(exp).sign(signer) })); });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok)); base = `http://127.0.0.1:${(srv.address() as any).port}`; Object.assign(process.env, { ENTRA_AUTHORITY: base, ENTRA_CLIENT_ID: "client", ENTRA_CLIENT_SECRET: "test-secret", APP_URL: "http://sp.test" });
});
afterAll(() => { srv.close(); for (const k of ["ENTRA_AUTHORITY", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET"]) delete process.env[k]; });
it("asks for a code with PKCE, state and nonce", () => { const u = new URL(authoriseUrl("s", "n", "v")); expect(Object.fromEntries(u.searchParams)).toMatchObject({ state: "s", nonce: "n", code_challenge: challenge("v"), code_challenge_method: "S256", redirect_uri: "http://sp.test/api/auth/entra/callback" }); });
it("accepts a valid sign-in", async () => { claims = {}; expect(await redeem("c", "v", "n")).toEqual({ tid, oid, email: "sam@tenant.example", name: "Sam", mfa: true }); expect(form.get("code_verifier")).toBe("v"); });
it("refuses tokens that are not for us", async () => { const other = (await generateKeyPair("RS256")).privateKey; for (const c of [{ nonce: "other" }, { aud: "another-app" }, { iss: `${base}/33333333-3333-3333-3333-333333333333/v2.0` }, { tid: "x" }, { oid: undefined }, { exp: "-10m" }, { signer: other }]) { claims = c; await expect(redeem("c", "v", "n"), JSON.stringify(Object.keys(c))).rejects.toThrow(); } });
