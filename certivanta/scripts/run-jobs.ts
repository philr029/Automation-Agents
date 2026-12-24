import { loadEnv } from "./env";
loadEnv();
const { runScheduled } = await import("../src/lib/workflows"), { deliverOutbox } = await import("../src/lib/email");
console.log(JSON.stringify({ ...(await runScheduled()), email: await deliverOutbox() }));
process.exit(0);
