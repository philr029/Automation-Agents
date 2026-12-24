import { ConnectorError, httpJson, assertSafeUrl, netFetch } from "@/lib/http";
import type { CrmAccount, CrmContact, CrmLead, CrmOwner, CrmTask } from "@/domain/types";
import type { CrmProvider, CrmSnapshot, CrmSyncContext, SyncContext } from "./types";

type Row = Record<string, unknown>;
const LOOKUP_TYPE = "@Microsoft.Dynamics.CRM.lookuplogicalname";
const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const esc = (v: string) => v.replace(/'/g, "''");
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const guid = (v: string) => { if (!GUID.test(v)) throw new ConnectorError("config", "Not a Dataverse record id"); return v; };

function api(ctx: SyncContext) {
  const env = assertSafeUrl(String(ctx.source.config.environmentUrl ?? ""));
  if (!/\.dynamics\.com$/i.test(env.hostname)) throw new ConnectorError("config", "environmentUrl must be a *.dynamics.com Dataverse environment");
  const origin = env.origin;
  return {
    origin, base: `${origin}/api/data/v9.2`,
    async headers(extra: Record<string, string> = {}) {
      if (!ctx.getToken) throw new ConnectorError("config", "No token provider");
      return {
        Authorization: `Bearer ${await ctx.getToken(`${origin}/.default`)}`, Accept: "application/json",
        "OData-MaxVersion": "4.0", "OData-Version": "4.0", ...extra,
      };
    },
  };
}

async function getAll(ctx: SyncContext, path: string, max = 20_000): Promise<Row[]> {
  const a = api(ctx);
  const headers = await a.headers({ Prefer: 'odata.maxpagesize=500, odata.include-annotations="Microsoft.Dynamics.CRM.lookuplogicalname"' });
  const out: Row[] = [];
  let url: string | undefined = `${a.base}/${path}`;
  while (url && out.length < max) {
    const { data }: { data: { value: Row[]; "@odata.nextLink"?: string } } = await httpJson(url, { headers, fetchImpl: ctx.fetchImpl, timeoutMs: 60_000 });
    out.push(...(data.value ?? []));
    url = data["@odata.nextLink"]; // followed unmodified, as the paging guidance requires
  }
  return out;
}

const leadState = (n: unknown): CrmLead["state"] => (n === 1 ? "qualified" : n === 2 ? "disqualified" : "open");
const taskState = (n: unknown): CrmTask["state"] => (n === 1 ? "completed" : n === 2 ? "canceled" : "open");

/**
 * Dataverse Web API provider. Reads are plain OData GETs. Writes exist for the approval centre
 * and are only reachable through automation/execute.ts, which enforces every write gate.
 * Records are never merged, deleted or disqualified by this code: it contains no such calls.
 */
export const dataverseProvider: CrmProvider = {
  async describeMetadata(ctx) {
    const out: Record<string, string[]> = {};
    for (const table of ["lead", "contact", "account", "task"]) {
      const rows = await getAll(ctx, `EntityDefinitions(LogicalName='${table}')/Attributes?$select=LogicalName`);
      out[table] = rows.map((r) => String(r.LogicalName)).sort();
    }
    return out;
  },

  async fetchSnapshot(ctx: CrmSyncContext): Promise<CrmSnapshot> {
    const since = (ctx.range?.from ?? new Date(ctx.now.getTime() - ctx.settings.crm.lookbackDays * 86400_000)).toISOString();
    const refField = ctx.settings.crm.sourceIdField.trim();
    if (refField) {
      // Inspect real metadata before querying a configurable column, so a typo fails loudly instead of as a 400.
      if (!/^[a-z0-9_]+$/.test(refField)) throw new ConnectorError("config", "sourceIdField is not a valid logical name");
      const cols = await getAll(ctx, `EntityDefinitions(LogicalName='lead')/Attributes?$select=LogicalName&$filter=LogicalName eq '${esc(refField)}'`);
      if (!cols.length) throw new ConnectorError("config", `Lead column '${refField}' does not exist in this Dataverse environment`);
    }
    const leadCols = ["leadid", "fullname", "emailaddress1", "telephone1", "mobilephone", "companyname", "subject", "description", "createdon", "modifiedon",
      "statecode", "leadsourcecode", "_ownerid_value", "_parentcontactid_value", "_parentaccountid_value", ...(refField ? [refField] : [])];
    const leadRows = await getAll(ctx, `leads?$select=${leadCols.join(",")}&$filter=createdon ge ${since}`);
    const leads: CrmLead[] = leadRows.map((r) => ({
      id: String(r.leadid), fullName: s(r.fullname), email: s(r.emailaddress1), phone: s(r.telephone1), mobile: s(r.mobilephone), company: s(r.companyname),
      subject: s(r.subject), description: s(r.description)?.slice(0, 4000), createdOn: String(r.createdon), modifiedOn: s(r.modifiedon),
      ownerId: s(r._ownerid_value), ownerType: r[`_ownerid_value${LOOKUP_TYPE}`] === "team" ? "team" : "systemuser", state: leadState(r.statecode),
      sourceRef: refField ? s(r[refField]) : undefined, parentContactId: s(r._parentcontactid_value), parentAccountId: s(r._parentaccountid_value),
      leadSource: r.leadsourcecode == null ? undefined : String(r.leadsourcecode),
    }));

    const taskRows = await getAll(ctx, `tasks?$select=activityid,subject,description,scheduledend,actualend,statecode,prioritycode,category,createdon,_regardingobjectid_value,_ownerid_value&$filter=createdon ge ${since}`);
    const tasks: CrmTask[] = taskRows.map((r) => ({
      id: String(r.activityid), subject: s(r.subject), description: s(r.description)?.slice(0, 2000), regardingId: s(r._regardingobjectid_value),
      regardingType: s(r[`_regardingobjectid_value${LOOKUP_TYPE}`]), ownerId: s(r._ownerid_value), scheduledEnd: s(r.scheduledend), state: taskState(r.statecode),
      priority: typeof r.prioritycode === "number" ? r.prioritycode : undefined, category: s(r.category), createdOn: String(r.createdon), completedOn: s(r.actualend),
    }));

    // Contacts and accounts are looked up only for addresses that appear in enquiries: no bulk copy of the customer base.
    const contacts: CrmContact[] = [], accounts: CrmAccount[] = [];
    for (let i = 0; i < ctx.lookupEmails.length; i += 15) {
      const batch = ctx.lookupEmails.slice(i, i + 15);
      const f = (col: string) => encodeURIComponent(batch.map((e) => `${col} eq '${esc(e)}'`).join(" or "));
      for (const r of await getAll(ctx, `contacts?$select=contactid,fullname,emailaddress1,telephone1,createdon,_parentcustomerid_value&$filter=${f("emailaddress1")}`))
        contacts.push({ id: String(r.contactid), fullName: s(r.fullname), email: s(r.emailaddress1), phone: s(r.telephone1), accountId: s(r._parentcustomerid_value), createdOn: s(r.createdon) });
      for (const r of await getAll(ctx, `accounts?$select=accountid,name,emailaddress1,telephone1,createdon&$filter=${f("emailaddress1")}`))
        accounts.push({ id: String(r.accountid), name: s(r.name), email: s(r.emailaddress1), phone: s(r.telephone1), createdOn: s(r.createdon) });
    }

    const owners: CrmOwner[] = [
      ...(await getAll(ctx, "systemusers?$select=systemuserid,fullname,isdisabled,_businessunitid_value")).map((r) => ({ id: String(r.systemuserid), name: s(r.fullname) ?? "(unnamed user)", type: "systemuser" as const, disabled: r.isdisabled === true, businessUnit: s(r._businessunitid_value) })),
      ...(await getAll(ctx, "teams?$select=teamid,name")).map((r) => ({ id: String(r.teamid), name: s(r.name) ?? "(unnamed team)", type: "team" as const })),
    ];
    return { leads, contacts, accounts, tasks, owners, checkpoint: { syncedThrough: ctx.now.toISOString() } };
  },

  async createLead(ctx, input) {
    const a = api(ctx);
    const refField = ctx.settings.crm.sourceIdField.trim();
    const body: Row = {
      firstname: input.firstName, lastname: input.lastName, emailaddress1: input.email, telephone1: input.phone,
      companyname: input.company, subject: input.subject, description: input.description,
      ...(refField && input.sourceRef ? { [refField]: input.sourceRef } : {}),
    };
    const res = await (ctx.fetchImpl ?? netFetch)(`${a.base}/leads`, {
      method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
      // Ask Dataverse to apply the organisation's duplicate detection rules rather than suppress them.
      headers: await a.headers({ "Content-Type": "application/json", "MSCRM.SuppressDuplicateDetection": "false" }),
    });
    return { id: entityId(res, "leads") };
  },

  async createTask(ctx, input) {
    const a = api(ctx);
    // Navigation property names are case-sensitive and table-specific (task -> lead is regardingobjectid_lead_task).
    const nav = { lead: ["regardingobjectid_lead_task", "leads"], contact: ["regardingobjectid_contact_task", "contacts"], account: ["regardingobjectid_account_task", "accounts"] }[input.regarding.type];
    const body: Row = {
      subject: input.subject, description: input.description, scheduledend: input.dueAt?.toISOString(), prioritycode: input.priority, category: input.category,
      [`${nav[0]}@odata.bind`]: `/${nav[1]}(${guid(input.regarding.id)})`,
      ...(input.ownerId ? { "ownerid@odata.bind": `/${input.ownerType === "team" ? "teams" : "systemusers"}(${guid(input.ownerId)})` } : {}),
    };
    const res = await (ctx.fetchImpl ?? netFetch)(`${a.base}/tasks`, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000), headers: await a.headers({ "Content-Type": "application/json" }) });
    return { id: entityId(res, "tasks") };
  },
};

function entityId(res: Response, set: string): string {
  if (res.status === 401 || res.status === 403) throw new ConnectorError("auth", `Dataverse rejected the write (HTTP ${res.status}); check the application user's security role`);
  if (res.status === 429) throw new ConnectorError("throttled", "Dataverse service protection limit reached", Number(res.headers.get("retry-after")) || 60);
  if (res.status === 412) throw new ConnectorError("protocol", "Dataverse duplicate detection blocked the create: a matching record already exists");
  if (res.status !== 204 && res.status !== 201) throw new ConnectorError(res.status >= 500 ? "unavailable" : "protocol", `Dataverse create on ${set} returned HTTP ${res.status}`);
  const m = (res.headers.get("OData-EntityId") ?? "").match(/\(([0-9a-f-]{36})\)/i);
  if (!m) throw new ConnectorError("protocol", "Dataverse did not return the new record id");
  return m[1];
}
