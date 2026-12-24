import { readFile } from "node:fs/promises";
import path from "node:path";
/** The signed release list. The server only passes it on: it has no signing key, so a compromised server cannot publish an agent. */
export async function GET() {
  const f = (n: string) => readFile(path.join(process.cwd(), "public/downloads", n), "utf8");
  try { return Response.json({ manifest: await f("release.json"), signature: (await f("release.json.sig")).trim() }, { headers: { "cache-control": "public, max-age=300" } }); } catch { return Response.json({ error: "No release has been published." }, { status: 404 }); }
}
