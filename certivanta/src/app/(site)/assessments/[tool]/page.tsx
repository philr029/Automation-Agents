import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Calculator, FreeCheck, Quiz } from "@/components/free-check";
import { PageHead } from "@/components/site";
import { framework, seedCourses } from "@/lib/content";
import { freeTools } from "@/lib/services";
import { shortQuestions } from "@/lib/short-check";
import { meta, prices } from "@/lib/site";
type P = { params: Promise<{ tool: string }> }; const get = async (p: P["params"]) => { const { tool } = await p; return freeTools.find((t) => t.slug === tool); };
export async function generateMetadata({ params }: P): Promise<Metadata> { const t = await get(params); return t ? meta(t.name, `${t.does} Free, takes about ${t.minutes} minutes, and shows the full result without asking for your email.`, `/assessments/${t.slug}`) : {}; }
export default async function Page({ params }: P) {
  const t = await get(params); if (!t) notFound(); const fw = t.framework ? framework(t.framework)! : null, crumbs = [{ href: "/assessments", label: "Free assessments" }, { label: t.name }];
  // Practice questions come from lesson checks. Exam questions are never sent to the public site.
  const quiz = t.kind === "quiz" ? ["cybersecurity-awareness", "phishing-awareness", "password-and-passkey-security", "secure-remote-working", "social-engineering-awareness"].flatMap((s) => (seedCourses().find((c) => c.slug === s)?.lessons ?? []).flatMap((l) => l.blocks).flatMap((b) => (b.type === "check" ? [b.quiz] : [])).slice(0, s === "cybersecurity-awareness" ? 4 : 2)).slice(0, 10) : [];
  return <><PageHead crumbs={crumbs} title={t.name} intro={fw ? `${t.does} Answer for your organisation as it is today. Nothing is saved unless you ask us to email you.` : t.does} /><section className="border-t bg-surface py-12 sm:py-16"><div className="wrap">{fw ? <FreeCheck slug={t.slug} name={t.name} questions={shortQuestions(fw.questions)} total={fw.questions.length} /> : t.kind === "quiz" ? <Quiz slug={t.slug} questions={quiz} /> : <Calculator slug={t.slug} prices={Object.fromEntries((await prices()).map((p) => [p.code, p.amount ?? 0]))} />}</div></section></>;
}
