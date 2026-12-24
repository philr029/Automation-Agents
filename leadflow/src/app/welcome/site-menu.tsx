"use client";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";

/** Phone and tablet menu of the product website. Links only: it holds no data and makes no request. */
export function SiteMenu({ links, current }: { links: string[][]; current?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="lg:hidden">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="site-menu" aria-label={open ? "Close menu" : "Open menu"}
        className="grid size-10 place-items-center rounded-full border border-line text-ink hover:bg-surface-2">{open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}</button>
      {open && (
        <nav id="site-menu" aria-label="Sections" className="absolute inset-x-0 top-full border-b border-line bg-surface shadow-[0_16px_40px_rgba(0,0,0,0.08)]">
          <ul className="mx-auto flex w-full max-w-[1440px] flex-col px-5 py-2 sm:px-10">
            {links.map(([href, label]) => (
              <li key={href} className="border-t border-line first:border-t-0">
                <a href={href} onClick={() => setOpen(false)} aria-current={href === current ? "page" : undefined} className="block py-3.5 text-[17px] font-medium text-ink-2 hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink">{label}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
