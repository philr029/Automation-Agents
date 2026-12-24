"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, EyeOff, SlidersHorizontal } from "lucide-react";
import { saveSettings } from "@/app/actions";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

export interface Widget {
  key: string;
  title: string;
  /** Wide widgets span the full row on large screens. */
  wide?: boolean;
  node: React.ReactNode;
}

/** The Overview grid. In customise mode each widget can be moved or hidden; the layout is saved to settings. */
export function DashboardGrid({ widgets, order, hidden }: { widgets: Widget[]; order: string[]; hidden: string[] }) {
  const router = useRouter();
  const byKey = new Map(widgets.map((w) => [w.key, w]));
  const normalise = (o: string[]) => [...o.filter((k) => byKey.has(k)), ...widgets.map((w) => w.key).filter((k) => !o.includes(k))];
  const [editing, setEditing] = React.useState(false);
  const [layout, setLayout] = React.useState(() => normalise(order));
  const [off, setOff] = React.useState(() => new Set(hidden));
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);

  const move = (key: string, delta: number) =>
    setLayout((l) => {
      const i = l.indexOf(key);
      const j = i + delta;
      if (j < 0 || j >= l.length) return l;
      const next = l.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const toggle = (key: string) =>
    setOff((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const save = () =>
    start(async () => {
      const res = await saveSettings({ dashboard_order: layout, dashboard_hidden: [...off] });
      if (res.ok) {
        setEditing(false);
        setError(null);
        router.refresh();
      } else setError(res.error ?? "Could not save the layout.");
    });
  const cancel = () => {
    setLayout(normalise(order));
    setOff(new Set(hidden));
    setEditing(false);
    setError(null);
  };

  const visible = layout.filter((k) => editing || !off.has(k));
  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center justify-end gap-2">
        {error ? (
          <span role="alert" className="mr-auto text-sm text-negative">
            {error}
          </span>
        ) : null}
        {editing ? (
          <>
            <span className="mr-auto text-[13px] text-ink-3">Move or hide widgets, then save.</span>
            <Button variant="ghost" onClick={cancel} disabled={pending}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={pending}>
              {pending ? "Saving…" : "Save layout"}
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            <SlidersHorizontal />
            Customise
          </Button>
        )}
      </div>
      {visible.length === 0 ? <p className="rounded-card border border-line bg-surface p-8 text-center text-sm text-ink-3">Every widget is hidden. Choose Customise to bring some back.</p> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {visible.map((key, i) => {
          const w = byKey.get(key)!;
          const isOff = off.has(key);
          return (
            <section key={key} aria-label={w.title} data-widget={key} className={cn("min-w-0", w.wide && "lg:col-span-2", editing && isOff && "opacity-45")}>
              {editing ? (
                <div className="mb-1.5 flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-2 py-1">
                  <span className="truncate px-1 text-[13px] font-medium text-ink-2">{w.title}</span>
                  <span className="flex shrink-0 gap-0.5">
                    <Button variant="ghost" size="icon-sm" aria-label={`Move ${w.title} up`} disabled={i === 0} onClick={() => move(key, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Move ${w.title} down`} disabled={i === visible.length - 1} onClick={() => move(key, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={isOff ? `Show ${w.title}` : `Hide ${w.title}`} aria-pressed={isOff} onClick={() => toggle(key)}>
                      {isOff ? <EyeOff /> : <Eye />}
                    </Button>
                  </span>
                </div>
              ) : null}
              {w.node}
            </section>
          );
        })}
      </div>
    </div>
  );
}
