/**
 * PR AI — Connect connector SDK.
 *
 * A connector is described by a manifest: what it is, how it authenticates, what it can do and —
 * just as important — what it cannot do and where each claim is documented. The marketplace, the
 * health pages and the contract tests all read the manifest, so adding a connector does not mean
 * editing the core: write the manifest (and an implementation, if it is more than configuration),
 * call `registerConnector`, and add a contract test with `checkManifest` from `@/sdk/testing`.
 *
 * Rules a manifest must obey (enforced by `manifestProblems`):
 *  - `status` tells the truth: "available" only when there is working code behind every capability;
 *    "planned" for anything not built. A planned connector declares no actions or triggers.
 *  - Every capability that talks to a vendor names the official documentation it was built from.
 *  - Secrets are declared by name only and are never part of `config`.
 *  - An action that changes another system is `effect: "propose"`: it enters the approval queue.
 *    The SDK has no "write without approval" effect.
 */
import { z } from "zod";

const key = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, "key: lowercase letters, digits and underscores");
const semver = z.string().regex(/^\d+\.\d+\.\d+$/, "version: MAJOR.MINOR.PATCH");
const field = z.object({ key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,40}$/), label: z.string().min(2).max(80), help: z.string().max(300).optional(), required: z.boolean().optional(), placeholder: z.string().max(120).optional() });

export const AUTH_TYPES = ["none", "entra_app", "oauth2_client_credentials", "api_key", "basic", "application_password", "hmac_signature", "shared_secret"] as const;
export const CATEGORIES = ["CRM", "Website", "Helpdesk", "Email", "Collaboration", "Forms", "Files", "Analytics", "Generic", "AI"] as const;

export const manifestSchema = z.object({
  key, name: z.string().min(2).max(60), version: semver, category: z.enum(CATEGORIES), vendor: z.string().min(2).max(60),
  summary: z.string().min(10).max(300),
  /** available: built and tested here. limited: built, with a stated restriction. planned: not built. */
  status: z.enum(["available", "limited", "planned"]),
  /** Whether it has ever been run against the real service. Nothing in this repository has, until an operator says so. */
  verifiedLive: z.boolean().default(false),
  auth: z.array(z.enum(AUTH_TYPES)).min(1),
  config: z.array(field).max(20).default([]),
  secrets: z.array(field.pick({ key: true, label: true })).max(10).default([]),
  triggers: z.array(z.object({ key, label: z.string().min(2).max(80), kind: z.enum(["poll", "webhook", "schedule", "upload"]), description: z.string().max(300) })).max(20).default([]),
  actions: z.array(z.object({ key, label: z.string().min(2).max(80), effect: z.enum(["read", "propose", "notify"]), description: z.string().max(300) })).max(30).default([]),
  /** Honest list of what does not work, needs a licence, or is restricted by the vendor. */
  limitations: z.array(z.string().min(5).max(400)).max(12).default([]),
  /** Official documentation each capability was built from. Required unless the connector is planned or generic. */
  sources: z.array(z.object({ title: z.string().min(3).max(160), url: z.string().url().startsWith("https://") })).max(12).default([]),
  /** Where it is configured in the suite, if anywhere. */
  configuredAt: z.string().startsWith("/").max(80).optional(),
  /** Minimum suite API version this connector needs. */
  requires: z.object({ connect: semver }).default({ connect: "1.0.0" }),
  enabledByDefault: z.boolean().default(true),
});
export type ConnectorManifest = z.infer<typeof manifestSchema>;
export type ManifestInput = z.input<typeof manifestSchema>;
export const CONNECT_SDK_VERSION = "1.0.0";

const cmp = (a: string, b: string) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };

/** Everything wrong with a manifest, in plain words. Empty means it may be registered. */
export function manifestProblems(input: unknown): string[] {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".") || "manifest"}: ${i.message}`);
  const m = parsed.data, out: string[] = [];
  if (m.status === "planned" && (m.actions.length || m.triggers.length)) out.push("A planned connector must not declare actions or triggers: nothing is built yet.");
  if (m.status === "planned" && m.verifiedLive) out.push("A planned connector cannot be verified live.");
  if (m.status !== "planned" && !m.actions.length && !m.triggers.length) out.push("An available connector must declare at least one action or trigger.");
  if (m.status !== "planned" && m.category !== "Generic" && m.vendor !== "PR AI" && !m.sources.length) out.push("Name the official documentation this connector was built from (sources).");
  if (m.status === "limited" && !m.limitations.length) out.push("A limited connector must state its limitations.");
  const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  for (const [what, xs] of [["config", m.config.map((c) => c.key)], ["secret", m.secrets.map((c) => c.key)], ["action", m.actions.map((c) => c.key)], ["trigger", m.triggers.map((c) => c.key)]] as const) { const d = dup(xs); if (d) out.push(`Duplicate ${what} key '${d}'.`); }
  const clash = m.config.find((c) => m.secrets.some((s) => s.key === c.key)); if (clash) out.push(`'${clash.key}' is declared as both config and secret.`);
  const secretish = m.config.find((c) => /secret|password|token|api_?key/i.test(c.key)); if (secretish) out.push(`'${secretish.key}' looks like a credential: declare it under secrets, not config.`);
  if (m.auth.some((a) => a !== "none" && a !== "entra_app") && m.status !== "planned" && !m.secrets.length) out.push("This authentication type needs at least one declared secret.");
  if (cmp(m.requires.connect, CONNECT_SDK_VERSION) > 0) out.push(`Needs Connect SDK ${m.requires.connect}; this suite provides ${CONNECT_SDK_VERSION}.`);
  return out;
}

const registry = new Map<string, ConnectorManifest>();
/** Register a connector. Throws with every problem listed, so a bad manifest cannot reach the marketplace. */
export function registerConnector(input: ManifestInput): ConnectorManifest {
  const problems = manifestProblems(input);
  if (problems.length) throw new Error(`Connector manifest rejected: ${problems.join(" ")}`);
  const m = manifestSchema.parse(input);
  if (registry.has(m.key)) throw new Error(`Connector '${m.key}' is already registered.`);
  registry.set(m.key, m);
  return m;
}
export const listConnectors = (): ConnectorManifest[] => [...registry.values()].sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
export const getConnector = (k: string) => registry.get(k);
/** Test support only. */
export const _resetRegistry = () => registry.clear();
