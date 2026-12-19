// Supabase Edge Function entry point. Counters live in Postgres (see ../../migrations).
import { handle, type Env, type UsageStore } from "./core.ts";

declare const Deno: { env: { get(name: string): string | undefined; toObject(): Record<string, string> }; serve(handler: (request: Request) => Promise<Response>): void };

class PostgresStore implements UsageStore {
  private base = `${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/`;
  private key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  private async rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const reply = await fetch(this.base + name, {
      method: "POST",
      headers: { apikey: this.key, Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!reply.ok) throw new Error(`usage store returned ${reply.status}`);
    return reply.json();
  }

  async reserve(key: string, window: string, amount: number, limit: number): Promise<boolean> {
    return (await this.rpc("horizon_ai_reserve", { p_key: key, p_window: window, p_amount: amount, p_limit: limit })) === true;
  }

  async release(key: string, window: string, amount: number): Promise<void> {
    await this.rpc("horizon_ai_release", { p_key: key, p_window: window, p_amount: amount });
  }
}

const store = new PostgresStore();

Deno.serve(async (request) => {
  try {
    return await handle(request, Deno.env.toObject() as Env, {
      store,
      fetch,
      now: () => new Date(),
      clientAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      log: (event, detail) => console.log(JSON.stringify({ event, ...detail })),
    });
  } catch (error) {
    // Fail closed: if limits cannot be checked, nothing is generated.
    console.error(JSON.stringify({ event: "unhandled", name: error instanceof Error ? error.name : "unknown" }));
    return new Response(JSON.stringify({ message: "The service is unavailable." }), { status: 503, headers: { "Content-Type": "application/json" } });
  }
});
