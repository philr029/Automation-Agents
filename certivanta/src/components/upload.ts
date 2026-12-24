import { MAX_FILE, PART, TOO_BIG } from "@/lib/upload-limits";
export class UploadError extends Error {}
// A file already sent is not sent again when the form comes back with something to correct.
const sent = new WeakMap<File, string>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Retries a dropped connection or a server fault, but not a refusal. */
async function call(url: string, init: RequestInit) {
  for (let i = 0; ; i++) {
    let r: Response | undefined; try { r = await fetch(url, init); } catch {}
    if (r?.ok) return (await r.json()) as { id?: string };
    if (i === 2 || (r && r.status < 500)) throw new UploadError(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? (navigator.onLine ? "The file could not be uploaded. Try again." : "You are offline. Nothing was saved. Try again when you are connected."));
    await wait(600 * 2 ** i);
  }
}
/** Sends files too large for one request in parts, and puts a reference in the form in their place. */
export async function sendLargeFiles(fd: FormData, progress: (percent: number) => void) {
  for (const [k, f] of [...fd.entries()]) {
    if (!(f instanceof File) || f.size <= PART) continue;
    if (f.size > MAX_FILE) throw new UploadError(TOO_BIG);
    let id = sent.get(f);
    if (!id) {
      progress(0); id = (await call("/api/uploads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: f.name, size: f.size }) })).id!;
      for (let n = 0; n * PART < f.size; n++) { await call(`/api/uploads/${id}?part=${n}`, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: f.slice(n * PART, (n + 1) * PART) }); progress(Math.round((Math.min((n + 1) * PART, f.size) / f.size) * 100)); }
      sent.set(f, id);
    }
    fd.delete(k); fd.set(`${k}_upload`, id);
  }
}
