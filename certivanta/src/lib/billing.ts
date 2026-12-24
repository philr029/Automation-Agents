import "server-only";
import Stripe from "stripe";
import { appUrl } from "./brand";
import { asService } from "./db";
import { today } from "./format";
import { UserError } from "./records";

export const planLimits = { starter: { users: 10, frameworks: 1, ai: 50 }, professional: { users: 50, frameworks: 5, ai: 200 }, business: { users: 150, frameworks: 99, ai: 1000 }, enterprise: { users: 100000, frameworks: 99, ai: 5000 } } as const;
export type Plan = keyof typeof planLimits;
export const isPlan = (p: unknown): p is Plan => typeof p === "string" && p in planLimits;
/** Payments are test mode only. A live key stops the call, so real money cannot move by accident. */
export function stripe() {
  const k = process.env.STRIPE_SECRET_KEY;
  if (!k) return null;
  if (!/^(sk|rk)_test_/.test(k)) throw new Error("Live Stripe keys are disabled in this build. Use a test key.");
  return new Stripe(k);
}
export async function planPrice(plan: Plan) {
  const [p] = await asService((q) => q("select name, amount from price_items where code = $1 and active", [`plan-${plan}`]));
  if (!p?.amount) throw new UserError("That plan is arranged by quote. Please contact us."); return p as { name: string; amount: number };
}
export async function checkoutUrl(orgId: string, email: string, plan: Plan) {
  const s = stripe(), p = await planPrice(plan);
  if (!s) return `/app/billing/test-checkout?plan=${plan}`;
  const c = await s.checkout.sessions.create({ mode: "subscription", customer_email: email, client_reference_id: orgId, metadata: { org: orgId, plan }, subscription_data: { metadata: { org: orgId, plan } }, line_items: [{ quantity: 1, price_data: { currency: "gbp", unit_amount: Math.round(p.amount * 100), recurring: { interval: "month" }, product_data: { name: p.name } } }], success_url: `${appUrl()}/app/billing?done=1`, cancel_url: `${appUrl()}/app/billing` });
  return c.url!;
}
export async function activatePlan(orgId: string, plan: Plan, provider: "stripe" | "simulated", ref: string) {
  const { amount } = await planPrice(plan);
  await asService(async (q) => {
    const [o] = await q("update organisations set plan = $2, ai_monthly_messages = $3 where id = $1 returning name", [orgId, plan, planLimits[plan].ai]);
    if (!o) return;
    await q("update subscriptions set status = 'cancelled', ended_on = $2 where org_id = $1 and status <> 'cancelled' and provider_ref is distinct from $3", [orgId, today(), ref]);
    await q("insert into subscriptions (org_id, client_name, plan, monthly, provider, provider_ref) values ($1,$2,$3,$4,$5,$6) on conflict (provider_ref) do update set plan = excluded.plan, monthly = excluded.monthly, status = 'active', ended_on = null", [orgId, o.name, plan, amount, provider, ref]);
    await q("insert into audit_log (org_id, actor, action, entity, detail) values ($1,$2,'plan.changed','subscription',$3)", [orgId, provider, JSON.stringify({ plan })]);
  });
}
/** Stripe can deliver an event more than once. Recording the event id first makes repeats stop here; a failure removes it so Stripe can retry. */
export async function handleStripe(e: Stripe.Event) {
  const [fresh] = await asService((q) => q("insert into webhook_events (id, provider, type) values ($1,'stripe',$2) on conflict do nothing returning id", [e.id, e.type]));
  if (!fresh) return "duplicate";
  try {
    if (e.type === "checkout.session.completed") { const s = e.data.object; if (s.metadata?.org && isPlan(s.metadata.plan) && s.subscription) await activatePlan(s.metadata.org, s.metadata.plan, "stripe", String(typeof s.subscription === "string" ? s.subscription : s.subscription.id)); }
    if (e.type === "customer.subscription.deleted") await asService(async (q) => { const [r] = await q("update subscriptions set status = 'cancelled', ended_on = current_date where provider_ref = $1 returning org_id", [e.data.object.id]); if (r?.org_id) await q("update organisations set plan = 'starter', ai_monthly_messages = $2 where id = $1", [r.org_id, planLimits.starter.ai]); });
    if (e.type === "invoice.payment_failed") { const sub = e.data.object.parent?.subscription_details?.subscription; if (sub) await asService((q) => q("update subscriptions set status = 'past_due' where provider_ref = $1 and status = 'active'", [typeof sub === "string" ? sub : sub.id])); }
  } catch (err) { await asService((q) => q("delete from webhook_events where id = $1", [e.id])); throw err; }
  return "handled";
}
