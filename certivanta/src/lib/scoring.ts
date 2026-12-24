import type { Question } from "./content-schema";

export type AnswerValue = "yes" | "partial" | "no" | "unknown" | "na";
export type AnswerInput = { answer: AnswerValue | null; verified?: boolean; hasEvidence?: boolean };
export type Answers = Record<string, AnswerInput | undefined>;
export const answerLabels: Record<AnswerValue, string> = { yes: "In place", partial: "Partly in place", no: "Not in place", unknown: "Not sure", na: "Not applicable" };
const value: Record<AnswerValue, number> = { yes: 1, partial: 0.5, no: 0, unknown: 0, na: 0 };

export const bands = [
  { min: 90, label: "Strong preparation" }, { min: 80, label: "Advanced preparation" }, { min: 60, label: "Progressing" },
  { min: 40, label: "Early development" }, { min: 0, label: "Significant gaps" },
] as const;
export const bandFor = (score: number) => bands.find((b) => score >= b.min)!.label;

export type SegmentState = "met" | "partial" | "gap" | "blocker" | "open";
export type Result = {
  score: number; band: string; completeness: number; confidence: number;
  blockers: { id: string; text: string; reference: string; title: string; answer: AnswerValue }[];
  mandatoryOpen: number; ready: boolean; headline: string;
  counts: Record<AnswerValue | "open", number>;
  sections: { name: string; score: number | null; blockers: number; answered: number; total: number }[];
  segments: { id: string; state: SegmentState }[];
  recommendations: (Question["remediation"] & { id: string; section: string; blocker: boolean; reference: string })[];
};

/** Questions whose condition holds. A question behind a hidden question is hidden too. */
export function visibleQuestions(questions: Question[], answers: Answers) {
  const shown = new Set<string>();
  return questions.filter((q) => {
    const c = q.condition;
    const a = c && answers[c.questionId]?.answer;
    const ok = !c || (shown.has(c.questionId) && !!a && c.in.includes(a));
    if (ok) shown.add(q.id);
    return ok;
  });
}
/** "Not applicable" only counts where the question allows it; otherwise it is an unknown. */
const effective = (q: Question, a: AnswerInput | undefined) => (a?.answer === "na" && !q.allowNa ? "unknown" : a?.answer ?? null);
// Rounds down, with tolerance for binary floating point, so 89.9 never reads as 90.
const pct = (n: number, d: number) => (d === 0 ? 0 : Math.floor((n / d) * 100 + 1e-9));

export function score(questions: Question[], answers: Answers): Result {
  const visible = visibleQuestions(questions, answers);
  const counts: Result["counts"] = { yes: 0, partial: 0, no: 0, unknown: 0, na: 0, open: 0 };
  const blockers: Result["blockers"] = [], segments: Result["segments"] = [], recommendations: Result["recommendations"] = [];
  const sections = new Map<string, { got: number; of: number; blockers: number; answered: number; total: number }>();
  let got = 0, of = 0, mandatoryOpen = 0, proof = 0, claims = 0;
  for (const q of visible) {
    const input = answers[q.id], a = effective(q, input);
    const s = sections.get(q.section) ?? { got: 0, of: 0, blockers: 0, answered: 0, total: 0 };
    sections.set(q.section, s);
    s.total++;
    counts[a ?? "open"]++;
    if (a) s.answered++;
    if (a === "na") continue;
    of += q.weight; s.of += q.weight;
    if (!a) {
      // Unanswered earns nothing: the score is what has been shown, not what is hoped.
      if (q.mandatory) mandatoryOpen++;
      segments.push({ id: q.id, state: "open" });
      continue;
    }
    got += q.weight * value[a]; s.got += q.weight * value[a];
    claims += q.weight;
    if (a === "yes" || a === "partial") proof += q.weight * (input?.verified ? 1 : input?.hasEvidence ? 0.6 : 0);
    const blocker = q.mandatory && a !== "yes";
    if (blocker) { blockers.push({ id: q.id, text: q.text, reference: q.reference, title: q.remediation.title, answer: a }); s.blockers++; }
    segments.push({ id: q.id, state: blocker ? "blocker" : a === "yes" ? "met" : a === "partial" ? "partial" : "gap" });
    if (a !== "yes") recommendations.push({ ...q.remediation, id: q.id, section: q.section, reference: q.reference, blocker });
  }
  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  recommendations.sort((x, y) => Number(y.blocker) - Number(x.blocker) || rank[x.priority] - rank[y.priority] || x.effortDays - y.effortDays);
  const total = pct(got, of), answered = visible.length - counts.open;
  const ready = blockers.length === 0 && counts.open === 0 && visible.length > 0;
  return {
    score: total, band: bandFor(total), completeness: pct(answered, visible.length), confidence: pct(proof, claims),
    blockers, mandatoryOpen, ready, counts, segments, recommendations,
    // The blocker always leads. The average is never allowed to speak first.
    headline: blockers.length ? `${blockers.length} ${blockers.length === 1 ? "blocker" : "blockers"}: not ready` : counts.open ? `${counts.open} still to answer` : bandFor(total),
    sections: [...sections].map(([name, s]) => ({ name, score: s.of ? pct(s.got, s.of) : null, blockers: s.blockers, answered: s.answered, total: s.total })),
  };
}

export function compare(questions: Question[], before: Answers, after: Answers) {
  const a = score(questions, before), b = score(questions, after);
  const changes = questions.flatMap((q) => {
    const from = before[q.id]?.answer ?? null, to = after[q.id]?.answer ?? null;
    if (from === to) return [];
    const v = (x: AnswerValue | null) => (x === "na" ? 1 : x ? value[x] : 0);
    return [{ id: q.id, text: q.text, from, to, direction: v(to) > v(from) ? ("better" as const) : v(to) < v(from) ? ("worse" as const) : ("changed" as const) }];
  });
  return { before: a, after: b, scoreChange: b.score - a.score, blockerChange: b.blockers.length - a.blockers.length, changes };
}
