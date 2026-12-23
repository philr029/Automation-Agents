import * as jsqr from "jsqr";
import { ToolInputError, type Block } from "../types";
import { classify, parseIp } from "../lib/ip";
import { check, checks, kv, notice, text, type Check } from "../lib/util";
type Decoder = typeof import("jsqr").default;
const mod = jsqr.default as unknown as Decoder & { default?: Decoder };
const decode: Decoder = mod.default ?? mod; // CommonJS interop differs between bundlers
/** Pure pixel decoder: RGBA in, text out, or null when there is no QR code. */
export const decodePixels = (rgba: Uint8ClampedArray, w: number, h: number): string | null => decode(rgba as Uint8ClampedArray<ArrayBuffer>, w, h, { inversionAttempts: "attemptBoth" })?.data ?? null;
export async function decodeImage(f: File): Promise<string> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") throw new ToolInputError("This browser cannot read images here. Scan the code with another app and paste its text instead.", "file");
  let bmp: ImageBitmap; try { bmp = await createImageBitmap(f); } catch { throw new ToolInputError(`"${f.name}" could not be opened as an image. Try a PNG or JPEG.`, "file"); }
  try {
    for (const max of [1200, 2400, 600]) {
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
      const g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }); if (!g) break;
      g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
      const s = decodePixels(g.getImageData(0, 0, w, h).data, w, h); if (s !== null) return s;
    }
  } finally { bmp.close(); }
  throw new ToolInputError("No QR code was found. Crop the image so the code fills most of it, and make sure it is sharp and flat.", "file");
}
const SHORT = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly|qrco\.de|rb\.gy|shorturl\.at|s\.id|t\.ly)$/i;
const NEVER = "Nothing was opened or contacted.";
export function inspectPayload(raw: string): Block[] {
  const s = raw.trim(), items: Check[] = []; let kind = "Plain text", rows: [string, string][] = [];
  const u = (() => { try { return /^[a-z][a-z0-9+.-]*:/i.test(s) ? new URL(s) : null; } catch { return null; } })();
  if (/^WIFI:/i.test(s)) {
    kind = "Wi-Fi network"; const g = (k: string) => (new RegExp(`(?:^WIFI:|;)${k}:((?:\\\\.|[^;\\\\])*)`, "i").exec(s)?.[1] ?? "").replace(/\\(.)/g, "$1"), t = g("T").toUpperCase();
    rows = [["Network name", g("S")], ["Security", t || "none"], ["Password", g("P") ? "Included (hidden in this table)" : "none"], ["Hidden network", /true/i.test(g("H")) ? "Yes" : "No"]];
    if (!t || t === "NOPASS") items.push(check("warning", "Open network", "Traffic is not encrypted by the Wi-Fi network.", "Use a VPN or avoid signing in to accounts.")); if (t === "WEP") items.push(check("critical", "Broken security", "WEP can be cracked in minutes.")); items.push(check("info", "Scanning joins a network", "The owner of the network can see which sites you visit.", "Confirm the name with staff."));
  } else if (/^BEGIN:VCARD/i.test(s) || /^MECARD:/i.test(s)) { kind = "Contact card"; items.push(check("info", "Contact details", "Check the number and address before saving; a false contact can make later calls look genuine.")); }
  else if (/^BEGIN:V(EVENT|CALENDAR)/i.test(s)) { kind = "Calendar event"; items.push(check("info", "Calendar event", "Events can carry phishing links in their notes.")); }
  else if (/^otpauth:/i.test(s) && u) { kind = "Authenticator set-up code"; rows = [["Account", decodeURIComponent(u.pathname.replace(/^\/+/, ""))], ["Issuer", u.searchParams.get("issuer") ?? ""]]; items.push(check("critical", "Contains a two-step verification secret", "Anyone with this code can create your sign-in codes.", "Do not share the image. Reset two-step verification if it was exposed.")); }
  else if (/^(tel|sms|smsto|mailto|geo):/i.test(s)) { kind = { tel: "Phone number", sms: "Text message", smsto: "Text message", mailto: "Email", geo: "Location" }[s.split(":")[0].toLowerCase()]!; if (/^(tel|sms)/i.test(s)) items.push(check("info", "Starts a call or message", "Premium-rate numbers can be expensive.", "Check the number first.")); }
  else if (/^(bitcoin|ethereum|litecoin|monero):/i.test(s)) { kind = "Cryptocurrency payment"; items.push(check("warning", "Payment request", "Payments cannot be reversed, and stickers are often placed over genuine codes.", "Confirm the address with the recipient.")); }
  else if (u && /^https?:$/.test(u.protocol)) {
    kind = "Web address"; const host = u.hostname.replace(/^\[|\]$/g, ""), ip = parseIp(host); rows = [["Host", host], ["Path", u.pathname], ["Query", u.search || "none"], ["Encrypted", u.protocol === "https:" ? "Yes (HTTPS)" : "No (HTTP)"]];
    if (u.protocol === "http:") items.push(check("warning", "Not encrypted", "Others on the network can read or change the page.")); if (ip) items.push(check("critical", "Uses an IP address instead of a name", `${host} (${classify(ip.v, ip.n).name}). Genuine public sites almost never do this.`)); if (SHORT.test(host)) items.push(check("warning", "Shortened link", "The real destination is hidden.")); if (/xn--/.test(host)) items.push(check("warning", "International characters in the name", "It may imitate another site.")); if (u.username) items.push(check("critical", "Misleading text before @", `The real host is ${host}.`)); if (u.port) items.push(check("info", "Unusual port", u.port));
    if ([...u.searchParams.values()].some((x) => /^(https?:)?\/\//i.test(x))) items.push(check("warning", "Contains another address", "The site may send you on to a different one.")); if (/\.(apk|exe|dmg|msi|zip|ipa|mobileconfig)$/i.test(u.pathname)) items.push(check("critical", "Points to a download", "It may install software or settings.")); items.push(check("info", "Before you visit", "Compare the host name with the organisation's real address. Read it from right to left, up to the first slash."));
  } else if (u && /^(javascript|data|vbscript|file|intent):$/i.test(u.protocol)) { kind = "Risky address type"; items.push(check("critical", `${u.protocol} addresses can run code or open apps`, "This is very unusual in a QR code.", "Do not use it.")); }
  else if (u && /^[a-z][a-z0-9+.-]*:\S/i.test(s)) { kind = "App link"; items.push(check("info", `Opens an app that handles ${u.protocol}`, "Make sure you expected this.")); }
  return [notice("info", `${kind}`, NEVER), text("Content", raw), ...(rows.length ? [kv("Details", rows)] : []), ...(items.length ? [checks("Findings", items)] : [])];
}
