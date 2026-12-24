import "server-only";
import type { Query } from "./db";
export const nextId = async (q: Query, orgId: string | null, prefix: string) => (await q<{ ref: string }>("select next_ref($1,$2) as ref", [orgId, prefix]))[0]!.ref;
