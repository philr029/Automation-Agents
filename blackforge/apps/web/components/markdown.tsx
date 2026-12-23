"use client";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import { cx } from "@/lib/format";

/** Renders untrusted Markdown. Images are dropped so that viewing a note never contacts another server. */
export function Markdown({ source, className, wiki }: { source: string; className?: string; wiki?: Record<string, string> }) {
  const html = useMemo(() => {
    if (typeof window === "undefined") return "";
    let md = source;
    if (wiki) md = md.replace(/\[\[([^\]\n]{1,255})\]\]/g, (_, t: string) => { const id = wiki[t.trim().toLowerCase()]; const safe = t.replace(/[[\]]/g, ""); return id ? `[${safe}](/knowledge/${id})` : `*${safe}*`; });
    const clean = DOMPurify.sanitize(marked.parse(md, { gfm: true, async: false }), { ALLOWED_TAGS: ["h1", "h2", "h3", "h4", "h5", "p", "ul", "ol", "li", "a", "strong", "em", "del", "code", "pre", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "hr", "br", "input"], ALLOWED_ATTR: ["href", "type", "checked", "disabled", "start"], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|\/(?!\/)|#)/i, RETURN_DOM_FRAGMENT: true }) as DocumentFragment;
    clean.querySelectorAll("a").forEach((a) => { if (/^https?:/i.test(a.getAttribute("href") ?? "")) { a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; } });
    clean.querySelectorAll("h1").forEach((h) => { const n = document.createElement("h2"); n.append(...h.childNodes); h.replaceWith(n); });
    clean.querySelectorAll("input").forEach((i) => { i.disabled = true; i.setAttribute("aria-label", "Checklist item"); });
    clean.querySelectorAll("pre, table").forEach((p) => { p.setAttribute("tabindex", "0"); });
    const box = document.createElement("div"); box.append(clean); return box.innerHTML;
  }, [source, wiki]);
  return <div className={cx("prose-bf", className)} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
