"use client";
import { ArrowUpRight, Bookmark, Copy, Download, MoreHorizontal, Pencil, SlidersHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { saveAs, useGet, useRefresh, useSend } from "@/lib/api";
import { ago, cx } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { useParam } from "@/lib/params";
import { DeleteDialog, RecordDialog } from "../record-form";
import { Button, Demo, Empty, IconButton, Load, Menu, Notice, Page, Region, Tag } from "../ui";
import { Attachments } from "./attachments";
import { KIND_LABEL, NewNote, REFRESH, kindOptions, useTitles, useTree, type D } from "./common";
import { Edit, draftKey, readDraft } from "./edit";
import { safeName, toFile } from "./files";
import { History } from "./history";
import { wikiTitles } from "./markdown-doc";
import { Reader, split } from "./reader";

export function Article({ id }: { id: string }) {
  const router = useRouter(), refresh = useRefresh(), me = useMe(), can = useCan(), canDelete = useCan("records.delete"), tree = useTree(), titles = useTitles(), [view, setView] = useParam("view"), q = useGet<D>(`/kb/articles/${id}`), context = useGet<{ backlinks: D[]; links: D[]; versions: D[] }>(`/kb/articles/${id}/context`);
  const [details, setDetails] = useState(false), [drop, setDrop] = useState(false), [copy, setCopy] = useState<D | null>(null), [create, setCreate] = useState<string | null>(null), a = q.data;
  const book = useSend("PATCH", `/kb/articles/${id}`, { refresh: REFRESH, body: () => ({ bookmarked: !a?.bookmarked }) });
  const editing = view === "edit" && can, past = view === "history", folder = tree.find((f) => f.id === a?.folder_id);
  const outline = useMemo(() => split(a?.body ?? "").headings, [a?.body]), missing = useMemo(() => wikiTitles(a?.body ?? "").filter((t) => !titles[t.toLowerCase()]), [a?.body, titles]);
  const source = a?.source_url?.trim(), safe = (() => { try { return source && new URL(source).protocol === "https:" ? new URL(source) : null; } catch { return null; } })(), draft = a && !editing && can && typeof window !== "undefined" ? readDraft(draftKey(me.id, id)) : null, left = a && draft && (draft.title !== a.title || draft.body !== a.body);
  return (
    <Page title={a?.title ?? "Note"} back={{ href: "/knowledge", label: "Knowledge base" }}
      sub={a && <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label">{KIND_LABEL[a.kind]}{folder && <Link href={`/knowledge?folder=${folder.id}`} className="hover:underline">{folder.path}</Link>}<span className="text-ink-3">Version {a.version}, updated {ago(a.updated_at)}</span>{a.is_demo && <Demo />}</span>}
      actions={a && !editing && <>{past ? <Button onClick={() => setView(null)}>Back to the note</Button> : <>
        {can && <IconButton icon={Bookmark} label={a.bookmarked ? "Remove bookmark" : "Bookmark"} aria-pressed={a.bookmarked} disabled={book.isPending} onClick={() => book.mutate(undefined)} className={cx("border border-line-strong", a.bookmarked && "text-cyan [&_svg]:fill-current")} />}
        <Menu trigger={<IconButton icon={MoreHorizontal} label="More actions" className="border border-line-strong" />} items={[can && a.kind !== "template" && { label: "Copy into a new note", icon: Copy, onSelect: () => setCopy(a) }, { label: "Download as Markdown", icon: Download, onSelect: () => saveAs(toFile({ ...(a as any), folder: folder?.name }), `${safeName(a.title)}.md`, "text/markdown;charset=utf-8") }, can && { label: "Edit details", icon: SlidersHorizontal, onSelect: () => setDetails(true) }, canDelete && { label: "Delete note", icon: Trash2, danger: true, onSelect: () => setDrop(true) }]} />
        <Button onClick={() => setView("history")}>History</Button>
        {can && a.kind === "template" && <Button icon={Copy} onClick={() => setCopy(a)}>Use template</Button>}
        {can && <Button kind="primary" icon={Pencil} onClick={() => setView("edit")}>Edit</Button>}</>}</>}>
      <Load q={q} rows={10}>{(a) => editing ? <Edit a={a} titles={titles} onDone={() => setView(null)} /> : past ? <Load q={context}>{(c) => <History a={a} versions={c.versions} titles={titles} onRestored={() => setView(null)} />}</Load> : (
        <div className="grid gap-x-12 gap-y-6 border-t border-line pt-5 xl:grid-cols-[minmax(0,1fr)_290px]">
          <article className="min-w-0">
            {left && <Notice tone="warn" title="You have unsaved changes to this note" action={<Button small onClick={() => setView("edit")}>Continue editing</Button>}>They are kept in this browser tab only.</Notice>}
            {a.body.trim() ? <Reader source={a.body} titles={titles} /> : <Empty title="This note is empty" action={can && <Button icon={Pencil} onClick={() => setView("edit")}>Start writing</Button>} />}
          </article>
          <aside className="min-w-0 space-y-5">
            {outline.length > 1 && <nav aria-label="On this page" className="max-xl:hidden"><h2 className="mb-1.5 text-head">On this page</h2><ul className="border-l border-line">{outline.map((h) => <li key={h.id}><a href={`#${h.id}`} style={{ paddingLeft: h.depth > 2 ? 24 : 12 }} className="block py-1 text-label text-ink-3 [overflow-wrap:anywhere] hover:text-ink">{h.title}</a></li>)}</ul></nav>}
            {(a.tags.length > 0 || source) && <Region title="Details" flush actions={can && <Button small kind="quiet" onClick={() => setDetails(true)}>Edit</Button>}>{a.tags.length > 0 && <ul className="flex flex-wrap gap-1.5 pb-2">{a.tags.map((t: string) => <li key={t}><Link href={`/knowledge?tag=${encodeURIComponent(t)}`} className="hover:[&>span]:text-ink"><Tag>{t}</Tag></Link></li>)}</ul>}
              {source && <p className="pb-1 text-label [overflow-wrap:anywhere]"><span className="block text-cap text-ink-3">Source</span>{safe ? <a href={safe.href} target="_blank" rel="noopener noreferrer nofollow" className="text-cyan underline underline-offset-3">{source}<ArrowUpRight size={13} aria-hidden className="ml-0.5 inline" /><span className="sr-only"> (opens another site)</span></a> : <><span className="data">{source}</span><span className="block text-cap text-ink-3">Not a secure web address, so it is not a link.</span></>}</p>}</Region>}
            <Load q={context} rows={3}>{(c) => <>
              <Notes title="Linked from" items={c.backlinks} empty="No other note links here yet." />
              {c.links.length > 0 && <Notes title="Links to" items={c.links} />}</>}</Load>
            {missing.length > 0 && <Region title="Not written yet" note="This note links to titles that don’t exist." flush><ul>{missing.map((t) => <li key={t} className="flex items-center justify-between gap-3 border-t border-line py-1.5 text-label"><span className="min-w-0 [overflow-wrap:anywhere]">{t}</span>{can && <Button small kind="quiet" onClick={() => setCreate(t)}>Write<span className="sr-only"> {t}</span></Button>}</li>)}</ul></Region>}
            <Attachments id={id} />
          </aside>
        </div>)}</Load>
      {a && <RecordDialog open={details} onClose={() => setDetails(false)} title="Edit details" path="/kb/articles" record={a} refresh={REFRESH} before={(b) => ("tags" in b && !b.tags ? { ...b, tags: [] } : b)} fields={[{ name: "kind", label: "Kind", type: "select", half: true, options: kindOptions }, { name: "folder_id", label: "Folder", type: "select", half: true, blank: "No folder", options: tree.map((f) => ({ value: f.id, label: f.path })) }, { name: "tags", label: "Tags", type: "tags", help: "Separate tags with commas" }, { name: "source_url", label: "Source", placeholder: "https://", help: "Where this came from. Only https addresses become links." }]} />}
      <DeleteDialog open={drop} onClose={() => setDrop(false)} path={`/kb/articles/${id}`} what="note" refresh={REFRESH} onDeleted={() => { void refresh("/kb/search", "/kb/articles?", "/kb/folders"); router.replace("/knowledge"); }}><p>“{a?.title}” and its history will be deleted. This can’t be undone.</p></DeleteDialog>
      <NewNote open={!!copy || create !== null} from={copy ?? undefined} title={create ?? (copy && copy.kind !== "template" ? `${copy.title} (copy)` : "")} folder={copy ? undefined : a?.folder_id ?? undefined} onClose={() => { setCopy(null); setCreate(null); }} onCreated={(n) => router.push(`/knowledge/${n.id}?view=edit`)} />
    </Page>
  );
}
function Notes({ title, items, empty }: { title: string; items: D[]; empty?: string }) {
  return <Region title={title} flush>{items.length ? <ul>{items.map((x) => <li key={x.id} className="relative flex items-center justify-between gap-3 border-t border-line py-2 hover:bg-hover/40"><Link href={`/knowledge/${x.id}`} className="min-w-0 text-label after:absolute after:inset-0 [overflow-wrap:anywhere]">{x.title}</Link><span className="shrink-0 text-cap text-ink-3">{KIND_LABEL[x.kind]}</span></li>)}</ul> : <p className="border-t border-line py-2 text-label text-ink-3">{empty}</p>}</Region>;
}
