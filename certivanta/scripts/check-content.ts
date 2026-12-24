/** Validates every content file. `npm run content:check -- courses/foo.json` checks a subset. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import * as s from "../src/lib/content-schema";

const filter = process.argv.slice(2);
const kinds: Record<string, z.ZodType> = { frameworks: s.frameworkSchema, courses: s.courseSchema, articles: s.articleSchema, policies: s.policySchema };
let bad = 0, n = 0;
const all: Record<string, any[]> = {};
const check = (path: string, schema: z.ZodType) => {
  if (filter.length && !filter.some((f) => path.includes(f))) return;
  n++;
  try {
    const json = JSON.parse(readFileSync(path, "utf8"));
    const r = schema.safeParse(json);
    if (!r.success) throw new Error(z.prettifyError(r.error));
    // Phrases that would claim something Certivanta has not earned.
    const text = JSON.stringify(json);
    const banned = [/we (are|'re) (fully )?accredited/i, /guarantee[ds]? (you )?(certification|a pass)/i, /our \d+\+? (clients|customers)/i, /—/];
    for (const b of banned) if (b.test(text)) throw new Error(`banned phrase: ${b} near "${text.slice(Math.max(0, text.search(b) - 40), text.search(b) + 40)}"`);
    return json;
  } catch (e) {
    bad++;
    console.error(`\n✗ ${path}\n${(e as Error).message}`);
  }
};
for (const [kind, schema] of Object.entries(kinds)) {
  all[kind] = [];
  for (const f of readdirSync(`content/${kind}`).filter((f) => f.endsWith(".json"))) {
    const json = check(`content/${kind}/${f}`, schema);
    if (!json) continue;
    all[kind].push(json);
    const id = json.slug ?? json.code;
    if (`${id}.json` !== f) { bad++; console.error(`✗ ${f}: file name must match "${id}"`); }
  }
}
for (const [f, schema] of [["mappings", z.array(s.mappingSchema)], ["kb", z.array(s.kbSchema)]] as const)
  if (existsSync(`content/${f}.json`)) all[f] = check(`content/${f}.json`, schema) as any[] ?? [];

const ids = new Set<string>();
for (const fw of all.frameworks!) {
  const seen = new Set<string>();
  for (const q of fw.questions) {
    if (ids.has(q.id)) { bad++; console.error(`✗ ${fw.code}: duplicate question id ${q.id}`); }
    if (q.condition && !seen.has(q.condition.questionId)) { bad++; console.error(`✗ ${q.id}: condition must point to an earlier question`); }
    ids.add(q.id); seen.add(q.id);
  }
}
if (!filter.length) for (const m of all.mappings ?? []) for (const id of m.questionIds) if (!ids.has(id)) { bad++; console.error(`✗ mapping "${m.theme}": unknown question ${id}`); }
console.log(`${n} files checked, ${bad} problems`);
process.exit(bad ? 1 : 0);
