import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SETTINGS, settingsSchema, TABLES, type Input, type Row, type Settings, type TableName } from "./schema";
import { DuplicateError, type ListOptions, type Store } from "./store";

/**
 * PostgreSQL-backed store. Row-level security restricts every table to its
 * owner; this class ALSO filters by user_id on every query, so access stays
 * correct even when called with the service-role client from scheduled jobs.
 */
export class SupabaseStore implements Store {
  readonly mode = "supabase" as const;

  constructor(
    private readonly db: SupabaseClient,
    readonly userId: string,
  ) {}

  async list<T extends TableName>(table: T, opts: ListOptions = {}): Promise<Row<T>[]> {
    let q = this.db.from(table).select("*").eq("user_id", this.userId);
    for (const [k, v] of Object.entries(opts.where ?? {})) q = q.eq(k, v);
    q = q.order(opts.orderBy ?? "created_at", { ascending: opts.ascending ?? false }).limit(opts.limit ?? 5000);
    const { data, error } = await q;
    if (error) throw new Error(`Could not load ${table}: ${error.message}`);
    return (data ?? []).map(normalise) as Row<T>[];
  }

  async insert<T extends TableName>(table: T, values: Input<T>): Promise<Row<T>> {
    const parsed = TABLES[table].parse(values);
    const { data, error } = await this.db.from(table).insert({ ...parsed, user_id: this.userId }).select().single();
    if (error) {
      if (error.code === "23505") throw new DuplicateError(error.message);
      throw new Error(`Could not save to ${table}: ${error.message}`);
    }
    return normalise(data) as Row<T>;
  }

  async insertMany<T extends TableName>(table: T, values: Input<T>[]): Promise<number> {
    if (values.length === 0) return 0;
    const rows = values.map((v) => ({ ...TABLES[table].parse(v), user_id: this.userId }));
    const { error } = await this.db.from(table).insert(rows);
    if (error) throw new Error(`Could not import into ${table}: ${error.message}`);
    return rows.length;
  }

  async update<T extends TableName>(table: T, id: string, values: Partial<Input<T>>): Promise<Row<T>> {
    const parsed = TABLES[table].partial().parse(values) as Record<string, unknown>;
    // partial() still applies defaults; keep only the keys the caller sent.
    const patch = Object.fromEntries(Object.entries(parsed).filter(([k]) => k in (values as object)));
    const { data, error } = await this.db.from(table).update(patch).eq("id", id).eq("user_id", this.userId).select().single();
    if (error) throw new Error(`Could not update ${table}: ${error.message}`);
    return normalise(data) as Row<T>;
  }

  async remove(table: TableName, id: string): Promise<void> {
    const { error } = await this.db.from(table).delete().eq("id", id).eq("user_id", this.userId);
    if (error) throw new Error(`Could not delete from ${table}: ${error.message}`);
  }

  async getSettings(): Promise<Settings> {
    const { data, error } = await this.db.from("settings").select("data").eq("user_id", this.userId).maybeSingle();
    if (error) throw new Error(`Could not load settings: ${error.message}`);
    const parsed = settingsSchema.safeParse(data?.data ?? {});
    return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const next = settingsSchema.parse({ ...(await this.getSettings()), ...patch });
    const { error } = await this.db.from("settings").upsert({ user_id: this.userId, data: next, updated_at: new Date().toISOString() });
    if (error) throw new Error(`Could not save settings: ${error.message}`);
    return next;
  }

  async deleteEverything(): Promise<void> {
    const { error } = await this.db.rpc("delete_my_data");
    if (error) throw new Error(`Could not delete data: ${error.message}`);
  }
}

/** PostgREST returns numeric columns as numbers or strings depending on size; coerce to numbers. */
const NUMERIC = new Set([
  "balance", "platform_fee_pct", "interest_rate_pct", "units", "price", "book_cost", "ocf_pct", "amount", "value",
  "monthly_budget", "target_amount", "current_amount", "monthly_contribution", "expected_return_pct", "assets",
  "liabilities", "net_worth",
]);

function normalise(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const k of Object.keys(out)) {
    if (NUMERIC.has(k) && typeof out[k] === "string") out[k] = Number(out[k]);
  }
  delete out.user_id;
  return out;
}
