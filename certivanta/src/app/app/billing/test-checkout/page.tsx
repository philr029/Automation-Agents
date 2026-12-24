import { notFound } from "next/navigation";
import { ActionForm } from "@/components/client";
import { Head, LinkButton, Note, Panel } from "@/components/ui";
import { requireOrg } from "@/lib/auth";
import { isPlan, planPrice, stripe } from "@/lib/billing";
import { demoMode } from "@/lib/brand";
import { gbp } from "@/lib/format";
import { simulatePay } from "../../settings/actions";
export const metadata = { title: "Simulated checkout" };
export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string }> }) { await requireOrg(["org_admin"]); const { plan } = await searchParams; if (!isPlan(plan) || stripe() || !demoMode()) notFound(); const p = await planPrice(plan); return <div className="max-w-lg"><Head title="Simulated checkout" /><div className="grid gap-5"><Note tone="warn" title="This is not a payment page">It stands in for Stripe while no test key is set. Do not enter card details anywhere.</Note><Panel><p className="font-display text-lg font-medium">{p.name}</p><p className="mb-5 text-muted">{gbp(p.amount)} a month, simulated</p><div className="flex flex-wrap gap-3"><ActionForm inline action={simulatePay} submit="Simulate a successful payment"><input type="hidden" name="plan" value={plan} /></ActionForm><ActionForm inline kind="secondary" action={simulatePay} submit="Simulate a declined card"><input type="hidden" name="plan" value={plan} /><input type="hidden" name="outcome" value="decline" /></ActionForm></div></Panel><LinkButton kind="quiet" className="justify-self-start" href="/app/billing">Back to billing</LinkButton></div></div>; }
