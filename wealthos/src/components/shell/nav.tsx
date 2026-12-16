"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Bot,
  CalendarClock,
  FileText,
  Home,
  Landmark,
  LineChart,
  ListOrdered,
  MoreHorizontal,
  PiggyBank,
  Repeat,
  Scale,
  Settings,
  Sparkles,
  Target,
  Wallet,
  X,
} from "lucide-react";
import { Dialog as RDialog } from "radix-ui";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/cn";

export const NAV = [
  { href: "/", label: "Overview", icon: Home },
  { href: "/net-worth", label: "Net Worth", icon: Scale },
  { href: "/investments", label: "Investments", icon: LineChart },
  { href: "/simulator", label: "Wealth Simulator", icon: Sparkles },
  { href: "/budget", label: "Budget", icon: Wallet },
  { href: "/transactions", label: "Transactions", icon: ListOrdered },
  { href: "/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/goals", label: "Financial Goals", icon: Target },
  { href: "/pensions", label: "Pensions", icon: PiggyBank },
  { href: "/uk-finance", label: "UK Finance", icon: Landmark },
  { href: "/ai", label: "AI Intelligence", icon: Bot },
  { href: "/reports", label: "Reports", icon: FileText },
  { href: "/automations", label: "Automations", icon: CalendarClock },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

/** The four destinations used most often on a phone; everything else is under More. */
const MOBILE_PRIMARY = ["/", "/investments", "/budget", "/transactions"];

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

export function Logo({ className }: { className?: string }) {
  // Two files, switched by theme with CSS so there is no flash and no script.
  return (
    <span className={cn("inline-flex", className)}>
      <Image src={brand.logo.light} alt={brand.full} width={brand.logo.width} height={brand.logo.height} priority unoptimized className="logo-light h-7 w-auto" />
      <Image src={brand.logo.dark} alt={brand.full} width={brand.logo.width} height={brand.logo.height} priority unoptimized className="logo-dark h-7 w-auto" />
    </span>
  );
}

export function Sidebar({ footer }: { footer: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-glass backdrop-blur-xl lg:flex">
      <div className="px-5 pb-4 pt-6">
        <Link href="/" aria-label={`${brand.full} home`}>
          <Logo />
        </Link>
      </div>
      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 pb-4">
        <ul className="space-y-0.5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                    active ? "bg-accent-soft font-medium text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                  )}
                >
                  <Icon className="size-[18px]" aria-hidden />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-line p-3">{footer}</div>
    </aside>
  );
}

export function MobileNav({ footer }: { footer: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const primary = NAV.filter((n) => MOBILE_PRIMARY.includes(n.href));
  const moreActive = !primary.some((n) => isActive(pathname, n.href));
  const item = "flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px]";
  return (
    <>
      <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-glass px-4 backdrop-blur-xl lg:hidden">
        <Link href="/" aria-label={`${brand.full} home`}>
          <Logo />
        </Link>
      </header>
      <nav
        aria-label="Primary"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-glass pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto flex max-w-md items-stretch gap-1 px-2 py-1.5">
          {primary.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href} className="flex min-w-0 flex-1">
                <Link href={href} aria-current={active ? "page" : undefined} className={cn(item, active ? "font-medium text-accent" : "text-ink-3")}>
                  <Icon className="size-[22px]" aria-hidden />
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}
          <li className="flex min-w-0 flex-1">
            <RDialog.Root open={open} onOpenChange={setOpen}>
              <RDialog.Trigger className={cn(item, moreActive ? "font-medium text-accent" : "text-ink-3")}>
                <MoreHorizontal className="size-[22px]" aria-hidden />
                <span>More</span>
              </RDialog.Trigger>
              <RDialog.Portal>
                <RDialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
                <RDialog.Content className="fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto rounded-t-3xl border border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
                  <div className="mb-3 flex items-center justify-between px-1">
                    <RDialog.Title className="text-lg font-semibold tracking-tight">All sections</RDialog.Title>
                    <RDialog.Description className="sr-only">Every section of {brand.product}</RDialog.Description>
                    <RDialog.Close aria-label="Close" className="grid size-11 place-items-center rounded-full bg-surface-2 text-ink-2">
                      <X className="size-4" />
                    </RDialog.Close>
                  </div>
                  <ul className="grid grid-cols-3 gap-2">
                    {NAV.map(({ href, label, icon: Icon }) => {
                      const active = isActive(pathname, href);
                      return (
                        <li key={href}>
                          <Link
                            href={href}
                            onClick={() => setOpen(false)}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex h-20 flex-col items-center justify-center gap-1.5 rounded-2xl px-1 text-center text-xs",
                              active ? "bg-accent-soft font-medium text-accent" : "bg-surface-2 text-ink-2",
                            )}
                          >
                            <Icon className="size-5" aria-hidden />
                            {label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-4 border-t border-line pt-3">{footer}</div>
                </RDialog.Content>
              </RDialog.Portal>
            </RDialog.Root>
          </li>
        </ul>
      </nav>
    </>
  );
}
