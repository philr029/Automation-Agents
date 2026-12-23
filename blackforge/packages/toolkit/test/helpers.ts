import { expect } from "vitest";
import { ToolInputError, loadTool, type Block, type Values } from "../src/index";
export const run = async (slug: string, v: Values): Promise<Block[]> => (await (await loadTool(slug))(v)).blocks;
export const bad = async (slug: string, v: Values, re: RegExp) => { const e = await run(slug, v).then(() => null, (x: unknown) => x); expect(e, `${slug} should reject`).toBeInstanceOf(ToolInputError); expect((e as Error).message).toMatch(re); };
type K<T extends Block["kind"]> = Extract<Block, { kind: T }>;
const find = <T extends Block["kind"]>(b: Block[], kind: T, label?: string) => { const x = b.find((y) => y.kind === kind && (!label || ("label" in y && y.label === label))); if (!x) throw new Error(`no ${kind} ${label ?? ""} in ${JSON.stringify(b).slice(0, 800)}`); return x as K<T>; };
export const text = (b: Block[], label?: string) => find(b, "text", label).value;
export const val = (b: Block[], label: string, key: string) => find(b, "kv", label).rows.find((r) => r.key === key)?.value;
export const rows = (b: Block[], label: string) => find(b, "table", label).rows;
export const block = find;
/** All reviewer findings and notices as "tone: title" lines. */
export const says = (b: Block[]) => b.flatMap((x) => (x.kind === "checks" ? x.items.map((i) => `${i.tone}: ${i.title}`) : x.kind === "notice" ? [`${x.tone}: ${x.title}`] : [])).join("\n");
export const file = (name: string, data: string | Uint8Array<ArrayBuffer>, type = "") => new File([data], name, { type, lastModified: 1700000000000 });
export const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const hex = (s: string) => Uint8Array.from(s.replace(/\s/g, "").match(/../g)!, (x) => parseInt(x, 16));
