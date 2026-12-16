"use client";

import * as React from "react";
import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { setTheme } from "@/app/actions";
import { signOut } from "@/app/login/actions";
import { cn } from "@/lib/cn";

type Theme = "light" | "dark" | "system";

export function AccountFooter({ email, theme, demo }: { email: string; theme: Theme; demo: boolean }) {
  const [current, setCurrent] = React.useState<Theme>(theme);
  const [, start] = React.useTransition();
  const choose = (t: Theme) => {
    setCurrent(t);
    // Apply immediately; the cookie keeps it for the next server render.
    if (t === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
    start(() => setTheme(t));
  };
  const options: { value: Theme; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "system", label: "System", icon: Monitor },
    { value: "dark", label: "Dark", icon: Moon },
  ];
  return (
    <div className="space-y-2.5">
      <div role="radiogroup" aria-label="Appearance" className="flex rounded-full bg-surface-2 p-0.5">
        {options.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={current === value}
            onClick={() => choose(value)}
            className={cn(
              "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-full text-xs",
              current === value ? "bg-surface font-medium text-ink shadow-card" : "text-ink-3 hover:text-ink",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="min-w-0 truncate text-xs text-ink-3" title={email}>
          {demo ? "Demonstration workspace" : email}
        </span>
        {!demo ? (
          <form action={signOut}>
            <button type="submit" className="flex items-center gap-1 rounded-full px-2 py-1 text-xs text-ink-2 hover:bg-surface-2 hover:text-ink">
              <LogOut className="size-3.5" aria-hidden />
              Sign out
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
