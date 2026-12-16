"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { z } from "zod";
import { parseAmount, parseCsvRecords, parseUkDate } from "@/lib/csv";
import { settingsSchema, TABLES, USER_WRITABLE, type Input, type TableName } from "@/lib/data/schema";
import type { Store } from "@/lib/data/store";
import { todayISO } from "@/lib/dates";
import { writeSnapshot } from "@/lib/snapshot";
import { limit } from "@/lib/security/rate-limit";
import { requireContextOrThrow } from "@/lib/session";

export interface ActionResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  message?: string;
}

const fail = (error: string, fieldErrors?: Record<string, string>): ActionResult => ({ ok: false, error, fieldErrors });

function zodErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

async function audit(store: Store, action: string, entity: string, entityId = "", detail = "") {
  try {
    await store.insert("audit_log", { action, entity, entity_id: entityId, detail });
  } catch {
    // An audit failure must not block the user's change; it is surfaced by health monitoring instead.
  }
}

/** Every mutation goes through here: session check, rate limit, then the work. */
async function guarded(fn: (store: Store) => Promise<ActionResult>): Promise<ActionResult> {
  let ctx;
  try {
    ctx = await requireContextOrThrow();
  } catch {
    return fail("Your session has ended. Sign in again.");
  }
  const rate = limit("mutation", ctx.store.userId);
  if (!rate.allowed) return fail(`Too many changes at once. Try again in ${rate.retryAfterSeconds} seconds.`);
  try {
    return await fn(ctx.store);
  } catch (e) {
    console.error("action failed", e);
    return fail("Something went wrong saving that. Nothing was changed.");
  }
}

const writable = (table: string): table is TableName => (USER_WRITABLE as string[]).includes(table);

export async function saveEntity(table: string, id: string | null, values: unknown): Promise<ActionResult> {
  if (!writable(table)) return fail("That record type cannot be edited.");
  return guarded(async (store) => {
    const parsed = TABLES[table].safeParse(values);
    if (!parsed.success) return fail("Check the highlighted fields.", zodErrors(parsed.error));
    let data = parsed.data as Input<typeof table>;
    if (id && !z.string().uuid().safeParse(id).success) return fail("Unknown record.");
    if (table === "subscriptions") {
      // Price history is kept by the server: a new entry is added whenever the price changes.
      const sub = parsed.data as Input<"subscriptions">;
      const existing = id ? (await store.list("subscriptions")).find((r) => r.id === id) : undefined;
      const history = existing?.price_history ?? [];
      const changed = !existing || existing.amount !== sub.amount;
      data = { ...sub, price_history: changed ? [...history, { date: todayISO(), amount: sub.amount }].slice(-100) : history } as Input<typeof table>;
    }
    if (id) {
      await store.update(table, id, data);
      await audit(store, "update", table, id);
    } else {
      const row = await store.insert(table, data);
      await audit(store, "create", table, row.id);
    }
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function deleteEntity(table: string, id: string): Promise<ActionResult> {
  if (!writable(table)) return fail("That record type cannot be deleted.");
  if (!z.string().uuid().safeParse(id).success) return fail("Unknown record.");
  return guarded(async (store) => {
    await store.remove(table, id);
    await audit(store, "delete", table, id);
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function saveSettings(patch: unknown): Promise<ActionResult> {
  return guarded(async (store) => {
    const parsed = settingsSchema.partial().safeParse(patch);
    if (!parsed.success) return fail("Check the highlighted fields.", zodErrors(parsed.error));
    // partial() re-applies defaults for missing keys; only persist what was sent.
    const sent = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k in (patch as object)));
    if ("ai_consent" in sent) {
      sent.ai_consent_at = sent.ai_consent ? new Date().toISOString() : null;
      await audit(store, sent.ai_consent ? "ai_consent_granted" : "ai_consent_withdrawn", "settings");
    }
    await store.updateSettings(sent);
    await audit(store, "update", "settings", "", Object.keys(sent).join(","));
    revalidatePath("/", "layout");
    return { ok: true, message: "Saved" };
  });
}

export async function setTheme(theme: "light" | "dark" | "system"): Promise<void> {
  const jar = await cookies();
  if (theme === "system") jar.delete("wos-theme");
  else jar.set("wos-theme", theme, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  revalidatePath("/", "layout");
}

/** Stores today's net worth so the history chart has a point for today. */
export async function recordSnapshot(): Promise<ActionResult> {
  return guarded(async (store) => {
    const saved = await writeSnapshot(store);
    revalidatePath("/", "layout");
    return { ok: true, message: saved ? "Snapshot recorded" : "Today's snapshot was updated" };
  });
}

const MAX_IMPORT_ROWS = 2000;

/**
 * CSV import for budget transactions.
 * Expected headers: date, description, amount (negative = spending) and
 * optionally category and type. Rows that fail validation are reported, not
 * silently dropped, and nothing is saved unless at least one row is valid.
 */
export async function importTransactionsCsv(text: string, accountId: string | null): Promise<ActionResult> {
  if (typeof text !== "string" || text.length > 2_000_000) return fail("That file is too large (2 MB limit).");
  return guarded(async (store) => {
    const records = parseCsvRecords(text);
    if (records.length === 0) return fail("No rows found. The first line must be a header row.");
    if (records.length > MAX_IMPORT_ROWS) return fail(`Import up to ${MAX_IMPORT_ROWS} rows at a time.`);
    if (!("date" in records[0]) || !("amount" in records[0]) || !("description" in records[0])) {
      return fail("The file needs date, description and amount columns.");
    }
    const categories = await store.list("categories");
    const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
    const rows: Input<"transactions">[] = [];
    const problems: string[] = [];
    records.forEach((r, i) => {
      const date = parseUkDate(r.date ?? "");
      const amount = parseAmount(r.amount ?? "");
      const description = (r.description ?? "").slice(0, 200);
      if (!date || amount == null || !description) {
        if (problems.length < 5) problems.push(`row ${i + 2}`);
        return;
      }
      const category = byName.get((r.category ?? "").toLowerCase());
      const type = r.type === "transfer" ? "transfer" : amount >= 0 ? "income" : "expense";
      const parsed = TABLES.transactions.safeParse({ date, description, amount, type, category_id: category?.id ?? null, account_id: accountId });
      if (parsed.success) rows.push(parsed.data);
      else if (problems.length < 5) problems.push(`row ${i + 2}`);
    });
    if (rows.length === 0) return fail(`No valid rows. Problems in ${problems.join(", ")}. Dates must be DD/MM/YYYY or YYYY-MM-DD.`);
    await store.insertMany("transactions", rows);
    await audit(store, "import", "transactions", "", `${rows.length} rows`);
    revalidatePath("/", "layout");
    const skipped = records.length - rows.length;
    return { ok: true, message: `Imported ${rows.length} transaction${rows.length === 1 ? "" : "s"}${skipped ? `; skipped ${skipped} (${problems.join(", ")}${skipped > 5 ? "…" : ""})` : ""}.` };
  });
}

/**
 * CSV import for holdings into one account.
 * Expected headers: name, units, price, book_cost and optionally symbol,
 * kind, asset_class, ocf_pct, region, sector.
 */
export async function importHoldingsCsv(text: string, accountId: string): Promise<ActionResult> {
  if (typeof text !== "string" || text.length > 2_000_000) return fail("That file is too large (2 MB limit).");
  return guarded(async (store) => {
    const account = (await store.list("accounts")).find((a) => a.id === accountId);
    if (!account) return fail("Choose an account to import into.");
    const records = parseCsvRecords(text);
    if (records.length === 0) return fail("No rows found. The first line must be a header row.");
    if (records.length > MAX_IMPORT_ROWS) return fail(`Import up to ${MAX_IMPORT_ROWS} rows at a time.`);
    const rows: Input<"holdings">[] = [];
    const problems: string[] = [];
    records.forEach((r, i) => {
      const parsed = TABLES.holdings.safeParse({
        account_id: accountId,
        name: r.name,
        symbol: r.symbol ?? "",
        kind: r.kind || "fund",
        asset_class: r.asset_class || "equity",
        units: parseAmount(r.units ?? "") ?? NaN,
        price: parseAmount(r.price ?? "") ?? NaN,
        price_date: parseUkDate(r.price_date ?? "") ?? todayISO(),
        book_cost: parseAmount(r.book_cost ?? "") ?? NaN,
        ocf_pct: parseAmount(r.ocf_pct ?? "") ?? 0,
        region: r.region ?? "",
        sector: r.sector ?? "",
      });
      if (parsed.success) rows.push(parsed.data);
      else if (problems.length < 5) problems.push(`row ${i + 2}`);
    });
    if (rows.length === 0) return fail(`No valid rows. Problems in ${problems.join(", ")}. Required columns: name, units, price, book_cost.`);
    await store.insertMany("holdings", rows);
    await audit(store, "import", "holdings", accountId, `${rows.length} rows`);
    revalidatePath("/", "layout");
    const skipped = records.length - rows.length;
    return { ok: true, message: `Imported ${rows.length} holding${rows.length === 1 ? "" : "s"}${skipped ? `; skipped ${skipped} (${problems.join(", ")})` : ""}.` };
  });
}

export async function markNotificationsRead(): Promise<ActionResult> {
  return guarded(async (store) => {
    const unread = await store.list("notifications", { where: { read: false } });
    for (const n of unread) await store.update("notifications", n.id, { read: true });
    revalidatePath("/", "layout");
    return { ok: true };
  });
}

export async function deleteAllData(confirmation: string): Promise<ActionResult> {
  if (confirmation !== "DELETE") return fail('Type DELETE to confirm.');
  return guarded(async (store) => {
    await store.deleteEverything();
    await audit(store, "delete_all", "account");
    revalidatePath("/", "layout");
    return { ok: true, message: "All of your data has been deleted." };
  });
}
