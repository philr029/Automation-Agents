"use client";
import DOMPurify from "dompurify";
import { Marked } from "marked";
import { useMemo } from "react";
import { cx } from "@/lib/format";

/** [[Note title]] as a link. A tokenizer, not a text replacement, so the same characters inside code are left alone. */
function parser(wiki?: Record<string, string>) {
  const m = new Marked({ gfm: true, async: false });
  if (wiki) m.use({ extensions: [{
    name: "wiki", level: "inline", start: (s) => { const i = s.indexOf("[["); return i < 0 ? undefined : i; },
    tokenizer(s) { const hit = /^\[\[([^\]\n]{1,255})\]\]/.exec(s); return hit ? { type: "wiki", raw: hit[0], title: hit[1]!.trim() } : undefined; },
    renderer(t) { const text = String(t.title).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), id = wiki[String(t.title).toLowerCase()]; return id ? `<a href="/knowledge/${id}">${text}</a>` : `<em>${text}</em>`; },
  }] });
  return m;
}
/** Renders untrusted Markdown. Only https, mailto and in-app links work, and images are dropped, so that viewing a note never contacts another server. */
export function Markdown({ source, className, wiki }: { source: string; className?: string; wiki?: Record<string, string> }) {
  const html = useMemo(() => {
    if (typeof window === "undefined") return "";
    const clean = DOMPurify.sanitize(parser(wiki).parse(source) as string, { ALLOWED_TAGS: ["h1", "h2", "h3", "h4", "h5", "p", "ul", "ol", "li", "a", "strong", "em", "del", "code", "pre", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "hr", "br", "input"], ADD_URI_SAFE_ATTR: ["type", "start"], ALLOWED_ATTR: ["href", "type", "checked", "disabled", "start"], ALLOWED_URI_REGEXP: /^(?:https:|mailto:|\/(?!\/)|#)/i, RETURN_DOM_FRAGMENT: true }) as DocumentFragment;
    clean.querySelectorAll("a").forEach((a) => { if (/^https:/i.test(a.getAttribute("href") ?? "")) { a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; } });
    clean.querySelectorAll("h1").forEach((h) => { const n = document.createElement("h2"); n.append(...h.childNodes); h.replaceWith(n); });
    clean.querySelectorAll("input").forEach((i) => { i.disabled = true; i.setAttribute("aria-label", "Checklist item"); });
    clean.querySelectorAll("pre, table").forEach((p) => { p.setAttribute("tabindex", "0"); });
    const box = document.createElement("div"); box.append(clean); return box.innerHTML;
  }, [source, wiki]);
  return <div className={cx("prose-bf", className)} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
