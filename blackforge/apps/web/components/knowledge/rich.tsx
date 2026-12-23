"use client";
import { Code as CodeMark } from "@tiptap/extension-code";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { EditorContent, InputRule, Node, PasteRule, mergeAttributes, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Code, FileCode, Italic, Link2, List, ListChecks, ListOrdered, Minus, Quote, Redo2, Strikethrough, Table as TableIcon, Undo2, type LucideIcon } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { cx } from "@/lib/format";
import { Button, Dialog, Field, IconButton, Input, Menu, Notice, Select } from "../ui";
import { lossless, survives, toMarkdown, type Node as Doc } from "./markdown-doc";
import "./editor.css";

const SAFE = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;
/** A [[link]] to another note. It is one unit in the editor and plain [[text]] in the stored Markdown. */
const WikiLink = Node.create({
  name: "wikiLink", group: "inline", inline: true, atom: true, addAttributes: () => ({ title: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-wiki]", getAttrs: (e) => ({ title: (e as HTMLElement).dataset.wiki ?? "" }) }], renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-wiki": node.attrs.title, class: "bf-wiki", title: null }), String(node.attrs.title)], renderText: ({ node }) => `[[${node.attrs.title}]]`,
  addInputRules() { return [new InputRule({ find: /\[\[([^\]\n]{1,255})\]\]$/, handler: ({ range, match, chain }) => { chain().deleteRange(range).insertContentAt(range.from, { type: this.name, attrs: { title: match[1] } }).run(); } })]; },
  addPasteRules() { return [new PasteRule({ find: /\[\[([^\]\n]{1,255})\]\]/g, handler: ({ range, match, chain }) => { chain().deleteRange(range).insertContentAt(range.from, { type: this.name, attrs: { title: match[1] } }).run(); } })]; },
});
const extensions = [
  StarterKit.configure({ underline: false, code: false, trailingNode: {}, link: { openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: "https", isAllowedUri: (url) => SAFE.test(url), HTMLAttributes: { rel: "noopener noreferrer nofollow", target: null } } }),
  CodeMark.extend({ excludes: "" }), TableKit.configure({ table: { resizable: false } }), TaskList, TaskItem.configure({ nested: true, a11y: { checkboxLabel: (n) => `Done: ${n.textContent || "empty item"}` } }), WikiLink,
];
export interface Insert { wiki: (title: string) => void }

export default function Rich({ initial, onChange, onLinkNote, handle }: { initial: string; onChange: (md: string) => void; onLinkNote: () => void; handle: Ref<Insert> }) {
  const [start] = useState(() => lossless(initial).doc), [at, setAt] = useState<string | null>(null), [unsafe, setUnsafe] = useState(false), change = useRef(onChange); change.current = onChange;
  const editor = useEditor({
    extensions, content: start as any, immediatelyRender: false, shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { class: "prose-bf", role: "textbox", "aria-multiline": "true", "aria-label": "Note text", spellcheck: "true" },
      // Markdown pasted as plain text becomes formatting when nothing would be lost.
      handlePaste: (view, e) => { const d = e.clipboardData, text = d?.getData("text/plain") ?? ""; if (!text || d?.types.includes("text/html") || view.state.selection.$from.parent.type.spec.code || !/^(#{1,6} |[-*+] |\d+[.)] |> |```|\|.*\|)/m.test(text)) return false; const r = lossless(text); if (!r.ok) return false; view.dispatch(view.state.tr.replaceSelectionWith(view.state.schema.nodeFromJSON(r.doc), false).scrollIntoView()); return true; },
    },
    onUpdate: ({ editor }) => { const doc = editor.getJSON() as Doc, md = toMarkdown(doc); setUnsafe(!survives(doc, md)); change.current(md); },
  });
  useImperativeHandle(handle, () => ({ wiki: (title) => { editor?.chain().focus().insertContent([{ type: "wikiLink", attrs: { title } }, { type: "text", text: " " }]).run(); } }), [editor]);
  if (!editor) return <div className="min-h-[46dvh]" />;
  return (
    <div className="bf-editor">
      <Toolbar editor={editor} onLink={() => setAt(editor.getAttributes("link").href ?? "")} onLinkNote={onLinkNote} />
      {unsafe && <Notice tone="warn" title="Some of this can’t be stored exactly">Markdown has no way to write part of what is on screen, such as a line break inside a table cell. Switch to Markdown to see what will be saved.</Notice>}
      <EditorContent editor={editor} />
      <LinkDialog key={String(at)} href={at} onClose={() => { setAt(null); editor.commands.focus(); }} onSet={(href) => { const c = editor.chain().focus().extendMarkRange("link"); if (!href) c.unsetLink().run(); else if (editor.state.selection.empty && !editor.isActive("link")) c.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run(); else c.setLink({ href }).run(); setAt(null); }} />
    </div>
  );
}
function Toolbar({ editor: e, onLink, onLinkNote }: { editor: Editor; onLink: () => void; onLinkNote: () => void }) {
  const s = useEditorState({ editor: e, selector: ({ editor: e }) => ({ h: [1, 2, 3, 4, 5, 6].find((level) => e.isActive("heading", { level })), bold: e.isActive("bold"), italic: e.isActive("italic"), strike: e.isActive("strike"), code: e.isActive("code"), link: e.isActive("link"), bullet: e.isActive("bulletList"), ordered: e.isActive("orderedList"), task: e.isActive("taskList"), quote: e.isActive("blockquote"), block: e.isActive("codeBlock"), lang: String(e.getAttributes("codeBlock").language ?? ""), table: e.isActive("table"), undo: e.can().undo(), redo: e.can().redo() }) });
  const c = () => e.chain().focus();
  const B = ({ icon, label, on, run, off }: { icon: LucideIcon; label: string; on?: boolean; run: () => void; off?: boolean }) => <IconButton small icon={icon} label={label} aria-pressed={on} disabled={off} onClick={run} className={cx("pointer-coarse:size-10", on && "bg-hover text-ink")} />;
  const keys = (ev: KeyboardEvent<HTMLDivElement>) => { const d = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0; if (!d || (ev.target as HTMLElement).tagName !== "BUTTON") return; const l = [...ev.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled)")], i = l.indexOf(ev.target as HTMLElement); if (i >= 0) { ev.preventDefault(); l[(i + d + l.length) % l.length].focus(); } };
  const gap = <span aria-hidden className="mx-1 h-5 w-px bg-line" />;
  return (
    <div role="toolbar" aria-label="Formatting" onKeyDown={keys} className="sticky top-14 z-20 flex flex-wrap items-center gap-0.5 border-b border-line bg-canvas py-1.5">
      <Select aria-label="Paragraph style" value={s.block ? "code" : s.h ? String(s.h) : "p"} onChange={(ev) => { const v = ev.target.value; if (v === "p") c().setParagraph().run(); else if (v === "code") c().setCodeBlock().run(); else c().setHeading({ level: Number(v) as 2 }).run(); }} options={[{ value: "p", label: "Text" }, { value: "2", label: "Heading" }, { value: "3", label: "Subheading" }, ...(s.h && ![2, 3].includes(s.h) ? [{ value: String(s.h), label: `Heading ${s.h}` }] : []), { value: "code", label: "Code block" }]} className="mr-1 w-32 [&_select]:h-8" />
      {s.block && <Input aria-label="Code language" value={s.lang} placeholder="language" onChange={(ev) => e.chain().updateAttributes("codeBlock", { language: ev.target.value.replace(/[`\s]/g, "") || null }).run()} className="mr-1 h-8 w-28 font-mono text-cap" />}
      <B icon={Bold} label="Bold (Ctrl B)" on={s.bold} run={() => c().toggleBold().run()} /><B icon={Italic} label="Italic (Ctrl I)" on={s.italic} run={() => c().toggleItalic().run()} /><B icon={Strikethrough} label="Strikethrough" on={s.strike} run={() => c().toggleStrike().run()} /><B icon={Code} label="Inline code (Ctrl E)" on={s.code} run={() => c().toggleCode().run()} />{gap}
      <B icon={List} label="Bulleted list" on={s.bullet} run={() => c().toggleBulletList().run()} /><B icon={ListOrdered} label="Numbered list" on={s.ordered} run={() => c().toggleOrderedList().run()} /><B icon={ListChecks} label="Checklist" on={s.task} run={() => c().toggleTaskList().run()} /><B icon={Quote} label="Quotation" on={s.quote} run={() => c().toggleBlockquote().run()} /><B icon={FileCode} label="Code block" on={s.block} run={() => c().toggleCodeBlock().run()} />{gap}
      <B icon={Link2} label="Web link" on={s.link} run={onLink} /><Button small kind="quiet" onClick={onLinkNote}>[[ ]]<span className="sr-only">Link to a note</span></Button>
      {s.table ? <Menu trigger={<IconButton small icon={TableIcon} label="Change table" className="bg-hover text-ink pointer-coarse:size-10" />} items={[{ label: "Add row below", onSelect: () => c().addRowAfter().run() }, { label: "Add column after", onSelect: () => c().addColumnAfter().run() }, { label: "Delete row", onSelect: () => c().deleteRow().run() }, { label: "Delete column", onSelect: () => c().deleteColumn().run() }, { label: "Delete table", danger: true, onSelect: () => c().deleteTable().run() }]} /> : <B icon={TableIcon} label="Table" run={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />}
      <B icon={Minus} label="Divider" run={() => c().setHorizontalRule().run()} />{gap}
      <B icon={Undo2} label="Undo (Ctrl Z)" off={!s.undo} run={() => c().undo().run()} /><B icon={Redo2} label="Redo (Ctrl Shift Z)" off={!s.redo} run={() => c().redo().run()} />
    </div>
  );
}
function LinkDialog({ href, onClose, onSet }: { href: string | null; onClose: () => void; onSet: (href: string) => void }) {
  const [v, set] = useState(href ?? ""), [error, setError] = useState<string>(); useEffect(() => setError(undefined), [v]);
  const save = () => { const t = v.trim(), url = /^[a-z][a-z0-9+.-]*:|^[/#]/i.test(t) ? t : /^[^\s@]+@[^\s@]+\.\w+$/.test(t) ? `mailto:${t}` : `https://${t}`; if (!t || !SAFE.test(url) || /\s/.test(url)) setError("Enter a web address or an email address."); else onSet(url); };
  return <Dialog open={href !== null} onClose={onClose} title={href ? "Edit link" : "Add link"} footer={<>{href && <Button kind="danger" onClick={() => onSet("")}>Remove link</Button>}<Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={save}>{href ? "Update link" : "Add link"}</Button></>}><form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); save(); }}><Field label="Address" required error={error}>{(p) => <Input {...p} value={v} onChange={(e) => set(e.target.value)} placeholder="https://" inputMode="url" autoComplete="off" />}</Field></form></Dialog>;
}
