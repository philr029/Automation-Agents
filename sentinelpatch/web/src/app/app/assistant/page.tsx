import { Head, Notice } from "@/components/ui";
import { jobs, needsCve, type Job } from "@/lib/assistant";
import { requireOrg } from "@/lib/auth";
import { aiConfigured } from "@/lib/env";
import { Assistant } from "./chat";
export const metadata = { title: "Assistant" };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const s = await requireOrg(), sp = await searchParams, on = aiConfigured() && s.org.aiEnabled;
  return <><Head title="Assistant" intro="Plain-English explanations, summaries and tickets based on your own records." />{!on && <div className="mb-5"><Notice>{!aiConfigured() ? "No AI service is connected, so you will get built-in summaries made from your records." : "AI is off for this organisation. An administrator can turn it on in Settings. Until then you will get built-in summaries."}</Notice></div>}<Assistant jobs={Object.entries(jobs).map(([k, j]) => [k, j.label, needsCve(k as Job)])} job={Object.hasOwn(jobs, sp.job ?? "") ? sp.job! : "posture"} cve={/^CVE-\d{4}-\d{4,}$/.test(sp.cve ?? "") ? sp.cve! : ""} /></>;
}
