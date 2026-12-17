/** MOCK CONNECTORS — serve the synthetic scenario. Selected when a source's mode is "mock". */
import { DATAVERSE_COLUMNS } from "@/connectors/types";
import { ConnectorError } from "@/lib/http";
import { parseEmail } from "@/engine/emailParse";
import { ticketToEvent } from "@/connectors/freshdesk";
import { submissionToEvent } from "@/connectors/wordpress";
import { looseToEvent } from "@/connectors/loose";
import type { Connector, CrmProvider, SyncContext, SyncResult } from "@/connectors/types";
import type { NormalisedEvent, SourceKind } from "@/domain/types";
import { buildScenario, MAIN_SITE, type Scenario } from "./scenarios";

/** Simulated failure modes, set on source.config.mockFailure, so outages can be rehearsed. */
export function simulateFailure(ctx: SyncContext) {
  const f = ctx.source.config.mockFailure;
  if (f === "auth_expired") throw new ConnectorError("auth", "[mock] The stored credential has expired or been revoked (HTTP 401)");
  if (f === "outage") throw new ConnectorError("unavailable", "[mock] The remote API is not responding (HTTP 503)");
  if (f === "throttled") throw new ConnectorError("throttled", "[mock] Rate limit reached (HTTP 429)", 120);
}

export function scenarioFor(ctx: SyncContext): Scenario {
  const base = ctx.source.config.mockBase ? new Date(String(ctx.source.config.mockBase)) : ctx.now;
  return buildScenario(base);
}

function serve(ctx: SyncContext, all: NormalisedEvent[]): SyncResult {
  const cp = (ctx.source.checkpoint ?? {}) as { after?: string };
  const after = ctx.range ? ctx.range.from : cp.after ? new Date(cp.after) : new Date(0);
  const until = ctx.range ? ctx.range.to : ctx.now;
  const events = all.filter((e) => e.occurredAt > after && e.occurredAt <= until);
  const newest = events.reduce((m, e) => (e.occurredAt > m ? e.occurredAt : m), after);
  return { events, checkpoint: ctx.range ? undefined : { after: newest.toISOString() }, note: "mock data" };
}

const mock = (build: (ctx: SyncContext, s: Scenario) => NormalisedEvent[]): Connector => ({
  describe: () => ({ live: false, config: [], secrets: [], notes: "MOCK — synthetic data, no external calls." }),
  async sync(ctx) { simulateFailure(ctx); return serve(ctx, build(ctx, scenarioFor(ctx))); },
});

export const mockConnectors: Partial<Record<SourceKind, Connector>> = {
  graph_mail: mock((ctx, s) => s.mail.map((m) => parseEmail(m, ctx.settings.emailTemplates)).filter((e): e is NormalisedEvent => !!e)),
  freshdesk: mock((_ctx, s) => s.tickets.map((t) => ticketToEvent(t, "northfield-example.freshdesk.com", []))),
  wordpress: mock((ctx, s) => {
    const site = String(ctx.source.config.site ?? MAIN_SITE);
    if (site !== MAIN_SITE) return [];
    return [...s.flamingo.map((f) => submissionToEvent(f, site, ctx.now)), ...s.cf7.map((f) => submissionToEvent(f, site, ctx.now))];
  }),
  leadpages: mock((ctx, s) => s.leadpages.map((r) => looseToEvent(r, { originalSource: "leadpages", channel: "leadpages_webhook", now: ctx.now, idPrefix: "lp:" }))),
  rest_api: mock(() => []), // the sandbox has no REST lead API; mock mode never calls a real host
  webhook: mock((ctx, s) => s.webhook.map((r) => looseToEvent(r, { originalSource: "referral_partner", channel: "webhook", now: ctx.now }))),
};

export const mockCrmProvider: CrmProvider = {
  async describeMetadata() {
    return Object.fromEntries(Object.entries(DATAVERSE_COLUMNS).map(([k, v]) => [k, [...v].sort()]));
  },
  async fetchSnapshot(ctx) {
    simulateFailure(ctx);
    const s = scenarioFor(ctx).crm, now = ctx.now.toISOString();
    // Records "exist" only once their created time has passed, which models delayed CRM processing.
    return { ...s, leads: s.leads.filter((l) => l.createdOn <= now), tasks: s.tasks.filter((t) => t.createdOn <= now), checkpoint: { syncedThrough: now } };
  },
  async createLead(ctx) { simulateFailure(ctx); return { id: crypto.randomUUID() }; },
  async createTask(ctx) { simulateFailure(ctx); return { id: crypto.randomUUID() }; },
};
