import "server-only";
import type { Query } from "./db";
// People are referenced by registers, so registers go first.
const registers = ["findings", "audits", "evidence", "controls", "risks", "actions", "policies", "assets", "suppliers", "incidents", "ai_use_cases", "objectives", "management_reviews", "org_frameworks", "files"];
/** Erases organisations and accounts that belonged only to them. Returns the stored file keys, to be removed after the transaction commits. */
export async function eraseOrganisations(q: Query, ids: string[], accounts = true) {
  if (!ids.length) return [];
  const keys = (await q("select storage_key from files where org_id = any($1::uuid[]) union all select storage_key from upload_parts where org_id = any($1::uuid[])", [ids])).map((x) => x.storage_key as string), users = (await q("select user_id from memberships where org_id = any($1::uuid[])", [ids])).map((x) => x.user_id as string);
  await q("delete from subscriptions where org_id = any($1::uuid[])", [ids]);
  for (const t of registers) await q(`delete from ${t} where org_id = any($1::uuid[])`, [ids]);
  await q("delete from organisations where id = any($1::uuid[])", [ids]);
  if (accounts) await q("delete from users u where u.id = any($1::uuid[]) and u.platform_role is null and not exists (select 1 from memberships m where m.user_id = u.id)", [users]);
  return keys;
}
