"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const forbidden = /permission/i.test(error.message);
  return (
    <div className="card mx-auto mt-16 max-w-lg p-6 text-center">
      <h1 className="text-lg font-semibold">{forbidden ? "You do not have access to this" : "Something went wrong"}</h1>
      <p className="mt-2 text-sm text-slate-600">{forbidden ? "Your role does not include this area or action. Ask an administrator if you need it." : "The page could not be loaded. The problem has been logged."}</p>
      {error.digest && <p className="mt-2 text-xs text-slate-400">Reference {error.digest}</p>}
      {!forbidden && <button className="btn mt-4" onClick={reset}>Try again</button>}
    </div>
  );
}
