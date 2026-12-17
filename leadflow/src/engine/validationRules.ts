import type { Settings } from "@/domain/settings";
import type { ValidationFinding } from "@/domain/types";

export type ValidationRule = Settings["validation"]["rules"][number];
export const VALIDATION_FIELDS = { contactName: "Contact name", email: "Email", phone: "Telephone", company: "Company", description: "Enquiry text", productService: "Product or service", website: "Website", formName: "Form name" } as const;
export const VALIDATION_CHECKS = {
  required: "must be present", matches: "must match the pattern", not_matches: "must not match the pattern",
  min_length: "must be at least this many characters", max_length: "must be at most this many characters", domain_blocked: "must not use one of these domains",
} as const;
const MAX_PATTERN = 200, MAX_INPUT = 2000;

/**
 * Patterns are written by administrators, but a careless one can still stall the server on hostile input.
 * So: short patterns only, no nested or back-referenced repetition, and only the first 2,000 characters of a field are tested.
 */
export function compilePattern(src: string): { re?: RegExp; error?: string } {
  if (!src) return { error: "A pattern is required" };
  if (src.length > MAX_PATTERN) return { error: `Patterns are limited to ${MAX_PATTERN} characters` };
  if (/\([^)]*[+*}][^)]*\)\s*[+*{]/.test(src) || /\\[1-9]/.test(src)) return { error: "Nested repetition such as (a+)+ and back-references are not allowed" };
  try { return { re: new RegExp(src, "i") }; } catch { return { error: "Not a valid regular expression" }; }
}

/** Why a rule definition cannot be saved, or null when it is fine. */
export function ruleProblem(r: Pick<ValidationRule, "check" | "value" | "field">): string | null {
  if (r.check === "matches" || r.check === "not_matches") return compilePattern(r.value).error ?? null;
  if (r.check === "min_length" || r.check === "max_length") return /^\d{1,5}$/.test(r.value) ? null : "Give the length as a whole number";
  if (r.check === "domain_blocked") {
    if (r.field !== "email" && r.field !== "website") return "Domain checks apply to the email or website field";
    return r.value.split(",").map((d) => d.trim()).filter(Boolean).every((d) => /^[a-z0-9.-]{3,100}$/i.test(d)) && r.value.trim() ? null : "List domains separated by commas, e.g. example.com, mailinator.com";
  }
  return null;
}

const domainOf = (field: string, v: string) => (field === "email" ? v.split("@").pop() ?? "" : v.replace(/^https?:\/\//i, "").split(/[/?#:]/)[0]).toLowerCase().replace(/^www\./, "");

type Subject = { contactName?: string | null; email?: string | null; phone?: string | null; company?: string | null; description?: string | null; productService?: string | null; website?: string | null; formName?: string | null; department?: string | null; originalSource?: string | null };

/**
 * Evaluate the administrator's rules against one enquiry. Pure. A failing rule yields a finding; a rule that failed
 * before (in `previous`) and passes now yields a resolved finding, so the history of the issue stays visible.
 * Evidence states what was observed without repeating the customer's text.
 */
export function evaluateValidationRules(rules: ValidationRule[], e: Subject, now: Date, previous: ValidationFinding[] = []): ValidationFinding[] {
  const out: ValidationFinding[] = [], before = new Map(previous.filter((p) => p.ruleId).map((p) => [p.ruleId!, p]));
  for (const r of rules) {
    if (!r.enabled) continue;
    if (r.department && r.department !== e.department) continue;
    if (r.originalSource && r.originalSource !== e.originalSource) continue;
    const raw = (e[r.field] ?? "").toString().trim(), v = raw.slice(0, MAX_INPUT), label = VALIDATION_FIELDS[r.field];
    let failed = false, evidence = "";
    if (r.check === "required") { failed = !v; evidence = v ? `${label} is present.` : `${label} is empty.`; }
    else if (!v) continue; // the other checks describe a value; an empty field is the business of a "required" rule
    else if (r.check === "matches" || r.check === "not_matches") {
      const { re } = compilePattern(r.value);
      if (!re) continue; // refused when saved; a legacy bad pattern is skipped rather than guessed at
      const hit = re.test(v);
      failed = r.check === "matches" ? !hit : hit;
      evidence = `${label} ${hit ? "matches" : "does not match"} the pattern /${r.value}/.`;
    } else if (r.check === "min_length" || r.check === "max_length") {
      const n = Number(r.value);
      failed = r.check === "min_length" ? raw.length < n : raw.length > n;
      evidence = `${label} is ${raw.length} character${raw.length === 1 ? "" : "s"} long; the rule ${r.check === "min_length" ? "requires at least" : "allows at most"} ${n}.`;
    } else if (r.check === "domain_blocked") {
      const d = domainOf(r.field, v), list = r.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
      const hit = list.find((x) => d === x || d.endsWith(`.${x}`));
      failed = !!hit; evidence = hit ? `${label} uses the domain ${hit}, which is on the rule's list.` : `${label} domain is not on the rule's list.`;
    }
    const prev = before.get(r.id);
    if (failed) out.push({ field: r.field, ok: false, message: r.message || `${label} ${VALIDATION_CHECKS[r.check]}`, ruleId: r.id, severity: r.severity, fields: [r.field], evidence, action: r.action || undefined, detectedAt: prev && !prev.ok ? prev.detectedAt ?? now.toISOString() : now.toISOString() });
    else if (prev && (!prev.ok || prev.resolvedAt)) out.push({ ...prev, ok: true, evidence, resolvedAt: prev.resolvedAt ?? now.toISOString() });
  }
  return out;
}
