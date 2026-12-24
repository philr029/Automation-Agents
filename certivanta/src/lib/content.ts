import "server-only";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cache } from "react";
import type { Article, Course, Framework, KbArticle, Mapping, PolicyTemplate, Question } from "./content-schema";

const root = path.join(process.cwd(), "content");
const memo = new Map<string, unknown>();
function once<T>(key: string, load: () => T): T {
  if (!memo.has(key)) memo.set(key, load());
  return memo.get(key) as T;
}
const dir = <T,>(name: string) => once(name, () => readdirSync(path.join(root, name)).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(root, name, f), "utf8")) as T));
const file = <T,>(name: string) => once(name, () => JSON.parse(readFileSync(path.join(root, name), "utf8")) as T);

const order = ["cyber-essentials", "cyber-essentials-plus", "iso-9001", "iso-27001", "iso-14001", "iso-45001", "iso-22301", "iso-42001", "iso-20000-1", "iso-50001", "iso-27701", "ai-maturity", "ai-readiness", "ai-governance", "copilot-readiness", "shadow-ai", "training-needs"];
export const frameworks = () => once("fw-sorted", () => [...dir<Framework>("frameworks")].sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)));
export const framework = (code: string) => frameworks().find((f) => f.code === code);
export const isoFrameworks = () => frameworks().filter((f) => f.kind === "iso");
export const articles = () => once("art-sorted", () => [...dir<Article>("articles")].sort((a, b) => a.title.localeCompare(b.title)));
export const article = (slug: string) => articles().find((a) => a.slug === slug);
export const seedCourses = () => dir<Course>("courses");
export const policyTemplates = () => dir<PolicyTemplate>("policies");
export const mappings = () => file<Mapping[]>("mappings.json");
export const kbArticles = () => file<KbArticle[]>("kb.json");
export type QuestionRef = Question & { framework: string; frameworkName: string };
export const questionIndex = () => once("q-index", () => new Map(frameworks().flatMap((f) => f.questions.map((q) => [q.id, { ...q, framework: f.code, frameworkName: f.shortName } as QuestionRef] as const))));
export { cache };
