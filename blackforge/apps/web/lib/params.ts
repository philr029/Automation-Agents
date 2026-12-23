"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";
/** A URL search parameter as state. The address changes at once, so setting several in a row keeps them all. Setting a value to null, or to the default, removes it. */
export function useParam(name: string, fallback = ""): [string, (v: string | null) => void] {
  const p = useSearchParams(), path = usePathname();
  const set = useCallback((v: string | null) => { const n = new URLSearchParams(window.location.search); if (v === null || v === fallback) n.delete(name); else n.set(name, v); const s = n.toString(); window.history.replaceState(null, "", s ? `${path}?${s}` : path); }, [name, fallback, path]);
  return [p.get(name) ?? fallback, set];
}
/** Drives a create dialog from ?new=1. */
export function useNew(): [boolean, (open: boolean) => void] { const [v, set] = useParam("new"); return [v === "1", (o) => set(o ? "1" : null)]; }
