import { loadEnv } from "./env";
loadEnv(); console.log(JSON.stringify(await (await import("../src/lib/jobs")).runAll(), null, 1)); process.exit(0);
