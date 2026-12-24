import type { Metadata } from "next";
import Link from "next/link";
import { changePassword, signOut, signOutOthers } from "@/app/actions";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm } from "@/components/form";
import { Card, Input, Notice } from "@/components/ui";
import { needsMfaSetup, requireUser } from "@/lib/auth";
import { asService } from "@/lib/db";
import { entraConfigured } from "@/lib/env";
import { fmtTime } from "@/lib/format";
import { MfaSetup } from "./mfa";
export const metadata: Metadata = { title: "Account and security", robots: { index: false } };
export default async function Account({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const s = await requireUser(), sp = await searchParams, must = needsMfaSetup(s), x = await asService(async (q) => ({ u: (await q<any>("select entra_oid is not null linked, password_hash is not null pw from users where id = $1", [s.userId]))[0]!, ss: await q<any>("select id, user_agent, ip, last_seen_at from sessions where user_id = $1 and revoked_at is null and expires_at > now() order by last_seen_at desc limit 20", [s.userId]) }));
  return <AuthFrame wide title="Account and security" intro={`${s.name}, ${s.email}`}>{must && <div className="mb-5"><Notice tone="warn" title="Set up two-step sign-in to continue">Your role can see sensitive information about devices, so a password alone is not enough.</Notice></div>}{sp.entra && <div className="mb-5"><Notice tone="good">Your Microsoft account is connected.</Notice></div>}{!s.org && !s.provider && <div className="mb-5"><Notice>You are not a member of an organisation yet. Ask your administrator for an invitation.</Notice></div>}
    <div className="grid gap-5"><Card title="Two-step sign-in">{s.mfaEnabled ? <Notice tone="good">On. You need a code from your authenticator app each time you sign in.</Notice> : <MfaSetup />}</Card>
      {entraConfigured() && <Card title="Microsoft account"><p className="mb-4">{x.u.linked ? "Connected. You can sign in with Microsoft." : "Connect your Microsoft work account to sign in with it. If you are an administrator, this also allows Microsoft sign-in for your organisation."}</p>{!x.u.linked && <a className="btn btn-secondary" href="/api/auth/entra/start?link=1">Connect Microsoft</a>}</Card>}
      <Card title={x.u.pw ? "Change password" : "Set a password"}><ActionForm action={changePassword} submit="Save password">{x.u.pw && <Input label="Current password" name="current" type="password" autoComplete="current-password" />}<Input label="New password" name="next" type="password" autoComplete="new-password" minLength={12} help="At least 12 characters. Three random words work well." /></ActionForm></Card>
      <Card title="Where you are signed in"><ul className="mb-4 grid gap-3">{x.ss.map((r) => <li key={r.id} className="text-sm"><strong className="font-medium">{r.id === s.id ? "This device" : "Another session"}</strong><span className="small block break-words">{r.user_agent || "Unknown browser"}. Last used {fmtTime(r.last_seen_at)}.</span></li>)}</ul>{x.ss.length > 1 && <ActionForm action={signOutOthers} submit="Sign out other sessions" secondary />}</Card>
      <div className="flex gap-3">{!must && (s.org || s.provider) && <Link className="btn btn-primary" href={s.org ? "/app" : "/provider"}>Back to SentinelPatch</Link>}<form action={signOut}><button className="btn btn-secondary">Sign out</button></form></div></div></AuthFrame>;
}
