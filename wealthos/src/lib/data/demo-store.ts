import "server-only";
import { randomUUID } from "node:crypto";
import { DEFAULT_SETTINGS, settingsSchema, TABLES, type Input, type Row, type Settings, type TableName } from "./schema";
import { DuplicateError, type ListOptions, type Store } from "./store";
import { buildDemoData } from "./seed";

/**
 * Demonstration store: synthetic data held in server memory.
 *
 * Nothing here is real and nothing is persisted. Edits last until the server
 * process restarts (and on serverless hosts, only within one instance). It
 * exists so the whole application can be explored and tested without a
 * database or any personal data.
 */

type AnyRow = Record<string, unknown> & { id: string; created_at: string };
interface DemoState {
  tables: Record<string, AnyRow[]>;
  settings: Settings;
}

const UNIQUE: Partial<Record<TableName, string[]>> = {
  job_runs: ["job_key", "period_key"],
  net_worth_snapshots: ["date"],
  job_settings: ["job_key"],
};

const g = globalThis as unknown as { __wealthosDemo?: DemoState };

function state(): DemoState {
  if (!g.__wealthosDemo) {
    const seed = buildDemoData(new Date());
    g.__wealthosDemo = { tables: seed.tables as Record<string, AnyRow[]>, settings: seed.settings };
  }
  return g.__wealthosDemo;
}

export function resetDemoData(): void {
  g.__wealthosDemo = undefined;
}

export class DemoStore implements Store {
  readonly mode = "demo" as const;
  readonly userId = "demo-user";

  private rows(table: TableName): AnyRow[] {
    const s = state();
    return (s.tables[table] ??= []);
  }

  async list<T extends TableName>(table: T, opts: ListOptions = {}): Promise<Row<T>[]> {
    let rows = this.rows(table).slice();
    for (const [k, v] of Object.entries(opts.where ?? {})) rows = rows.filter((r) => r[k] === v);
    const key = opts.orderBy ?? "created_at";
    const dir = opts.ascending ? 1 : -1;
    rows.sort((a, b) => (String(a[key] ?? "") < String(b[key] ?? "") ? -dir : String(a[key] ?? "") > String(b[key] ?? "") ? dir : 0));
    if (opts.limit) rows = rows.slice(0, opts.limit);
    return structuredClone(rows) as Row<T>[];
  }

  private checkUnique(table: TableName, values: Record<string, unknown>) {
    const cols = UNIQUE[table];
    if (cols && this.rows(table).some((r) => cols.every((c) => r[c] === values[c]))) throw new DuplicateError();
  }

  async insert<T extends TableName>(table: T, values: Input<T>): Promise<Row<T>> {
    const parsed = TABLES[table].parse(values) as Record<string, unknown>;
    this.checkUnique(table, parsed);
    const row: AnyRow = { ...parsed, id: randomUUID(), created_at: new Date().toISOString() };
    this.rows(table).push(row);
    return structuredClone(row) as Row<T>;
  }

  async insertMany<T extends TableName>(table: T, values: Input<T>[]): Promise<number> {
    for (const v of values) await this.insert(table, v);
    return values.length;
  }

  async update<T extends TableName>(table: T, id: string, values: Partial<Input<T>>): Promise<Row<T>> {
    const rows = this.rows(table);
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw new Error("Record not found");
    const patch = TABLES[table].partial().parse(values) as Record<string, unknown>;
    const defined = Object.fromEntries(Object.entries(patch).filter(([k]) => k in (values as object)));
    rows[i] = { ...rows[i], ...defined };
    return structuredClone(rows[i]) as Row<T>;
  }

  async remove(table: TableName, id: string): Promise<void> {
    const s = state();
    s.tables[table] = this.rows(table).filter((r) => r.id !== id);
    // Mirror the database's ON DELETE behaviour.
    if (table === "accounts") {
      for (const t of ["holdings", "investment_transactions", "valuations"]) {
        s.tables[t] = (s.tables[t] ?? []).filter((r) => r.account_id !== id);
      }
      for (const t of ["transactions", "goals"]) {
        const key = t === "goals" ? "linked_account_id" : "account_id";
        for (const r of s.tables[t] ?? []) if (r[key] === id) r[key] = null;
      }
    }
    if (table === "holdings") for (const r of s.tables.investment_transactions ?? []) if (r.holding_id === id) r.holding_id = null;
    if (table === "categories") {
      for (const t of ["transactions", "recurring_items"]) for (const r of s.tables[t] ?? []) if (r.category_id === id) r.category_id = null;
    }
  }

  async getSettings(): Promise<Settings> {
    return structuredClone(state().settings);
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const s = state();
    s.settings = settingsSchema.parse({ ...s.settings, ...patch });
    return structuredClone(s.settings);
  }

  async deleteEverything(): Promise<void> {
    g.__wealthosDemo = { tables: {}, settings: { ...DEFAULT_SETTINGS } };
  }
}
