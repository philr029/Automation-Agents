import type { schema } from "@/db/client";
import type { Settings } from "@/domain/settings";
import type { CrmAccount, CrmContact, CrmLead, CrmOwner, CrmTask, NormalisedEvent } from "@/domain/types";
import type { FetchLike } from "@/lib/http";

export type SourceRow = typeof schema.sources.$inferSelect;

export type SyncContext = {
  source: SourceRow;
  secrets: Record<string, string>;
  settings: Settings;
  now: Date;
  /** Historical reconciliation: fetch this window instead of continuing from the checkpoint. */
  range?: { from: Date; to: Date };
  fetchImpl?: FetchLike;
  getToken?: (scope: string) => Promise<string>;
};

export type SyncResult = {
  events: NormalisedEvent[];
  /** Persisted only after the events were stored, so a crash never skips records. */
  checkpoint?: Record<string, unknown>;
  note?: string;
  skipped?: number;
};

export type WebhookInput = { rawBody: string; headers: Headers; url: URL };
export type WebhookVerdict = { ok: true; deliveryId?: string } | { ok: false; status: number; reason: string };

export interface Connector {
  /** Pull records. Must throw ConnectorError on failure — never return an empty list for a failed call. */
  sync?(ctx: SyncContext): Promise<SyncResult>;
  verifyWebhook?(ctx: SyncContext, input: WebhookInput): WebhookVerdict;
  parseWebhook?(ctx: SyncContext, input: WebhookInput): NormalisedEvent[];
  /** Config keys (non-secret) and secret keys an administrator must supply for live mode. */
  describe(): { config: { key: string; label: string; help?: string }[]; secrets: { key: string; label: string }[]; live: boolean; notes: string };
}

export type CrmSnapshot = { leads: CrmLead[]; contacts: CrmContact[]; accounts: CrmAccount[]; tasks: CrmTask[]; owners: CrmOwner[]; checkpoint?: Record<string, unknown> };
export type CrmSyncContext = SyncContext & { lookupEmails: string[] };

export interface CrmProvider {
  fetchSnapshot(ctx: CrmSyncContext): Promise<CrmSnapshot>;
  /** Column logical names actually present, so mappings are checked against real metadata. */
  describeMetadata(ctx: SyncContext): Promise<Record<string, string[]>>;
  createLead(ctx: SyncContext, input: { firstName?: string; lastName: string; email?: string; phone?: string; company?: string; subject: string; description?: string; sourceRef?: string }): Promise<{ id: string }>;
  createTask(ctx: SyncContext, input: { subject: string; description?: string; dueAt?: Date; priority?: number; category?: string; regarding: { type: "lead" | "contact" | "account"; id: string }; ownerId?: string; ownerType?: "systemuser" | "team" }): Promise<{ id: string }>;
}

/** Dataverse columns LeadFlow's queries read. The metadata check compares these with the environment's real schema. */
export const DATAVERSE_COLUMNS: Record<string, string[]> = {
  lead: ["leadid", "fullname", "emailaddress1", "telephone1", "mobilephone", "companyname", "subject", "description", "createdon", "modifiedon", "statecode", "leadsourcecode", "ownerid", "parentcontactid", "parentaccountid"],
  task: ["activityid", "subject", "description", "scheduledend", "actualend", "statecode", "prioritycode", "category", "createdon", "regardingobjectid", "ownerid"],
  contact: ["contactid", "fullname", "emailaddress1", "telephone1", "createdon", "parentcustomerid"],
  account: ["accountid", "name", "emailaddress1", "telephone1", "createdon"],
};
