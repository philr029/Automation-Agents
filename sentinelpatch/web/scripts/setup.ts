import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
/** Writes a settings file with fresh secrets (.env.local, or the file named in SETUP_FILE). Never overwrites one. */
const file = process.env.SETUP_FILE ?? ".env.local";
if (existsSync(file)) { console.log(`${file} already exists, nothing changed.`); process.exit(0); }
const { newCa } = await import("../src/lib/agent/ca"), ca = await newCa(), s = () => randomBytes(32).toString("base64url"), e = process.env;
writeFileSync(file, `DATABASE_URL=${e.DATABASE_URL ?? "postgres://sentinelpatch_app@127.0.0.1:54330/sentinelpatch"}\nDATABASE_SERVICE_URL=${e.DATABASE_SERVICE_URL ?? "postgres://sentinelpatch_owner@127.0.0.1:54330/sentinelpatch"}\nAPP_URL=${e.APP_URL ?? "http://localhost:3000"}\nAPP_SECRET=${s()}\nCRON_SECRET=${s()}\nDEMO_MODE=${e.DEMO_MODE ?? "true"}\nAGENT_CA_KEY=${ca.key}\nAGENT_CA_CERT=${ca.cert}\n`, { mode: 0o600 });
console.log(`Wrote ${file} with new secrets.`);
