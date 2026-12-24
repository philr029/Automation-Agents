import { loadEnv } from "./env";
loadEnv();
if (process.env.DEMO_MODE !== "true") throw new Error("Demonstration data is only loaded when DEMO_MODE=true.");
await (await import("../src/lib/demo")).resetDemo(); console.log("Demonstration data is ready."); process.exit(0);
