import type { ToolMeta } from "../types";
import { SAMPLE_CERT } from "./fixtures";
import { area, file, maker, select, toggle } from "./shared";
const t = maker("security");
const b64 = (s: string) => btoa(s);
const hashFields = [file({ label: "Files", multiple: true }, 512), { ...area({ required: false, label: "Or text to hash", rows: 4 }) }, { id: "expected", label: "Expected checksum (optional)", type: "text" as const, mono: true, maxLength: 200, help: "Works with a single file or text." }];
const hashLimits = ["Each file is read fully into memory, so very large files may fail on phones. The limit is 512 MiB per file.", "A matching checksum only proves the file is unchanged if the expected value came from a trusted source."];
export const security: ToolMeta[] = [
  t(31, "sha256", "SHA-256 file checksum", "Calculate SHA-256 checksums and compare them with a published value.", "sha256 hash checksum integrity file", {
    live: false, timeoutMs: 60000, instructions: ["Choose files, or type some text.", "Paste the expected checksum if you have one.", "Run the tool."], limitations: hashLimits,
    fields: hashFields, example: { input: "abc", expected: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" } }),
  t(32, "sha512", "SHA-512 file checksum", "Calculate SHA-512 checksums and compare them with a published value.", "sha512 hash checksum integrity file", {
    live: false, timeoutMs: 60000, instructions: ["Choose files, or type some text.", "Paste the expected checksum if you have one.", "Run the tool."], limitations: hashLimits,
    fields: hashFields, example: { input: "abc" } }),
  t(33, "file-integrity", "File integrity comparison", "Check whether two files are identical, or whether a file matches a known checksum.", "integrity compare hash verify tamper", {
    live: false, timeoutMs: 60000, instructions: ["Choose a file.", "Choose a second file, or paste a checksum.", "Run the tool."],
    limitations: ["MD5 and SHA-1 checksums can be forged by an attacker. Prefer SHA-256 or stronger.", "Files are limited to 512 MiB each."],
    fields: [file({ id: "fileA", label: "File", required: true }, 512), file({ id: "fileB", label: "Second file (optional)" }, 512), { id: "expected", label: "Or expected checksum", type: "text", mono: true, maxLength: 200, help: "MD5, SHA-1, SHA-256, SHA-384 or SHA-512 in hexadecimal." }],
    example: { fileA: { name: "release.txt", type: "text/plain", base64: b64("build 1042\nstatus ok\n") }, fileB: { name: "release-copy.txt", type: "text/plain", base64: b64("build 1042\nstatus 0k\n") } } }),
  t(34, "password-generator", "Password generator", "Create strong random passwords or memorable passphrases.", "password generate passphrase random strong", {
    live: false, sensitive: true, privacy: "Passwords are created on this device with the browser's secure random generator. They are never sent or stored by this tool.",
    instructions: ["Choose a password or a passphrase.", "Set the length.", "Run the tool and save the result in a password manager."],
    limitations: ["The stated strength assumes an attacker who knows exactly which settings you used.", "The passphrase list holds about 650 words, so use at least seven words for important accounts."],
    fields: [select("mode", "Kind", [["password", "Random password"], ["passphrase", "Passphrase"]]),
      { id: "length", label: "Characters", type: "number", default: 20, min: 8, max: 256, step: 1, showWhen: { field: "mode", in: ["password"] } },
      ...([["lower", "Lower case letters"], ["upper", "Upper case letters"], ["digits", "Numbers"], ["symbols", "Symbols"]] as const).map(([id, l]) => ({ ...toggle(id, l, true), showWhen: { field: "mode", in: ["password"] } })),
      { ...toggle("unambiguous", "Leave out characters that look alike", false, "Removes I, l, 1, O, 0 and |."), showWhen: { field: "mode", in: ["password"] } },
      { id: "words", label: "Words", type: "number", default: 7, min: 4, max: 20, step: 1, showWhen: { field: "mode", in: ["passphrase"] } },
      select("separator", "Between words", [["-", "Hyphen"], [" ", "Space"], [".", "Full stop"], ["_", "Underscore"]], "-", { showWhen: { field: "mode", in: ["passphrase"] } }),
      { ...toggle("capitalise", "Capital letter on each word"), showWhen: { field: "mode", in: ["passphrase"] } }, { ...toggle("number", "Add a random digit at the end"), showWhen: { field: "mode", in: ["passphrase"] } },
      { id: "count", label: "How many", type: "number", default: 5, min: 1, max: 100, step: 1 }],
    example: { mode: "password", length: 20, count: 5 } }),
  t(35, "password-strength", "Password strength estimator", "Estimate how hard a password is to guess and explain why.", "password strength entropy crack zxcvbn", {
    sensitive: true, instructions: ["Type a password. Avoid using one that protects a real account.", "Add names or words an attacker might know about you.", "Read the advice."],
    limitations: ["An estimate based on common patterns and English word lists. It cannot know whether a password has already leaked.", "Only the first 128 characters are examined."],
    fields: [{ id: "password", label: "Password", type: "secret", required: true, maxLength: 1000 }, { id: "context", label: "Related words (optional)", type: "text", help: "Names, company or pet, separated by commas.", maxLength: 500 }],
    example: { password: "Summer2024!", context: "example" } }),
  t(36, "jwt", "JWT structure inspector", "Read the contents of a JSON Web Token and flag risky settings.", "jwt token jose claims bearer oauth", {
    sensitive: true, instructions: ["Paste a token, with or without the word Bearer.", "Review the claims and findings."],
    limitations: ["The signature is NOT verified. A token shown here may be forged.", "Encrypted tokens (JWE) only show their header."],
    fields: [area({ label: "Token", rows: 5, maxLength: 100_000 })],
    example: { input: "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJpc3MiOiJodHRwczovL2lkLmV4YW1wbGUuY29tIiwic3ViIjoidXNlci0xMDQyIiwiYXVkIjoiZGVtbyIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxNzAwMDAzNjAwLCJyb2xlIjoiYWRtaW4ifQ." } }),
  t(37, "certificate", "Certificate inspector", "Read X.509 certificates and flag expiry, weak keys and naming problems.", "certificate x509 tls ssl pem der expiry", {
    live: false, instructions: ["Paste PEM certificates or choose a PEM or DER file.", "Run the tool."],
    limitations: ["Does not check trust, revocation or whether signatures are valid.", "Up to 20 certificates at a time.", "Private keys are refused. Never paste them into any website."],
    fields: [area({ required: false, label: "PEM text", maxLength: 500_000 }), file({ accept: ".pem,.crt,.cer,.der" }, 2)], example: { input: SAMPLE_CERT } }),
  t(38, "security-headers", "HTTP security header reviewer", "Review the security headers of a web response.", "headers hsts csp x-frame-options nosniff cors", {
    instructions: ["Copy response headers from your browser's developer tools or curl -I.", "Paste them here."],
    limitations: ["Reviews only the headers you paste. It does not contact the site.", "Suitable settings depend on the site; test changes before release."],
    fields: [area({ label: "Response headers", maxLength: 200_000 })],
    example: { input: "HTTP/2 200\nserver: nginx/1.18.0\ncontent-type: text/html; charset=utf-8\nstrict-transport-security: max-age=86400\nx-powered-by: PHP/7.4.3\nx-xss-protection: 1; mode=block\naccess-control-allow-origin: *\nset-cookie: session=example-value; Path=/" } }),
  t(39, "cookies", "Cookie attribute reviewer", "Review Set-Cookie headers for missing protections.", "cookie set-cookie secure httponly samesite session", {
    sensitive: true, instructions: ["Paste one Set-Cookie header per line.", "Review each finding."],
    limitations: ["Cookie values are hidden in the results.", "Whether a cookie needs a protection depends on its use; names are used as a hint."],
    fields: [area({ label: "Set-Cookie headers", maxLength: 200_000 })],
    example: { input: "Set-Cookie: sessionid=example-value-1; Path=/; Max-Age=63072000\nSet-Cookie: __Host-id=example-value-2; Path=/; Secure; HttpOnly; SameSite=Lax\nSet-Cookie: track=1; SameSite=None; Domain=example.com" } }),
  t(40, "csp", "Content Security Policy reviewer", "Explain a Content Security Policy and flag ways around it.", "csp content-security-policy xss unsafe-inline nonce", {
    instructions: ["Paste the policy, with or without the header name.", "Review the findings."],
    limitations: ["Does not test the policy against a real site.", "Host-based lists may still be bypassed through scripts hosted on allowed sites; only a few well-known cases are flagged."],
    fields: [area({ label: "Policy", rows: 6, maxLength: 50_000 })],
    example: { input: "Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.example.com *; img-src * data:; object-src 'none'; frame-ancestors 'self'" } }),
];
