/**
 * Suite defaults: the built-in agents, the workflow templates as editable drafts, and the regression
 * pack. Idempotent, and safe in production: nothing here contains customer data, enables a live write
 * or publishes a workflow. The labelled sandbox extras (mock model, published demo workflows) are added
 * only by the mock seed, which refuses to run in production.
 */
import { sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { env } from "@/lib/env";
import { seedAgents } from "@/modules/agents/builtin";
import { BUILTIN_CASES } from "@/modules/testing/cases";
import { createWorkflow, promote } from "@/modules/workflows/store";
import { TEMPLATES } from "@/modules/workflows/templates";

export async function ensureSuite(db: Db, opts: { sandbox?: boolean } = {}) {
  await seedAgents(db);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.workflows);
  if (n === 0) {
    const byKey = new Map<string, string>();
    // The webhook relay template needs an integration chosen first, so it stays a template only.
    for (const t of TEMPLATES.filter((t) => t.key !== "webhook-to-rest")) byKey.set(t.key, (await createWorkflow(db, { key: t.key, name: t.name, description: t.description, module: t.module, definition: t.definition }, "system:seed")).id);
    if (opts.sandbox && !env.isProd) {
      await promote(db, byKey.get("lead-intake")!, "testing", "system:seed", "Sandbox seed");
      await promote(db, byKey.get("daily-health-check")!, "testing", "system:seed", "Sandbox seed");
      await promote(db, byKey.get("daily-health-check")!, "production", "system:seed", "Sandbox seed: read-only health check");
    }
  }
  await db.insert(schema.testCases).values(BUILTIN_CASES.map((c) => ({ ...c, mocks: c.mocks ?? {}, builtin: true }))).onConflictDoNothing();
  if (opts.sandbox && !env.isProd)
    await db.insert(schema.integrations).values({ key: "sandbox-model", name: "Sandbox model (mock)", kind: "mock_llm", config: {}, status: "unknown" }).onConflictDoNothing();
}
