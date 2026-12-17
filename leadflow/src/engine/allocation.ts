import type { Settings } from "@/domain/settings";
import type { CrmOwner } from "@/domain/types";

export type AllocationRule = Settings["allocation"]["rules"][number];
export type OwnerRecommendation = { ownerId?: string; ownerName?: string; ruleId?: string; ruleName?: string; strategy?: string; reasons: string[]; skipped: string[] };

/**
 * Recommend an owner for an enquiry. Pure and deterministic: nothing is assigned, the result is a suggestion
 * a person acts on in Dynamics. Disabled accounts and "unassigned" placeholder owners are never suggested.
 */
export function recommendOwner(
  e: { ref: number; department?: string | null; originalSource?: string | null; description?: string | null; productService?: string | null },
  st: Settings, owners: Map<string, CrmOwner>, openLeads: Map<string, number>,
): OwnerRecommendation {
  const skipped: string[] = [];
  const usable = (id: string) => {
    const o = owners.get(id);
    if (!o) { skipped.push(`${id} (not found in the latest Dynamics data)`); return false; }
    if (o.disabled) { skipped.push(`${o.name} (account disabled)`); return false; }
    if (st.crm.unassignedOwnerIds.includes(id)) { skipped.push(`${o.name} (integration / default owner)`); return false; }
    return true;
  };
  const text = `${e.description ?? ""} ${e.productService ?? ""}`.toLowerCase();
  const rules: (AllocationRule & { implicit?: boolean })[] = st.allocation.rules.filter((r) => r.enabled);
  // The department owner list (already used to check assignments) acts as a last rule, so one list serves both.
  const deptOwners = e.department ? st.crm.departmentOwners[e.department] : undefined;
  if (deptOwners?.length) rules.push({ id: `department:${e.department}`, name: `${e.department} owners`, enabled: true, department: e.department!, keywords: [], ownerIds: deptOwners, strategy: "least_open_leads", implicit: true });

  for (const r of rules) {
    if (r.department && r.department !== e.department) continue;
    if (r.originalSource && r.originalSource !== e.originalSource) continue;
    const hit = r.keywords.length ? r.keywords.find((k) => k && text.includes(k.toLowerCase())) : undefined;
    if (r.keywords.length && !hit) continue;
    const pool = r.ownerIds.filter(usable);
    if (!pool.length) { skipped.push(`rule “${r.name}” has no available owner`); continue; }
    const why = [r.department && `department is ${r.department}`, r.originalSource && `source is ${r.originalSource}`, hit && `mentions “${hit}”`].filter(Boolean).join(", ") || "applies to every enquiry";
    let ownerId: string, how: string;
    if (r.strategy === "least_open_leads") {
      ownerId = [...pool].sort((a, b) => (openLeads.get(a) ?? 0) - (openLeads.get(b) ?? 0) || a.localeCompare(b))[0];
      how = `fewest open leads in the latest Dynamics data (${pool.map((p) => `${owners.get(p)!.name}: ${openLeads.get(p) ?? 0}`).join(", ")})`;
    } else {
      ownerId = pool[e.ref % pool.length];
      how = `round robin by enquiry number across ${pool.length} available owner${pool.length > 1 ? "s" : ""}`;
    }
    return { ownerId, ownerName: owners.get(ownerId)!.name, ruleId: r.id, ruleName: r.name, strategy: r.strategy, reasons: [`Rule “${r.name}”: ${why}.`, `Chosen by ${how}.`], skipped };
  }
  const fb = st.allocation.fallbackOwnerId;
  if (fb && usable(fb)) return { ownerId: fb, ownerName: owners.get(fb)!.name, strategy: "fallback", reasons: ["No allocation rule matched, so the fallback owner is suggested."], skipped };
  return { reasons: ["No allocation rule matched and no fallback owner is available. A person needs to choose."], skipped };
}
