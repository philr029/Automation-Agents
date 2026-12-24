import Link from "next/link";
import { Logo } from "@/components/ui";
export const metadata = { title: "Page not found" };
export default function NotFound() { return <main id="main" className="wrap grid min-h-dvh content-center gap-6 py-16"><Logo /><h1>We cannot find that page</h1><p className="lead max-w-[48ch]">It may have moved, or the address may be slightly wrong.</p><p className="flex flex-wrap gap-3"><Link className="btn btn-primary" href="/">Go to the home page</Link><Link className="btn btn-secondary" href="/help">Search help</Link></p></main>; }
