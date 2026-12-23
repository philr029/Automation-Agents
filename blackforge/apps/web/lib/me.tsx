"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useGet } from "./api";

export interface Me { id: string; email: string; display_name: string | null; timezone: string; preferences: Record<string, any>; organisation: { id: string; name: string; storage_quota_bytes: number }; role: string; permissions: string[]; unread: number; session_id: string }
const Ctx = createContext<Me | null>(null);
export function MeProvider({ value, children }: { value: Me; children: ReactNode }) { const { data } = useGet<Me>("/me", { initialData: value, refetchInterval: 60_000, staleTime: 15_000 }); return <Ctx.Provider value={data ?? value}>{children}</Ctx.Provider>; }
export function useMe(): Me { const m = useContext(Ctx); if (!m) throw new Error("useMe outside the app shell"); return m; }
/** Hides controls the role cannot use. The API and row-level security enforce it. */
export const useCan = (p = "records.write") => useMe().permissions.includes(p);
