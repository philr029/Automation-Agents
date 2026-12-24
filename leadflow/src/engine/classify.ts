import type { Category } from "@/domain/types";

type Signal = { category: Category; weight: number; pattern: RegExp; why: string };

const SIGNALS: Signal[] = [
  { category: "spam", weight: 3, pattern: /\b(seo services|backlinks?|guest post|crypto|casino|viagra|web design services for you|increase your (traffic|ranking)|unsubscribe here)\b/i, why: "spam phrasing" },
  { category: "complaint", weight: 3, pattern: /\b(complain(t|ing)?|unacceptable|disgusted|appalled|refund|compensation|ombudsman|very (unhappy|disappointed)|poor service)\b/i, why: "complaint language" },
  { category: "support_request", weight: 2, pattern: /\b(not working|doesn'?t work|error|broken|fault|issue with|bug|can'?t log ?in|password reset|outage|how do i|help with my|stopped working)\b/i, why: "support language" },
  { category: "administrative_request", weight: 2, pattern: /\b(invoice|statement|remittance|change of address|update (my|our) details|purchase order|credit note|direct debit|vat (number|receipt)|payment (received|query))\b/i, why: "administrative language" },
  { category: "new_sales_enquiry", weight: 2, pattern: /\b(quot(e|ation)|pricing|price list|how much|cost of|demo|interested in|enquir(y|ing) about|looking (for|to)|proposal|tender|new project|would like to (buy|order|purchase|discuss)|call ?back|availability|lead time)\b/i, why: "buying language" },
];

export type Classification = { category: Category; confidence: number; reasons: string[] };

/**
 * Deterministic ticket/enquiry classification. Explainable by construction: every decision lists
 * the phrases that drove it. Anything ambiguous goes to manual review rather than being guessed.
 */
export function classifyText(input: { subject?: string; body?: string; tags?: string[]; type?: string; spamFlag?: boolean; knownCustomer?: boolean }): Classification {
  if (input.spamFlag) return { category: "spam", confidence: 0.95, reasons: ["marked as spam by the source system"] };
  const text = `${input.subject ?? ""}\n${input.body ?? ""}`.slice(0, 8000);
  const score = new Map<Category, number>(), reasons = new Map<Category, string[]>();
  const add = (c: Category, w: number, why: string) => { score.set(c, (score.get(c) ?? 0) + w); reasons.set(c, [...(reasons.get(c) ?? []), why]); };
  for (const sig of SIGNALS) { const m = text.match(sig.pattern); if (m) add(sig.category, sig.weight, `${sig.why}: “${m[0].toLowerCase()}”`); }
  const type = (input.type ?? "").toLowerCase();
  const tags = (input.tags ?? []).map((t) => t.toLowerCase());
  if (/sales|lead|quote|enquiry/.test(type) || tags.some((t) => /sales|lead|quote/.test(t))) add("new_sales_enquiry", 3, `ticket type/tag “${type || tags.join(", ")}”`);
  if (/incident|problem|support|question/.test(type)) add("support_request", 2, `ticket type “${type}”`);
  if (/complaint/.test(type) || tags.includes("complaint")) add("complaint", 3, "ticket type/tag “complaint”");

  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return { category: "requires_manual_review", confidence: 0.3, reasons: ["no recognised sales, support, complaint or administrative language"] };
  const [top, second] = ranked;
  if (second && top[1] - second[1] < 2) return { category: "requires_manual_review", confidence: 0.4, reasons: [`mixed signals: ${ranked.map(([c, n]) => `${c} (${n})`).join(", ")}`, ...ranked.flatMap(([c]) => reasons.get(c) ?? [])] };
  let category = top[0];
  const why = reasons.get(category) ?? [];
  if (category === "new_sales_enquiry" && input.knownCustomer) { category = "existing_customer_enquiry"; why.push("requester matches an existing Dynamics contact or account"); }
  return { category, confidence: Math.min(0.95, 0.55 + 0.1 * top[1]), reasons: why };
}
