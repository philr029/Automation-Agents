import "server-only";
import { existsSync, readFileSync } from "node:fs";
/** The signed release description, if this service has one. Built by agent/build/release.sh. */
export function currentRelease(): { version: string; publishedAt?: string; files: { name: string; sha256: string; size: number }[] } | null { try { const p = "public/downloads/release.json"; if (!existsSync(p)) return null; const r = JSON.parse(readFileSync(p, "utf8")); return { ...r, files: (Array.isArray(r.files) ? r.files : Object.entries(r.files ?? {}).map(([name, f]: any) => ({ name, ...f }))) }; } catch { return null; } }
