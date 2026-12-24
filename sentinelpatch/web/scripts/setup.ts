import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
/** Creates .env.local with fresh local secrets. Never overwrites an existing file. */
if (existsSync(".env.local")) { console.log(".env.local already exists, nothing changed."); process.exit(0); }
const { newCa } = await import("../src/lib/agent/ca"), ca = await newCa(), s = () => randomBytes(32).toString("base64url");
writeFileSync(".env.local", `DATABASE_URL=postgres://sentinelpatch_app@127.0.0.1:54330/sentinelpatch\nDATABASE_SERVICE_URL=postgres://sentinelpatch_owner@127.0.0.1:54330/sentinelpatch\nAPP_URL=http://localhost:3000\nAPP_SECRET=${s()}\nCRON_SECRET=${s()}\nDEMO_MODE=true\nAGENT_CA_KEY=${ca.key}\nAGENT_CA_CERT=${ca.cert}\n`, { mode: 0o600 });
console.log("Wrote .env.local with new local secrets.");
