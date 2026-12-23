import type { ReactNode } from "react";
import { Lockup } from "./logo";
export function AuthFrame({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return <main className="grid min-h-dvh place-items-center px-5 py-10"><div className="w-full max-w-[380px]"><Lockup state="strike" /><h1 className="mt-10 text-display">{title}</h1>{sub && <div className="mt-2 text-ink-2">{sub}</div>}<div className="mt-7">{children}</div><p className="mt-12 text-cap text-ink-3">Intelligence. Investigation. Defence.</p></div></main>;
}
