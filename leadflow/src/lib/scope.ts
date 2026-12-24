import { eq, inArray } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { Settings } from "@/domain/settings";
import type { Role, SessionUser } from "@/domain/types";
import { getSettings } from "./store";

/** Roles that administer or audit the whole system and so are never limited to a department. */
export const UNRESTRICTED_ROLES: Role[] = ["admin", "automation_admin", "auditor"];
/** null = every department. An array = only those departments (an empty array sees no enquiries). */
export type Scope = string[] | null;

/**
 * Which departments' enquiries a person may see. Department membership comes from Entra app roles mapped in
 * Settings (access.departmentRoles). Someone with no department is unrestricted unless access.requireDepartment
 * is on. Enquiries that have no department are visible only to unrestricted people.
 */
export function departmentScope(u: SessionUser, st: Pick<Settings, "access">): Scope {
  if (u.roles.some((r) => UNRESTRICTED_ROLES.includes(r))) return null;
  const d = u.departments ?? [];
  if (!d.length) return st.access.requireDepartment ? [] : null;
  return d;
}
export const inScope = (scope: Scope, department?: string | null) => scope === null || (!!department && scope.includes(department));
export async function scopeFor(db: Db, u: SessionUser): Promise<Scope> { return departmentScope(u, await getSettings(db)); }

/** Departments from the Entra `roles` claim, using the administrator's mapping. Unknown values are ignored. */
export function departmentsFromClaims(roles: string[] | undefined, st: Pick<Settings, "access">): string[] {
  return [...new Set((roles ?? []).map((r) => st.access.departmentRoles[r]).filter((d): d is string => !!d))];
}

export class OutOfScopeError extends Error { constructor() { super("That record belongs to a department you do not have access to."); } }
/** Server actions call this before touching an enquiry named by the browser. */
export async function assertEnquiryInScope(db: Db, u: SessionUser, enquiryId: string | null | undefined) {
  const scope = await scopeFor(db, u);
  if (scope === null || !enquiryId) return;
  const [e] = await db.select({ d: schema.enquiries.department }).from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
  if (e && !inScope(scope, e.d)) throw new OutOfScopeError();
}
export async function assertActionInScope(db: Db, u: SessionUser, actionId: string) {
  const [a] = await db.select({ e: schema.actions.enquiryId }).from(schema.actions).where(eq(schema.actions.id, actionId));
  await assertEnquiryInScope(db, u, a?.e);
}
/** Keep only the rows whose enquiry is in scope. Rows with no enquiry (system items) are kept. */
export async function filterByEnquiryScope<T extends { enquiryId?: string | null }>(db: Db, scope: Scope, rows: T[]): Promise<T[]> {
  if (scope === null) return rows;
  const ids = [...new Set(rows.map((r) => r.enquiryId).filter(Boolean))] as string[];
  const dept = new Map((ids.length ? await db.select({ id: schema.enquiries.id, d: schema.enquiries.department }).from(schema.enquiries).where(inArray(schema.enquiries.id, ids)) : []).map((e) => [e.id, e.d]));
  return rows.filter((r) => !r.enquiryId || inScope(scope, dept.get(r.enquiryId)));
}
