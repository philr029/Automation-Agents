import Link from "next/link";
import { ThemeButton } from "@/components/shell";
import { Logo } from "@/components/ui";
const nav = [["/features", "Features"], ["/platform", "How it works"], ["/demo", "Demo"], ["/downloads", "Downloads"], ["/docs", "Documentation"], ["/support", "Support"]];
export default function Site({ children }: { children: React.ReactNode }) {
  const links = nav.map(([h, l]) => <Link key={h} href={h!} className="flex min-h-11 items-center rounded-lg px-3 text-[.93rem] text-muted hover:text-ink">{l}</Link>);
  return <div className="flex min-h-screen flex-col" style={{ background: "var(--glow), var(--bg)" }}><a href="#main" className="btn btn-primary fixed left-3 top-3 z-50 -translate-y-24 focus:translate-y-0">Skip to content</a>
    <header className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-5 py-4 sm:px-8"><Link href="/" aria-label="SentinelPatch home"><Logo /></Link><nav aria-label="Main" className="hidden lg:flex">{links}</nav><div className="flex items-center gap-2"><span className="hidden sm:block"><ThemeButton /></span><Link href="/login" className="btn btn-primary">Sign in</Link><details className="relative lg:hidden"><summary className="btn btn-secondary list-none px-3">Menu</summary><nav aria-label="Main, small screens" className="card absolute right-0 z-40 mt-2 grid w-52 p-2 shadow-2xl">{links}</nav></details></div></header>
    <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-5 outline-none sm:px-8">{children}</main>
    <footer className="mt-24 border-t border-line"><div className="mx-auto flex max-w-7xl flex-wrap items-start justify-between gap-8 px-5 py-10 sm:px-8"><div className="max-w-sm"><Logo /><p className="small mt-3">Defensive vulnerability management for computers you are allowed to manage. Readiness results are not Cyber Essentials certification.</p></div><nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 text-sm">{[...nav, ["/contact", "Contact"], ["/privacy", "Privacy and data"]].map(([h, l]) => <Link key={h} href={h!} className="flex min-h-9 items-center text-muted hover:text-ink">{l}</Link>)}</nav></div></footer></div>;
}
