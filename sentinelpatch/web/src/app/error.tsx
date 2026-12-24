"use client";
export default function Failed({ reset }: { reset: () => void }) { return <main className="mx-auto max-w-xl px-6 py-24"><h1>Something went wrong</h1><p className="mt-3 text-muted">Nothing was changed. Try again, and tell your administrator if it keeps happening.</p><button className="btn btn-primary mt-6" onClick={reset}>Try again</button></main>; }
