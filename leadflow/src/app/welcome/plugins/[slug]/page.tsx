import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, CircleCheck, Code, Database, Settings, Trash2, WifiOff } from "lucide-react";
import { brand } from "@/lib/brand";
import { PLUGINS } from "@/modules/connect/plugins";
import { PILL, SiteFooter, SiteHeader, WRAP, social } from "../../site";
import { CORE_SLUG, PLUGIN_PAGES, pluginPage } from "../data";

/*
 * One page per plugin on the product website, designed in the Figma file "PR AI — Connect website"
 * (frame "PR AI — Connect / Plugin detail (1440)"). Served without a session: wording only, taken from
 * ../data.ts, which restates each plugin's readme. No records, no forms, no downloads.
 */
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = pluginPage((await params).slug);
  if (!p) return { title: "Plugin not found" };
  return { title: p.name, description: p.text, ...social(p.name, p.text, `/welcome/plugins/${p.slug}`) };
}

const CARD = "flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-6 sm:p-7";
const CARD_H = "flex items-center gap-3 text-lg leading-tight font-semibold";
const CHIP = "grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent";

export default async function PluginDetail({ params }: Props) {
  const p = pluginPage((await params).slug);
  if (!p) notFound();
  const version = PLUGINS.find((x) => x.slug === p.slug)?.version;
  const i = PLUGIN_PAGES.indexOf(p), prev = PLUGIN_PAGES[i - 1], next = PLUGIN_PAGES[i + 1];
  const core = p.slug === CORE_SLUG;
  return (
    <div className="bg-page text-ink">
      <SiteHeader current="/welcome/plugins" />
      <main>
        <section className={`${WRAP} flex flex-col gap-6 pt-12 pb-10 lg:pt-[88px] lg:pb-14`}>
          <Link href="/welcome/plugins" className="inline-flex items-center gap-1.5 self-start text-[15px] font-medium text-ink-2 hover:text-ink"><ArrowLeft size={16} aria-hidden />All plugins</Link>
          <div className="flex flex-wrap items-center gap-4">
            <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent"><p.icon size={28} strokeWidth={1.75} /></span>
            <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[13px] font-medium text-ink-2 tabular-nums">Version {version}</span>
            <span className={`rounded-full px-2.5 py-1 text-xs leading-tight font-semibold ${core ? "bg-accent-soft text-accent" : "bg-surface-2 text-ink-2"}`}>{core ? "Install this first" : "Add-on · needs Connect Core"}</span>
          </div>
          <h1 className="text-[36px] leading-[1.05] font-bold tracking-[-0.03em] text-balance sm:text-[52px] xl:text-[64px]">{p.name}</h1>
          <p className="max-w-[820px] text-[17px] leading-[1.55] text-ink-2 lg:text-[19px]">{p.intro}</p>
          <p className="max-w-[820px] border-l-2 border-accent pl-4 text-base leading-normal"><span className="font-semibold">Needs: </span>{p.needs}</p>
        </section>

        <section aria-label="What to know" className={`${WRAP} grid gap-6 pb-16 lg:grid-cols-2 lg:pb-[88px]`}>
          <div className={CARD}>
            <h2 className={CARD_H}><span aria-hidden className={CHIP}><Code size={18} /></span>What it adds to your site</h2>
            {p.shortcodes.length ? (
              <ul className="flex flex-col gap-3">{p.shortcodes.map(([code, what]) => (
                <li key={code} className="flex flex-col gap-1.5"><code className="self-start rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-[13px] font-medium break-all">{code}</code><span className="text-base leading-normal text-ink-2">{what}</span></li>
              ))}</ul>
            ) : <p className="text-base leading-normal text-ink-2">{core ? "Nothing on the public site. It provides the connection the other plugins use." : "No shortcode. Links are managed on the plugin’s settings page."}</p>}
          </div>
          <div className={CARD}>
            <h2 className={CARD_H}><span aria-hidden className={CHIP}><Settings size={18} /></span>Where to find it in WordPress</h2>
            <p><code className="rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-[13px] font-medium">{p.settings}</code></p>
            <p className="text-base leading-normal text-ink-2">{core ? "Enter the platform address, key id and signing secret there, or define them in wp-config.php." : "Its own settings page appears after activation, once Connect Core is connected."}</p>
          </div>
          <div className={CARD}><h2 className={CARD_H}><span aria-hidden className={CHIP}><Database size={18} /></span>What is stored on your website</h2><p className="text-base leading-normal text-ink-2">{p.stored}</p></div>
          <div className={CARD}><h2 className={CARD_H}><span aria-hidden className={CHIP}><WifiOff size={18} /></span>If Connect is unavailable</h2><p className="text-base leading-normal text-ink-2">{p.offline}</p></div>
          <div className={CARD}><h2 className={CARD_H}><span aria-hidden className={CHIP}><CircleCheck size={18} /></span>How to check it is working</h2><p className="text-base leading-normal text-ink-2">{p.check}</p></div>
          <div className={CARD}><h2 className={CARD_H}><span aria-hidden className={CHIP}><Trash2 size={18} /></span>What deleting it removes</h2><p className="text-base leading-normal text-ink-2">{p.removes}</p></div>
        </section>

        <nav aria-label="Other plugins" className={`${WRAP} grid gap-4 pb-16 sm:grid-cols-2 lg:pb-[88px]`}>
          {prev ? <Link href={`/welcome/plugins/${prev.slug}`} className="flex flex-col gap-1 rounded-[20px] border border-line bg-surface p-5 hover:bg-surface-2"><span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-3"><ArrowLeft size={14} aria-hidden />Previous</span><span className="text-lg font-semibold">{prev.name}</span></Link> : <span className="max-sm:hidden" />}
          {next && <Link href={`/welcome/plugins/${next.slug}`} className="flex flex-col items-end gap-1 rounded-[20px] border border-line bg-surface p-5 text-right hover:bg-surface-2"><span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-3">Next<ArrowRight size={14} aria-hidden /></span><span className="text-lg font-semibold">{next.name}</span></Link>}
        </nav>

        <section aria-labelledby="closing" className={`${WRAP} pb-16 lg:pb-28`}>
          <div className="flex flex-col gap-8 rounded-[28px] bg-night bg-[linear-gradient(180deg,transparent_30%,color-mix(in_srgb,var(--night-accent)_22%,transparent))] p-7 sm:p-10 lg:flex-row lg:items-center lg:gap-12 lg:p-14">
            <div className="flex flex-1 flex-col gap-3">
              <h2 id="closing" className="text-[28px] leading-[1.1] font-bold tracking-[-0.03em] text-night-ink lg:text-4xl">Install steps and common questions</h2>
              <p className="max-w-[600px] text-base leading-[1.55] text-night-ink-2 lg:text-[17px]">The four install steps and the questions asked before installing are on the plugins page. Your Connect administrator provides the ZIP file.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/welcome/plugins#install-steps" className={`${PILL} bg-night-ink text-night hover:opacity-90`}>See the install steps</Link>
              <Link href="/" className={`${PILL} border border-night-line text-night-ink hover:bg-night-2`}>Open {brand.product}</Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
