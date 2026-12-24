import { ActionForm, Input } from "@/components/client";
import { LinkButton, Note } from "@/components/ui";
import { getSession } from "@/lib/auth";
import { hashToken } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { orgRoles, type OrgRole } from "@/lib/roles";
import { acceptInvite } from "../actions";
export const metadata = { title: "Accept your invitation", robots: { index: false }, referrer: "no-referrer" as const };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = String((await searchParams).token ?? ""), [t] = await asService((q) => q("select t.email, t.role, o.name as org, u.id as existing from auth_tokens t join organisations o on o.id = t.org_id left join users u on u.email = t.email where t.token_hash = $1 and t.kind = 'invite' and t.used_at is null and t.expires_at > now()", [hashToken(token)])), s = await getSession();
  if (!t) return <div className="max-w-md"><h1>This invitation has ended</h1><p className="mt-2 text-muted">It has expired or was already used. Ask the person who invited you to send another.</p></div>;
  const wrong = t.existing && s?.userId !== t.existing;
  return <div className="max-w-md"><h1>Join {t.org}</h1><p className="mb-6 mt-2 text-muted">{t.email}, as {orgRoles[t.role as OrgRole].toLowerCase()}.</p>{wrong ? <Note title="Sign in first" tone="info"><p className="mb-3">You already have an account. Sign in with {t.email}, then open this link again.</p><LinkButton href="/login">Sign in</LinkButton></Note> : <ActionForm action={acceptInvite.bind(null, token)} submit="Accept and continue">{!t.existing && <><Input name="name" label="Your name" autoComplete="name" required /><Input name="password" label="Choose a password" type="password" autoComplete="new-password" help="At least 12 characters. Three random words work well." required /></>}</ActionForm>}</div>;
}
