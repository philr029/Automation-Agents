/**
 * Toolkit contract.
 *
 * A tool is data plus one pure function. The web app renders every tool from
 * its definition and executes `run` inside a Web Worker that is terminated
 * after `timeoutMs`, so tools must not touch the DOM, storage or the network.
 */
export type CategoryId = "encoding" | "developer" | "network" | "security" | "forensics" | "additional";

export type FieldValue = string | number | boolean | File | File[] | null;
export type Values = Record<string, FieldValue>;

interface FieldBase {
  id: string;
  label: string;
  help?: string;
  required?: boolean;
  /** Only show when another field currently has one of these values. */
  showWhen?: { field: string; in: (string | boolean)[] };
}
export type Field =
  | (FieldBase & { type: "text"; placeholder?: string; default?: string; maxLength?: number; mono?: boolean })
  /** Masked input. Never persisted, never written to history. */
  | (FieldBase & { type: "secret"; placeholder?: string; default?: string; maxLength?: number })
  | (FieldBase & { type: "textarea"; placeholder?: string; default?: string; maxLength?: number; rows?: number; mono?: boolean })
  | (FieldBase & { type: "number"; default?: number; min?: number; max?: number; step?: number })
  | (FieldBase & { type: "select"; options: { value: string; label: string }[]; default: string })
  | (FieldBase & { type: "toggle"; default: boolean })
  | (FieldBase & { type: "file"; accept?: string; maxBytes: number; multiple?: boolean });

export type Tone = "info" | "success" | "warning" | "critical";
export type Cell = string | number | boolean | null;

export type Block =
  | { kind: "text"; label: string; value: string; mono?: boolean; filename?: string; language?: string }
  | { kind: "kv"; label: string; rows: { key: string; value: Cell; note?: string }[] }
  | { kind: "table"; label: string; columns: string[]; rows: Cell[][]; filename?: string; numeric?: number[] }
  | { kind: "notice"; tone: Tone; title: string; body?: string }
  /** Reviewer output: each check says what was found, why it matters and what to do. */
  | { kind: "checks"; label: string; items: { tone: Tone; title: string; detail: string; fix?: string }[] }
  | { kind: "swatch"; label: string; hex: string }
  | { kind: "diff"; label: string; rows: { op: "same" | "add" | "remove"; left?: number; right?: number; text: string }[] }
  | { kind: "bars"; label: string; unit?: string; data: { name: string; value: number }[] }
  | { kind: "series"; label: string; unit?: string; data: { x: string; y: number }[] }
  | { kind: "timeline"; label: string; events: { time: string; title: string; source?: string; detail?: string }[] }
  | { kind: "graph"; label: string; nodes: { id: string; label: string; group?: string }[]; edges: { from: string; to: string; label?: string }[] }
  /** Raw markdown. The UI renders and sanitises it; tools never return HTML. */
  | { kind: "markdown"; label: string; source: string }
  | { kind: "meter"; label: string; value: number; max: number; tone: Tone; caption: string };

export interface ToolResult { blocks: Block[] }

export interface ToolMeta {
  slug: string;
  /** 1..60, matching the product specification. */
  number: number;
  name: string;
  category: CategoryId;
  /** One plain sentence. */
  summary: string;
  keywords: string[];
  /** Short imperative steps. */
  instructions: string[];
  /** What happens to the data. Must be true. */
  privacy: string;
  /** Known limits the user should know before trusting the output. */
  limitations?: string[];
  /** True when inputs may be secrets: the UI never records them anywhere. */
  sensitive?: boolean;
  /** Re-run as the user types. False for file tools, generators and expensive tools. */
  live: boolean;
  timeoutMs?: number;
  fields: Field[];
  /** A File example is described as {name,type,base64} so metadata stays serialisable. */
  example: Record<string, string | number | boolean | { name: string; type: string; base64: string } | { name: string; type: string; base64: string }[]>;
}

export interface Tool extends ToolMeta {
  run(values: Values): ToolResult | Promise<ToolResult>;
}

/** Throw for anything the user can fix. The message is shown verbatim. */
export class ToolInputError extends Error {
  constructor(message: string, public field?: string) { super(message); this.name = "ToolInputError"; }
}
