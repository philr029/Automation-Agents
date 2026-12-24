"use client";
export default function Error({ reset }: { reset: () => void }) { return <div role="alert" className="max-w-xl"><h1>This page did not load</h1><p className="mb-5 mt-2 text-muted">Your data is safe. Try again, and tell support if it keeps happening.</p><button className="btn btn-primary" onClick={reset}>Try again</button></div>; }
