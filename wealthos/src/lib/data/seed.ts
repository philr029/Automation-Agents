/**
 * SYNTHETIC demonstration data. Every name, balance and transaction here is
 * invented. It is generated deterministically from a fixed seed, relative to
 * the current date, so charts always have recent history.
 */

import { addDays, addMonths, lastMonthKeys, toISO } from "../dates";
import { seededRandom } from "../finance/montecarlo";
import { round2 } from "../money";
import { DEFAULT_SETTINGS, type Settings } from "./schema";

type Rows = Record<string, Record<string, unknown>[]>;

export function buildDemoData(now: Date): { tables: Rows; settings: Settings } {
  const today = toISO(now);
  const rand = seededRandom(20261216);
  let n = 0;
  // Deterministic UUID-shaped ids so links between demo rows are stable.
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const stamp = (d: string) => `${d}T09:00:00.000Z`;
  const row = <T extends Record<string, unknown>>(values: T, date = today) => ({ id: id(), created_at: stamp(date), ...values });

  const acc = (name: string, provider: string, type: string, balance: number, extra: Record<string, unknown> = {}) =>
    row({
      name, provider, type, balance, platform_fee_pct: 0, interest_rate_pct: 0, is_emergency_fund: false,
      include_in_net_worth: true, archived: false, notes: "", ...extra,
    });

  const current = acc("Everyday current account", "Demo Bank", "current", 1840.22);
  const easy = acc("Easy-access savings", "Demo Savings", "savings", 6200, { interest_rate_pct: 4.1, is_emergency_fund: true });
  const cashIsa = acc("Cash ISA", "Demo Savings", "cash_isa", 3500, { interest_rate_pct: 4.3 });
  const isa = acc("Stocks and Shares ISA", "InvestEngine", "stocks_shares_isa", 85.4, { notes: "Entered manually. No live connection." });
  const plum = acc("Plum investments", "Plum", "gia", 0, { platform_fee_pct: 0.45, notes: "Entered manually. No live connection." });
  const workplace = acc("Workplace pension", "Demo Pension Co", "workplace_pension", 0, { platform_fee_pct: 0.3 });
  const sipp = acc("SIPP", "Demo Platform", "sipp", 0, { platform_fee_pct: 0.15 });
  const card = acc("Credit card", "Demo Card", "credit_card", 412.6, { interest_rate_pct: 23.9 });
  const loan = acc("Car finance", "Demo Finance", "loan", 3150, { interest_rate_pct: 7.9 });
  const accounts = [current, easy, cashIsa, isa, plum, workplace, sipp, card, loan];

  const priceDate = addDays(today, -1);
  const hold = (
    account: { id: string }, name: string, symbol: string, kind: string, asset_class: string, units: number, price: number,
    book_cost: number, ocf_pct: number, extra: Record<string, unknown> = {},
  ) =>
    row({
      account_id: account.id, name, symbol, kind, asset_class, units, price, price_date: priceDate, book_cost, ocf_pct,
      region: "", sector: "", region_weights: null, sector_weights: null, ...extra,
    });

  const globalRegions = { "United States": 63, Japan: 6, "United Kingdom": 4, "Europe ex-UK": 12, "Emerging Markets": 10, "Asia Pacific ex-Japan": 3 };
  const globalSectors = { Technology: 26, Financials: 17, Healthcare: 10, Industrials: 11, "Consumer Discretionary": 11, Other: 25 };
  const hGlobal = hold(isa, "Global All-World Equity ETF", "DEMO-GLB", "etf", "equity", 96.4, 118.52, 9650, 0.22, { region_weights: globalRegions, sector_weights: globalSectors });
  const hUk = hold(isa, "UK FTSE 100 ETF", "DEMO-UK", "etf", "equity", 210, 8.94, 1720, 0.07, { region: "United Kingdom", sector_weights: { Financials: 24, "Consumer Staples": 16, Energy: 12, Healthcare: 12, Industrials: 13, Other: 23 } });
  const hBond = hold(isa, "Global Aggregate Bond ETF (GBP hedged)", "DEMO-BND", "etf", "bond", 420, 4.71, 2050, 0.1, { region: "Global", sector: "Fixed income" });
  const hShare = hold(plum, "Example Technology plc", "DEMO-TECH", "share", "equity", 14, 172.3, 1650, 0, { region: "United States", sector: "Technology" });
  const hPlumFund = hold(plum, "Balanced Multi-Asset Fund", "DEMO-BAL", "fund", "multi_asset", 310, 5.12, 1480, 0.48, { region: "Global", sector: "Diversified" });
  const hPension = hold(workplace, "Default Lifestyle Fund", "DEMO-DLF", "fund", "multi_asset", 5120, 3.42, 14900, 0.35, { region: "Global", sector: "Diversified" });
  const hSipp = hold(sipp, "Global All-World Equity ETF", "DEMO-GLB", "etf", "equity", 38, 118.52, 3900, 0.22, { region_weights: globalRegions, sector_weights: globalSectors });
  const holdings = [hGlobal, hUk, hBond, hShare, hPlumFund, hPension, hSipp];

  const months24 = lastMonthKeys(today, 24);
  const months12 = months24.slice(12);
  const invTx: Record<string, unknown>[] = [];
  const itx = (account: { id: string }, date: string, type: string, amount: number, holding?: { id: string }, units: number | null = null) =>
    invTx.push(row({ account_id: account.id, holding_id: holding?.id ?? null, date, type, amount, units, notes: "" }, date));

  for (const m of months24) {
    itx(isa, `${m}-02`, "contribution", 400);
    itx(workplace, `${m}-28`, "contribution", 310);
    if (m >= months24[10]) itx(plum, `${m}-05`, "contribution", 100);
    if (m >= months24[14]) itx(sipp, `${m}-06`, "contribution", 150);
  }
  for (const m of months24.filter((_, i) => i % 3 === 2)) {
    itx(isa, `${m}-15`, "dividend", round2(18 + rand() * 9), hUk);
    itx(isa, `${m}-18`, "dividend", round2(11 + rand() * 4), hBond);
  }
  itx(plum, `${months24[11]}-10`, "buy", 1200, hShare, 10);
  itx(plum, `${months24[15]}-10`, "buy", 900, hShare, 6);
  itx(plum, `${months24[20]}-12`, "sell", 345, hShare, 2);
  itx(plum, `${months12[4]}-01`, "fee", 4.2);
  itx(plum, `${months12[10]}-01`, "fee", 4.8);

  // Monthly valuations per investment account, rising towards today's value.
  const accountValue = (a: { id: string; balance: unknown }) =>
    Number(a.balance) + holdings.filter((h) => h.account_id === a.id).reduce((s, h) => s + Number(h.units) * Number(h.price), 0);
  const valuations: Record<string, unknown>[] = [];
  const investmentAccounts = [isa, plum, workplace, sipp];
  const history = new Map<string, number[]>();
  for (const a of investmentAccounts) {
    const end = accountValue(a);
    const monthlyIn = a === isa ? 400 : a === workplace ? 310 : a === plum ? 100 : 150;
    const startsAt = a === plum ? 10 : a === sipp ? 14 : 0;
    const values: number[] = new Array(24).fill(0);
    let v = end;
    for (let i = 23; i >= 0; i--) {
      values[i] = i < startsAt ? 0 : Math.max(0, v);
      const drift = 1 + 0.006 + (rand() - 0.5) * 0.035;
      v = (v - monthlyIn) / drift;
    }
    history.set(a.id, values);
    values.forEach((value, i) => {
      if (i >= startsAt) valuations.push(row({ account_id: a.id, date: `${months24[i]}-28` > today ? today : `${months24[i]}-28`, value: round2(value) }, `${months24[i]}-01`));
    });
  }

  const cat = (name: string, kind: string, group: string, monthly_budget: number) => row({ name, kind, group, monthly_budget });
  const cSalary = cat("Salary", "income", "essential", 0);
  const cOtherIncome = cat("Other income", "income", "essential", 0);
  const cRent = cat("Rent", "expense", "essential", 875);
  const cBills = cat("Bills and utilities", "expense", "essential", 190);
  const cGroceries = cat("Groceries", "expense", "essential", 260);
  const cTransport = cat("Transport", "expense", "essential", 150);
  const cEating = cat("Eating out", "expense", "discretionary", 140);
  const cLeisure = cat("Leisure", "expense", "discretionary", 120);
  const cShopping = cat("Shopping", "expense", "discretionary", 100);
  const cSubs = cat("Subscriptions", "expense", "discretionary", 90);
  const categories = [cSalary, cOtherIncome, cRent, cBills, cGroceries, cTransport, cEating, cLeisure, cShopping, cSubs];

  const transactions: Record<string, unknown>[] = [];
  const tx = (date: string, description: string, amount: number, type: string, category: { id: string } | null) => {
    if (date > today) return;
    transactions.push(row({ account_id: current.id, category_id: category?.id ?? null, date, description, amount: round2(amount), type, notes: "" }, date));
  };
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  for (const m of months12) {
    tx(`${m}-28`, "Salary – Example Employer Ltd", 2460, "income", cSalary);
    tx(`${m}-01`, "Rent", -875, "expense", cRent);
    tx(`${m}-03`, "Energy", -(62 + rand() * 30), "expense", cBills);
    tx(`${m}-04`, "Council tax", -96, "expense", cBills);
    tx(`${m}-07`, "Broadband", -29, "expense", cBills);
    tx(`${m}-02`, "Transfer to ISA", -400, "transfer", null);
    tx(`${m}-09`, "Car finance", -165, "expense", cTransport);
    tx(`${m}-11`, "Subscriptions", -(72 + rand() * 12), "expense", cSubs);
    for (const d of ["05", "12", "19", "26"]) tx(`${m}-${d}`, pick(["Supermarket", "Local grocer", "Supermarket online"]), -(48 + rand() * 28), "expense", cGroceries);
    for (const d of ["06", "14", "21"]) tx(`${m}-${d}`, pick(["Cafe", "Restaurant", "Takeaway", "Pub"]), -(12 + rand() * 34), "expense", cEating);
    for (const d of ["08", "22"]) tx(`${m}-${d}`, pick(["Fuel", "Train ticket", "Parking"]), -(18 + rand() * 40), "expense", cTransport);
    tx(`${m}-16`, pick(["Cinema", "Gym day pass", "Concert ticket", "Climbing wall"]), -(15 + rand() * 45), "expense", cLeisure);
    if (rand() > 0.35) tx(`${m}-24`, pick(["Clothing", "Homeware", "Electronics accessory"]), -(25 + rand() * 110), "expense", cShopping);
    if (rand() > 0.7) tx(`${m}-18`, "Marketplace sale", 35 + rand() * 80, "income", cOtherIncome);
  }

  const dayThisOrNext = (day: number) => {
    const d = `${today.slice(0, 8)}${String(day).padStart(2, "0")}`;
    return d >= today ? d : addMonths(d, 1);
  };
  const rec = (name: string, kind: string, amount: number, frequency: string, day: number, category: { id: string } | null, is_salary = false) =>
    row({ name, kind, amount, frequency, next_date: dayThisOrNext(day), category_id: category?.id ?? null, active: true, is_salary, notes: "" });
  const recurring = [
    rec("Salary", "income", 2460, "monthly", 28, cSalary, true),
    rec("Rent", "expense", 875, "monthly", 1, cRent),
    rec("Council tax", "expense", 96, "monthly", 4, cBills),
    rec("Energy", "expense", 78, "monthly", 3, cBills),
    rec("Broadband", "expense", 29, "monthly", 7, cBills),
    rec("Car finance", "expense", 165, "monthly", 9, cTransport),
    rec("Car insurance", "expense", 486, "annual", 14, cTransport),
  ];

  const sub = (
    name: string, category: string, amount: number, frequency: string, day: number, value_rating: number | null,
    usage_notes: string, extra: Record<string, unknown> = {},
  ) =>
    row({
      name, category, amount, frequency, next_renewal: dayThisOrNext(day), status: "active", value_rating,
      cancel_candidate: false, usage_notes, price_history: [], ...extra,
    });
  const subscriptions = [
    sub("AI assistant (Pro)", "ai", 18, "monthly", 12, 5, "Used daily for work and study."),
    sub("AI image tool", "ai", 9.99, "monthly", 20, 2, "Used twice in the last three months.", { cancel_candidate: true }),
    sub("Cloud storage 200GB", "software", 2.49, "monthly", 3, 4, "Photo backup."),
    sub("Code editor licence", "software", 79, "annual", 17, 4, "Used most weeks."),
    sub("Video streaming A", "streaming", 12.99, "monthly", 8, 3, "A few series a year.", {
      price_history: [{ date: addMonths(today, -14), amount: 10.99 }, { date: addMonths(today, -2), amount: 12.99 }],
    }),
    sub("Video streaming B", "streaming", 8.99, "monthly", 22, 2, "Not opened recently.", { cancel_candidate: true }),
    sub("Music streaming", "streaming", 11.99, "monthly", 15, 5, "Used every day."),
    sub("Console online membership", "gaming", 49.99, "annual", 26, 3, "Mostly for one game."),
    sub("Cloud certification training", "training", 29, "monthly", 5, 4, "Working towards an exam."),
    sub("Mobile contract (SIM only)", "mobile", 14, "monthly", 19, 4, "20GB plan. Contract ends next spring."),
  ];

  const goal = (
    name: string, kind: string, target_amount: number, current_amount: number, deadlineMonths: number | null,
    monthly_contribution: number, expected_return_pct: number, linked?: { id: string },
  ) =>
    row({
      name, kind, target_amount, current_amount, linked_account_id: linked?.id ?? null,
      deadline: deadlineMonths == null ? null : addMonths(today, deadlineMonths), monthly_contribution, expected_return_pct, notes: "",
    });
  const goals = [
    goal("Emergency fund (6 months)", "emergency_fund", 9000, 0, 14, 200, 4, easy),
    goal("Property deposit", "property_deposit", 30000, 0, 60, 400, 5, isa),
    goal("Holiday fund", "holiday", 1800, 650, 8, 120, 0),
    goal("New laptop", "technology", 1600, 900, 5, 150, 0),
    goal("Business startup fund", "business", 5000, 400, 36, 100, 3),
  ];

  // Monthly net worth history consistent with the investment valuations.
  const snapshots = months24.map((m, i) => {
    const t = i / 23;
    const investments = [isa, plum].reduce((s, a) => s + history.get(a.id)![i], 0);
    const pensions = [workplace, sipp].reduce((s, a) => s + history.get(a.id)![i], 0);
    const cash = round2(5200 + t * 6340 + (rand() - 0.5) * 600);
    const liabilities = round2(6900 - t * 3337);
    const assets = round2(investments + pensions + cash);
    const last = i === 23;
    const date = last ? today : `${m}-28`;
    return row({ date, assets, liabilities, net_worth: round2(assets - liabilities), breakdown: { cash, investments: round2(investments), pensions: round2(pensions) } }, date);
  });

  const notifications = [
    row({ kind: "welcome", title: "You are viewing demonstration data", body: "Every figure in this workspace is synthetic. Connect a database to store your own records.", href: "/settings", read: false, dedupe_key: "welcome" }),
  ];

  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    display_name: "Demo user",
    date_of_birth: `${now.getUTCFullYear() - 28}-03-14`,
    annual_salary: 38000,
    pension_contribution_pct: 5,
  };

  return {
    tables: {
      accounts, holdings, investment_transactions: invTx, valuations, categories, transactions, recurring_items: recurring,
      subscriptions, goals, scenarios: [], net_worth_snapshots: snapshots, notifications, job_settings: [], job_runs: [],
      ai_messages: [], audit_log: [],
    },
    settings,
  };
}
