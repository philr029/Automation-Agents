"use client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { ApiError } from "@/lib/api";
import { Providers } from "./ui";
export function Client({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && ((e as ApiError).status === 0 || (e as ApiError).status >= 502) } } }));
  return <QueryClientProvider client={qc}><Providers>{children}</Providers></QueryClientProvider>;
}
