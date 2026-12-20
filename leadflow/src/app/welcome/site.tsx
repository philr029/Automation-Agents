import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { env } from "@/lib/env";
import { SiteMenu } from "./site-menu";

/* Shared frame of the public product website (Figma file "PR AI — Connect website"). Wording only: no data, no forms. */

export const PILL = "inline-flex items-center justify-center rounded-full px-[22px] py-[13px] text-[15px] leading-tight font-semibold whitespace-nowrap transition";
export const WRAP = "mx-auto w-full max-w-[1440px] px-5 sm:px-10 xl:px-[120px]";

export const NAV = [["/welcome#how-it-works", "How it works"], ["/welcome/plugins", "Plugins"], ["/welcome#safeguards", "Safeguards"], ["/welcome#status", "Status"], ["/welcome/plugins#questions", "Questions"]];

/** Link-preview details (Open Graph) for a website page. The picture is a fixed file in public/brand/. */
export function social(title: string, description: string, path: string): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: `${env.baseUrl}/brand/social-preview.png`, width: 1200, height: 630, alt: `${brand.full}. ${brand.tagline}` };
  return {
    openGraph: { type: "website", siteName: brand.full, locale: "en_GB", title: `${title} · ${brand.full}`, description, url: `${env.baseUrl}${path}`, images: [image] },
    twitter: { card: "summary_large_image", title: `${title} · ${brand.full}`, description, images: [image.url] },
  };
}

export function SiteHeader({ current }: { current?: string }) {
  const open = env.isDemo ? "Open the demo" : `Open ${brand.product}`;
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-surface">
      <div className={`${WRAP} relative flex items-center justify-between gap-3 py-3 lg:py-5`}>
        <Link href="/welcome" className="flex items-center gap-2 text-lg tracking-[-0.01em] text-ink-2" aria-label={`${brand.full} home`}><Logo compact /><span>{brand.product}</span></Link>
        <nav aria-label="Sections" className="hidden items-center gap-8 text-[15px] font-medium text-ink-2 lg:flex">{NAV.map(([href, label]) => <a key={href} href={href} aria-current={href === current ? "page" : undefined} className="hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink">{label}</a>)}</nav>
        <div className="flex items-center gap-2">
          <Link href="/" className={`${PILL} bg-accent text-accent-ink hover:bg-brand-700 max-sm:px-4 max-sm:py-2.5`}>{open}</Link>
          <SiteMenu links={[...NAV, ["/login", "Sign in"], ["/install", "Install the app"]]} current={current} />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className={`${WRAP} flex flex-col gap-4 py-8 lg:flex-row lg:items-center lg:justify-between lg:py-10`}>
        <span className="flex items-center gap-2 text-[15px] text-ink-2"><Logo compact /><span>{brand.product}</span></span>
        <p className="text-sm text-ink-3">Internal platform. Figures shown are synthetic examples.</p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-7 gap-y-2 text-sm font-medium text-ink-2"><Link href="/welcome/plugins" className="hover:text-ink">Plugins</Link><Link href="/login" className="hover:text-ink">Sign in</Link><Link href="/install" className="hover:text-ink">Install the app</Link></nav>
      </div>
    </footer>
  );
}
