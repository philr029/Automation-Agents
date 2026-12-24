import { loadEnv } from "./env";
loadEnv();
const { asService } = await import("../src/lib/db");
for (const m of await asService((q) => q("select recipient, subject, body, created_at from outbox order by created_at desc limit 5"))) console.log(`\n--- ${m.recipient} | ${m.subject}\n${m.body}`);
process.exit(0);
