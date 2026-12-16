import type { Store } from "./data/store";
import { todayISO } from "./dates";
import { buildOverview, loadDataset } from "./insights";

/** Writes (or refreshes) today's net worth snapshot. Returns true when a new row was created. */
export async function writeSnapshot(store: Store, now = new Date()): Promise<boolean> {
  const o = buildOverview(await loadDataset(store), now);
  const values = {
    date: todayISO(now),
    assets: Math.round(o.totals.assets * 100) / 100,
    liabilities: Math.round(o.totals.liabilities * 100) / 100,
    net_worth: Math.round(o.totals.netWorth * 100) / 100,
    breakdown: { cash: o.totals.cash, investments: o.totals.investments, pensions: o.totals.pensions, other: o.totals.otherAssets },
  };
  const existing = (await store.list("net_worth_snapshots", { where: { date: values.date } }))[0];
  if (existing) {
    await store.update("net_worth_snapshots", existing.id, values);
    return false;
  }
  await store.insert("net_worth_snapshots", values);
  return true;
}

