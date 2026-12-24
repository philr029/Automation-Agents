import { existsSync } from "node:fs";
/** Loads .env.local for scripts; real environment variables win. */
export function loadEnv() {
  for (const f of [".env.local", ".env"]) if (existsSync(f)) process.loadEnvFile(f);
  if (!process.env.DATABASE_SERVICE_URL) throw new Error("DATABASE_SERVICE_URL is not set. Copy .env.example to .env.local.");
}
