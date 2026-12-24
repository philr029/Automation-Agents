import { ActionForm } from "@/components/client";
import { confirmEmail } from "../actions";
export const metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" as const };
// A button, not an automatic visit, so email link scanners do not use the link up.
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) { const t = String((await searchParams).token ?? ""); return <div className="max-w-md"><h1>Confirm your email</h1><p className="mb-6 mt-2 text-muted">One more step and your account is ready.</p><ActionForm action={confirmEmail.bind(null, t)} submit="Confirm my email" /></div>; }
