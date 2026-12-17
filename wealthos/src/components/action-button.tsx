"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/actions";
import { Button, type ButtonProps } from "@/components/ui";

/** Runs a Server Action and shows its result inline. `confirm` asks first. */
export function ActionButton({
  action,
  children,
  confirm,
  pendingLabel = "Working…",
  ...props
}: Omit<ButtonProps, "onClick"> & { action: () => Promise<ActionResult>; confirm?: string; pendingLabel?: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<ActionResult | null>(null);
  const run = () => {
    if (confirm && !window.confirm(confirm)) return;
    start(async () => {
      const res = await action();
      setResult(res);
      if (res.ok) router.refresh();
    });
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button {...props} onClick={run} disabled={pending || props.disabled}>
        {pending ? pendingLabel : children}
      </Button>
      <span role="status" className={result && !result.ok ? "text-[13px] text-negative" : "text-[13px] text-ink-3"}>
        {result ? (result.ok ? (result.message ?? "") : result.error) : ""}
      </span>
    </span>
  );
}
