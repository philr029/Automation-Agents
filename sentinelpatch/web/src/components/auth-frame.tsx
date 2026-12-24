import Link from "next/link";
import { Logo } from "./ui";
import { ThemeButton } from "./shell";
export const AuthFrame = ({ title, intro, children, wide }: { title: string; intro?: React.ReactNode; children: React.ReactNode; wide?: boolean }) => <div className="min-h-screen" style={{ background: "var(--glow), var(--bg)" }}><header className="flex items-center justify-between px-5 py-4 sm:px-8"><Link href="/" aria-label="SentinelPatch home"><Logo /></Link><ThemeButton /></header><main className={`mx-auto px-5 pb-20 pt-8 sm:pt-14 ${wide ? "max-w-4xl" : "max-w-md"}`}><h1>{title}</h1>{intro && <div className="mt-2 text-muted">{intro}</div>}<div className="mt-7">{children}</div></main></div>;
