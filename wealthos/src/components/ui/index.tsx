import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/cn";

/* --------------------------------- Button --------------------------------- */

export const buttonVariants = cva(
  // The ::after extends the pointer target to at least 44px without changing the visual size.
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-colors after:absolute after:left-1/2 after:top-1/2 after:h-full after:min-h-11 after:w-full after:min-w-11 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-accent-ink hover:opacity-90",
        secondary: "bg-surface-2 text-ink hover:bg-line border border-line",
        ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
        danger: "bg-negative-soft text-negative hover:opacity-80",
      },
      size: { sm: "h-8 px-3", md: "h-10 px-4", icon: "size-9", "icon-sm": "size-8" },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

/* ---------------------------------- Card ---------------------------------- */

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("min-w-0 rounded-card border border-line bg-surface shadow-card", className)} {...props} />;
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-5 pt-5", className)}>
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
        {description ? <p className="mt-0.5 text-[13px] leading-snug text-ink-3">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function CardBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5", className)} {...props} />;
}

/* ---------------------------------- Stat ---------------------------------- */

export function Delta({ value, label, goodWhenUp = true }: { value: number; label: string; goodWhenUp?: boolean }) {
  const up = value > 0;
  const flat = value === 0 || !Number.isFinite(value);
  const good = flat ? null : up === goodWhenUp;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[13px] font-medium",
        good == null ? "text-ink-3" : good ? "text-positive" : "text-negative",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  size = "md",
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  size?: "md" | "lg";
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-[13px] text-ink-3">{label}</div>
      <div className={cn("mt-1 truncate font-semibold tracking-tight text-ink", size === "lg" ? "text-4xl sm:text-5xl" : "text-2xl")}>{value}</div>
      {sub ? <div className="mt-1 text-[13px] text-ink-3">{sub}</div> : null}
    </div>
  );
}

/* ---------------------------------- Badge --------------------------------- */

const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-ink-2 border border-line",
      accent: "bg-accent-soft text-accent",
      positive: "bg-positive-soft text-positive",
      negative: "bg-negative-soft text-negative",
      warning: "bg-warning-soft text-warning",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

/* -------------------------------- Progress -------------------------------- */

export function Progress({
  value,
  label,
  tone = "accent",
  className,
}: {
  /** 0–1 */
  value: number;
  label: string;
  tone?: "accent" | "positive" | "warning" | "negative";
  className?: string;
}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100;
  const fill = { accent: "bg-accent", positive: "bg-positive", warning: "bg-warning", negative: "bg-negative" }[tone];
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn("h-2 w-full overflow-hidden rounded-full bg-surface-2", className)}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-500", fill)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ---------------------------------- Table --------------------------------- */

export function TableWrap({ className, children, label }: { className?: string; children: React.ReactNode; label: string }) {
  return (
    <div className={cn("relative overflow-x-auto", className)} role="region" aria-label={label} tabIndex={0}>
      <table className="w-full min-w-[520px] border-collapse text-sm">{children}</table>
    </div>
  );
}

export function Th({ className, numeric, ...props }: React.ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return (
    <th
      scope="col"
      className={cn("border-b border-line px-5 py-2.5 text-left text-xs font-medium text-ink-3", numeric && "text-right", className)}
      {...props}
    />
  );
}

export function Td({ className, numeric, ...props }: React.TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn("border-b border-line px-5 py-3 align-middle text-ink", numeric && "tabular text-right", className)} {...props} />;
}

/* ------------------------------ Page furniture ----------------------------- */

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[32px]">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-ink-3">{description}</p> : null}
      </div>
      {actions ? <div className="no-print flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  body: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon ? <div className="mb-3 grid size-11 place-items-center rounded-full bg-surface-2 text-ink-3 [&_svg]:size-5">{icon}</div> : null}
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-3">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/** A labelled note that separates what kind of statement follows. */
export function Note({
  kind,
  children,
  className,
}: {
  kind: "projection" | "assumption" | "fact" | "education" | "warning";
  children: React.ReactNode;
  className?: string;
}) {
  const meta = {
    projection: { label: "Projection", tone: "accent" as const },
    assumption: { label: "Assumption", tone: "neutral" as const },
    fact: { label: "From your data", tone: "positive" as const },
    education: { label: "Educational", tone: "neutral" as const },
    warning: { label: "Check this", tone: "warning" as const },
  }[kind];
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl bg-surface-2 px-3.5 py-3 text-[13px] leading-relaxed text-ink-2", className)}>
      <Badge tone={meta.tone} className="mt-px shrink-0">
        {meta.label}
      </Badge>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} aria-hidden />;
}

/* ------------------------------- Form fields ------------------------------ */

export const fieldClass =
  "h-10 w-full rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 disabled:opacity-50";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1.5 block text-[13px] font-medium text-ink-2", className)} {...props} />;
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldClass, className)} {...props} />;
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(fieldClass, "pr-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldClass, "h-auto min-h-20 py-2", className)} {...props} />;
}
