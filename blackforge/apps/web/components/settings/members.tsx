"use client";
import { MoreHorizontal, Pencil, Plus, UserMinus } from "lucide-react";
import { useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { ago, day, time, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { Button, Confirm, CopyButton, Dialog, Field, IconButton, Input, Load, Menu, Notice, Region, Select, Status, Table, useToast } from "../ui";

export const ROLES: Record<string, [string, string]> = { owner: ["Owner", "Full control, including who else is an owner."], admin: ["Administrator", "Everything except changing owners."], analyst: ["Analyst", "Creates and edits records, evidence, schedules and workflows, and uses Forge AI. Cannot manage members, settings or the audit log."], viewer: ["Viewer", "Reads records and changes nothing."] };
const pickable = (l: string[]) => l.map((r) => ({ value: r, label: ROLES[r][0] }));
interface Member { id: string; role: string; created_at: string; display_name: string | null; email: string }
interface Invite { id: string; email: string; role: string; expires_at: string; accepted_at: string | null; revoked_at: string | null; created_at: string }

export function Members() {
  const me = useMe(), admin = useCan("org.admin"), q = useGet<{ items: Member[] }>("/members"), [edit, setEdit] = useState<Member | null>(null), [drop, setDrop] = useState<Member | null>(null), toast = useToast(), locked = (m: Member) => m.role === "owner" && me.role !== "owner";
  const remove = useSend("DELETE", `/members/${drop?.id}`, { refresh: ["/members"], onSuccess: () => { toast("Member removed"); setDrop(null); } });
  return (
    <>
      {admin && <Workspace />}
      <Region title="Members" flush><Load q={q}>{(d) => <Table label="Members" rows={d.items} cols={[
        { key: "display_name", label: "Name", render: (m) => <>{m.display_name || "No name set"}{m.id === me.id && <span className="font-normal text-ink-3"> (you)</span>}<span className="block text-cap font-normal text-ink-3">{m.email}</span></> },
        { key: "role", label: "Role", render: (m) => <>{ROLES[m.role]?.[0] ?? words(m.role)}<span className="block max-w-[52ch] text-cap text-ink-3 max-md:hidden">{ROLES[m.role]?.[1]}</span></> }, { key: "created_at", label: "Joined", hide: "sm", className: "whitespace-nowrap", render: (m) => day(m.created_at) },
        { key: "x", label: "Actions", num: true, render: (m) => admin && !locked(m) && <Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${m.display_name || m.email}`} />} items={[{ label: "Change role", icon: Pencil, onSelect: () => setEdit(m) }, m.id !== me.id && { label: m.role === "owner" ? "Owners can’t be removed" : "Remove from workspace", icon: UserMinus, danger: true, disabled: m.role === "owner", onSelect: () => { remove.reset(); setDrop(m); } }]} /> },
      ]} />}</Load></Region>
      {admin ? <Invitations /> : <p className="mt-6 text-label text-ink-3">Only owners and administrators can invite people or change roles.</p>}
      {edit && <RoleDialog m={edit} onClose={() => setEdit(null)} />}
      <Confirm open={!!drop} onClose={() => setDrop(null)} title="Remove this member?" action="Remove member" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutate(undefined)}><p>{drop?.display_name || drop?.email} will lose access straight away. Records they created stay in the workspace.</p></Confirm>
    </>
  );
}
function Workspace() {
  const me = useMe(), toast = useToast(), [name, setName] = useState(me.organisation.name), m = useSend("PATCH", "/organisation", { refresh: ["/me"], body: () => ({ name: name.trim() }), onSuccess: () => toast("Workspace renamed") });
  return <Region title="Workspace"><form onSubmit={(e) => { e.preventDefault(); m.mutate(undefined); }} className="flex max-w-xl flex-wrap items-end gap-3"><Field label="Workspace name" required className="flex-1 basis-60" error={m.error?.message}>{(p) => <Input {...p} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field><Button type="submit" busy={m.isPending} disabled={!name.trim() || name.trim() === me.organisation.name}>Rename workspace</Button></form></Region>;
}
function RoleDialog({ m, onClose }: { m: Member; onClose: () => void }) {
  const me = useMe(), toast = useToast(), [role, setRole] = useState(m.role), s = useSend<any, void>("PATCH", `/members/${m.id}`, { refresh: ["/members", "/me"], body: () => ({ role }), onSuccess: () => { toast(`Role changed to ${ROLES[role][0]}`); onClose(); } });
  return <Dialog open onClose={onClose} title="Change role" description={m.display_name || m.email} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" busy={s.isPending} disabled={role === m.role} onClick={() => s.mutate()}>Change role</Button></>}><div className="space-y-4"><Field label="Role" required help={ROLES[role][1]}>{(p) => <Select {...p} value={role} onChange={(e) => setRole(e.target.value)} options={pickable(me.role === "owner" ? ["owner", "admin", "analyst", "viewer"] : ["admin", "analyst", "viewer"])} />}</Field>{m.id === me.id && role !== m.role && <Notice tone="warn" title="This is your own role">You may lose access to these settings, and someone else would have to change it back.</Notice>}{role === "owner" && m.role !== "owner" && <Notice tone="warn">Owners can remove other owners’ access and delete the workspace’s data.</Notice>}{s.error && <Notice tone="crit">{s.error.message}</Notice>}</div></Dialog>;
}
const state = (i: Invite) => (i.accepted_at ? "Accepted" : i.revoked_at ? "Revoked" : +new Date(i.expires_at) < Date.now() ? "Expired" : "Waiting");
function Invitations() {
  const q = useGet<{ items: Invite[] }>("/invitations"), [open, setOpen] = useState(false), [drop, setDrop] = useState<Invite | null>(null), toast = useToast(), revoke = useSend("DELETE", `/invitations/${drop?.id}`, { refresh: ["/invitations"], onSuccess: () => { toast("Invitation revoked"); setDrop(null); } });
  return <Region title="Invitations" note="BLACKFORGE does not send these. You pass on the link yourself." actions={<Button kind="primary" icon={Plus} onClick={() => setOpen(true)}>Invite someone</Button>} flush>
    <Load q={q} rows={2}>{(d) => <Table label="Invitations" rows={d.items} cols={[
      { key: "email", label: "Email" }, { key: "role", label: "Role", hide: "sm", render: (i) => ROLES[i.role]?.[0] }, { key: "state", label: "Status", render: (i) => <Status tone={state(i) === "Accepted" ? "good" : state(i) === "Waiting" ? "cyan" : "none"}>{state(i)}</Status> },
      { key: "expires_at", label: "Expires", hide: "sm", className: "whitespace-nowrap", render: (i) => state(i) === "Waiting" ? <span title={time(i.expires_at)}>{ago(i.expires_at)}</span> : "–" }, { key: "x", label: "Actions", num: true, render: (i) => state(i) === "Waiting" && <Button small kind="quiet" aria-label={`Revoke the invitation for ${i.email}`} onClick={() => { revoke.reset(); setDrop(i); }}>Revoke</Button> },
    ]} empty={<p className="py-4 text-ink-3">No one has been invited yet.</p>} />}</Load>
    {open && <InviteDialog onClose={() => setOpen(false)} />}
    <Confirm open={!!drop} onClose={() => setDrop(null)} title="Revoke this invitation?" action="Revoke invitation" busy={revoke.isPending} error={revoke.error} onConfirm={() => revoke.mutate(undefined)}><p>The link sent to {drop?.email} will stop working.</p></Confirm>
  </Region>;
}
function InviteDialog({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState(""), [role, setRole] = useState("analyst"), [url, setUrl] = useState<{ url: string; expires_at: string; email: string } | null>(null), [error, setError] = useState<Error | null>(null);
  // The link is held only in this dialog. gcTime 0 would still leave it in the mutation cache, so it is copied out and the cache entry is cleared.
  const m = useSend<{ url: string; expires_at: string; email: string }, void>("POST", "/invitations", { refresh: ["/invitations"], body: () => ({ email: email.trim(), role }), onSuccess: (r) => { setUrl(r); m.reset(); } });
  if (url) return <Dialog open onClose={onClose} title="Copy the invitation link now" footer={<Button kind="primary" onClick={onClose}>I’ve copied the link</Button>}><div className="space-y-4"><Notice tone="warn" title="This link is shown once">Anyone holding it can join as {ROLES[role][0].toLowerCase()}, so send it privately. If it is lost, revoke the invitation and make another.</Notice><div className="rounded-md border border-line-strong bg-canvas p-3"><code className="data block break-all">{url.url}</code></div><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-label text-ink-3">For {url.email}. Works once, until {time(url.expires_at)}.</p><CopyButton text={url.url} label="Copy link" /></div></div></Dialog>;
  return <Dialog open onClose={onClose} title="Invite someone" footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="invite" busy={m.isPending}>Create invitation</Button></>}><form id="invite" onSubmit={(e) => { e.preventDefault(); setError(null); m.mutate(undefined, { onError: setError }); }} className="space-y-4"><Field label="Email" required help="They sign in with this address.">{(p) => <Input {...p} type="email" value={email} maxLength={254} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />}</Field><Field label="Role" required help={ROLES[role][1]}>{(p) => <Select {...p} value={role} onChange={(e) => setRole(e.target.value)} options={pickable(["analyst", "viewer", "admin"])} />}</Field>{error && <Notice tone="crit">{error.message}</Notice>}</form></Dialog>;
}
