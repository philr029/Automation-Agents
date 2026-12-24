import { loadEnv } from "./env";
loadEnv();
const { asService } = await import("../src/lib/db"), s = await import("../src/lib/seed");
await asService(s.seedReference); console.log("Reference data ready: courses, prices, settings.");
if (process.env.DEMO_MODE === "true") {
  const [d] = await asService((q) => q("select count(*) as n from organisations where is_demo"));
  if (d!.n) console.log("Demo data already present. Use npm run db:reset to rebuild it.");
  else { await asService(s.seedDemo); await asService(s.seedBusiness); console.log("Fictional demo organisations and accounts created."); }
} else console.log("DEMO_MODE is not true, so no demo accounts were created.");
process.exit(0);
