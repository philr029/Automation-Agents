import { cookies } from "next/headers";
import Link from "next/link";
import { PageView, ThemeToggle } from "@/components/client";
import { SiteNav, type Menu } from "@/components/site-nav";
import { JsonLd, Logo } from "@/components/ui";
import { appUrl, brand } from "@/lib/brand";
import { nonce, words } from "@/lib/site";
const menu: Menu = [
  { label: "Services", href: "/services", items: [["/services", "All services"], ["/cyber-essentials", "Cyber Essentials"], ["/cyber-essentials-plus", "Cyber Essentials Plus"], ["/iso", "ISO consultancy"], ["/cybersecurity", "Cybersecurity"], ["/ai-consultancy", "AI consultancy"], ["/ai-governance", "AI governance"], ["/ai-training", "Corporate AI training"], ["/automation", "Automation"]].map(([href, label]) => ({ href: href!, label: label! })) },
  { label: "Software", href: "/software" }, { label: "Academy", href: "/academy" },
  { label: "Resources", href: "/resources", items: [["/assessments", "Free assessments"], ["/resources", "Templates and downloads"], ["/blog", "Articles"], ["/help", "Help centre"], ["/industries", "Industries"], ["/about", "About us"], ["/faq", "Questions"]].map(([href, label]) => ({ href: href!, label: label! })) },
  { label: "Pricing", href: "/pricing" },
];
const foot: [string, [string, string][]][] = [["Services", [["/cyber-essentials", "Cyber Essentials"], ["/iso", "ISO consultancy"], ["/ai-consultancy", "AI consultancy"], ["/automation", "Automation"], ["/academy", "Training Academy"], ["/software", "Compliance software"]]], ["Learn", [["/assessments", "Free assessments"], ["/resources", "Resources"], ["/blog", "Articles"], ["/help", "Help centre"], ["/verify", "Check a certificate"]]], ["Company", [["/about", "About"], ["/industries", "Industries"], ["/pricing", "Pricing"], ["/contact", "Contact"], ["/support", "Support"], ["/status", "Service status"]]], ["Trust", [["/security", "Security and trust"], ["/privacy", "Privacy"], ["/cookies", "Cookies"], ["/terms", "Terms"], ["/accessibility", "Accessibility"]]]];
export default async function Layout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("theme")?.value ?? "system", w = await words();
  return <div className="flex min-h-dvh flex-col">{w.banner && <p className="on-navy px-5 py-2.5 text-center text-[0.92rem]">{w.banner}</p>}
    <header className="no-print sticky top-0 z-40 border-b bg-page"><div className="wrap flex min-h-[4.5rem] items-center justify-between gap-4"><Logo /><SiteNav menu={menu} theme={<ThemeToggle initial={theme} />} /></div></header>
    <main id="main" className="page-in flex-1">{children}</main>
    <footer className="on-navy no-print pb-10 pt-16"><div className="wrap"><div className="grid gap-10 lg:grid-cols-[1.3fr_2.7fr]"><div><Logo /><p className="mt-3 text-muted">{brand.tagline}</p></div><div className="grid grid-cols-2 gap-8 sm:grid-cols-4">{foot.map(([t, l]) => <nav key={t} aria-label={t}><p className="mb-2 font-display font-medium">{t}</p><ul>{l.map(([h, n]) => <li key={h}><Link href={h} className="inline-flex min-h-9 items-center text-[0.95rem] text-muted hover:text-ink hover:underline">{n}</Link></li>)}</ul></nav>)}</div></div><p className="small mt-12 border-t pt-6 lg:pr-80">{brand.name} helps organisations prepare. It is not a certification body and does not issue Cyber Essentials or ISO certificates. Readiness scores are internal indicators, not official results. Company details will appear here once the business is registered.</p></div></footer>
    <PageView /><JsonLd nonce={await nonce()} data={{ "@context": "https://schema.org", "@type": "Organization", name: brand.name, url: appUrl(), logo: `${appUrl()}/icons/icon-512.png`, description: brand.description, areaServed: "GB" }} /></div>;
}
