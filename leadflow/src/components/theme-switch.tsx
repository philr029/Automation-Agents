import { Monitor, Moon, Sun } from "lucide-react";
import { setTheme } from "@/app/actions";
import type { ThemeChoice } from "@/lib/brand";

const OPTIONS: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [{ value: "system", label: "Match device", icon: Monitor }, { value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }];

/** Light / dark / match device. Stored in a cookie and applied on the server, so there is no flash and no inline script. */
export function ThemeSwitch({ current }: { current: ThemeChoice }) {
  return (
    <form action={setTheme} className="inline-flex rounded-lg border border-line p-0.5" aria-label="Colour theme">
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button key={value} name="theme" value={value} title={label} aria-label={label} aria-pressed={current === value}
          className={`rounded-md p-1.5 ${current === value ? "bg-accent-soft text-accent" : "text-ink-3 hover:text-ink"}`}><Icon className="size-3.5" aria-hidden /></button>
      ))}
    </form>
  );
}
