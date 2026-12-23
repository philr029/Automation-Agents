"use client";
import { Bookmark, Download, FolderPlus, MoreHorizontal, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, saveAs, useGet, useRefresh, useSend, type ApiError } from "@/lib/api";
import { ago, cx, num, plural } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew, useParam } from "@/lib/params";
import { DeleteDialog, RecordDialog, today } from "../record-form";
import { Button, Demo, Empty, IconButton, Input, Load, Menu, Page, Select, Tag, useToast } from "../ui";
import { KIND_LABEL, NewNote, REFRESH, kindOptions, useIndex, useTree, type D } from "./common";
import { bundle, zip, type Exported } from "./files";
import { ImportNotes } from "./import";

/** The API marks matches with « and ». They become elements here, so note text is never treated as HTML. */
export function Snippet({ text, marked }: { text: string; marked: boolean }) {
  const clean = text.replace(/\s+/g, " ").replace(/(^|\s)(#{1,6}|[-*>]|\|)(?=\s)/g, "$1").trim(); if (!marked) return <>{text.length < 160 ? clean : `${clean.replace(/\s\S*$/, "")}…`}</>;
  return <>{clean.split(/(«[^«»]*»)/).map((p, i) => (i % 2 ? <mark key={i} className="rounded-[2px] bg-warn/25 px-px text-ink">{p.slice(1, -1)}</mark> : p))}</>;
}
export function Library() {
  const router = useRouter(), refresh = useRefresh(), toast = useToast(), can = useCan(), canDelete = useCan("records.delete"), index = useIndex(), tree = useTree();
  const [q, setQ] = useParam("q"), [folder, setFolder] = useParam("folder"), [kind, setKind] = useParam("kind"), [tag, setTag] = useParam("tag"), [marked, setMarked] = useParam("bookmarked"), [creating, setCreating] = useNew();
  const [text, setText] = useState(q), box = useRef<HTMLInputElement>(null), made = useRef(false), [importing, setImporting] = useState(false), [exporting, setExporting] = useState(false), [edit, setEdit] = useState<D | true | null>(null), [drop, setDrop] = useState<D | null>(null), [allTags, setAllTags] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (text.trim() !== q) setQ(text.trim() || null); }, 220); return () => clearTimeout(t); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = new URLSearchParams({ ...(q && { q }), ...(folder && { folder }), ...(kind && { kind }), ...(tag && { tag }), ...(marked && { bookmarked: "true" }) }).toString();
  const list = useGet<{ items: D[]; tags: { tag: string; n: number }[] }>(`/kb/search${query ? `?${query}` : ""}`, { placeholderData: (p: any) => p });
  const book = useSend<D, D>("PATCH", (a) => `/kb/articles/${a.id}`, { refresh: REFRESH, body: (a) => ({ bookmarked: !a.bookmarked }) });
  const all = index.data?.items ?? [], whole = !index.data || index.data.total <= all.length, count = (f: (a: D) => boolean) => (whole && index.data ? all.filter(f).length : undefined);
  const filtered = !!(q || folder || kind || tag || marked), reset = () => { setText(""); router.replace("/knowledge", { scroll: false }); };
  const save = async () => { setExporting(true); try { const { items } = await api<{ items: Exported[] }>("/kb/export"); if (!items.length) { toast("There are no notes to export.", "warn"); return; } saveAs(zip(bundle(items)), `knowledge-base-${today()}.zip`, "application/zip"); toast(`${plural(items.length, "note")} exported. Attachments are not included.`); } catch (e) { toast(`The export failed: ${(e as ApiError).message}`, "crit"); } finally { setExporting(false); } };
  const tags = list.data?.tags ?? [], current = tree.find((f) => f.id === folder);
  const nav = "flex min-h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-label pointer-coarse:min-h-11";
  const Item = ({ on, onClick, label, n, depth = 0 }: { on: boolean; onClick: () => void; label: string; n?: number; depth?: number }) => <button type="button" onClick={onClick} aria-current={on ? "true" : undefined} style={{ paddingLeft: 10 + depth * 14 }} className={cx(nav, on ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover/60 hover:text-ink")}><span className="min-w-0 flex-1 truncate">{label}</span>{n !== undefined && <span className="text-cap font-normal text-ink-3 tabular-nums">{num(n)}</span>}</button>;
  return (
    <Page title="Knowledge base" sub="Notes, commands and write-ups your whole workspace can read and link together." actions={<><Menu trigger={<IconButton icon={MoreHorizontal} label="Import and export" className="border border-line-strong" />} items={[can && { label: "Import Markdown files", icon: Upload, onSelect: () => setImporting(true) }, { label: exporting ? "Exporting" : "Export every note", icon: Download, disabled: exporting, onSelect: () => void save() }]} />{can && <Button kind="primary" icon={Plus} onClick={() => setCreating(true)}>New note</Button>}</>}>
      <div className="grid gap-x-10 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Filter notes" className="space-y-6 max-lg:hidden">
          <div className="space-y-0.5"><Item on={!folder && !marked && !kind && !tag} onClick={() => router.replace(q ? `/knowledge?q=${encodeURIComponent(q)}` : "/knowledge", { scroll: false })} label="All notes" n={index.data?.total} /><Item on={!!marked} onClick={() => setMarked(marked ? null : "1")} label="Bookmarked" n={count((a) => a.bookmarked)} /></div>
          <section><div className="flex items-center justify-between pl-2.5"><h2 className="text-label font-medium text-ink-3">Folders</h2>{can && <IconButton small icon={FolderPlus} label="New folder" onClick={() => setEdit(true)} />}</div>
            {tree.length ? <ul className="mt-1 space-y-0.5">{tree.map((f) => <li key={f.id} className="group relative"><Item on={folder === f.id} onClick={() => setFolder(folder === f.id ? null : f.id)} label={f.name} depth={f.depth} n={count((a) => a.folder_id === f.id)} />{can && folder === f.id && <span className="absolute right-0 top-0 rounded-md bg-hover"><Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for ${f.name}`} className="m-0.5" />} items={[{ label: "Rename or move", icon: Pencil, onSelect: () => setEdit(f) }, canDelete && { label: "Delete folder", icon: Trash2, danger: true, onSelect: () => setDrop(f) }]} /></span>}</li>)}</ul> : <p className="px-2.5 pt-1 text-cap text-ink-3">No folders yet.</p>}</section>
          <section><h2 className="pl-2.5 text-label font-medium text-ink-3">Kinds</h2><ul className="mt-1 space-y-0.5">{kindOptions.map((k) => { const n = count((a) => a.kind === k.value); return (n !== 0 || kind === k.value) && <li key={k.value}><Item on={kind === k.value} onClick={() => setKind(kind === k.value ? null : k.value)} label={k.label} n={n} /></li>; })}</ul></section>
          {tags.length > 0 && <section><h2 className="pl-2.5 text-label font-medium text-ink-3">Tags</h2><ul className="mt-2 flex flex-wrap gap-1.5 pl-2.5">{(allTags ? tags : tags.slice(0, 14)).map((t) => <li key={t.tag}><button type="button" aria-pressed={tag === t.tag} onClick={() => setTag(tag === t.tag ? null : t.tag)} className={cx("min-h-6 rounded-sm px-1.5 text-cap [overflow-wrap:anywhere]", tag === t.tag ? "bg-ink text-canvas" : "bg-raised text-ink-2 hover:bg-hover hover:text-ink")}>{t.tag} <span className="opacity-70">{t.n}</span></button></li>)}</ul>{tags.length > 14 && <button type="button" onClick={() => setAllTags(!allTags)} className="mt-2 min-h-6 px-2.5 text-cap text-ink-3 underline underline-offset-2">{allTags ? "Show fewer" : `Show all ${tags.length}`}</button>}</section>}
        </nav>
        <div className="min-w-0">
          <label className="relative block"><span className="sr-only">Search notes</span><Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" /><Input ref={box} type="text" role="searchbox" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && text) { e.preventDefault(); setText(""); } }} placeholder="Search titles and text" className="h-10 px-9" />{text && <button type="button" aria-label="Clear search" onClick={() => { setText(""); box.current?.focus(); }} className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-3 hover:text-ink"><X size={15} /></button>}</label>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:hidden"><Select aria-label="Folder" value={folder} onChange={(e) => setFolder(e.target.value || null)} blank="All folders" options={tree.map((f) => ({ value: f.id, label: f.path }))} /><Select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value || null)} blank="All kinds" options={kindOptions} /><Select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value || null)} blank="All tags" options={tags.map((t) => ({ value: t.tag, label: t.tag }))} /><Button icon={Bookmark} aria-pressed={!!marked} onClick={() => setMarked(marked ? null : "1")} className={marked ? "bg-hover" : ""}>Bookmarked</Button></div>
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b max-lg:pt-2 border-line text-label text-ink-3"><p role="status">{list.data ? `${plural(list.data.items.length, "note")}${list.data.items.length === 300 ? " (first 300)" : ""}${current ? ` in ${current.name}` : ""}${tag ? ` tagged ${tag}` : ""}${q ? `, best matches for “${q}” first` : ", latest first"}` : " "}</p><span className="flex items-center gap-1 lg:gap-2">{can && <Button small kind="quiet" icon={FolderPlus} className="lg:hidden" onClick={() => setEdit(current ?? true)}>{current ? "Edit folder" : "New folder"}</Button>}{filtered && <button type="button" onClick={reset} className="min-h-6 text-label underline underline-offset-2 hover:text-ink">Clear filters</button>}</span></div>
          <Load q={list} rows={10}>{({ items }) => items.length ? <ul className={cx(list.isPlaceholderData && "opacity-60")}>{items.map((a) => (
            <li key={a.id} className="relative flex items-start gap-3 border-b border-line py-3.5 hover:bg-hover/40">
              <div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] font-semibold leading-5 [overflow-wrap:anywhere]"><Link href={`/knowledge/${a.id}`} className="after:absolute after:inset-0">{a.title}</Link>{a.is_demo && <Demo />}</p>
                {a.excerpt?.trim() && <p className="mt-1 line-clamp-2 max-w-[90ch] text-label text-ink-2 [overflow-wrap:anywhere]"><Snippet text={a.excerpt} marked={!!q} /></p>}
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-cap text-ink-3"><span>{KIND_LABEL[a.kind]}</span>{a.folder_id && !folder && <span>{tree.find((f) => f.id === a.folder_id)?.name}</span>}<span>Updated {ago(a.updated_at)}</span>{a.tags.slice(0, 5).map((t: string) => <Tag key={t}>{t}</Tag>)}</p></div>
              {can ? <IconButton small icon={Bookmark} label={a.bookmarked ? `Remove bookmark from ${a.title}` : `Bookmark ${a.title}`} aria-pressed={a.bookmarked} onClick={() => book.mutate(a)} className={cx("relative z-[1]", a.bookmarked && "text-cyan [&_svg]:fill-current")} /> : a.bookmarked && <Bookmark size={15} aria-label="Bookmarked" className="mt-1 fill-current text-ink-3" />}
            </li>))}</ul>
            : filtered ? <Empty title="No notes match" action={<Button onClick={reset}>Clear filters</Button>}>{q ? "Search looks for whole words in titles and text. Try fewer or different words." : "Nothing is filed here yet."}</Empty>
            : <Empty title="Write the first note" action={can && <div className="flex flex-wrap gap-2"><Button icon={Plus} onClick={() => setCreating(true)}>New note</Button><Button icon={Upload} onClick={() => setImporting(true)}>Import Markdown files</Button></div>}>Start with something you look up often. Link notes together by putting a title in double square brackets, like [[Password resets]].</Empty>}</Load>
        </div>
      </div>
      {can && <NewNote open={creating} folder={folder} onClose={() => { if (made.current) made.current = false; else setCreating(false); }} onCreated={(a) => { made.current = true; router.push(`/knowledge/${a.id}?view=edit`); }} />}
      {can && <ImportNotes open={importing} onClose={() => setImporting(false)} folder={folder} titles={new Set(all.map((a) => String(a.title).toLowerCase()))} />}
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit === true ? "New folder" : "Edit folder"} submit={edit === true ? "Create folder" : undefined} path="/kb/folders" record={edit === true ? null : edit} refresh={["/kb/folders"]} fields={[{ name: "name", label: "Name", required: true }, { name: "parent_id", label: "Inside", type: "select", blank: "Top level", options: tree.filter((f) => edit === true || !within(tree, f, edit?.id)).map((f) => ({ value: f.id, label: f.path })) }]}>
        {edit && edit !== true && canDelete && <div className="sm:col-span-2 lg:hidden"><Button small kind="danger" onClick={() => { setDrop(edit); setEdit(null); }}>Delete folder</Button></div>}
      </RecordDialog>
      <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/kb/folders/${drop?.id}`} what="folder" refresh={REFRESH} onDeleted={() => { setFolder(null); void refresh(...REFRESH); }}><p>Folders inside it are deleted too. The notes stay, without a folder.</p></DeleteDialog>
    </Page>
  );
}
/** A folder can't move into itself or into anything below it. */
function within(tree: D[], f: D, id?: string): boolean { let x: D | undefined = f; for (let n = 0; x && n < 50; n++) { if (x.id === id) return true; x = tree.find((y) => y.id === x!.parent_id); } return false; }
