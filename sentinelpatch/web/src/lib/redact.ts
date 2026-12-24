/** Replaces names, addresses and identifiers with neutral labels before anything leaves for an outside AI service. The labels are turned back here, on our own server. */
export function redactor(known: { value: string | null | undefined; kind: string }[]) {
  const labels = new Map<string, string>(), back = new Map<string, string>(), counts = new Map<string, number>(); let hits = 0;
  const label = (value: string, kind: string) => { const k = value.toLowerCase(); if (!labels.has(k)) { const n = (counts.get(kind) ?? 0) + 1; counts.set(kind, n); labels.set(k, `[${kind}-${n}]`); back.set(`[${kind}-${n}]`, value); } return labels.get(k)!; };
  const list = [...new Map(known.filter((k) => k.value && k.value.trim().length > 1).map((k) => [k.value!.toLowerCase(), k])).values()].sort((a, b) => b.value!.length - a.value!.length); for (const k of list) label(k.value!, k.kind);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), names = list.length ? new RegExp(`(?<![A-Za-z0-9])(${list.map((k) => esc(k.value!)).join("|")})(?![A-Za-z0-9])`, "gi") : null;
  const hide = (s: string) => {
    const sub = (re: RegExp, f: (m: string) => string) => { s = s.replace(re, (m) => { hits++; return f(m); }); };
    sub(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => label(m, "EMAIL"));
    if (names) sub(names, (m) => labels.get(m.toLowerCase())!);
    sub(/\b(?:10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d{1,3}){1,3}\b(?!\.\d)/g, (m) => (m.split(".").length === 4 && !/^10\.0\.\d{5}/.test(m) ? label(m, "ADDRESS") : m));
    sub(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, (m) => label(m, "ADDRESS"));
    sub(/\b[A-Z]:\\Users\\[^\\\s]+/gi, () => "[USER-FOLDER]");
    sub(/\b(?:\+44\s?|0)\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g, (m) => label(m, "PHONE"));
    return s;
  };
  return { hide, restore: (s: string) => s.replace(/\[[A-Z]+-\d+\]/g, (m) => back.get(m) ?? m), hits: () => hits };
}
