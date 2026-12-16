import type { Input, Row, Settings, TableName } from "./schema";

/**
 * The only way application code reads or writes financial data. Two
 * implementations exist: SupabaseStore (PostgreSQL with row-level security)
 * and DemoStore (synthetic data held in memory). Pages, jobs, reports and AI
 * agents all depend on this interface, never on a concrete database client.
 */
export interface Store {
  readonly mode: "supabase" | "demo";
  readonly userId: string;
  list<T extends TableName>(table: T, opts?: ListOptions): Promise<Row<T>[]>;
  insert<T extends TableName>(table: T, values: Input<T>): Promise<Row<T>>;
  insertMany<T extends TableName>(table: T, values: Input<T>[]): Promise<number>;
  update<T extends TableName>(table: T, id: string, values: Partial<Input<T>>): Promise<Row<T>>;
  remove(table: TableName, id: string): Promise<void>;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  /** Permanently deletes every record belonging to the user. */
  deleteEverything(): Promise<void>;
}

export interface ListOptions {
  orderBy?: string;
  ascending?: boolean;
  limit?: number;
  /** Simple equality filters. */
  where?: Record<string, string | number | boolean>;
}

/** Raised when a unique constraint rejects a write (used for job de-duplication). */
export class DuplicateError extends Error {
  constructor(message = "Duplicate record") {
    super(message);
    this.name = "DuplicateError";
  }
}
