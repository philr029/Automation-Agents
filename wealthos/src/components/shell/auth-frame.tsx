import { brand } from "@/lib/brand";
import { Card } from "@/components/ui";
import { Logo } from "./nav";

/** Centred card used by sign-in, verification, setup and offline screens. */
export function AuthFrame({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="page-in w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo />
          <p className="text-[13px] text-ink-3">{brand.tagline}</p>
        </div>
        <Card className="p-6">
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description ? <p className="mt-1 text-sm leading-relaxed text-ink-3">{description}</p> : null}
          <div className="mt-5">{children}</div>
        </Card>
      </div>
    </main>
  );
}
