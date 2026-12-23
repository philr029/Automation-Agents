"use client";
import { useRouter } from "next/navigation";
import { useMemo, type MouseEvent } from "react";
import { Markdown } from "../markdown";
import { CopyButton } from "../ui";
import { lex } from "./markdown-doc";
import "./editor.css";

export interface Part { kind: "text" | "code"; source: string; lang?: string; id?: string }
export interface Heading { id: string; title: string; depth: number }
/** Splits a note so that code blocks get a copy button and headings can be linked. Every text part still goes through <Markdown>. */
export function split(source: string): { parts: Part[]; headings: Heading[] } {
  const parts: Part[] = [], headings: Heading[] = [], tokens = lex(source), defs = tokens.filter((t) => t.type === "def").map((t) => t.raw.trim()).join("\n");
  let text: Part | null = null; const flush = () => { if (text?.source.trim()) parts.push({ ...text, source: defs ? `${text.source}\n\n${defs}` : text.source }); text = null; };
  for (const t of tokens) {
    if (t.type === "code") { flush(); parts.push({ kind: "code", source: t.text, lang: t.lang?.split(/\s/)[0] }); continue; }
    if (t.type === "heading" && t.depth <= 3) { flush(); const id = `part-${headings.length + 1}`; headings.push({ id, title: t.text.replace(/[`*[\]]/g, ""), depth: t.depth }); text = { kind: "text", source: "", id }; }
    if (t.type !== "def") { text ??= { kind: "text", source: "" }; text.source += t.raw; }
  }
  flush(); return { parts, headings };
}
export function Reader({ source, titles }: { source: string; titles: Record<string, string> }) {
  const router = useRouter(), { parts } = useMemo(() => split(source), [source]);
  // Links between notes stay inside the app. Everything else behaves as an ordinary link and only opens when clicked.
  const click = (e: MouseEvent) => { const a = (e.target as HTMLElement).closest("a"), to = a?.getAttribute("href"); if (to && /^\/knowledge\/[0-9a-f-]{36}$/i.test(to) && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); router.push(to); } };
  return <div onClick={click} className="bf-reader max-w-[76ch] text-[15px] leading-[25px]">{parts.map((p, i) => p.kind === "code"
    ? <figure key={i} className="my-4 overflow-hidden rounded-md border border-line"><figcaption className="flex min-h-9 items-center justify-between gap-3 border-b border-line bg-raised pl-3.5 pr-1 text-cap text-ink-3"><span>{p.lang || "Text"}</span><CopyButton text={p.source} /></figcaption><pre tabIndex={0} aria-label={`${p.lang || "Text"} block`} className="overflow-x-auto px-3.5 py-3 font-mono text-[13px] leading-5 focus-visible:-outline-offset-2"><code>{p.source}</code></pre></figure>
    : <section key={i} id={p.id} className="scroll-mt-20 [&+section]:mt-3"><Markdown source={p.source} wiki={titles} /></section>)}</div>;
}
