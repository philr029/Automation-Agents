import type { Metadata } from "next";
import { acceptInvite } from "@/app/actions";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm } from "@/components/form";
import { Card, Input, Notice } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { hashToken } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { roleLabel } from "@/lib/roles";
export const metadata: Metadata = { title: "Accept your invitation", referrer: "no-referrer", robots: { index: false } };
export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, s = await getSession(), [i] = await asService((q) => q<any>("select i.email, i.role, o.name org, exists (select 1 from users u where u.email = i.email) known from invitations i join organisations o on o.id = i.org_id where i.token_hash = $1 and i.accepted_at is null and i.expires_at > now()", [hashToken(token.slice(0, 200))]));
  if (!i) return <AuthFrame title="This invitation no longer works"><p>It may have expired or been used. Ask the person who sent it for a new one.</p></AuthFrame>;
  return <AuthFrame title={`Join ${i.org}`} intro={`You have been invited as ${roleLabel[i.role as "auditor"].toLowerCase()}.`}><Card>{i.known && s?.email !== i.email ? <Notice>You already have an account for {i.email}. <a className="link" href="/login">Sign in</a>, then open this link again.</Notice> : <ActionForm action={acceptInvite} submit="Accept invitation" hidden={{ token }}>{!i.known && <><Input label="Email" name="shown" defaultValue={i.email} readOnly autoComplete="username" /><Input label="Your name" name="name" autoComplete="name" /><Input label="Choose a password" name="password" type="password" autoComplete="new-password" minLength={12} help="At least 12 characters. Three random words work well." /></>}</ActionForm>}</Card></AuthFrame>;
}
