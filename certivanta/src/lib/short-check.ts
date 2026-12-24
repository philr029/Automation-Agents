import type { Question } from "./content-schema";
/** A short version of a framework for the public tools: at most 16 questions, mandatory and heaviest first, spread across sections, in the original order. */
export function shortQuestions(all: Question[], max = 16) {
  const plain = all.filter((q) => !q.condition), rank = [...plain].sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || b.weight - a.weight), pick = new Set<string>(), per = new Map<string, number>(), cap = Math.ceil(max / new Set(plain.map((q) => q.section)).size) + 1;
  for (const q of rank) if (pick.size < max && (per.get(q.section) ?? 0) < cap) { pick.add(q.id); per.set(q.section, (per.get(q.section) ?? 0) + 1); }
  return plain.filter((q) => pick.has(q.id));
}
