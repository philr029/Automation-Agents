import { describe, expect, it } from "vitest";
import { timeWeightedReturn, xirr } from "@/lib/finance/returns";
import {
  allocationBy,
  concentration,
  contributionsByMonth,
  exposure,
  fees,
  holdingValue,
  realisedGains,
  unrealisedGain,
  type HoldingLike,
} from "@/lib/finance/portfolio";
import {
  cashFlowForecast,
  categorySpend,
  emergencyCoverMonths,
  essentialMonthlySpend,
  latestPriceChange,
  monthTotals,
  savingsRate,
  subscriptionFindings,
  subscriptionSummary,
  upcomingPayments,
  type CategoryLike,
  type SubscriptionLike,
  type TxLike,
} from "@/lib/finance/budget";
import { addMonths, ageOn, lastMonthKeys, occurrencesBetween, taxYearOf, toMonthly } from "@/lib/dates";
import { csvCell, parseAmount, parseCsv, parseCsvRecords, parseUkDate, toCsv } from "@/lib/csv";
import { round2 } from "@/lib/money";

const holding = (over: Partial<HoldingLike>): HoldingLike => ({
  id: "h",
  account_id: "a1",
  name: "Fund",
  kind: "etf",
  asset_class: "equity",
  units: 10,
  price: 100,
  book_cost: 800,
  ocf_pct: 0.2,
  ...over,
});

describe("returns", () => {
  it("xirr: £1,000 becoming £1,100 a year later is 10%", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2026-01-01", amount: 1100 }])).toBeCloseTo(0.1, 6);
  });
  it("xirr: handles regular contributions and losses", () => {
    const r = xirr([
      { date: "2025-01-01", amount: -1000 },
      { date: "2025-07-01", amount: -1000 },
      { date: "2026-01-01", amount: 1900 },
    ]);
    expect(r).not.toBeNull();
    expect(r!).toBeLessThan(0);
  });
  it("xirr: returns null without both an inflow and an outflow", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }])).toBeNull();
    expect(xirr([{ date: "2025-01-01", amount: -1 }, { date: "2025-06-01", amount: -1 }])).toBeNull();
  });
  it("twr ignores the size and timing of contributions", () => {
    // 10% then 10% with a big deposit in between: TWR is 21% regardless.
    const r = timeWeightedReturn(
      [
        { date: "2025-01-01", amount: 1000 },
        { date: "2025-07-01", amount: 6100 },
        { date: "2026-01-01", amount: 6710 },
      ],
      [{ date: "2025-07-01", amount: 5000 }],
    );
    expect(r!.cumulative).toBeCloseTo(0.21, 9);
    expect(r!.annualised).toBeCloseTo(0.21, 2);
  });
  it("twr needs two valuations", () => {
    expect(timeWeightedReturn([{ date: "2025-01-01", amount: 1 }], [])).toBeNull();
  });
});

describe("portfolio", () => {
  const hs = [
    holding({ id: "1", name: "Global ETF", units: 100, price: 60, book_cost: 5000, region_weights: { "United States": 60, Japan: 10 } }),
    holding({ id: "2", name: "ACME plc", kind: "share", units: 100, price: 40, book_cost: 5000, region: "United Kingdom", sector: "Tech", ocf_pct: 0 }),
  ];
  it("values holdings and unrealised gains", () => {
    expect(holdingValue(hs[0])).toBe(6000);
    expect(unrealisedGain(hs[0])).toEqual({ gain: 1000, pct: 0.2 });
    expect(unrealisedGain(hs[1]).gain).toBe(-1000);
  });
  it("allocates with weights summing to 1", () => {
    const a = allocationBy(hs, (h) => h.kind, holdingValue);
    expect(a.map((s) => s.label)).toEqual(["etf", "share"]);
    expect(a.reduce((x, s) => x + s.weight, 0)).toBeCloseTo(1, 12);
  });
  it("looks through region weights and sends the shortfall to Unclassified", () => {
    const e = Object.fromEntries(exposure(hs, "region").map((s) => [s.label, s.value]));
    expect(e["United States"]).toBeCloseTo(3600, 9);
    expect(e["Japan"]).toBeCloseTo(600, 9);
    expect(e["Unclassified"]).toBeCloseTo(1800, 9);
    expect(e["United Kingdom"]).toBe(4000);
  });
  it("flags a concentrated single share", () => {
    const c = concentration(hs);
    expect(c.hhi).toBeCloseTo(0.6 * 0.6 + 0.4 * 0.4, 12);
    expect(c.flags.some((f) => f.includes("ACME plc"))).toBe(true);
    expect(concentration([hs[0]]).flags.filter((f) => f.includes("single share"))).toHaveLength(0);
  });
  it("computes weighted fees", () => {
    const f = fees(hs, [{ id: "a1", platform_fee_pct: 0.25 }]);
    expect(f.annualFundCost).toBeCloseTo(12, 9);
    expect(f.weightedOcfPct).toBeCloseTo(0.12, 9);
    expect(f.annualPlatformCost).toBeCloseTo(25, 9);
    expect(f.totalPct).toBeCloseTo(0.37, 9);
  });
  it("realises gains from an average-cost pool", () => {
    const g = realisedGains([
      { account_id: "a", holding_id: "1", date: "2025-01-01", type: "buy", amount: 1000, units: 100 },
      { account_id: "a", holding_id: "1", date: "2025-02-01", type: "buy", amount: 2000, units: 100 },
      { account_id: "a", holding_id: "1", date: "2025-03-01", type: "sell", amount: 2500, units: 100 },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0].cost).toBeCloseTo(1500, 9);
    expect(g[0].gain).toBeCloseTo(1000, 9);
  });
  it("nets contributions and withdrawals by month", () => {
    const c = contributionsByMonth(
      [
        { account_id: "a", date: "2026-01-05", type: "contribution", amount: 500 },
        { account_id: "a", date: "2026-01-20", type: "withdrawal", amount: 100 },
        { account_id: "a", date: "2026-02-05", type: "dividend", amount: 30 },
      ],
      ["2026-01", "2026-02"],
    );
    expect(c).toEqual([{ month: "2026-01", amount: 400 }, { month: "2026-02", amount: 0 }]);
  });
});

describe("budget", () => {
  const cats: CategoryLike[] = [
    { id: "rent", name: "Rent", kind: "expense", group: "essential", monthly_budget: 900 },
    { id: "fun", name: "Fun", kind: "expense", group: "discretionary", monthly_budget: 100 },
    { id: "none", name: "Misc", kind: "expense", group: "discretionary", monthly_budget: 0 },
  ];
  const txs: TxLike[] = [
    { date: "2026-03-01", amount: 3000, type: "income" },
    { date: "2026-03-02", amount: -900, type: "expense", category_id: "rent" },
    { date: "2026-03-05", amount: -120, type: "expense", category_id: "fun" },
    { date: "2026-03-06", amount: -500, type: "transfer" },
    { date: "2026-02-02", amount: -900, type: "expense", category_id: "rent" },
  ];
  it("totals months and excludes transfers", () => {
    const [feb, mar] = monthTotals(txs, ["2026-02", "2026-03"]);
    expect(mar).toMatchObject({ income: 3000, spending: 1020, net: 1980 });
    expect(mar.savingsRate).toBeCloseTo(0.66, 9);
    expect(feb.savingsRate).toBe(0);
    expect(savingsRate([feb, mar])).toBeCloseTo((3000 - 1920) / 3000, 9);
  });
  it("tracks category budgets", () => {
    const s = Object.fromEntries(categorySpend(txs, cats, "2026-03").map((c) => [c.category.id, c]));
    expect(s.rent.status).toBe("near");
    expect(s.fun.status).toBe("over");
    expect(s.fun.remaining).toBe(-20);
    expect(s.none.status).toBe("none");
  });
  it("measures emergency cover from essential spending", () => {
    expect(essentialMonthlySpend(txs, cats, ["2026-02", "2026-03"])).toBe(900);
    expect(emergencyCoverMonths(2700, 900)).toBe(3);
    expect(emergencyCoverMonths(2700, 0)).toBeNull();
  });
  const subs: SubscriptionLike[] = [
    { id: "s1", name: "StreamA", category: "streaming", amount: 10, frequency: "monthly", next_renewal: "2026-03-10", status: "active", value_rating: 2, cancel_candidate: true },
    { id: "s2", name: "StreamB", category: "streaming", amount: 120, frequency: "annual", next_renewal: "2026-09-01", status: "active", price_history: [{ date: "2025-09-01", amount: 100 }, { date: "2026-09-01", amount: 120 }] },
    { id: "s3", name: "Old", category: "software", amount: 50, frequency: "monthly", next_renewal: "2026-03-10", status: "cancelled" },
  ];
  it("summarises subscriptions", () => {
    const s = subscriptionSummary(subs);
    expect(s.activeCount).toBe(2);
    expect(s.monthly).toBeCloseTo(20, 9);
    expect(s.annual).toBeCloseTo(240, 9);
    expect(s.potentialAnnualSaving).toBe(120);
    expect(latestPriceChange(subs[1])).toMatchObject({ changePct: 0.2, annualImpact: 20 });
    expect(latestPriceChange(subs[0])).toBeNull();
    const kinds = subscriptionFindings(subs).map((f) => f.kind).sort();
    expect(kinds).toEqual(["duplicate", "low_value", "price_rise"]);
  });
  it("lists upcoming payments and forecasts cash flow", () => {
    const rec = [
      { id: "r1", name: "Salary", kind: "income" as const, amount: 3000, frequency: "monthly" as const, next_date: "2026-03-28", active: true },
      { id: "r2", name: "Rent", kind: "expense" as const, amount: 900, frequency: "monthly" as const, next_date: "2026-03-01", active: true },
      { id: "r3", name: "Off", kind: "expense" as const, amount: 1, frequency: "weekly" as const, next_date: "2026-03-01", active: false },
    ];
    const up = upcomingPayments(rec, subs, "2026-03-01", 14);
    expect(up.map((u) => u.name)).toEqual(["Rent", "StreamA"]);
    const f = cashFlowForecast(rec, subs, 1000, "2026-03-15", 2, 500);
    expect(f[0]).toMatchObject({ month: "2026-04", income: 3000, committed: 910, net: 1590, closingBalance: 2590 });
    expect(f[1].closingBalance).toBe(4180);
  });
});

describe("dates and csv", () => {
  it("handles month ends, ages and tax years", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(lastMonthKeys("2026-03-15", 3)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(ageOn("1998-06-15", "2026-06-14")).toBe(27);
    expect(ageOn("1998-06-15", "2026-06-15")).toBe(28);
    expect(taxYearOf("2026-04-05")).toBe("2025-26");
    expect(taxYearOf("2026-04-06")).toBe("2026-27");
    expect(taxYearOf("1999-12-01")).toBe("1999-00");
    expect(toMonthly(100, "weekly")).toBeCloseTo(433.3333, 3);
    expect(occurrencesBetween("2026-01-15", "monthly", "2026-03-01", "2026-04-30")).toEqual(["2026-03-15", "2026-04-15"]);
  });
  it("parses quoted CSV and UK formats", () => {
    expect(parseCsv('a,b\r\n"x, ""y""",2\n\n')).toEqual([["a", "b"], ['x, "y"', "2"]]);
    expect(parseCsvRecords("Date, Amount\n01/02/2026,£5")).toEqual([{ date: "01/02/2026", amount: "£5" }]);
    expect(parseUkDate("05/04/2026")).toBe("2026-04-05");
    expect(parseUkDate("2026-04-05")).toBe("2026-04-05");
    expect(parseUkDate("31/02/2026")).toBeNull();
    expect(parseAmount("£1,234.56")).toBe(1234.56);
    expect(parseAmount("(12.50)")).toBe(-12.5);
    expect(parseAmount("-3")).toBe(-3);
    expect(parseAmount("abc")).toBeNull();
  });
  it("neutralises spreadsheet formulas on export", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(-12.5)).toBe("-12.5");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(toCsv(["a"], [[1]])).toBe("a\r\n1\r\n");
    expect(round2(1.005)).toBe(1.01);
  });
});
