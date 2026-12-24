import { loadEnv } from "./env";
loadEnv();
/** npm run feeds -- kev cve      or      npm run feeds -- load CVE-2024-38112 ... */
const { loadCves, runFeed } = await import("../src/lib/feeds"), { reassessAll } = await import("../src/lib/jobs"), args = process.argv.slice(2);
if (args[0] === "load") console.log({ loaded: await loadCves(args.slice(1)) }); else for (const f of args.length ? args : ["kev", "cve", "msrc", "nvd"]) console.log(await runFeed(f as any));
console.log(await reassessAll()); process.exit(0);
