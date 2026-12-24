import type { Metadata } from "next";
import Link from "next/link";
import { PageHead } from "@/components/site";
import { DemoTag, LinkButton, Status } from "@/components/ui";
import { verifyCertificate } from "@/lib/academy";
import { clientInfo } from "@/lib/auth";
import { brand } from "@/lib/brand";
import { fmtDate } from "@/lib/format";
import { rateLimit } from "@/lib/ratelimit";
export const metadata: Metadata = { title: "Certificate check", robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const code = decodeURIComponent((await params).code).toUpperCase().slice(0, 40), crumbs = [{ href: "/verify", label: "Check a certificate" }, { label: "Result" }];
  try { await rateLimit(`verify:${(await clientInfo()).ip}`, 40, 600); } catch { return <PageHead crumbs={crumbs} title="Too many checks" intro="Please wait ten minutes and try again." />; }
  const c = await verifyCertificate(code);
  if (!c) return <PageHead crumbs={crumbs} title="We have no certificate with that code" intro="Check each character against the certificate. If it still does not match, ask the person for the original, or contact us."><LinkButton href="/verify">Try another code</LinkButton></PageHead>;
  return <PageHead crumbs={crumbs} title={c.status === "withdrawn" ? "This certificate was withdrawn" : c.demo ? "This is a demonstration certificate" : "This certificate is genuine"} intro={`${brand.name} issued it when the learner completed the course and passed its assessment.`} aside={<div className="panel p-6 sm:p-8"><div className="flex flex-wrap gap-3"><Status tone={c.status === "valid" ? "good" : c.status === "withdrawn" ? "bad" : "warn"}>{c.status === "valid" ? "Valid" : c.status === "withdrawn" ? "Withdrawn" : "Refresher due"}</Status>{c.demo && <DemoTag>Fictional demonstration</DemoTag>}</div><dl className="mt-5 border-t">{[["Course", c.course], ["Learner", c.initials], ["Issued", fmtDate(c.issued)], ["Refresher due", c.expires ? fmtDate(c.expires) : "None"], ["Code", c.code]].map(([k, v]) => <div key={k} className="grid grid-cols-[8rem_1fr] gap-4 border-b py-3"><dt className="text-muted">{k}</dt><dd className="font-display font-medium">{v}</dd></div>)}</dl></div>}><p className="max-w-[56ch] text-muted">We show initials only, to protect the learner. Compare them with the name on the certificate. This is a course completion certificate, not an accredited qualification. <Link className="link" href="/verify">Check another</Link></p></PageHead>;
}
