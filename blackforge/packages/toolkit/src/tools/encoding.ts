import { ToolInputError, type Block, type Cell, type ToolResult, type Values } from "../types";
import { fromBase64, fromHex, hexDump, toBase64, toHex, utf8, utf8Decode } from "../lib/bytes";
import { detectDelimiter, isFormula, parseCsv, toCsv } from "../lib/csv";
import { B, S, bars, check, checks, clip, formatBytes, inc, isObj, kv, notice, parseJson, plural, table, text } from "../lib/util";
type Run = (v: Values) => ToolResult | Promise<ToolResult>;

function decoded(b: Uint8Array): Block[] {
  const s = utf8Decode(b);
  if (s !== null && !/[\0-\x08\x0e-\x1a]/.test(s)) return [text("Decoded text", s, { filename: "decoded.txt" }), kv("Details", [["Size", formatBytes(b.length)], ["Hexadecimal", clip(toHex(b.subarray(0, 100), " "), 300)]])];
  return [notice("info", "The decoded data is not plain text", "It may be a file, compressed data or encrypted data. The first 512 bytes are shown below."), text("Hex dump", hexDump(b)), kv("Details", [["Size", formatBytes(b.length)]])];
}
const lone = (s: string): Block[] => (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s) ? [notice("warning", "The text contains broken characters", "Unpaired surrogates cannot be encoded and were replaced with U+FFFD.")] : []);

const base64: Run = (v) => {
  const s = S(v, "input");
  if (S(v, "mode") === "decode") return { blocks: decoded(fromBase64(s)) };
  const b = utf8(s), out = toBase64(b, S(v, "variant") === "url", B(v, "padding"));
  return { blocks: [text("Base64", out, { filename: "encoded.txt" }), kv("Details", [["Input size", formatBytes(b.length)], ["Output size", formatBytes(out.length)]]), ...lone(s)] };
};
function urlParts(s: string): Block[] {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s.trim())) return [];
  let u: URL; try { u = new URL(s.trim()); } catch { return []; }
  const items = [];
  if (u.username || u.password) items.push(check("warning", "The address contains a user name", "Text before @ can disguise the real host. The browser would connect to " + u.hostname + ".", "Check the host name below."));
  if (u.hostname.includes("xn--")) items.push(check("warning", "Internationalised host name", "The host uses non-Latin characters, which can imitate a familiar domain.", "Compare it with the address you expect."));
  const nested = [...u.searchParams].filter(([, x]) => /^(https?:)?\/\//i.test(x));
  if (nested.length) items.push(check("info", "A parameter contains another address", `${nested.map(([k]) => k).join(", ")} may be used as a redirect.`, "Confirm that the destination is allowed."));
  return [
    kv("Address parts", [["Scheme", u.protocol.replace(":", "")], ["Host", u.hostname], ["Port", u.port || "default"], ["Path", u.pathname], ["Fragment", u.hash.slice(1) || "none"]]),
    ...([...u.searchParams].length ? table("Query parameters", ["Name", "Value"], [...u.searchParams].map(([a, b]) => [a, b]), {}, 500) : []),
    ...(items.length ? [checks("Things to notice", items)] : []),
  ];
}
const url: Run = (v) => {
  const s = S(v, "input"), scope = S(v, "scope"), enc = S(v, "mode") === "encode";
  let out: string;
  if (enc) {
    try { out = scope === "uri" ? encodeURI(s) : encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()); }
    catch { throw new ToolInputError("The text contains a broken character (half of a surrogate pair). Remove it and try again.", "input"); }
    if (scope === "form") out = out.replace(/%20/g, "+");
  } else {
    const bad = /%(?![0-9a-f]{2})/i.exec(s);
    if (bad) throw new ToolInputError(`Character ${bad.index + 1}: % must be followed by two hexadecimal digits. Write a literal percent sign as %25.`, "input");
    try { out = scope === "uri" ? decodeURI(s) : decodeURIComponent(scope === "form" ? s.replace(/\+/g, " ") : s); }
    catch { throw new ToolInputError("The percent-encoded bytes are not valid UTF-8, so they cannot be shown as text.", "input"); }
  }
  return { blocks: [text(enc ? "Encoded" : "Decoded", out), ...(!enc && /%[0-9a-f]{2}/i.test(out) && scope !== "uri" ? [notice("info", "The result still contains percent-encoding", "It may have been encoded twice, which is sometimes used to slip past filters. Decode it again to check.")] : []), ...urlParts(s)] };
};

const LATIN = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
const NAMED = "quot 22 amp 26 lt 3C gt 3E apos 27 OElig 152 oelig 153 Scaron 160 scaron 161 Yuml 178 fnof 192 circ 2C6 tilde 2DC Alpha 391 Beta 392 Gamma 393 Delta 394 Epsilon 395 Zeta 396 Eta 397 Theta 398 Iota 399 Kappa 39A Lambda 39B Mu 39C Nu 39D Xi 39E Omicron 39F Pi 3A0 Rho 3A1 Sigma 3A3 Tau 3A4 Upsilon 3A5 Phi 3A6 Chi 3A7 Psi 3A8 Omega 3A9 alpha 3B1 beta 3B2 gamma 3B3 delta 3B4 epsilon 3B5 zeta 3B6 eta 3B7 theta 3B8 iota 3B9 kappa 3BA lambda 3BB mu 3BC nu 3BD xi 3BE omicron 3BF pi 3C0 rho 3C1 sigmaf 3C2 sigma 3C3 tau 3C4 upsilon 3C5 phi 3C6 chi 3C7 psi 3C8 omega 3C9 thetasym 3D1 upsih 3D2 piv 3D6 ensp 2002 emsp 2003 thinsp 2009 zwnj 200C zwj 200D lrm 200E rlm 200F ndash 2013 mdash 2014 lsquo 2018 rsquo 2019 sbquo 201A ldquo 201C rdquo 201D bdquo 201E dagger 2020 Dagger 2021 bull 2022 hellip 2026 permil 2030 prime 2032 Prime 2033 lsaquo 2039 rsaquo 203A oline 203E frasl 2044 euro 20AC image 2111 weierp 2118 real 211C trade 2122 alefsym 2135 larr 2190 uarr 2191 rarr 2192 darr 2193 harr 2194 crarr 21B5 lArr 21D0 uArr 21D1 rArr 21D2 dArr 21D3 hArr 21D4 forall 2200 part 2202 exist 2203 empty 2205 nabla 2207 isin 2208 notin 2209 ni 220B prod 220F sum 2211 minus 2212 lowast 2217 radic 221A prop 221D infin 221E ang 2220 and 2227 or 2228 cap 2229 cup 222A int 222B there4 2234 sim 223C cong 2245 asymp 2248 ne 2260 equiv 2261 le 2264 ge 2265 sub 2282 sup 2283 nsub 2284 sube 2286 supe 2287 oplus 2295 otimes 2297 perp 22A5 sdot 22C5 lceil 2308 rceil 2309 lfloor 230A rfloor 230B lang 2329 rang 232A loz 25CA spades 2660 clubs 2663 hearts 2665 diams 2666".split(" ");
const ENTITY = new Map<string, string>(LATIN.map((n, i) => [n, String.fromCharCode(160 + i)]));
for (let i = 0; i < NAMED.length; i += 2) ENTITY.set(NAMED[i], String.fromCharCode(parseInt(NAMED[i + 1], 16)));
const REV = new Map([...ENTITY].map(([k, c]) => [c, k]));
const C1 = [0x20ac, 0, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0, 0x17d, 0, 0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0, 0x17e, 0x178];
const htmlEntities: Run = (v) => {
  const s = S(v, "input");
  if (S(v, "mode") === "encode") {
    let n = 0;
    const out = s.replace(B(v, "nonAscii") ? /[&<>"']|[^\0-\x7f]/gu : /[&<>"']/g, (c) => { n++; return c === "'" ? "&#39;" : REV.has(c) ? `&${REV.get(c)};` : `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`; });
    return { blocks: [text("Encoded", out), kv("Details", [["Characters replaced", n]])] };
  }
  const unknown = new Set<string>(); let n = 0;
  const out = s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (name) { const c = ENTITY.get(name); if (c === undefined) { unknown.add(all); return all; } n++; return c; }
    n++;
    let cp = hex ? parseInt(hex, 16) : parseInt(dec!, 10);
    if (cp >= 0x80 && cp < 0xa0) cp = C1[cp - 0x80] || cp;
    return cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000) ? "\uFFFD" : String.fromCodePoint(cp);
  });
  return { blocks: [text("Decoded", out), kv("Details", [["Entities replaced", n]]), ...(unknown.size ? [notice("warning", "Some entities were not recognised and were left unchanged", [...unknown].slice(0, 20).join(" "))] : [])] };
};

const HIDDEN: Record<number, string> = { 0xad: "Soft hyphen", 0x34f: "Combining grapheme joiner", 0x61c: "Arabic letter mark", 0x115f: "Hangul filler", 0x1160: "Hangul filler", 0x180e: "Mongolian vowel separator", 0x200b: "Zero-width space", 0x200c: "Zero-width non-joiner", 0x200d: "Zero-width joiner", 0x200e: "Left-to-right mark", 0x200f: "Right-to-left mark", 0x2060: "Word joiner", 0x2061: "Invisible function application", 0x2062: "Invisible times", 0x2063: "Invisible separator", 0x2064: "Invisible plus", 0x3164: "Hangul filler", 0xfeff: "Zero-width no-break space (byte order mark)", 0xffa0: "Half-width Hangul filler" };
const BIDI: Record<number, string> = { 0x202a: "Left-to-right embedding", 0x202b: "Right-to-left embedding", 0x202c: "Pop directional formatting", 0x202d: "Left-to-right override", 0x202e: "Right-to-left override", 0x2066: "Left-to-right isolate", 0x2067: "Right-to-left isolate", 0x2068: "First strong isolate", 0x2069: "Pop directional isolate" };
const pair = (a: string, b: string) => [...a].map((c, i) => [c, b[i]] as const);
const LOOK = new Map<string, string>([...pair("асԁеһіјӏорԛѕԝхуүАВСЕНІЈКМОРЅТХУ", "acdehijlopqswxyyABCEHIJKMOPSTXY"), ...pair("αικνορτυχΑΒΕΖΗΙΚΜΝΟΡΤΥΧ", "aikvoptuxABEZHIKMNOPTYX"), ...pair("ıɑɡℓ", "iagl")]);
const lookalike = (c: string) => { const cp = c.codePointAt(0)!; return cp > 0xff00 && cp < 0xff5f ? String.fromCharCode(cp - 0xfee0) : LOOK.get(c); };
const SCRIPTS = ["Latin", "Cyrillic", "Greek", "Han", "Hiragana", "Katakana", "Hangul", "Arabic", "Hebrew", "Thai", "Devanagari", "Armenian", "Georgian", "Cherokee", "Common", "Inherited"].map((n) => [n, new RegExp(`^\\p{Script=${n}}$`, "u")] as const);
const KINDS: [RegExp, string][] = [[/^\p{L}$/u, "Letter"], [/^\p{N}$/u, "Number"], [/^\p{P}$/u, "Punctuation"], [/^\p{S}$/u, "Symbol"], [/^\p{Z}$/u, "Space"], [/^\p{M}$/u, "Combining mark"], [/^\p{Cc}$/u, "Control"], [/^\p{Cf}$/u, "Format"], [/^\p{Co}$/u, "Private use"]];
const unicode: Run = (v) => {
  const s = S(v, "input"), chars = [...s];
  const script = (c: string) => SCRIPTS.find(([, r]) => r.test(c))?.[0] ?? "Other";
  const found = { hidden: new Map<string, number>(), bidi: new Map<string, number>(), look: new Map<string, number>() };
  let tags = "", clean = "";
  const rows: Cell[][] = [];
  chars.forEach((c, i) => {
    const cp = c.codePointAt(0)!; let flag = "";
    if (cp >= 0xe0000 && cp <= 0xe007f) { flag = "Hidden tag character"; inc(found.hidden, flag); if (cp > 0xe001f && cp < 0xe007f) tags += String.fromCharCode(cp - 0xe0000); }
    else if (HIDDEN[cp]) { flag = HIDDEN[cp]; inc(found.hidden, flag); }
    else if (BIDI[cp]) { flag = BIDI[cp]; inc(found.bidi, flag); }
    else { clean += c; const l = lookalike(c); if (l) { flag = `Looks like ${l}`; inc(found.look, `${c} (looks like ${l})`); } }
    if (i < 2000) rows.push([i + 1, /[\p{C}\p{Z}]/u.test(c) ? "" : c, `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`, KINDS.find(([r]) => r.test(c))?.[1] ?? "Other", script(c), toHex(utf8(c), " "), flag]);
  });
  const list = (m: Map<string, number>) => [...m].slice(0, 15).map(([k, n]) => `${k} × ${n}`).join("; ");
  const mixed = [...new Set(s.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].filter((w) => { const sc = new Set([...w].map(script).filter((x) => x !== "Common" && x !== "Inherited")); return sc.has("Latin") && (sc.has("Cyrillic") || sc.has("Greek") || sc.has("Cherokee") || sc.has("Armenian")); });
  const items = [];
  if (found.bidi.size) items.push(check("critical", "Direction-changing characters", `${list(found.bidi)}. These can make text display in a different order from how it is stored, for example to disguise a file extension or source code.`, "Use the text without hidden characters and treat the source with suspicion."));
  if (mixed.length) items.push(check("critical", "Words that mix alphabets", `${mixed.slice(0, 10).join(", ")}. This is a common way to imitate a trusted name.`, "Type the name yourself rather than copying it."));
  if (tags) items.push(check("critical", "Hidden message in tag characters", `Invisible characters spell: ${clip(tags, 300)}`, "Remove them before passing the text to any system."));
  if (found.hidden.size) items.push(check("warning", "Invisible characters", `${list(found.hidden)}. Joiners are normal in emoji and some languages; elsewhere they can hide or watermark text.`, "Use the text without hidden characters."));
  if (found.look.size && !mixed.length) items.push(check("info", "Characters that resemble Latin letters", `${list(found.look)}. This is normal in Greek or Cyrillic text.`));
  if (!items.length) items.push(check("success", "Nothing suspicious found", "No hidden, direction-changing or look-alike characters were detected."));
  const counts = new Map<string, number>(); chars.forEach((c) => inc(counts, script(c)));
  return { blocks: [checks("Findings", items), kv("Summary", [["Code points", chars.length], ["UTF-8 bytes", utf8(s).length], ["UTF-16 units", s.length], ["Changes under NFC", s !== s.normalize("NFC")], ["Changes under NFKC", s !== s.normalize("NFKC")]]), ...(clean !== s ? [text("Text without hidden characters", clean)] : []), bars("Scripts", counts), ...table("Characters", ["#", "Character", "Code point", "Kind", "Script", "UTF-8", "Flag"], rows, { filename: "characters.csv" }, 2000), ...(chars.length > 2000 ? [notice("info", `Only the first 2,000 of ${chars.length} characters are listed. All of them were checked.`)] : [])] };
};

const hex: Run = (v) => {
  const s = S(v, "input");
  if (S(v, "mode") === "decode") return { blocks: decoded(fromHex(s)) };
  const b = utf8(s), sep = S(v, "separator");
  let out = sep === "0x" ? Array.from(b, (x) => "0x" + x.toString(16).padStart(2, "0")).join(" ") : toHex(b, sep === "space" ? " " : sep === "colon" ? ":" : "");
  if (B(v, "upper")) out = out.toUpperCase().replace(/0X/g, "0x");
  return { blocks: [text("Hexadecimal", out), text("Hex dump", hexDump(b, 4096)), ...(b.length > 4096 ? [notice("info", "The hex dump shows the first 4,096 bytes. The hexadecimal text above is complete.")] : []), ...lone(s)] };
};
const binary: Run = (v) => {
  const s = S(v, "input"), mode = S(v, "mode");
  if (mode === "text-bin") return { blocks: [text("Binary", Array.from(utf8(s), (b) => b.toString(2).padStart(8, "0")).join(" "))] };
  if (mode === "dec-bin") {
    const t = s.replace(/[\s,_]/g, "");
    if (!/^\d{1,10000}$/.test(t)) throw new ToolInputError("Enter one whole number of 0 or more, using digits only (up to 10,000 digits).", "input");
    const n = BigInt(t); return { blocks: [text("Binary", n.toString(2)), kv("Other bases", [["Hexadecimal", clip(n.toString(16).toUpperCase(), 500)], ["Octal", clip(n.toString(8), 500)], ["Bits needed", n.toString(2).length]])] };
  }
  const t = s.replace(/0b/gi, " ").replace(/[\s,_]+/g, "");
  const bad = t.match(/[^01]/); if (bad) throw new ToolInputError(`"${bad[0]}" is not a binary digit. Use only 0 and 1.`, "input");
  if (!t) throw new ToolInputError("Enter some binary digits.", "input");
  if (mode === "bin-dec") { if (t.length > 33000) throw new ToolInputError("The number is too long. Enter up to 33,000 binary digits.", "input"); const n = BigInt("0b" + t); return { blocks: [text("Decimal", n.toString()), kv("Other bases", [["Hexadecimal", clip(n.toString(16).toUpperCase(), 500)]])] }; }
  if (t.length % 8) throw new ToolInputError(`Text needs groups of 8 bits, but there are ${t.length} bits. Add leading zeros to the short group, or convert to a number instead.`, "input");
  return { blocks: decoded(Uint8Array.from({ length: t.length / 8 }, (_, i) => parseInt(t.slice(i * 8, i * 8 + 8), 2))) };
};
const CTRL = "NUL SOH STX ETX EOT ENQ ACK BEL BS TAB LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US SPACE".split(" ");
const ascii: Run = (v) => {
  const s = S(v, "input"), base = +S(v, "base");
  const name = (c: number) => (c < 33 ? CTRL[c] : c === 127 ? "DEL" : String.fromCharCode(c));
  let codes: number[];
  if (S(v, "mode") === "encode") {
    const i = s.search(/[^\0-\x7f]/);
    if (i >= 0) throw new ToolInputError(`"${String.fromCodePoint(s.codePointAt(i)!)}" at position ${i + 1} is not an ASCII character. Remove it, or use the Unicode inspector.`, "input");
    codes = Array.from(s, (c) => c.charCodeAt(0));
  } else {
    const re = base === 16 ? /^(0x)?[0-9a-f]+$/i : base === 8 ? /^[0-7]+$/ : /^\d+$/;
    codes = s.trim().split(/[\s,;]+/).map((t) => { const n = re.test(t) ? parseInt(t, base) : NaN; if (!(n >= 0 && n < 128)) throw new ToolInputError(`"${t}" is not an ASCII code in the chosen base. Codes run from 0 to 127 in decimal.`, "input"); return n; });
  }
  const pad = (c: number) => (base === 16 ? c.toString(16).toUpperCase().padStart(2, "0") : base === 8 ? c.toString(8).padStart(3, "0") : String(c));
  return { blocks: [S(v, "mode") === "encode" ? text("Codes", codes.map(pad).join(" ")) : text("Text", String.fromCharCode(...codes.slice(0, 50000))), ...table("Characters", ["Character", "Decimal", "Hex", "Octal"], codes.map((c) => [name(c), c, c.toString(16).toUpperCase().padStart(2, "0"), c.toString(8).padStart(3, "0")]), {}, 500), ...(codes.length > 50000 && S(v, "mode") !== "encode" ? [notice("info", "Output stops at 50,000 characters.")] : [])] };
};

function parseColour(raw: string): { rgb: number[]; alpha: number } {
  const s = raw.trim().toLowerCase();
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) { const h = m[1].length < 5 ? [...m[1]].map((c) => c + c).join("") : m[1]; const n = h.match(/../g)!.map((x) => parseInt(x, 16)); return { rgb: n.slice(0, 3), alpha: n.length > 3 ? n[3] / 255 : 1 }; }
  const num = "(-?[\\d.]+)", sep = "[\\s,]+", al = "(?:\\s*[,/]\\s*([\\d.]+)(%?))?";
  const alpha = (a?: string, p?: string) => (a === undefined ? 1 : Math.min(1, +a / (p ? 100 : 1)));
  m = new RegExp(`^(?:rgba?\\()?\\s*${num}(%?)${sep}${num}%?${sep}${num}%?${al}\\s*\\)?$`).exec(s);
  if (m) { const k = m[2] ? 2.55 : 1, rgb = [+m[1], +m[3], +m[4]].map((x) => Math.round(x * k)); if (rgb.every((x) => x >= 0 && x <= 255)) return { rgb, alpha: alpha(m[5], m[6]) }; throw new ToolInputError("Each RGB value must be between 0 and 255.", "input"); }
  m = new RegExp(`^hsla?\\(\\s*${num}(?:deg)?${sep}${num}%${sep}${num}%${al}\\s*\\)$`).exec(s);
  if (m && +m[2] <= 100 && +m[3] <= 100 && +m[2] >= 0 && +m[3] >= 0) {
    const h = ((+m[1] % 360) + 360) % 360, sa = +m[2] / 100, l = +m[3] / 100, a = sa * Math.min(l, 1 - l);
    const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return { rgb: [f(0), f(8), f(4)], alpha: alpha(m[4], m[5]) };
  }
  throw new ToolInputError("That colour was not understood. Try #00D9FF, rgb(0, 217, 255) or hsl(189, 100%, 50%).", "input");
}
const colour: Run = (v) => {
  const { rgb: [r, g, b], alpha } = parseColour(S(v, "input"));
  const h6 = "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
  const [R, G, Bl] = [r / 255, g / 255, b / 255], mx = Math.max(R, G, Bl), mn = Math.min(R, G, Bl), d = mx - mn, l = (mx + mn) / 2;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const hue = d === 0 ? 0 : 60 * (mx === R ? ((G - Bl) / d + 6) % 6 : mx === G ? (Bl - R) / d + 2 : (R - G) / d + 4);
  const lin = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  const lum = 0.2126 * lin(R) + 0.7152 * lin(G) + 0.0722 * lin(Bl);
  const black = (lum + 0.05) / 0.05, white = 1.05 / (lum + 0.05);
  // Truncate, never round up: 4.499 must not be shown as passing 4.5.
  const cr = (x: number) => (Math.floor(x * 100) / 100).toFixed(2) + ":1";
  const level = (x: number) => (x >= 7 ? "AAA for all text" : x >= 4.5 ? "AA for all text" : x >= 3 ? "AA for large text only" : "Fails for text");
  return { blocks: [{ kind: "swatch", label: h6, hex: h6 }, kv("Values", [["HEX", h6], ["RGB", `rgb(${r}, ${g}, ${b})`], ["HSL", `hsl(${Math.round(hue)}, ${Math.round(sat * 100)}%, ${Math.round(l * 100)}%)`], ...(alpha < 1 ? [["Opacity", `${Math.round(alpha * 100)}%`] as [string, string]] : []), ["Relative luminance", lum.toFixed(4)]]), kv("Contrast (WCAG 2)", [["Against black", cr(black), level(black)], ["Against white", cr(white), level(white)], ["Better text colour", black >= white ? "Black" : "White"]])] };
};

const csvJson: Run = (v) => {
  const s = S(v, "input"), d = S(v, "delimiter") === "auto" ? detectDelimiter(s) : S(v, "delimiter");
  const { rows, truncated } = parseCsv(s, d, 50001);
  const hasHead = B(v, "header");
  if (hasHead && rows.length < 2) throw new ToolInputError("There is a heading row but no data. Add rows, or turn off \"First row has headings\".", "input");
  const conv = (x: string) => (!B(v, "types") ? x : x === "" ? null : x === "true" ? true : x === "false" ? false : /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(x) && String(Number(x)) === x ? Number(x) : x);
  const notes: Block[] = [];
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const ragged = rows.flatMap((r, i) => (r.length !== rows[0].length ? [i + 1] : []));
  if (ragged.length) notes.push(notice("warning", `${plural(ragged.length, "row")} did not have ${plural(rows[0].length, "column")}`, `First affected rows: ${ragged.slice(0, 10).join(", ")}. Missing cells are ${B(v, "types") ? "null" : "empty"}; extra cells were kept under column names.`));
  let data: unknown[];
  let keys: string[] = [];
  if (hasHead) {
    const used = new Set<string>();
    keys = Array.from({ length: width }, (_, i) => { const base = rows[0][i]?.trim() || `column_${i + 1}`; let k = base; for (let n = 2; used.has(k); n++) k = `${base}_${n}`; if (k !== base) notes.push(notice("warning", `Two columns are called "${base}"`, `The second was renamed to "${k}".`)); used.add(k); return k; });
    data = rows.slice(1).map((r) => { const o = Object.create(null) as Record<string, unknown>; keys.forEach((k, i) => { if (i < rows[0].length || i < r.length) o[k] = conv(r[i] ?? ""); }); return o; });
  } else data = rows.map((r) => r.map(conv));
  if (truncated || data.length > 50000) { data = data.slice(0, 50000); notes.push(notice("warning", "Only the first 50,000 rows were converted")); }
  return { blocks: [text("JSON", JSON.stringify(data, null, 2), { language: "json", filename: "data.json" }), kv("Details", [["Rows", data.length], ["Columns", width], ["Delimiter", ({ ",": "Comma", ";": "Semicolon", "\t": "Tab", "|": "Pipe" } as Record<string, string>)[d]]]), ...notes] };
};
const jsonCsv: Run = (v) => {
  let data = parseJson(S(v, "input"));
  if (isObj(data)) { const arrays = Object.values(data).filter((x) => Array.isArray(x) && x.some(isObj)); data = arrays.length === 1 ? arrays[0] : [data]; }
  if (!Array.isArray(data) || !data.length) throw new ToolInputError("Provide a JSON array of objects, for example [{\"name\":\"web-01\"}].", "input");
  const total = data.length; const rows = data.slice(0, 50000);
  const flat = (o: Record<string, unknown>, p = "", out = new Map<string, unknown>(), depth = 0) => { for (const [k, x] of Object.entries(o)) isObj(x) && depth < 10 && Object.keys(x).length ? flat(x, `${p}${k}.`, out, depth + 1) : out.set(p + k, x); return out; };
  const recs = rows.map((r) => (isObj(r) ? flat(r) : Array.isArray(r) ? new Map(r.map((x, i) => [`column_${i + 1}`, x])) : new Map([["value", r]])));
  const cols = new Set<string>(); recs.forEach((r) => r.forEach((_, k) => cols.add(k)));
  if (cols.size > 1000) throw new ToolInputError(`The data would need ${cols.size} columns. The limit is 1,000.`, "input");
  const names = [...cols], safe = B(v, "neutralise"), d = S(v, "delimiter");
  const body = recs.map((r) => names.map((n) => r.get(n)));
  let risky = 0; for (const r of [names, ...body]) for (const c of r) if (typeof c === "string" && isFormula(c)) risky++;
  return { blocks: [text("CSV", toCsv([names, ...body], d, safe), { filename: "data.csv", language: "csv" }),
    ...(risky ? [safe ? notice("success", `${plural(risky, "cell")} could have run as a formula and ${risky === 1 ? "was" : "were"} neutralised`) : notice("warning", `${plural(risky, "cell")} may run as a formula in a spreadsheet`, "Turn on formula protection before sharing this file.")] : []),
    ...table("Preview", names, body.slice(0, 20).map((r) => r.map((c) => (typeof c === "number" || typeof c === "boolean" ? c : c === null || c === undefined ? null : typeof c === "string" ? (safe && isFormula(c) ? "'" + c : c) : JSON.stringify(c)))), {}),
    ...(total > 50000 ? [notice("warning", "Only the first 50,000 records were converted")] : [])] };
};
export const runs: Record<string, Run> = { base64, "url-encode": url, "html-entities": htmlEntities, "unicode-inspector": unicode, hex, binary, ascii, colour, "csv-to-json": csvJson, "json-to-csv": jsonCsv };
