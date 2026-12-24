import { describe, expect, it } from "vitest";
import type { Question } from "@/lib/content-schema";
import { bandFor, compare, score, visibleQuestions, type Answers } from "@/lib/scoring";
import { frameworks } from "@/lib/content";

const q = (id: string, o: Partial<Question> = {}): Question => ({
  id, section: "S", text: "Is it?", help: "", reference: "", evidence: [], weight: 1, mandatory: false, allowNa: true,
  remediation: { title: "Fix " + id, detail: "", priority: "medium", effortDays: 1 }, ...o,
});
const all = (qs: Question[], a: "yes" | "partial" | "no" | "unknown" | "na"): Answers => Object.fromEntries(qs.map((x) => [x.id, { answer: a }]));

describe("scoring", () => {
  it("weights answers and gives half credit for partial", () => {
    const r = score([q("A", { weight: 3 }), q("B", { weight: 1 })], { A: { answer: "yes" }, B: { answer: "partial" } });
    expect(r.score).toBe(87); // 3.5 / 4 = 87.5, rounded down
  });
  it("never lets a high average hide an unmet mandatory requirement", () => {
    const qs = [...Array(99)].map((_, i) => q("Q" + i));
    const r = score([...qs, q("M", { mandatory: true })], { ...all(qs, "yes"), M: { answer: "partial" } });
    expect(r.score).toBe(99);
    expect(r.ready).toBe(false);
    expect(r.headline).toBe("1 blocker: not ready");
    expect(r.recommendations[0]!.blocker).toBe(true);
  });
  it.each(["no", "unknown", "partial"] as const)("treats %s on a mandatory question as a blocker", (a) => {
    expect(score([q("M", { mandatory: true })], { M: { answer: a } }).blockers).toHaveLength(1);
  });
  it("excludes not-applicable answers from the average", () => {
    expect(score([q("A"), q("B")], { A: { answer: "yes" }, B: { answer: "na" } }).score).toBe(100);
  });
  it("refuses not-applicable where the question does not allow it", () => {
    const r = score([q("M", { mandatory: true, allowNa: false })], { M: { answer: "na" } });
    expect(r.blockers).toHaveLength(1);
    expect(r.score).toBe(0);
  });
  it("gives nothing for unanswered questions and is not ready until complete", () => {
    const r = score([q("A"), q("B", { mandatory: true })], { A: { answer: "yes" } });
    expect(r).toMatchObject({ score: 50, completeness: 50, mandatoryOpen: 1, ready: false, headline: "1 still to answer" });
  });
  it("hides conditional questions, including chains", () => {
    const qs = [q("A"), q("B", { condition: { questionId: "A", in: ["yes"] } }), q("C", { condition: { questionId: "B", in: ["yes"] }, mandatory: true })];
    expect(visibleQuestions(qs, { A: { answer: "no" }, B: { answer: "yes" }, C: { answer: "no" } }).map((x) => x.id)).toEqual(["A"]);
    expect(score(qs, { A: { answer: "yes" }, B: { answer: "yes" }, C: { answer: "no" } }).blockers).toHaveLength(1);
  });
  it("measures evidence confidence separately from readiness", () => {
    const qs = [q("A"), q("B")];
    expect(score(qs, all(qs, "yes")).confidence).toBe(0);
    expect(score(qs, { A: { answer: "yes", hasEvidence: true }, B: { answer: "yes", verified: true } }).confidence).toBe(80);
  });
  it("uses the documented bands at their exact edges", () => {
    expect([0, 39, 40, 59, 60, 79, 80, 89, 90, 100].map(bandFor)).toEqual(["Significant gaps", "Significant gaps", "Early development", "Early development", "Progressing", "Progressing", "Advanced preparation", "Advanced preparation", "Strong preparation", "Strong preparation"]);
  });
  it("handles an empty or all-NA assessment without claiming readiness from nothing", () => {
    expect(score([], {})).toMatchObject({ score: 0, ready: false });
    expect(score([q("A")], { A: { answer: "na" } }).score).toBe(0);
  });
  it("compares two assessments", () => {
    const qs = [q("A"), q("B", { mandatory: true })];
    const c = compare(qs, { A: { answer: "yes" }, B: { answer: "no" } }, { A: { answer: "partial" }, B: { answer: "yes" } });
    expect(c).toMatchObject({ scoreChange: 25, blockerChange: -1 });
    expect(c.changes.map((x) => x.direction)).toEqual(["worse", "better"]);
  });
  it("scores every published framework at 0, 100 and with no blockers when everything is in place", () => {
    for (const f of frameworks()) {
      const r = score(f.questions, all(f.questions, "yes"));
      expect([f.code, r.score, r.blockers.length, r.ready]).toEqual([f.code, 100, 0, true]);
      expect(score(f.questions, all(f.questions, "no")).score).toBe(0);
    }
  });
});
