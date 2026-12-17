/** MOCK Dataverse schema — a synthetic training-provider environment with custom tables. No external calls. */
import type { SchemaProvider } from "@/connectors/dataverseDiscovery";
import { simulateFailure } from "./connectors";
import type { ColumnInfo, TableDetail, TableInfo } from "@/modules/connect/types";

const col = (name: string, type: string, label: string, o: Partial<ColumnInfo> = {}): ColumnInfo => ({ name, type, label, required: false, custom: name.startsWith("nfx_"), readable: true, ...o });
const std = (logicalName: string, displayName: string, entitySetName: string, primaryName: string): TableInfo => ({ logicalName, displayName, entitySetName, custom: false, primaryId: `${logicalName}id`, primaryName });

/** The custom tables deliberately do not use guessable names: mapping must come from discovery. */
export const MOCK_TABLES: TableInfo[] = [
  std("account", "Account", "accounts", "name"), std("campaign", "Campaign", "campaigns", "name"), std("contact", "Contact", "contacts", "fullname"), std("lead", "Lead", "leads", "fullname"),
  { logicalName: "nfx_bookingline", displayName: "Delegate Booking", entitySetName: "nfx_bookinglines", custom: true, primaryId: "nfx_bookinglineid", primaryName: "nfx_reference" },
  { logicalName: "nfx_programme", displayName: "Programme", entitySetName: "nfx_programmes", custom: true, primaryId: "nfx_programmeid", primaryName: "nfx_title" },
  { logicalName: "nfx_programmeevent", displayName: "Programme Event", entitySetName: "nfx_programmeevents", custom: true, primaryId: "nfx_programmeeventid", primaryName: "nfx_name" },
  { logicalName: "nfx_tariff", displayName: "Tariff", entitySetName: "nfx_tariffs", custom: true, primaryId: "nfx_tariffid", primaryName: "nfx_name" },
  std("opportunity", "Opportunity", "opportunities", "name"), std("pricelevel", "Price List", "pricelevels", "name"), std("product", "Product", "products", "name"),
  std("productpricelevel", "Price List Item", "productpricelevels", "productidname"), std("task", "Task", "tasks", "subject"),
];

const DETAILS: Record<string, TableDetail> = {
  nfx_programme: {
    columns: [col("nfx_programmeid", "Uniqueidentifier", "Programme", { required: true }), col("nfx_title", "String", "Title", { required: true }), col("nfx_code", "String", "Programme Code"), col("nfx_summary", "Memo", "Summary"),
      col("nfx_outcomes", "Memo", "Learning Outcomes"), col("nfx_awardingbody", "Picklist", "Awarding Body"), col("nfx_durationdays", "Decimal", "Duration (days)"), col("nfx_prerequisites", "Memo", "Entry Requirements"),
      col("nfx_delivery", "Picklist", "Delivery"), col("nfx_webapproved", "Boolean", "Approved for Website"), col("statecode", "State", "Status", { custom: false }), col("modifiedon", "DateTime", "Modified On", { custom: false })],
    choices: [{ column: "nfx_delivery", options: [{ value: 870000000, label: "Classroom" }, { value: 870000001, label: "Online" }, { value: 870000002, label: "Blended" }] },
      { column: "nfx_awardingbody", options: [{ value: 870000000, label: "Example Awards (synthetic)" }, { value: 870000001, label: "Sample Institute (synthetic)" }] }],
    relations: [],
  },
  nfx_tariff: {
    columns: [col("nfx_tariffid", "Uniqueidentifier", "Tariff", { required: true }), col("nfx_name", "String", "Name", { required: true }), col("nfx_programmeid", "Lookup", "Programme", { required: true }), col("nfx_amount", "Money", "Amount", { required: true }),
      col("nfx_incvat", "Boolean", "Includes VAT"), col("nfx_from", "DateTime", "Effective From"), col("nfx_until", "DateTime", "Expires"), col("nfx_audience", "Picklist", "Audience"), col("nfx_webapproved", "Boolean", "Approved for Website"), col("transactioncurrencyid", "Lookup", "Currency", { custom: false })],
    choices: [{ column: "nfx_audience", options: [{ value: 870000000, label: "Public" }, { value: 870000001, label: "Corporate" }, { value: 870000002, label: "Customer specific" }] }],
    relations: [{ name: "nfx_programme_tariff", column: "nfx_programmeid", target: "nfx_programme", navigation: "nfx_ProgrammeId" }, { name: "transactioncurrency_nfx_tariff", column: "transactioncurrencyid", target: "transactioncurrency", navigation: "transactioncurrencyid" }],
  },
  nfx_programmeevent: {
    columns: [col("nfx_programmeeventid", "Uniqueidentifier", "Programme Event", { required: true }), col("nfx_name", "String", "Name", { required: true }), col("nfx_programmeid", "Lookup", "Programme", { required: true }), col("nfx_start", "DateTime", "Start", { required: true }),
      col("nfx_end", "DateTime", "End"), col("nfx_venue", "String", "Venue"), col("nfx_delivery", "Picklist", "Delivery"), col("nfx_places", "Integer", "Places"), col("nfx_placestaken", "Integer", "Places Taken"), col("statuscode", "Status", "Status Reason", { custom: false })],
    choices: [{ column: "nfx_delivery", options: [{ value: 870000000, label: "Classroom" }, { value: 870000001, label: "Online" }] }, { column: "statuscode", options: [{ value: 1, label: "Scheduled" }, { value: 870000000, label: "Cancelled" }, { value: 870000001, label: "Rescheduled" }] }],
    relations: [{ name: "nfx_programme_event", column: "nfx_programmeid", target: "nfx_programme", navigation: "nfx_ProgrammeId" }],
  },
  nfx_bookingline: {
    columns: [col("nfx_bookinglineid", "Uniqueidentifier", "Delegate Booking", { required: true }), col("nfx_reference", "String", "Reference"), col("nfx_eventid", "Lookup", "Programme Event", { required: true }), col("nfx_customerid", "Customer", "Customer"), col("nfx_delegates", "Integer", "Delegates"), col("statuscode", "Status", "Status Reason", { custom: false }), col("createdon", "DateTime", "Created On", { custom: false })],
    choices: [{ column: "statuscode", options: [{ value: 1, label: "Provisional" }, { value: 870000000, label: "Confirmed" }, { value: 870000001, label: "Cancelled" }] }],
    relations: [{ name: "nfx_event_bookingline", column: "nfx_eventid", target: "nfx_programmeevent", navigation: "nfx_EventId" }],
  },
};
const generic = (t: TableInfo): TableDetail => ({ columns: [col(t.primaryId ?? `${t.logicalName}id`, "Uniqueidentifier", t.displayName ?? t.logicalName, { required: true, custom: false }), col(t.primaryName ?? "name", "String", "Name", { custom: false }), col("createdon", "DateTime", "Created On", { custom: false }), col("modifiedon", "DateTime", "Modified On", { custom: false }), col("statecode", "State", "Status", { custom: false })], choices: [], relations: [] });

export const mockSchemaProvider: SchemaProvider = {
  async listTables(ctx) { simulateFailure(ctx); return MOCK_TABLES; },
  async describeTable(ctx, name) { simulateFailure(ctx); const t = MOCK_TABLES.find((x) => x.logicalName === name); if (!t) throw new Error(`[mock] Table '${name}' does not exist in this environment`); return DETAILS[name] ?? generic(t); },
};
