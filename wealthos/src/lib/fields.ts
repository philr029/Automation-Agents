/** Form definitions for each record type. Plain data, safe to import from client components. */

import type { FieldDef } from "@/components/entity-form";
import { ACCOUNT_TYPES, GOAL_KINDS, SUBSCRIPTION_CATEGORIES } from "./data/schema";
import { FREQUENCY_LABELS } from "./dates";

type Option = { value: string; label: string };
const opts = (o: Record<string, string>): Option[] => Object.entries(o).map(([value, label]) => ({ value, label }));
const frequencies = opts(FREQUENCY_LABELS);

export const accountFields = (types?: string[]): FieldDef[] => [
  { name: "name", label: "Name", type: "text", required: true, placeholder: "e.g. Stocks and Shares ISA" },
  {
    name: "type",
    label: "Type",
    type: "select",
    half: true,
    options: Object.entries(ACCOUNT_TYPES)
      .filter(([k]) => !types || types.includes(k))
      .map(([value, v]) => ({ value, label: v.label })),
    defaultValue: types?.[0] ?? "current",
  },
  { name: "provider", label: "Provider", type: "text", half: true, placeholder: "e.g. InvestEngine, Plum" },
  {
    name: "balance",
    label: "Balance (£)",
    type: "money",
    half: true,
    help: "Cash held, a manual valuation, or the amount owed for a debt. Holdings are added on top.",
    defaultValue: 0,
  },
  { name: "interest_rate_pct", label: "Interest rate (%)", type: "percent", half: true, defaultValue: 0 },
  { name: "platform_fee_pct", label: "Platform fee (% a year)", type: "percent", half: true, defaultValue: 0 },
  { name: "is_emergency_fund", label: "Counts towards my emergency fund", type: "checkbox" },
  { name: "include_in_net_worth", label: "Include in net worth", type: "checkbox", defaultValue: true },
  { name: "archived", label: "Archived (hidden from totals)", type: "checkbox" },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const holdingFields = (accounts: Option[], today: string): FieldDef[] => [
  { name: "account_id", label: "Account", type: "select", options: accounts, defaultValue: accounts[0]?.value },
  { name: "name", label: "Name", type: "text", required: true, placeholder: "e.g. Global All-World ETF" },
  { name: "symbol", label: "Ticker or ISIN", type: "text", half: true },
  {
    name: "kind",
    label: "Kind",
    type: "select",
    half: true,
    options: opts({ etf: "ETF", fund: "Fund", share: "Individual share", bond: "Bond", cash: "Cash", other: "Other" }),
    defaultValue: "etf",
  },
  {
    name: "asset_class",
    label: "Asset class",
    type: "select",
    half: true,
    options: opts({ equity: "Equities", bond: "Bonds", cash: "Cash", property: "Property", commodity: "Commodities", multi_asset: "Multi-asset", other: "Other" }),
    defaultValue: "equity",
  },
  { name: "ocf_pct", label: "Ongoing charge (% a year)", type: "percent", half: true, defaultValue: 0 },
  { name: "units", label: "Units held", type: "number", half: true, required: true },
  { name: "price", label: "Price per unit (£)", type: "number", half: true, required: true },
  { name: "book_cost", label: "Total paid (£)", type: "money", half: true, required: true, help: "Book cost of the units you hold now." },
  { name: "price_date", label: "Price date", type: "date", half: true, defaultValue: today },
  { name: "region", label: "Region", type: "text", half: true, placeholder: "e.g. United Kingdom" },
  { name: "sector", label: "Sector", type: "text", half: true, placeholder: "e.g. Technology" },
  {
    name: "region_weights",
    label: "Regional breakdown (optional)",
    type: "weights",
    placeholder: "United States: 63, Japan: 6, United Kingdom: 4",
    help: "For funds: percentages from the factsheet. Overrides Region.",
  },
  { name: "sector_weights", label: "Sector breakdown (optional)", type: "weights", placeholder: "Technology: 26, Financials: 17" },
];

export const investmentTxFields = (accounts: Option[], holdings: Option[], today: string): FieldDef[] => [
  { name: "account_id", label: "Account", type: "select", options: accounts, defaultValue: accounts[0]?.value, half: true },
  {
    name: "type",
    label: "Type",
    type: "select",
    half: true,
    options: opts({ contribution: "Contribution (money in)", withdrawal: "Withdrawal (money out)", buy: "Buy", sell: "Sell", dividend: "Dividend", interest: "Interest", fee: "Fee" }),
    defaultValue: "contribution",
  },
  { name: "date", label: "Date", type: "date", half: true, defaultValue: today },
  { name: "amount", label: "Amount (£)", type: "money", half: true, required: true },
  { name: "holding_id", label: "Holding (for buys, sells and dividends)", type: "select", options: holdings, nullable: true },
  { name: "units", label: "Units (for buys and sells)", type: "number", nullable: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const valuationFields = (accounts: Option[], today: string): FieldDef[] => [
  { name: "account_id", label: "Account", type: "select", options: accounts, defaultValue: accounts[0]?.value },
  { name: "date", label: "Date", type: "date", half: true, defaultValue: today },
  { name: "value", label: "Total value (£)", type: "money", half: true, required: true },
];

export const transactionFields = (accounts: Option[], categories: Option[], today: string): FieldDef[] => [
  { name: "description", label: "Description", type: "text", required: true },
  { name: "type", label: "Type", type: "select", half: true, options: opts({ expense: "Spending", income: "Income", transfer: "Transfer between my accounts" }), defaultValue: "expense" },
  { name: "amount", label: "Amount (£)", type: "money", half: true, required: true, help: "Enter a positive number." },
  { name: "date", label: "Date", type: "date", half: true, defaultValue: today },
  { name: "category_id", label: "Category", type: "select", half: true, options: categories, nullable: true },
  { name: "account_id", label: "Account", type: "select", options: accounts, nullable: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const categoryFields: FieldDef[] = [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "kind", label: "Kind", type: "select", half: true, options: opts({ expense: "Spending", income: "Income" }), defaultValue: "expense" },
  { name: "group", label: "Group", type: "select", half: true, options: opts({ essential: "Essential", discretionary: "Discretionary" }), defaultValue: "discretionary" },
  { name: "monthly_budget", label: "Monthly budget limit (£)", type: "money", defaultValue: 0, help: "Leave at 0 for no limit." },
];

export const recurringFields = (categories: Option[], today: string): FieldDef[] => [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "kind", label: "Kind", type: "select", half: true, options: opts({ expense: "Expense", income: "Income" }), defaultValue: "expense" },
  { name: "amount", label: "Amount (£)", type: "money", half: true, required: true },
  { name: "frequency", label: "How often", type: "select", half: true, options: frequencies, defaultValue: "monthly" },
  { name: "next_date", label: "Next date", type: "date", half: true, defaultValue: today },
  { name: "category_id", label: "Category", type: "select", options: categories, nullable: true },
  { name: "is_salary", label: "This is my salary", type: "checkbox" },
  { name: "active", label: "Active", type: "checkbox", defaultValue: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export const subscriptionFields = (today: string): FieldDef[] => [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "category", label: "Category", type: "select", half: true, options: opts(SUBSCRIPTION_CATEGORIES), defaultValue: "software" },
  { name: "status", label: "Status", type: "select", half: true, options: opts({ active: "Active", paused: "Paused", cancelled: "Cancelled" }), defaultValue: "active" },
  { name: "amount", label: "Price (£)", type: "money", half: true, required: true },
  { name: "frequency", label: "Billed", type: "select", half: true, options: frequencies, defaultValue: "monthly" },
  { name: "next_renewal", label: "Next renewal", type: "date", half: true, defaultValue: today },
  {
    name: "value_rating",
    numeric: true,
    label: "Value for money",
    type: "select",
    half: true,
    nullable: true,
    options: opts({ "5": "5 – Essential", "4": "4 – Good", "3": "3 – Fair", "2": "2 – Poor", "1": "1 – Not worth it" }),
  },
  { name: "cancel_candidate", label: "I am considering cancelling this", type: "checkbox" },
  { name: "usage_notes", label: "Usage notes", type: "textarea", placeholder: "How often do you use it? What for?" },
];

export const goalFields = (accounts: Option[]): FieldDef[] => [
  { name: "name", label: "Name", type: "text", required: true },
  { name: "kind", label: "Type", type: "select", half: true, options: opts(GOAL_KINDS), defaultValue: "other" },
  { name: "target_amount", label: "Target (£)", type: "money", half: true, required: true },
  { name: "current_amount", label: "Saved so far (£)", type: "money", half: true, defaultValue: 0, help: "Ignored when an account is linked." },
  { name: "linked_account_id", label: "Track an account's balance", type: "select", half: true, options: accounts, nullable: true },
  { name: "monthly_contribution", label: "Planned monthly saving (£)", type: "money", half: true, defaultValue: 0 },
  { name: "expected_return_pct", label: "Assumed growth (% a year)", type: "percent", half: true, defaultValue: 0 },
  { name: "deadline", label: "Deadline", type: "date", nullable: true },
  { name: "notes", label: "Notes", type: "textarea" },
];
