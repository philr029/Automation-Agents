import { ToolInputError, type Block, type Cell, type ToolResult, type Values } from "../types";
import { digest, fromBase64, md5, readBytes, toHex, utf8, utf8Decode, type Algo, type Bytes } from "../lib/bytes";
import { looksCsp, parseCsp, reviewCsp } from "../lib/csp";
import { WORDS } from "../lib/words";
import { B, FS, N, S, cell, check, checks, clip, duration0, formatBytes, isObj, kv, lines, notice, plural, str, table, text, type Check } from "../lib/util";
type Run = (v: Values) => ToolResult | Promise<ToolResult>;

const BY_LEN: Record<number, string> = { 32: "MD5", 40: "SHA-1", 64: "SHA-256", 96: "SHA-384", 128: "SHA-512" };
/** Accepts a bare digest, or a line from sha256sum or a "SHA256 (file) = …" listing. */
function expectedHash(raw: string, only?: string): { algo: string; hex: string } | null {
  const s = raw.trim(); if (!s) return null;
  const compact = s.replace(/[\s:]/g, ""), m = /^[0-9a-f]+$/i.test(compact) ? compact : s.match(/(?<![0-9a-f])[0-9a-f]{32,128}(?![0-9a-f])/i)?.[0];
  const algo = m ? BY_LEN[m.length] : undefined;
  if (!m || !algo) throw new ToolInputError("The expected checksum is not a recognised length. Paste the full MD5, SHA-1, SHA-256, SHA-384 or SHA-512 value in hexadecimal.", "expected");
  if (only && algo !== only) throw new ToolInputError(`That looks like ${algo}, but this tool calculates ${only}. Use the file integrity comparison instead.`, "expected");
  return { algo, hex: m.toLowerCase() };
}
const hashOf = async (a: string, b: Bytes) => (a === "MD5" ? md5(b) : digest(a as Algo, b));
const hasher = (algo: "SHA-256" | "SHA-512"): Run => async (v) => {
  const files = FS(v, "file"), t = S(v, "input"), exp = expectedHash(S(v, "expected"), algo);
  if (!files.length && !t) throw new ToolInputError("Choose at least one file, or enter some text.", "file");
  if (files.length > 200) throw new ToolInputError("Choose up to 200 files at a time.", "file");
  if (exp && files.length > 1) throw new ToolInputError("An expected checksum can only be compared with one file. Choose a single file.", "expected");
  const rows: [string, string, number][] = [];
  if (files.length) for (const f of files) rows.push([f.name, await digest(algo, await readBytes(f)), f.size]); else rows.push(["Text input", await digest(algo, utf8(t)), utf8(t).length]);
  const blocks: Block[] = [];
  if (exp) blocks.push(rows[0][1] === exp.hex ? notice("success", "The checksum matches") : notice("critical", "The checksum does not match", "The content differs from the one the checksum was made for. Do not use the file until you know why."));
  if (rows.length === 1) blocks.push(text(algo, rows[0][1]), kv("Details", [["Name", rows[0][0]], ["Size", formatBytes(rows[0][2])]]));
  else blocks.push(...table("Checksums", ["File", algo, "Bytes"], rows, { numeric: [2], filename: "checksums.csv" }), text("Checksum file", rows.map((r) => `${r[1]}  ${r[0]}`).join("\n") + "\n", { filename: algo === "SHA-256" ? "SHA256SUMS" : "SHA512SUMS" }));
  return { blocks };
};
const integrity: Run = async (v) => {
  const a = FS(v, "fileA")[0], b = FS(v, "fileB")[0], exp = expectedHash(S(v, "expected"));
  if (!a) throw new ToolInputError("Choose a file to check.", "fileA");
  if (!b && !exp) throw new ToolInputError("Choose a second file or paste an expected checksum to compare with.", "fileB");
  const A = await readBytes(a), blocks: Block[] = [];
  if (exp) {
    const h = await hashOf(exp.algo, A);
    blocks.push(h === exp.hex ? notice("success", `The file matches the ${exp.algo} checksum`) : notice("critical", `The file does not match the ${exp.algo} checksum`, "It was changed, damaged or is a different version."), kv(exp.algo, [["Expected", exp.hex], ["Actual", h]]));
    if (exp.algo === "MD5" || exp.algo === "SHA-1") blocks.push(notice("warning", `${exp.algo} is weak`, "It can detect accidents but not a determined attacker. Ask for a SHA-256 checksum."));
  }
  if (b) {
    const C = await readBytes(b), n = Math.min(A.length, C.length); let diff = 0, first = -1;
    for (let i = 0; i < n; i++) if (A[i] !== C[i]) { diff++; if (first < 0) first = i; }
    if (first < 0 && A.length !== C.length) first = n;
    const same = first < 0;
    blocks.unshift(same ? notice("success", "The files are identical", "Every byte is the same.") : notice("critical", "The files are different", `The first difference is at byte ${first.toLocaleString("en-GB")} (counting from 0).`));
    blocks.push(...table("Files", ["", "First file", "Second file"], [["Name", a.name, b.name], ["Bytes", A.length, C.length], ["SHA-256", await digest("SHA-256", A), await digest("SHA-256", C)]]));
    if (!same) { const at = Math.max(0, first - 8); blocks.push(kv("Difference", [["Bytes that differ", diff + Math.abs(A.length - C.length)], ["First file from byte " + at, toHex(A.subarray(at, at + 24), " ")], ["Second file from byte " + at, toHex(C.subarray(at, at + 24), " ")]])); }
  } else blocks.push(kv("File", [["Name", a.name], ["Size", formatBytes(A.length)], ["SHA-256", await digest("SHA-256", A)]]));
  return { blocks };
};
/** Uniform integer below n, by rejection. */
export function randomInt(n: number): number {
  const lim = Math.floor(2 ** 32 / n) * n, b = new Uint32Array(1);
  do crypto.getRandomValues(b); while (b[0] >= lim);
  return b[0] % n;
}
const log2 = (n: bigint) => { const s = n.toString(2), h = s.slice(0, 53); return Math.log2(parseInt(h, 2)) + (s.length - h.length); };
/** Exact number of passwords that contain at least one character from every set. */
export function countWithAll(sizes: number[], len: number): bigint {
  const total = sizes.reduce((a, b) => a + b, 0); let n = 0n;
  for (let m = 0; m < 1 << sizes.length; m++) { let miss = 0, bitsSet = 0; sizes.forEach((x, i) => { if (m & (1 << i)) { miss += x; bitsSet++; } }); n += BigInt(bitsSet % 2 ? -1 : 1) * BigInt(total - miss) ** BigInt(len); }
  return n;
}
const strengthWord = (e: number) => (e >= 100 ? "Excellent" : e >= 75 ? "Strong" : e >= 60 ? "Good for most online accounts" : e >= 45 ? "Weak against offline attacks" : "Weak");
const generator: Run = (v) => {
  const count = N(v, "count") ?? 5; let out: string[], ent: number; const notes: string[] = [];
  if (S(v, "mode") === "passphrase") {
    const n = N(v, "words") ?? 7, sep = S(v, "separator") || "-";
    out = Array.from({ length: count }, () => Array.from({ length: n }, () => { const w = WORDS[randomInt(WORDS.length)]; return B(v, "capitalise") ? w[0].toUpperCase() + w.slice(1) : w; }).join(sep) + (B(v, "number") ? sep + randomInt(10) : ""));
    ent = n * Math.log2(WORDS.length) + (B(v, "number") ? Math.log2(10) : 0);
    notes.push(`${n} words chosen from ${WORDS.length}`); if (B(v, "capitalise")) notes.push("capital letters add nothing because their position is predictable");
  } else {
    const cut = (s: string) => (B(v, "unambiguous") ? s.replace(/[Il1O0|]/g, "") : s);
    const sets = [B(v, "lower") && "abcdefghijklmnopqrstuvwxyz", B(v, "upper") && "ABCDEFGHIJKLMNOPQRSTUVWXYZ", B(v, "digits") && "0123456789", B(v, "symbols") && "!#$%&()*+,-./:;<=>?@[]^_{|}~"].filter((x): x is string => !!x).map(cut);
    if (!sets.length) throw new ToolInputError("Turn on at least one kind of character.", "lower");
    const pool = sets.join(""), len = N(v, "length") ?? 20;
    // Redrawing whole passwords keeps every valid password equally likely.
    out = Array.from({ length: count }, () => { for (;;) { const p = Array.from({ length: len }, () => pool[randomInt(pool.length)]).join(""); if (sets.every((s) => [...p].some((c) => s.includes(c)))) return p; } });
    ent = log2(countWithAll(sets.map((s) => s.length), len));
    notes.push(`${len} characters chosen from ${pool.length}, with at least one of each kind`);
  }
  const tone = ent >= 75 ? "success" : ent >= 60 ? "info" : "warning";
  return { blocks: [text(count === 1 ? "Password" : "Passwords", out.join("\n")), { kind: "meter", label: "Strength", value: Math.min(ent, 128), max: 128, tone, caption: `${ent.toFixed(1)} bits: ${strengthWord(ent)}` }, kv("How this was worked out", [["Entropy", `${ent.toFixed(1)} bits`], ["Method", notes.join("; ")]]), ...(ent < 60 ? [notice("warning", "Consider something longer", "Aim for at least 75 bits where the password might be attacked offline, such as disk encryption or a password manager.")] : [])] };
};
let zx: { check(p: string, u?: string[]): { score: number; guessesLog10: number; feedback: { warning: string | null; suggestions: string[] }; sequence: { pattern: string; i: number; j: number }[] } } | undefined;
const strength: Run = async (v) => {
  if (!zx) {
    const [{ ZxcvbnFactory }, common, en] = await Promise.all([import("@zxcvbn-ts/core"), import("@zxcvbn-ts/language-common"), import("@zxcvbn-ts/language-en")]);
    zx = new ZxcvbnFactory({ dictionary: { ...common.dictionary, ...en.dictionary }, graphs: common.adjacencyGraphs, translations: en.translations, maxLength: 128 }) as unknown as NonNullable<typeof zx>;
  }
  const p = S(v, "password"), words = S(v, "context").split(/[,\s]+/).filter(Boolean), r = zx.check(p.slice(0, 128), words);
  const label = ["Very weak", "Weak", "Fair", "Strong", "Very strong"][r.score], g = 10 ** Math.min(r.guessesLog10, 300);
  const time = (rate: number) => { const s = g / 2 / rate; return s > 3.156e9 ? "Centuries" : s > 3.156e7 ? plural(Math.round(s / 3.156e7), "year") : duration0(s); };
  const name: Record<string, string> = { dictionary: "Common word, name or known password", spatial: "Keyboard pattern", repeat: "Repeated characters", sequence: "Sequence such as abc or 123", regex: "Recent year", date: "Date", bruteforce: "No pattern found", separator: "Separator" };
  return { blocks: [{ kind: "meter", label: "Strength", value: r.score + 1, max: 5, tone: r.score < 2 ? "critical" : r.score === 2 ? "warning" : "success", caption: label }, ...(r.feedback.warning ? [notice("warning", r.feedback.warning)] : []),
    ...(r.feedback.suggestions.length ? [checks("Suggestions", r.feedback.suggestions.map((s) => check("info", s.replace("Capitalize", "Capitalise"), "This would make the password harder to guess.")))] : []),
    kv("Average time to guess", [["Online, limited to 100 tries an hour", time(100 / 3600)], ["Online, no limit (10 a second)", time(10)], ["Stolen, slow hash (10,000 a second)", time(1e4)], ["Stolen, fast hash (10 billion a second)", time(1e10)]]),
    kv("Details", [["Length", p.length], ["Estimated guesses", `about 10^${r.guessesLog10.toFixed(1)}`]]), ...table("What an attacker would see", ["Characters", "Pattern"], r.sequence.map((s) => [`${s.i + 1}–${s.j + 1}`, name[s.pattern] ?? s.pattern])), ...(p.length > 128 ? [notice("info", "Only the first 128 characters were examined")] : [])] };
};
const when = (n: number) => { const d = new Date(n * 1000); return Number.isNaN(d.getTime()) ? "not a valid date" : d.toISOString(); };
const jwt: Run = (v) => {
  const tok = S(v, "input").trim().replace(/^(authorization:\s*)?bearer\s+/i, "").replace(/\s+/g, ""), p = tok.split(".");
  if (p.length !== 3 && p.length !== 5) throw new ToolInputError(`A token has three parts separated by dots (five if encrypted), but this has ${p.length}. Check that all of it was copied.`, "input");
  const part = (s: string, name: string): Record<string, unknown> => { let o: unknown; try { o = JSON.parse(utf8Decode(fromBase64(s)) ?? "?"); } catch { throw new ToolInputError(`The ${name} is not valid Base64URL-encoded JSON, so this is not a readable JWT.`, "input"); } if (!isObj(o)) throw new ToolInputError(`The ${name} is not a JSON object.`, "input"); return o; };
  const h = part(p[0], "header"), alg = str(h.alg), items: Check[] = [];
  const blocks: Block[] = [notice("warning", "The signature is not verified", "Anyone can create a token with any contents. Do not trust these claims until your application has verified the signature with the right key.")];
  if (/^none$/i.test(alg)) items.push(check("critical", "The token is unsigned (alg: none)", "Anyone can change it. Servers that accept it can be bypassed completely.", "Reject alg none and only allow the algorithms you use."));
  else if (!alg) items.push(check("critical", "No algorithm in the header", "Every token must state one."));
  else if (/^HS/.test(alg)) items.push(check("info", `${alg} uses a shared secret`, "Anyone who can verify the token can also create one, and a short secret can be guessed offline.", "Use a random secret of at least 32 bytes, or a public key algorithm."));
  else if (p.length === 3 && /^(RS|PS|ES|EdDSA|Ed25519|Ed448|ML-DSA)/.test(alg)) items.push(check("success", `${alg} uses a public key`, "Verifiers do not need the signing secret."));
  for (const k of ["jku", "x5u", "jwk", "x5c"]) if (k in h) items.push(check("warning", `The header supplies its own key (${k})`, "A server that trusts this could accept a token signed by an attacker.", "Take keys only from your own configuration."));
  if (typeof h.kid === "string" && /\.\.|\/|\\|'|;|\0/.test(h.kid)) items.push(check("warning", "Unusual characters in the key ID", "kid values have been used for path traversal and SQL injection.", "Check it against a fixed list of key IDs."));
  if ("crit" in h) items.push(check("info", "Critical extensions", "Verifiers must reject the token if they do not understand every entry in crit."));
  if (p.length === 5) return { blocks: [notice("info", "This is an encrypted token (JWE)", "Only its header can be read without the key."), checks("Findings", items), text("Header", JSON.stringify(h, null, 2), { language: "json" })] };
  const c = part(p[1], "payload"), now = Date.now() / 1000;
  if (alg.toLowerCase() !== "none" && !p[2]) items.push(check("critical", "The signature is missing", `The header says ${alg || "nothing"} but the signature is empty.`));
  if (alg.toLowerCase() === "none" && p[2]) items.push(check("warning", "Unsigned token with a signature part", "The header may have been changed to none."));
  if (typeof c.exp !== "number") items.push(check(c.exp === undefined ? "warning" : "critical", c.exp === undefined ? "The token never expires" : "The expiry is not a number", c.exp === undefined ? "There is no exp claim. If stolen, it may work forever." : "Verifiers may reject it or ignore it.", "Set a short expiry."));
  else {
    if (c.exp > 1e11) items.push(check("critical", "The expiry looks like milliseconds", "exp must be in seconds. This token would last for thousands of years.", "Divide the value by 1,000.")); else items.push(c.exp < now ? check("warning", "The token has expired", `It expired at ${when(c.exp)}.`) : check("success", "The token has not expired", `It expires at ${when(c.exp)}, in ${duration0(c.exp - now)}.`));
    const from = typeof c.iat === "number" ? c.iat : typeof c.nbf === "number" ? c.nbf : null; if (from !== null && c.exp - from > 86400 && c.exp < 1e11) items.push(check("info", "Long lifetime", `Valid for ${duration0(c.exp - from)} from issue.`, "Short-lived access tokens limit the damage of theft."));
  }
  if (typeof c.nbf === "number" && c.nbf > now) items.push(check("info", "Not valid yet", `It starts at ${when(c.nbf)}.`)); if (typeof c.iat === "number" && c.iat > now + 300) items.push(check("warning", "Issued in the future", "The clocks may differ, or the token is forged."));
  if (c.iss === undefined) items.push(check("info", "No issuer (iss)", "Verifiers cannot check who issued it.")); if (c.aud === undefined) items.push(check("info", "No audience (aud)", "A token for one service might be accepted by another.", "Set and check aud."));
  const hot = Object.keys(c).filter((k) => /pass(word|wd)|secret|private|card|cvv|ssn|national.?ins/i.test(k)); if (hot.length) items.push(check("critical", "Possibly sensitive claims", `${hot.join(", ")}. Token contents are readable by anyone who holds the token.`, "Remove them."));
  const NAMES: Record<string, string> = { iss: "Issuer", sub: "Subject", aud: "Audience", exp: "Expires", nbf: "Not before", iat: "Issued at", jti: "Token ID", azp: "Authorised party", scope: "Scope", nonce: "Nonce", auth_time: "Signed in at" };
  return { blocks: [...blocks, checks("Findings", items), ...table("Claims", ["Claim", "Meaning", "Value", "As a date"], Object.entries(c).map(([k, x]) => [k, NAMES[k] ?? "", typeof x === "string" ? clip(x, 1000) : cell(x), ["exp", "nbf", "iat", "auth_time"].includes(k) && typeof x === "number" ? when(x) : null])), text("Header", JSON.stringify(h, null, 2), { language: "json" }), text("Payload", JSON.stringify(c, null, 2), { language: "json" })] };
};
function parseHeaders(s: string): Map<string, string[]> {
  const m = new Map<string, string[]>(); let last = "";
  for (const l of lines(s)) { if (/^\s*$/.test(l) || /^HTTP\/[\d.]+\s/i.test(l)) continue; const k = /^:?([\w!#$%&'*+.^`|~-]+)\s*:\s?(.*)$/.exec(l); if (/^\s/.test(l) && last && !k) { const a = m.get(last)!; a[a.length - 1] += " " + l.trim(); } else if (k) { last = k[1].toLowerCase(); (m.get(last) ?? m.set(last, []).get(last)!).push(k[2].trim()); } }
  return m;
}
const headers: Run = (v) => {
  const h = parseHeaders(S(v, "input")), get = (k: string) => h.get(k)?.join(", "), items: Check[] = [];
  if (!h.size) throw new ToolInputError("No headers were found. Paste lines such as: strict-transport-security: max-age=31536000", "input");
  const hsts = get("strict-transport-security");
  if (!hsts) items.push(check("warning", "Strict-Transport-Security is missing", "Browsers may still use unencrypted HTTP on the first visit, which can be intercepted.", "strict-transport-security: max-age=31536000; includeSubDomains"));
  else { const a = +(/max-age\s*=\s*"?(\d+)/i.exec(hsts)?.[1] ?? NaN), pre = /preload/i.test(hsts); items.push(Number.isNaN(a) ? check("critical", "HSTS has no max-age", "Browsers ignore the header.", "Add max-age=31536000.") : a === 0 ? check("critical", "HSTS is turned off", "max-age=0 tells browsers to forget the protection.") : a < 15552000 ? check("warning", "HSTS lasts less than six months", `max-age is ${duration0(a)}.`, "Use max-age=31536000 once you are sure HTTPS works everywhere.") : check("success", "HSTS is set", hsts)); if (pre && (a < 31536000 || !/includesubdomains/i.test(hsts))) items.push(check("info", "Not eligible for the preload list", "Preload needs at least one year and includeSubDomains.")); }
  const csp = get("content-security-policy");
  if (csp) { const r = reviewCsp(csp).filter((x) => x.tone === "critical" || x.tone === "warning"); items.push(r.length ? check(r.some((x) => x.tone === "critical") ? "critical" : "warning", "Content-Security-Policy has weaknesses", r.map((x) => x.title).join("; "), "Paste the policy into the Content Security Policy reviewer for details.") : check("success", "Content-Security-Policy is set", "No common weaknesses were found.")); } else items.push(check("warning", "Content-Security-Policy is missing", h.has("content-security-policy-report-only") ? "Only a report-only policy is set, which blocks nothing." : "There is no second line of defence against cross-site scripting.", "Start with: default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"));
  const nos = get("x-content-type-options"); items.push(nos?.toLowerCase() === "nosniff" ? check("success", "X-Content-Type-Options is set", "Browsers will not guess file types.") : check("warning", nos ? "X-Content-Type-Options is not valid" : "X-Content-Type-Options is missing", "Browsers may treat an upload as a script.", "x-content-type-options: nosniff"));
  const xfo = get("x-frame-options"), fa = csp ? parseCsp(csp).dir.has("frame-ancestors") : false; items.push(fa || /^(deny|sameorigin)$/i.test(xfo ?? "") ? check("success", "Framing is restricted", fa ? "Set by frame-ancestors." : `X-Frame-Options: ${xfo}`) : check("warning", xfo ? "X-Frame-Options is not valid" : "Framing is not restricted", "Other sites can place this page in a frame and trick people into clicking.", "Add frame-ancestors 'none' to the CSP, or x-frame-options: DENY"));
  const rp = get("referrer-policy")?.split(",").at(-1)?.trim().toLowerCase(); items.push(!rp ? check("info", "Referrer-Policy is missing", "Current browsers default to strict-origin-when-cross-origin, but older ones send full addresses.", "referrer-policy: strict-origin-when-cross-origin") : /^(unsafe-url|no-referrer-when-downgrade|origin-when-cross-origin)$/.test(rp) ? check("warning", "Referrer-Policy shares too much", rp, "Use strict-origin-when-cross-origin or no-referrer.") : check("success", "Referrer-Policy is set", rp));
  if (!h.has("permissions-policy")) items.push(check("info", "Permissions-Policy is missing", "Features such as camera and location are left at browser defaults.", "permissions-policy: camera=(), microphone=(), geolocation=()"));
  if (!h.has("cross-origin-opener-policy")) items.push(check("info", "Cross-Origin-Opener-Policy is missing", "Other windows that opened this page keep a link to it.", "cross-origin-opener-policy: same-origin"));
  for (const k of ["server", "x-powered-by", "x-aspnet-version", "x-aspnetmvc-version", "x-generator"]) { const x = get(k); if (x && (k !== "server" || /\d/.test(x))) items.push(check("info", `${k} reveals software details`, x, "Remove it or hide the version.")); }
  const xx = get("x-xss-protection"); if (xx && !xx.startsWith("0")) items.push(check("info", "X-XSS-Protection is obsolete", "Browsers removed this feature, and it caused security problems in old ones.", "Remove it or set it to 0."));
  const ao = get("access-control-allow-origin"), cred = /true/i.test(get("access-control-allow-credentials") ?? ""); if (ao === "*") items.push(cred ? check("critical", "Invalid cross-origin setting", "* cannot be combined with credentials; browsers refuse it, and it suggests the origin check is wrong.", "Allow specific trusted origins.") : check("info", "Any site can read this response", "access-control-allow-origin is *. This is fine for public data only.")); else if (ao === "null") items.push(check("critical", "The null origin is allowed", "Sandboxed pages and local files can claim it.", "Allow specific trusted origins."));
  const ck = h.get("set-cookie"); if (ck) { const bad = ck.filter((c) => !/;\s*secure/i.test(c) || !/;\s*httponly/i.test(c)); items.push(bad.length ? check("warning", `${plural(bad.length, "cookie")} without Secure or HttpOnly`, bad.map((c) => c.split("=")[0]).slice(0, 10).join(", "), "Use the cookie attribute reviewer for details.") : check("success", "Cookies use Secure and HttpOnly", plural(ck.length, "cookie"))); if (!/no-store|private/i.test(get("cache-control") ?? "")) items.push(check("info", "A response that sets cookies may be cached", "Shared caches could hand one person's session to another.", "cache-control: no-store")); }
  const bad = items.filter((x) => x.tone === "critical").length, warn = items.filter((x) => x.tone === "warning").length;
  const shown = [...h].flatMap(([k, vs]) => vs.map((x): Cell[] => [k, /cookie|authorization/.test(k) ? x.replace(/=[^;]*/, "=[hidden]") : clip(x, 1000)]));
  return { blocks: [notice(bad ? "critical" : warn ? "warning" : "success", bad || warn ? `${plural(bad, "serious problem")}, ${plural(warn, "warning")}` : "No significant problems found"), checks("Review", items), ...table("Headers", ["Name", "Value"], shown)] };
};
const cookies: Run = (v) => {
  const ls = lines(S(v, "input")).map((l) => l.replace(/^\s*(set-)?cookie\s*:\s*/i, "").trim()).filter(Boolean).slice(0, 500), blocks: Block[] = [], rows: Cell[][] = [];
  const all = ls.map((l) => {
    const [first, ...at] = l.split(";").map((x) => x.trim()), eq = first.indexOf("="); if (eq < 1) throw new ToolInputError(`"${clip(first, 30)}" is not a cookie. Each line should look like: Set-Cookie: name=value; Secure; HttpOnly`, "input");
    const a = new Map(at.filter(Boolean).map((x) => { const i = x.indexOf("="); return i < 0 ? [x.toLowerCase(), ""] : [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()]; })); return { name: first.slice(0, eq), value: first.slice(eq + 1), a };
  });
  for (const { name, value, a } of all) {
    const items: Check[] = [], sec = a.has("secure"), ss = a.get("samesite")?.toLowerCase(), auth = /sess|sid|auth|token|jwt|login|remember|csrf|xsrf|^id$|-id$/i.test(name) || /^eyJ/.test(value), csrf = /csrf|xsrf/i.test(name);
    if (!sec) items.push(check(auth ? "critical" : "warning", "Secure is missing", "The cookie can be sent over unencrypted HTTP.", "Add Secure.")); if (!a.has("httponly")) items.push(csrf ? check("info", "HttpOnly is not set", "This may be needed if a script reads the anti-forgery token.") : check(auth ? "critical" : "warning", "HttpOnly is missing", "Scripts can read the cookie, so cross-site scripting could steal it.", "Add HttpOnly unless a script needs it."));
    if (!ss) items.push(check("warning", "SameSite is missing", "Chrome treats this as Lax, but other browsers differ.", "Set SameSite=Lax or Strict.")); else if (ss === "none") items.push(sec ? check("info", "Sent with requests from other sites", "SameSite=None allows cross-site use, so other protection against forged requests is needed.") : check("critical", "SameSite=None without Secure", "Browsers reject this cookie.", "Add Secure.")); else if (!/^(lax|strict)$/.test(ss)) items.push(check("warning", `SameSite=${clip(ss, 20)} is not valid`, "Use Strict, Lax or None."));
    if (/^__Host-/i.test(name) && (!sec || a.has("domain") || a.get("path") !== "/")) items.push(check("critical", "__Host- rules are broken", "It needs Secure, Path=/ and no Domain. Browsers reject this cookie.")); else if (/^__Secure-/i.test(name) && !sec) items.push(check("critical", "__Secure- needs Secure", "Browsers reject this cookie."));
    if (a.has("domain")) items.push(check("info", "Shared with subdomains", `Domain=${a.get("domain")} sends the cookie to every subdomain.`, "Leave Domain out unless subdomains need it."));
    const exp = a.get("expires"), life = a.has("max-age") ? +a.get("max-age")! : exp ? (Date.parse(exp) - Date.now()) / 1000 : null;
    if (life !== null && Number.isNaN(life)) items.push(check("warning", "The expiry could not be read", "Check Max-Age or Expires.")); else if (life !== null && life > 34560000) items.push(check("info", "Very long lifetime", `${duration0(life)}. Chrome limits cookies to 400 days.`)); else if (life !== null && life > 2592000 && auth && !csrf) items.push(check("warning", "Long-lived session", `Lasts ${duration0(life)}.`, "Use a shorter life for sign-in cookies."));
    if (value.length + name.length > 4096) items.push(check("warning", "The cookie is too large", "Browsers may drop cookies over 4,096 bytes."));
    if (!items.some((x) => x.tone !== "info")) items.push(check("success", "Good protection", "Secure, HttpOnly and SameSite are set."));
    rows.push([name, `[hidden, ${value.length} characters]`, sec, a.has("httponly"), ss ?? null, a.get("domain") ?? null, a.get("path") ?? null, life === null ? "Session" : Number.isNaN(life) ? "Unknown" : life <= 0 ? "Deleted" : duration0(life)]);
    if (blocks.length < 100) blocks.push(checks(name, items));
  }
  return { blocks: [...table("Cookies", ["Name", "Value", "Secure", "HttpOnly", "SameSite", "Domain", "Path", "Lifetime"], rows), ...blocks] };
};
const csp: Run = (v) => {
  const s = S(v, "input").trim().replace(/\s*\r?\n\s*/g, " "), { dir } = parseCsp(s);
  if (!looksCsp(dir)) throw new ToolInputError("No policy directives were recognised. A policy looks like: default-src 'self'; object-src 'none'", "input");
  return { blocks: [...(/^content-security-policy-report-only/i.test(s) ? [notice("warning", "This policy only reports", "Report-only policies do not block anything.")] : []), checks("Findings", reviewCsp(s)), ...table("Directives", ["Directive", "Allowed sources"], [...dir].map(([k, x]) => [k, x.join(" ") || "(no value)"]))] };
};
const certificate: Run = async (v) => (await import("./certificate")).inspectCertificates(v);
export const runs: Record<string, Run> = { sha256: hasher("SHA-256"), sha512: hasher("SHA-512"), "file-integrity": integrity, "password-generator": generator, "password-strength": strength, jwt, certificate, "security-headers": headers, cookies, csp };
