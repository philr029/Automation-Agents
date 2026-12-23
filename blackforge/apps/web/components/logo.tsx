import { cx } from "@/lib/format";

/** An anvil with a heated billet. Only the billet carries colour or moves: that is the brand. */
export function Mark({ size = 28, state = "still", className }: { size?: number; state?: "still" | "strike" | "working"; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={className}>
      <path fill="currentColor" d="M2 12 L30 12 L30 17 L21 17 L21 21 L26 25 L26 28 L7 28 L7 25 L12 21 L12 17 C8 17 4 15 2 12 Z" />
      <rect className={state === "strike" ? "bf-strike" : state === "working" ? "bf-heat" : undefined} x="13" y="6" width="12" height="3" fill="var(--bf-cyan)" />
    </svg>
  );
}
export function Lockup({ className, state }: { className?: string; state?: "strike" }) {
  return <span className={cx("inline-flex items-center gap-2.5", className)}><Mark size={26} state={state} /><span className="text-[15px] font-semibold tracking-[0.09em]">BLACKFORGE</span></span>;
}
export function Loading({ label = "Loading" }: { label?: string }) {
  return <div role="status" className="grid place-items-center gap-3 py-20 text-ink-3"><Mark size={36} state="working" /><span className="text-label">{label}</span></div>;
}
