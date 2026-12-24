import { ActionForm, Input } from "@/components/client";
import { confirmReset } from "../../actions";
export const metadata = { title: "Choose a new password", robots: { index: false }, referrer: "no-referrer" as const };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) { const t = String((await searchParams).token ?? ""); return <div className="max-w-md"><h1>Choose a new password</h1><p className="mb-6 mt-2 text-muted">This signs you out on every device.</p><ActionForm action={confirmReset.bind(null, t)} submit="Save password"><Input name="password" type="password" label="New password" autoComplete="new-password" help="At least 12 characters. Three random words work well." required /></ActionForm></div>; }
