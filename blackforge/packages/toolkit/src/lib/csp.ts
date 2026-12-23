import { check, type Check } from "./util";
const KNOWN = new Set("default-src script-src script-src-elem script-src-attr style-src style-src-elem style-src-attr img-src font-src connect-src media-src object-src frame-src child-src worker-src manifest-src fenced-frame-src base-uri sandbox form-action frame-ancestors report-uri report-to upgrade-insecure-requests require-trusted-types-for trusted-types webrtc block-all-mixed-content plugin-types prefetch-src navigate-to require-sri-for".split(" "));
const DEPRECATED = new Set("block-all-mixed-content plugin-types prefetch-src navigate-to require-sri-for report-uri".split(" "));
export const parseCsp = (s: string) => {
  const dir = new Map<string, string[]>(), dup: string[] = [];
  for (const part of s.replace(/^\s*content-security-policy(-report-only)?\s*:\s*/i, "").split(";")) {
    const [n, ...v] = part.trim().split(/\s+/); if (!n) continue; const k = n.toLowerCase();
    if (dir.has(k)) dup.push(k); else dir.set(k, v);
  }
  return { dir, dup };
};
export const looksCsp = (dir: Map<string, string[]>) => [...dir.keys()].some((k) => KNOWN.has(k));
export function reviewCsp(s: string): Check[] {
  const { dir, dup } = parseCsp(s), out: Check[] = [];
  const script = dir.get("script-src") ?? dir.get("default-src"), low = (script ?? []).map((x) => x.toLowerCase());
  const nonce = low.some((x) => /^'(nonce-|sha(256|384|512)-)/.test(x)), strict = low.includes("'strict-dynamic'");
  for (const k of dir.keys()) if (!KNOWN.has(k)) out.push(check("warning", `Unknown directive: ${k}`, "Browsers ignore it, so it gives no protection.", "Check the spelling and that directives are separated by semicolons."));
  for (const k of dir.keys()) if (DEPRECATED.has(k)) out.push(check("info", `${k} is deprecated`, k === "report-uri" ? "Still widely supported, but report-to is the replacement." : "Current browsers ignore it.", k === "report-uri" ? "Send both during the changeover." : "Remove it."));
  if (dup.length) out.push(check("warning", `Repeated directive: ${[...new Set(dup)].join(", ")}`, "Browsers use only the first one.", "Merge them."));
  for (const [k, v] of dir) { const bare = v.filter((x) => /^(self|none|unsafe-inline|unsafe-eval|strict-dynamic|nonce-.+|sha(256|384|512)-.+)$/i.test(x)); if (bare.length) out.push(check("warning", `${k}: missing quotes around ${bare.join(", ")}`, "Without single quotes this is treated as a host name.", `Write '${bare[0]}'.`)); if (v.length > 1 && v.some((x) => x.toLowerCase() === "'none'")) out.push(check("warning", `${k}: 'none' is ignored`, "It only works when it is the only value.", "Remove 'none' or the other values.")); }
  if (!script) out.push(check("critical", "Scripts are not restricted", "Neither script-src nor default-src is set, so scripts can load from anywhere.", "Add script-src with a nonce, or default-src 'self'."));
  else {
    if (low.includes("'unsafe-inline'")) out.push(nonce ? check("info", "'unsafe-inline' is only a fallback", "Browsers that understand the nonce or hash ignore it.") : check("critical", "Inline scripts are allowed", "'unsafe-inline' removes most of the protection against cross-site scripting.", "Use a nonce or hash for each inline script."));
    if (low.includes("'unsafe-eval'")) out.push(check("warning", "Text can be run as code", "'unsafe-eval' allows eval() and similar functions.", "Remove it, or use 'wasm-unsafe-eval' if only WebAssembly needs it."));
    if (!strict) {
      const wide = low.filter((x) => /^(\*|https?:|\*:\*|https?:\/\/\*)$/.test(x)); if (wide.length) out.push(check("critical", "Scripts can come from almost any site", `script-src allows ${wide.join(", ")}.`, "List specific hosts, or use a nonce with 'strict-dynamic'."));
      const cdn = low.filter((x) => /(cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com|ajax\.googleapis\.com|www\.google\.com|accounts\.google\.com)/.test(x)); if (cdn.length) out.push(check("warning", "An allowed site hosts scripts that can bypass the policy", cdn.join(", "), "Allow exact files or use nonces instead."));
    }
    if (low.some((x) => x === "data:" || x === "blob:")) out.push(check("critical", "Scripts can load from data: or blob: addresses", "An attacker who can inject a tag can include the script inside it.", "Remove data: and blob: from script-src."));
    if (low.some((x) => /^http:\/\//.test(x))) out.push(check("warning", "Scripts can load without encryption", "An http: source can be changed in transit.", "Use https: sources."));
  }
  const obj = dir.get("object-src") ?? dir.get("default-src"); if (!obj || !obj.every((x) => /^'none'$/i.test(x))) out.push(check(obj ? "info" : "warning", "Plugins are not fully blocked", "object-src is not 'none'.", "Add object-src 'none'."));
  if (!dir.has("base-uri")) out.push(check("warning", "base-uri is not set", "An injected <base> tag could redirect relative script addresses. default-src does not cover this.", "Add base-uri 'none' or 'self'."));
  if (!dir.has("form-action")) out.push(check("info", "form-action is not set", "Injected forms could send data to another site. default-src does not cover this.", "Add form-action 'self'."));
  const fa = dir.get("frame-ancestors"); if (!fa) out.push(check("warning", "frame-ancestors is not set", "Other sites may be able to show this page in a frame (clickjacking).", "Add frame-ancestors 'none' or 'self'.")); else if (fa.includes("*")) out.push(check("warning", "Any site can frame this page", "frame-ancestors is *.", "List only the sites that need it."));
  if (!dir.has("default-src")) out.push(check("info", "No default-src", "Resource types without their own directive are unrestricted.", "Add default-src 'self' or 'none'."));
  if (!out.some((x) => x.tone !== "info")) out.push(check("success", "No common weaknesses found", "The policy avoids the bypasses this tool checks for."));
  return out;
}
