"use client";
import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";

export class ApiError extends Error {
  constructor(message: string, public status: number, public fields: { field: string; message: string }[] = []) { super(message); }
}

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/bf${path}`, { method: init?.method ?? "GET", signal: init?.signal, headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined, body: init?.body !== undefined ? JSON.stringify(init.body) : undefined });
  } catch (e) { if ((e as Error).name === "AbortError") throw e; throw new ApiError("You appear to be offline.", 0); }
  if (r.status === 204) return undefined as T;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && !location.pathname.startsWith("/login")) location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw new ApiError(typeof data.detail === "string" ? data.detail : "Something went wrong. Try again.", r.status, data.fields);
  }
  return data as T;
}

/** GET with caching. The path is the cache key, so `refresh("/findings")` refetches every query under it. */
export function useGet<T = any>(path: string | null, options?: Partial<UseQueryOptions<T, ApiError>>) {
  return useQuery<T, ApiError>({ queryKey: [path], queryFn: ({ signal }) => api<T>(path!, { signal }), enabled: !!path, ...options });
}
export function useRefresh() {
  const qc = useQueryClient();
  return (...prefixes: string[]) => qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && prefixes.some((p) => (q.queryKey[0] as string).startsWith(p)) });
}
export function useSend<T = any, B = any>(method: string, path: string | ((b: B) => string), options?: { refresh?: string[]; onSuccess?: (t: T, b: B) => void; body?: (b: B) => unknown }) {
  const refresh = useRefresh();
  return useMutation<T, ApiError, B>({
    mutationFn: (b) => api<T>(typeof path === "function" ? path(b) : path, { method, body: method === "DELETE" ? undefined : options?.body ? options.body(b) : (b ?? {}) }),
    onSuccess: (t, b) => { if (options?.refresh) void refresh(...options.refresh); options?.onSuccess?.(t, b); },
  });
}

export interface Uploaded { id: string; original_name: string; size_bytes: number; sha256: string }
/** The browser sends file bytes straight to the API with a five-minute, single-use ticket. */
export async function upload(file: File, purpose: string, link?: { entity_type: string; entity_id: string }, onProgress?: (f: number) => void): Promise<Uploaded> {
  const t = await api<{ url: string; token: string }>("/files/tickets", { method: "POST", body: { name: file.name, size: file.size, purpose, ...link } });
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open("PUT", t.url); x.setRequestHeader("x-upload-ticket", t.token); x.setRequestHeader("content-type", "application/octet-stream");
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    x.onerror = () => no(new ApiError("The upload was interrupted. Try again.", 0));
    x.onload = () => { let d: any = {}; try { d = JSON.parse(x.responseText); } catch { /* not JSON */ } if (x.status < 300) ok(d); else no(new ApiError(d.detail ?? "The upload failed.", x.status)); };
    x.send(file);
  });
}
export async function download(fileId: string) {
  const { url } = await api<{ url: string }>(`/files/${fileId}/link`, { method: "POST", body: {} });
  const a = document.createElement("a"); a.href = url; a.rel = "noreferrer"; a.click();
}
export function saveAs(data: BlobPart, name: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
