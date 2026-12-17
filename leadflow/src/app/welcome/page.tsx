import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarCheck, Check, FileText, GraduationCap, Inbox, KeyRound, Lock, type LucideIcon, MessageCircle, Plug, ScrollText, ShieldCheck, Tag as TagIcon, TriangleAlert, UserCheck, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { PLUGINS } from "@/modules/connect/plugins";

export const metadata: Metadata = { title: "Welcome", description: brand.description };
export const dynamic = "force-dynamic";

/*
 * The product website, built from the Figma file "PR AI — Connect website" (node 1:37).
 * It is served without a session, so it holds wording only: no records, no figures read from the
 * database, no forms. The preview card is a fixed illustration and is labelled as an example.
 */

const PRINCIPLES = [
  ["Nothing is published unapproved", "Every course and price change is previewed, then approved by a person."],
  ["Confidential prices stay inside", "Customer-specific pricing is held back unless it is marked public."],
  ["No enquiry is lost", "Forms queue on the website and deliver when Connect is back."],
  ["Bookings are never auto-confirmed", "A booking is a request until a person has checked availability."],
];
type Tone = "accent" | "positive" | "warning";
const STEPS: { title: string; text: string; tone: Tone; tag: string }[] = [
  { title: "Dynamics 365", text: "Courses, prices and sessions are read from the tables you map. Nothing is assumed about your schema.", tone: "accent", tag: "Read-only" },
  { title: "Connect", text: "Each record is checked for eligibility. Anything unclear is held back, not guessed.", tone: "accent", tag: "Fail closed" },
  { title: "Approve", text: "A reviewer sees exactly what would change on the website, then approves or rejects it.", tone: "warning", tag: "Human approval" },
  { title: "Website", text: "WordPress plugins fetch only the approved, public version and keep showing it if Connect is offline.", tone: "positive", tag: "Published" },
];
/** Short website wording per plugin; names stay short here, versions come from the plugin list so they cannot drift. */
const PLUGIN_COPY: { slug: string; icon: LucideIcon; name: string; text: string }[] = [
  { slug: "pr-ai-connect-core", icon: Plug, name: "Connect Core", text: "The signed connection to Connect. Required by every other plugin." },
  { slug: "pr-ai-course-sync", icon: GraduationCap, name: "Course Sync", text: "Creates and updates course pages from the approved catalogue." },
  { slug: "pr-ai-pricing-sync", icon: TagIcon, name: "Pricing Sync", text: "Shows approved public prices. “Price on request” when there is none." },
  { slug: "pr-ai-lead-capture", icon: Inbox, name: "Lead Capture", text: "Enquiry form with a local queue, so nothing is lost during an outage." },
  { slug: "pr-ai-availability", icon: CalendarCheck, name: "Availability", text: "Live places check and booking requests for a person to confirm." },
  { slug: "pr-ai-content-sync", icon: FileText, name: "Content Sync", text: "Fills only the fields you map, on pages you link. Undo included." },
  { slug: "pr-ai-course-assistant", icon: MessageCircle, name: "Course Assistant", text: "Answers from published facts only and hands over when unsure." },
  { slug: "pr-ai-customer-portal", icon: UserRound, name: "Customer Portal", text: "Signed-in customers see their own booking requests, and no one else’s." },
];
const SAFEGUARDS: [string, string, LucideIcon][] = [
  ["Credentials stay on the platform", "Dynamics credentials and tokens never reach WordPress, the browser or an AI prompt.", KeyRound],
  ["Signed requests only", "Every website call is signed per site, time-limited and rate limited.", ShieldCheck],
  ["Approval for anything that writes", "CRM changes, publications and bookings wait for a person. Nothing is merged or deleted automatically.", UserCheck],
  ["Record-level access", "Portal users see only their own organisation’s records.", Lock],
  ["A failure is never a zero", "If an integration is down, Connect says so. It does not report “no missed leads”.", TriangleAlert],
  ["Everything is audited", "Who approved what, when, and exactly what was published.", ScrollText],
];
const STATUS: { tone: Tone; label: string; sub: string; items: string[] }[] = [
  { tone: "positive", label: "Tested", sub: "On synthetic data", items: ["Publishing preview and approval", "Enquiry queue through an outage", "Booking requests and review", "All eight plugins on a local WordPress"] },
  { tone: "warning", label: "Needs your credentials", sub: "Before first real use", items: ["A development Dynamics 365 environment", "Your table and column mappings", "A staging WordPress site"] },
  { tone: "accent", label: "Not yet verified", sub: "Planned checks", items: ["Hosted WordPress and MySQL", "Multisite and older PHP versions", "A security scan of the running platform"] },
];
const NAV = [["#how-it-works", "How it works"], ["#plugins", "Plugins"], ["#safeguards", "Safeguards"], ["#status", "Status"]];

const TONE: Record<Tone, string> = { accent: "bg-accent-soft text-accent", positive: "bg-positive-soft text-positive", warning: "bg-warning-soft text-warning" };
const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`inline-flex rounded-full px-2.5 py-1 text-xs leading-tight font-semibold ${TONE[tone]}`}>{children}</span>;
const PILL = "inline-flex items-center justify-center rounded-full px-[22px] py-[13px] text-[15px] leading-tight font-semibold whitespace-nowrap transition";
const WRAP = "mx-auto w-full max-w-[1440px] px-5 sm:px-10 xl:px-[120px]";

function Heading({ eyebrow, title, sub, night = false }: { eyebrow: string; title: string; sub?: string; night?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <p className={`text-[13px] leading-tight font-semibold tracking-[0.08em] uppercase ${night ? "text-night-accent" : "text-accent"}`}>{eyebrow}</p>
      <h2 className={`text-[32px] leading-[1.1] font-bold tracking-[-0.03em] sm:text-[40px] lg:text-[48px] ${night ? "max-w-[1000px] text-night-ink" : "max-w-[820px] text-ink"}`}>{title}</h2>
      {sub && <p className="max-w-[680px] text-[17px] leading-[1.55] text-ink-2 lg:text-[19px]">{sub}</p>}
    </div>
  );
}

export default function Welcome() {
  const version = new Map(PLUGINS.map((p) => [p.slug, p.version]));
  return (
    <div className="bg-page text-ink">
      <header className="sticky top-0 z-10 border-b border-line bg-surface">
        <div className={`${WRAP} flex items-center justify-between gap-4 py-3 lg:py-5`}>
          <Link href="/welcome" className="flex items-center gap-2 text-lg tracking-[-0.01em] text-ink-2" aria-label={`${brand.full} home`}><Logo compact /><span>{brand.product}</span></Link>
          <nav aria-label="Sections" className="hidden items-center gap-9 text-[15px] font-medium text-ink-2 lg:flex">{NAV.map(([href, label]) => <a key={href} href={href} className="hover:text-ink">{label}</a>)}</nav>
          <Link href="/" className={`${PILL} bg-accent text-accent-ink hover:bg-brand-700 max-sm:px-4 max-sm:py-2.5`}>Open {brand.product}</Link>
        </div>
      </header>

      <main>
        <section className="bg-surface bg-[linear-gradient(90deg,transparent_35%,var(--accent-soft))]">
          <div className={`${WRAP} flex flex-col gap-12 pt-14 pb-16 lg:flex-row lg:items-center lg:gap-16 lg:pt-24 lg:pb-[104px]`}>
            <div className="flex flex-col items-start gap-7 lg:w-[560px] lg:shrink-0">
              <Tag tone="accent">Dynamics 365 &nbsp;·&nbsp; WordPress &nbsp;·&nbsp; Lead automation</Tag>
              <h1 className="text-[44px] leading-[1.04] font-bold tracking-[-0.035em] sm:text-[60px] xl:text-[72px]">{brand.tagline.split(" ").map((w) => <span key={w} className="block">{w}</span>)}</h1>
              <p className="max-w-[520px] text-[17px] leading-[1.55] text-ink-2 lg:text-[19px]">One platform that keeps your website, your enquiries and Dynamics 365 in step. Courses and prices reach the site only after a person approves them, and no enquiry is lost when a system is down.</p>
              <div className="flex flex-wrap gap-3">
                <Link href="/" className={`${PILL} bg-accent text-accent-ink hover:bg-brand-700`}>Open {brand.product}</Link>
                <a href="#how-it-works" className={`${PILL} border border-line bg-surface text-ink hover:bg-surface-2`}>See how it works</a>
              </div>
              <p className="text-sm text-ink-3">Internal platform. No Dynamics credentials ever leave it.</p>
            </div>

            <figure className="relative min-w-0 flex-1 rounded-3xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_rgba(0,0,0,0.06)] sm:p-7">
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><p className="text-xl leading-[1.3] font-semibold tracking-[-0.01em]">Sync &amp; Publishing</p><p className="text-sm text-ink-3">Preview: Prices — 2 changes waiting</p></div>
                  <Tag tone="warning">Awaiting approval</Tag>
                </div>
                <dl className="grid grid-cols-3 gap-3">
                  {[["Courses on websites", "3"], ["Prices on websites", "2"], ["Held back", "7"]].map(([k, v]) => (
                    <div key={k} className="flex flex-col gap-1.5 rounded-[14px] bg-surface-2 px-4 py-3.5"><dt className="text-xs leading-[1.3] font-medium text-ink-3">{k}</dt><dd className="text-[28px] leading-[1.1] font-semibold tracking-[-0.02em] tabular-nums">{v}</dd></div>
                  ))}
                </dl>
                <ul className="overflow-hidden rounded-[14px] border border-line">
                  {([["Emergency First Aid at Work", "£95.00 + VAT", "positive", "Public"], ["Fire Marshal Training", "£60.00 + VAT", "positive", "Public"], ["Corporate rate", "Held back", "warning", "Not public"]] as [string, string, Tone, string][]).map(([name, price, tone, tag], i) => (
                    <li key={name} className={`flex items-center justify-between gap-3 px-4 py-3.5 ${i % 2 ? "bg-surface-2" : "bg-surface"}`}>
                      <span className="min-w-0"><span className="block text-sm font-medium">{name}</span><span className="block text-[13px] text-ink-3">{price}</span></span><Tag tone={tone}>{tag}</Tag>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-ink-3">Exactly what websites will receive.</p>
                  <span aria-hidden className={`${PILL} bg-accent text-accent-ink`}>Approve and publish</span>
                </div>
              </div>
              <div aria-hidden className="absolute -bottom-9 -left-11 hidden items-center gap-3 rounded-2xl border border-line bg-surface py-3 pr-[18px] pl-3.5 shadow-[0_12px_28px_rgba(0,0,0,0.1)] xl:flex">
                <span className="grid size-8 place-items-center rounded-full bg-positive-soft text-positive"><Check size={18} strokeWidth={1.75} /></span>
                <span><span className="block text-[13px] leading-snug font-semibold">Enquiry delivered</span><span className="block text-xs leading-snug text-ink-3">Queued during an outage, sent on retry</span></span>
              </div>
              <figcaption className="mt-4 border-t border-line pt-3 text-xs text-ink-3">Example screen with synthetic figures. It is a picture, not live data.</figcaption>
            </figure>
          </div>
        </section>

        <section aria-label="Principles" className={`${WRAP} py-14 lg:py-[72px]`}>
          <ol className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {PRINCIPLES.map(([title, text], i) => (
              <li key={title} className="flex flex-col gap-2.5">
                <span className="text-[13px] leading-tight font-semibold tracking-[0.04em] text-accent">0{i + 1}</span>
                <h2 className="text-lg leading-[1.3] font-semibold tracking-[-0.01em]">{title}</h2>
                <p className="text-[15px] leading-normal text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="how-it-works" className="scroll-mt-20 bg-surface">
          <div className={`${WRAP} flex flex-col gap-10 py-16 lg:gap-14 lg:py-28`}>
            <Heading eyebrow="How it works" title="From Dynamics 365 to your website, with a person in the middle." sub="Websites talk only to Connect. Connect is the only thing that talks to Dynamics." />
            <ol className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col items-start gap-4 rounded-[20px] bg-surface-2 p-7">
                  <span className="flex w-full items-center justify-between"><span className="grid size-10 place-items-center rounded-full bg-ink text-base leading-none font-semibold text-surface">{i + 1}</span>{i < STEPS.length - 1 && <ArrowRight aria-hidden size={22} strokeWidth={1.75} className="text-ink-3 max-sm:rotate-90" />}</span>
                  <h3 className="text-[22px] leading-tight font-semibold tracking-[-0.015em]">{s.title}</h3>
                  <p className="text-[15px] leading-normal text-ink-2">{s.text}</p>
                  <Tag tone={s.tone}>{s.tag}</Tag>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="plugins" className={`${WRAP} flex scroll-mt-20 flex-col gap-10 py-16 lg:gap-14 lg:py-28`}>
          <Heading eyebrow="WordPress plugins" title="Eight small plugins. Install only what a site needs." sub="Each has its own version, settings page, health check and clean uninstall. All of them need Core." />
          <ul className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
            {PLUGIN_COPY.map((p) => (
              <li key={p.slug} className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.04)]">
                <div className="flex items-center justify-between">
                  <span aria-hidden className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent"><p.icon size={20} strokeWidth={1.75} /></span>
                  <span className="text-[13px] font-medium text-ink-3 tabular-nums"><span className="sr-only">Version </span>{version.get(p.slug)}</span>
                </div>
                <h3 className="text-lg leading-[1.3] font-semibold tracking-[-0.01em]">{p.name}</h3>
                <p className="text-sm leading-normal text-ink-2">{p.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="safeguards" className="scroll-mt-20 bg-night">
          <div className={`${WRAP} flex flex-col gap-10 py-16 lg:gap-14 lg:py-28`}>
            <Heading night eyebrow="Safeguards" title="Built so the careful path is the only path." />
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {SAFEGUARDS.map(([title, text, Icon]) => (
                <li key={title} className="flex flex-col gap-3.5 rounded-[20px] border border-night-line bg-night-2 p-7">
                  <span aria-hidden className="grid size-10 place-items-center rounded-xl border border-night-line bg-night text-night-accent"><Icon size={20} strokeWidth={1.75} /></span>
                  <h3 className="text-[19px] leading-[1.3] font-semibold tracking-[-0.01em] text-night-ink">{title}</h3>
                  <p className="text-[15px] leading-normal text-night-ink-2">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="status" className="scroll-mt-20 bg-surface">
          <div className={`${WRAP} flex flex-col gap-10 py-16 lg:gap-14 lg:py-28`}>
            <Heading eyebrow="Status" title="What is tested, and what is still to do." sub="Stated plainly, so nobody mistakes a test for a live integration." />
            <div className="grid gap-6 lg:grid-cols-3">
              {STATUS.map((c) => (
                <section key={c.label} className="flex flex-col gap-5 rounded-[20px] bg-surface-2 p-7">
                  <div className="flex flex-col items-start gap-2.5"><h3><Tag tone={c.tone}>{c.label}</Tag></h3><p className="text-sm text-ink-3">{c.sub}</p></div>
                  <ul className="flex flex-col gap-3">
                    {c.items.map((t) => <li key={t} className="flex gap-3 text-base leading-[1.45] font-medium"><span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink-3" />{t}</li>)}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </section>

        <section aria-label="Get started" className={`${WRAP} py-14 lg:py-24`}>
          <div className="flex flex-col items-center gap-7 rounded-[32px] bg-night bg-[linear-gradient(180deg,transparent_30%,color-mix(in_srgb,var(--night-accent)_22%,transparent))] px-6 py-14 text-center sm:px-16 lg:py-20">
            <h2 className="max-w-[820px] text-[32px] leading-[1.1] font-bold tracking-[-0.03em] text-night-ink sm:text-[40px] lg:text-[48px]">Start on a development environment.</h2>
            <p className="max-w-[620px] text-[17px] leading-[1.55] text-night-ink-2 lg:text-[19px]">Connect ships read-only. Writing to Dynamics is switched on by you, rule by rule, after testing.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/" className={`${PILL} bg-night-ink text-night hover:opacity-90`}>Open {brand.product}</Link>
              <Link href="/install" className={`${PILL} border border-night-line text-night-ink hover:bg-night-2`}>Install the app</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className={`${WRAP} flex flex-col gap-4 py-8 lg:flex-row lg:items-center lg:justify-between lg:py-10`}>
          <span className="flex items-center gap-2 text-[15px] text-ink-2"><Logo compact /><span>{brand.product}</span></span>
          <p className="text-sm text-ink-3">Internal platform. Figures shown are synthetic examples.</p>
          <nav aria-label="Footer" className="flex gap-7 text-sm font-medium text-ink-2"><Link href="/login" className="hover:text-ink">Sign in</Link><Link href="/install" className="hover:text-ink">Install the app</Link></nav>
        </div>
      </footer>
    </div>
  );
}
