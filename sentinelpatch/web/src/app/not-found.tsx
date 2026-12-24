import Link from "next/link";
export default function NotFound() { return <main className="mx-auto max-w-xl px-6 py-24"><h1>That page was not found</h1><p className="mt-3 text-muted">It may have moved, or you may not have access to it.</p><Link className="btn btn-primary mt-6" href="/">Go to the home page</Link></main>; }
