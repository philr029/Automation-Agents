import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight, Check, ChevronDown, Database, Globe, type LucideIcon, Server, ShieldCheck } from "lucide-react";
import { brand } from "@/lib/brand";
import { PLUGINS } from "@/modules/connect/plugins";
import { PILL, SiteFooter, SiteHeader, WRAP, social } from "../site";
import { ADDON_PAGES, CORE_SLUG, QUESTIONS } from "./data";

const DESCRIPTION = `The WordPress plugins that connect a website to ${brand.full}: what each one does, what it needs and how to install it.`;
export const metadata: Metadata = { title: "WordPress plugins", description: DESCRIPTION, ...social("WordPress plugins", DESCRIPTION, "/welcome/plugins") };
export const dynamic = "force-dynamic";

/*
 * The plugins page of the product website, built from the Figma file "PR AI — Connect website"
 * (frame "PR AI — Connect / Plugins (1440)", node 11:138). Served without a session: wording only,
 * no records, no forms, no downloads. Versions come from the plugin list so they cannot drift.
 */

const CORE_NEEDS = ["Your Connect address (https)", "A key id and signing secret from Connect", "WordPress 6.0 and PHP 7.4, or later"];
const PATH: [LucideIcon, string, string][] = [
  [Globe, "Your website", "PR AI plugins. No Dynamics credential."],
  [ShieldCheck, "Signed request", "Signed per site, time-limited and rate limited."],
  [Server, "Connect", "Checks, queues and waits for approval."],
  [Database, "Dynamics 365", "Only Connect talks to it."],
];
const STEPS = [
  ["Upload Connect Core", "In WordPress choose Plugins, Add New, Upload Plugin and pick the ZIP file."],
  ["Activate it", "Activation creates its settings page. Nothing is sent yet."],
  ["Connect the site", "Enter the platform address, key id and signing secret, then choose Test connection."],
  ["Add the add-ons", "Upload and activate the ones you want. Each checks its own requirements."],
];
const FACTS: [string, string][] = [["bg-positive-soft text-positive", "Tested on a local WordPress"], ["bg-accent-soft text-accent", "Signed per site"], ["bg-warning-soft text-warning", "Hosted WordPress not yet verified"]];
const EYEBROW = "text-[13px] leading-tight font-semibold tracking-[0.08em] uppercase";
const H2 = "text-[32px] leading-[1.1] font-bold tracking-[-0.03em] sm:text-[40px] lg:text-[48px]";

export default function Plugins() {
  const version = new Map(PLUGINS.map((p) => [p.slug, p.version]));
  return (
    <div className="bg-page text-ink">
      <SiteHeader current="/welcome/plugins" />
      <main>
        <section className={`${WRAP} flex flex-col gap-10 pt-12 pb-12 lg:flex-row lg:items-center lg:gap-14 lg:pt-[88px] lg:pb-[72px]`}>
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <Link href="/welcome" className="inline-flex items-center gap-1.5 self-start text-[15px] font-medium text-ink-2 hover:text-ink"><ArrowLeft size={16} aria-hidden />Overview</Link>
            <p className={`${EYEBROW} text-accent`}>WordPress plugins</p>
            <h1 className="text-[36px] leading-[1.05] font-bold tracking-[-0.03em] text-balance sm:text-[52px] xl:text-[64px]">Eight plugins. <span className="block">One signed connection.</span></h1>
            <p className="max-w-[720px] text-[17px] leading-[1.55] text-ink-2 lg:text-[19px]">Install Connect Core, then add only what your website needs. Each plugin has its own version, settings page and health check, and none of them holds a Dynamics credential.</p>
            <ul className="flex flex-wrap gap-x-3 gap-y-2">{FACTS.map(([tone, label]) => <li key={label} className={`rounded-full px-2.5 py-1 text-xs leading-tight font-semibold ${tone}`}>{label}</li>)}</ul>
          </div>
          <div className="rounded-3xl border border-line bg-surface p-6 shadow-[0_16px_40px_rgba(0,0,0,0.08)] sm:p-7 lg:w-[400px] lg:shrink-0">
            <h2 className="text-xs leading-tight font-semibold tracking-[0.08em] text-ink-3 uppercase">How a request travels</h2>
            <ol className="mt-5 flex flex-col">
              {PATH.map(([Icon, title, text], i) => (
                <li key={title} className="flex flex-col">
                  {i > 0 && <span aria-hidden className="my-1 ml-[21px] h-4 w-0.5 rounded-full bg-line" />}
                  <div className="flex items-center gap-3.5">
                    <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-xl ${i === PATH.length - 1 ? "bg-night text-night-ink" : "bg-accent-soft text-accent"}`}><Icon size={20} strokeWidth={1.75} /></span>
                    <div><p className="leading-tight font-semibold">{title}</p><p className="mt-0.5 text-sm leading-snug text-ink-2">{text}</p></div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="core" className={`${WRAP} pb-16 lg:pb-[88px]`}>
          <div className="flex flex-col gap-8 rounded-[28px] bg-night p-7 sm:p-10 lg:flex-row lg:items-center lg:gap-12 lg:p-12">
            <div className="flex flex-1 flex-col gap-4">
              <p className={`${EYEBROW} text-night-accent`}>Start here · Version {version.get(CORE_SLUG)}</p>
              <h2 id="core" className="text-[32px] leading-[1.1] font-bold tracking-[-0.03em] text-night-ink lg:text-[40px]">Connect Core</h2>
              <p className="max-w-[560px] text-[17px] leading-[1.55] text-night-ink-2 lg:text-lg">The signed connection between your website and Connect, with settings, diagnostics, caching and error reporting. Every other PR AI plugin needs it.</p>
              <Link href={`/welcome/plugins/${CORE_SLUG}`} className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-night-accent hover:underline">More about Connect Core<ArrowRight size={16} aria-hidden /></Link>
            </div>
            <div className="flex flex-col gap-3.5 rounded-[20px] border border-night-line bg-night-2 p-7 lg:w-[420px]">
              <p className="text-xs leading-tight font-semibold tracking-[0.08em] text-night-ink-2 uppercase">You will need</p>
              <ul className="flex flex-col gap-3.5">{CORE_NEEDS.map((n) => <li key={n} className="flex items-start gap-2.5 text-[15px] leading-snug font-medium text-night-ink"><Check size={18} className="mt-px shrink-0 text-night-accent" aria-hidden />{n}</li>)}</ul>
            </div>
          </div>
        </section>

        <section aria-labelledby="addons" className={`${WRAP} flex flex-col gap-10 pb-16 lg:pb-28`}>
          <div className="flex flex-col gap-4">
            <p className={`${EYEBROW} text-accent`}>Add-ons</p>
            <h2 id="addons" className={`${H2} max-w-[820px]`}>Add only what the website needs.</h2>
          </div>
          <ul className="grid gap-6 lg:grid-cols-2">
            {ADDON_PAGES.map((p) => (
              <li key={p.slug} className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-6 shadow-[0_8px_24px_rgba(0,0,0,0.05)] sm:p-7">
                <div className="flex items-center gap-3.5">
                  <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><p.icon size={22} strokeWidth={1.75} /></span>
                  <h3 className="flex-1 text-xl leading-[1.2] font-semibold tracking-[-0.01em]">{p.name}</h3>
                  <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[13px] font-medium text-ink-2 tabular-nums"><span className="sr-only">Version </span>{version.get(p.slug)}</span>
                </div>
                <p className="text-base leading-normal text-ink-2">{p.text}</p>
                <div className="mt-auto flex flex-col gap-1 border-t border-line pt-4">
                  <p className="text-xs font-semibold tracking-[0.08em] text-ink-3 uppercase">Needs</p>
                  <p className="text-sm leading-[1.45] lg:min-h-[2.9em]">{p.needs}</p>
                </div>
                <Link href={`/welcome/plugins/${p.slug}`} className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-accent hover:underline">Details<span className="sr-only"> of {p.name}</span><ArrowRight size={16} aria-hidden /></Link>
              </li>
            ))}
            <li className="flex flex-col justify-center gap-3 rounded-[20px] border-[1.5px] border-dashed border-line bg-surface-2 p-6 sm:p-7">
              <h3 className="text-xl leading-[1.2] font-semibold tracking-[-0.01em]">Every add-on needs Connect Core</h3>
              <p className="max-w-[480px] text-base leading-normal text-ink-2">Install and connect Core first. Each add-on then checks its own requirements and tells you what is missing.</p>
              <a href="#install-steps" className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-accent hover:underline">See the install steps<ArrowDown size={16} aria-hidden /></a>
            </li>
          </ul>
        </section>

        <section aria-labelledby="install-steps" className={`${WRAP} flex flex-col gap-10 pb-16 lg:pb-[88px]`}>
          <div className="flex flex-col gap-4">
            <p className={`${EYEBROW} text-accent`}>Install</p>
            <h2 id="install-steps" className={`${H2} scroll-mt-28`}>Four steps.</h2>
          </div>
          <ol className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
            {STEPS.map(([title, text], i) => (
              <li key={title} className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-6">
                <span aria-hidden className="grid size-8 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-ink">{i + 1}</span>
                <h3 className="text-lg leading-tight font-semibold">{title}</h3>
                <p className="text-sm leading-normal text-ink-2">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="questions" className={`${WRAP} grid gap-8 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-14 lg:pb-[88px]`}>
          <div className="flex flex-col gap-4">
            <p className={`${EYEBROW} text-accent`}>Questions</p>
            <h2 id="questions" className={`${H2} scroll-mt-28`}>Asked before installing.</h2>
            <p className="text-[17px] leading-[1.55] text-ink-2">Each answer comes from the plugin’s own readme.</p>
          </div>
          <div className="overflow-hidden rounded-[20px] border border-line bg-surface">
            {QUESTIONS.map(([q, a]) => (
              <details key={q} className="group border-t border-line first:border-t-0">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 text-[17px] leading-snug font-semibold hover:bg-surface-2 sm:px-7 [&::-webkit-details-marker]:hidden">{q}<ChevronDown size={20} aria-hidden className="shrink-0 text-ink-3 transition-transform group-open:rotate-180" /></summary>
                <p className="px-5 pb-6 text-base leading-[1.55] text-ink-2 sm:px-7">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="closing" className={`${WRAP} pb-16 lg:pb-28`}>
          <div className="flex flex-col gap-8 rounded-[28px] bg-night bg-[linear-gradient(180deg,transparent_30%,color-mix(in_srgb,var(--night-accent)_22%,transparent))] p-7 sm:p-10 lg:flex-row lg:items-center lg:gap-12 lg:p-14">
            <div className="flex flex-1 flex-col gap-3">
              <h2 id="closing" className="text-[28px] leading-[1.1] font-bold tracking-[-0.03em] text-night-ink lg:text-4xl">Ready to connect a site?</h2>
              <p className="max-w-[600px] text-base leading-[1.55] text-night-ink-2 lg:text-[17px]">Your Connect administrator provides the ZIP files and the key for your site. The plugins are not on the public WordPress plugin directory.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/" className={`${PILL} bg-night-ink text-night hover:opacity-90`}>Open {brand.product}</Link>
              <Link href="/welcome" className={`${PILL} border border-night-line text-night-ink hover:bg-night-2`}>Back to overview</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
