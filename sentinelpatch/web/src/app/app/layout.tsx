import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Shell } from "@/components/shell";
import { dbFor, requireOrg } from "@/lib/auth";
export const metadata: Metadata = { robots: { index: false } };
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireOrg(), orgs = await dbFor(s, (q) => q<any>("select id, name from organisations order by name"));
  return <Shell org={{ id: s.org.id, name: s.org.name, isDemo: s.org.isDemo, role: s.org.role }} orgs={orgs} person={s.name} provider={s.provider?.name ?? null} collapsed={(await cookies()).get("nav")?.value === "closed"}>{children}</Shell>;
}
