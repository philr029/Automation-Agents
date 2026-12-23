"use client";

import * as React from "react";
import { Dialog as RDialog } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export const Dialog = RDialog.Root;
export const DialogTrigger = RDialog.Trigger;
export const DialogClose = RDialog.Close;

export function DialogContent({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm" />
      <RDialog.Content
        className={cn(
          "fixed z-50 flex max-h-[92dvh] w-full flex-col border border-line bg-surface shadow-card",
          "inset-x-0 bottom-0 rounded-t-3xl sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5">
          <div>
            <RDialog.Title className="text-lg font-semibold tracking-tight text-ink">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="mt-0.5 text-[13px] text-ink-3">{description}</RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{title}</RDialog.Description>
            )}
          </div>
          <RDialog.Close className="relative grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-2 after:absolute after:-inset-1.5 after:content-[''] hover:text-ink" aria-label="Close">
            <X className="size-4" />
          </RDialog.Close>
        </div>
        <div className="overflow-y-auto px-6 pb-6 pt-4">{children}</div>
      </RDialog.Content>
    </RDialog.Portal>
  );
}
