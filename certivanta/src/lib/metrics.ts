export type Sub = { plan: string; monthly: number; status: string; started_on: string; ended_on: string | null };
export type Inv = { service: string; net: number; status: string; issued_on: string | null; paid_on: string | null; client_name: string };
/** Recurring revenue definitions are kept in one place so every screen agrees. */
export function saas(subs: Sub[], month: string) {
  const first = month + "-01", live = subs.filter((s) => ["active", "past_due"].includes(s.status)), mrr = live.reduce((t, s) => t + s.monthly, 0);
  const atStart = subs.filter((s) => s.started_on < first && (!s.ended_on || s.ended_on >= first) && s.status !== "trialing"), lost = atStart.filter((s) => s.ended_on && s.ended_on.startsWith(month));
  return { mrr, arr: mrr * 12, customers: live.length, trials: subs.filter((s) => s.status === "trialing").length, arpa: live.length ? mrr / live.length : 0, churn: atStart.length ? (lost.length / atStart.length) * 100 : null, newMrr: live.filter((s) => s.started_on.startsWith(month)).reduce((t, s) => t + s.monthly, 0) };
}
export const paidIn = (inv: Inv[], month: string) => inv.filter((i) => i.status === "paid" && i.paid_on?.startsWith(month)).reduce((t, i) => t + i.net, 0);
export const lastMonths = (today: string, n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(today.slice(0, 7) + "-01T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - (n - 1 - i)); return d.toISOString().slice(0, 7); });
/** The first target not yet met. Targets are editable in admin settings. */
export const nextTarget = (targets: number[], value: number) => [...targets].sort((a, b) => a - b).find((t) => value < t) ?? null;
export const winRate = (deals: { stage: string }[]) => { const c = deals.filter((d) => ["won", "lost"].includes(d.stage)); return c.length ? Math.round((c.filter((d) => d.stage === "won").length / c.length) * 100) : null; };
