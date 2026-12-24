import { handleStripe, stripe } from "@/lib/billing";
export async function POST(req: Request) {
  const s = stripe(), secret = process.env.STRIPE_WEBHOOK_SECRET; if (!s || !secret) return new Response("Payments are not set up", { status: 503 });
  let e; try { e = s.webhooks.constructEvent(await req.text(), req.headers.get("stripe-signature") ?? "", secret); } catch { return new Response("Invalid signature", { status: 400 }); }
  if (e.livemode) return new Response("Live events are refused", { status: 400 });
  return Response.json({ result: await handleStripe(e) });
}
