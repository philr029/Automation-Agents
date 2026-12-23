/**
 * Single source of truth for the shape of every stored record.
 *
 * Each table has a Zod schema for the fields a user may write. `id`, `user_id`
 * and `created_at` are owned by the database. Column names match
 * supabase/migrations exactly: change one, change the other.
 */

import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date in YYYY-MM-DD format");
const money = z.number().finite().min(-1e10).max(1e10);
const positiveMoney = z.number().finite().min(0).max(1e10);
const pct = z.number().finite().min(-100).max(1000);
const text = (max = 200) => z.string().trim().max(max);
const name = z.string().trim().min(1, "Required").max(120);
const uuid = z.string().uuid();
const frequency = z.enum(["weekly", "fortnightly", "four_weekly", "monthly", "quarterly", "annual"]);
const weights = z.record(z.string().max(60), z.number().min(0).max(100)).nullable();

export const ACCOUNT_TYPES = {
  current: { label: "Current account", cls: "cash" },
  savings: { label: "Savings account", cls: "cash" },
  cash_isa: { label: "Cash ISA", cls: "cash" },
  stocks_shares_isa: { label: "Stocks and Shares ISA", cls: "investment" },
  lifetime_isa: { label: "Lifetime ISA", cls: "investment" },
  gia: { label: "General Investment Account", cls: "investment" },
  other_investment: { label: "Other investment", cls: "investment" },
  workplace_pension: { label: "Workplace pension", cls: "pension" },
  sipp: { label: "SIPP", cls: "pension" },
  property: { label: "Property", cls: "other_asset" },
  other_asset: { label: "Other asset", cls: "other_asset" },
  credit_card: { label: "Credit card", cls: "liability" },
  loan: { label: "Loan", cls: "liability" },
  mortgage: { label: "Mortgage", cls: "liability" },
} as const;

export type AccountType = keyof typeof ACCOUNT_TYPES;
export type AccountClass = (typeof ACCOUNT_TYPES)[AccountType]["cls"];
const accountType = z.enum(Object.keys(ACCOUNT_TYPES) as [AccountType, ...AccountType[]]);

export const SUBSCRIPTION_CATEGORIES = {
  ai: "AI",
  software: "Software",
  streaming: "Streaming",
  gaming: "Gaming",
  training: "Training",
  mobile: "Mobile",
  other: "Other",
} as const;

export const GOAL_KINDS = {
  emergency_fund: "Emergency fund",
  car: "First car",
  property_deposit: "Property deposit",
  holiday: "Holiday fund",
  technology: "Technology purchase",
  business: "Business startup fund",
  investment_milestone: "Investment milestone",
  retirement: "Retirement",
  other: "Other",
} as const;

export const TABLES = {
  accounts: z.object({
    name,
    provider: text(80).default(""),
    type: accountType,
    /** Cash balance, manual valuation, or amount owed for liabilities (positive). */
    balance: money.default(0),
    platform_fee_pct: pct.default(0),
    interest_rate_pct: pct.default(0),
    is_emergency_fund: z.boolean().default(false),
    include_in_net_worth: z.boolean().default(true),
    archived: z.boolean().default(false),
    notes: text(1000).default(""),
  }),
  holdings: z.object({
    account_id: uuid,
    name,
    symbol: text(20).default(""),
    kind: z.enum(["etf", "fund", "share", "bond", "cash", "other"]),
    asset_class: z.enum(["equity", "bond", "cash", "property", "commodity", "multi_asset", "other"]),
    units: z.number().finite().min(0).max(1e12),
    price: positiveMoney,
    price_date: isoDate,
    book_cost: positiveMoney,
    ocf_pct: pct.default(0),
    region: text(60).default(""),
    sector: text(60).default(""),
    region_weights: weights.default(null),
    sector_weights: weights.default(null),
  }),
  investment_transactions: z.object({
    account_id: uuid,
    holding_id: uuid.nullable().default(null),
    date: isoDate,
    type: z.enum(["contribution", "withdrawal", "buy", "sell", "dividend", "interest", "fee"]),
    amount: positiveMoney,
    units: z.number().finite().min(0).max(1e12).nullable().default(null),
    notes: text(500).default(""),
  }),
  valuations: z.object({
    account_id: uuid,
    date: isoDate,
    value: money,
  }),
  categories: z.object({
    name,
    kind: z.enum(["income", "expense"]),
    group: z.enum(["essential", "discretionary"]).default("discretionary"),
    monthly_budget: positiveMoney.default(0),
  }),
  transactions: z.object({
    account_id: uuid.nullable().default(null),
    category_id: uuid.nullable().default(null),
    date: isoDate,
    description: z.string().trim().min(1, "Required").max(200),
    /** Signed: income positive, spending negative. */
    amount: money,
    type: z.enum(["income", "expense", "transfer"]),
    notes: text(500).default(""),
  }),
  recurring_items: z.object({
    name,
    kind: z.enum(["income", "expense"]),
    amount: positiveMoney,
    frequency,
    next_date: isoDate,
    category_id: uuid.nullable().default(null),
    active: z.boolean().default(true),
    is_salary: z.boolean().default(false),
    notes: text(500).default(""),
  }),
  subscriptions: z.object({
    name,
    category: z.enum(Object.keys(SUBSCRIPTION_CATEGORIES) as [keyof typeof SUBSCRIPTION_CATEGORIES, ...(keyof typeof SUBSCRIPTION_CATEGORIES)[]]),
    amount: positiveMoney,
    frequency,
    next_renewal: isoDate,
    status: z.enum(["active", "paused", "cancelled"]).default("active"),
    value_rating: z.number().int().min(1).max(5).nullable().default(null),
    cancel_candidate: z.boolean().default(false),
    usage_notes: text(1000).default(""),
    price_history: z.array(z.object({ date: isoDate, amount: positiveMoney })).max(100).default([]),
  }),
  goals: z.object({
    name,
    kind: z.enum(Object.keys(GOAL_KINDS) as [keyof typeof GOAL_KINDS, ...(keyof typeof GOAL_KINDS)[]]),
    target_amount: positiveMoney,
    current_amount: positiveMoney.default(0),
    /** When set, the goal's balance follows this account instead of current_amount. */
    linked_account_id: uuid.nullable().default(null),
    deadline: isoDate.nullable().default(null),
    monthly_contribution: positiveMoney.default(0),
    expected_return_pct: pct.default(0),
    notes: text(500).default(""),
  }),
  scenarios: z.object({
    name,
    params: z.record(z.string(), z.unknown()),
  }),
  net_worth_snapshots: z.object({
    date: isoDate,
    assets: money,
    liabilities: money,
    net_worth: money,
    breakdown: z.record(z.string(), z.number()).default({}),
  }),
  notifications: z.object({
    kind: text(40),
    title: z.string().trim().min(1).max(160),
    body: text(2000).default(""),
    href: text(200).default(""),
    read: z.boolean().default(false),
    /** Stable key so the same reminder is not created twice. */
    dedupe_key: text(160).default(""),
  }),
  job_settings: z.object({
    job_key: text(60),
    enabled: z.boolean(),
  }),
  job_runs: z.object({
    job_key: text(60),
    /** The period the run covers (e.g. 2026-12-16 or 2026-W51); unique per job. */
    period_key: text(40),
    status: z.enum(["running", "succeeded", "failed"]),
    attempts: z.number().int().min(0).max(20),
    trigger: z.enum(["schedule", "manual"]),
    started_at: z.string(),
    finished_at: z.string().nullable().default(null),
    log: text(8000).default(""),
    error: text(2000).default(""),
  }),
  ai_messages: z.object({
    agent: text(40),
    role: z.enum(["user", "assistant"]),
    content: z.string().max(20_000),
    provider: text(40).default(""),
  }),
  audit_log: z.object({
    action: text(40),
    entity: text(60),
    entity_id: text(80).default(""),
    detail: text(500).default(""),
  }),
} as const;

export type TableName = keyof typeof TABLES;
export type Input<T extends TableName> = z.input<(typeof TABLES)[T]>;
export type Row<T extends TableName> = z.output<(typeof TABLES)[T]> & { id: string; created_at: string };

/** Tables the user may create, edit and delete through forms. Others are system-written. */
export const USER_WRITABLE: TableName[] = [
  "accounts",
  "holdings",
  "investment_transactions",
  "valuations",
  "categories",
  "transactions",
  "recurring_items",
  "subscriptions",
  "goals",
  "scenarios",
];

export const WIDGET_KEYS = [
  "net_worth",
  "breakdown",
  "cash_flow",
  "investments",
  "allocation",
  "history",
  "projection",
  "goals",
  "upcoming",
] as const;
export type WidgetKey = (typeof WIDGET_KEYS)[number];

export const AI_SCOPES = ["accounts", "investments", "budget", "subscriptions", "goals"] as const;
export type AiScope = (typeof AI_SCOPES)[number];

export const settingsSchema = z.object({
  display_name: text(80).default(""),
  date_of_birth: isoDate.nullable().default(null),
  retirement_age: z.number().int().min(40).max(90).default(67),
  tax_year: text(7).default("2026-27"),
  annual_salary: positiveMoney.default(0),
  pension_contribution_pct: z.number().min(0).max(100).default(5),
  emergency_target_months: z.number().min(0).max(36).default(6),
  /** Simulator defaults. */
  assumed_return_pct: pct.default(6),
  assumed_inflation_pct: pct.default(2.5),
  withdrawal_rate_pct: z.number().min(0.1).max(20).default(4),
  dashboard_order: z.array(z.enum(WIDGET_KEYS)).default([...WIDGET_KEYS]),
  dashboard_hidden: z.array(z.enum(WIDGET_KEYS)).default([]),
  /** Explicit consent to send financial summaries to an external AI provider. */
  ai_consent: z.boolean().default(false),
  ai_consent_at: z.string().nullable().default(null),
  ai_provider: z.enum(["anthropic", "openai", "gemini"]).default("anthropic"),
  /** Which data areas AI agents may read. */
  ai_scopes: z.array(z.enum(AI_SCOPES)).default([...AI_SCOPES]),
  concentration_single_pct: z.number().min(1).max(100).default(25),
});

export type Settings = z.output<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});
