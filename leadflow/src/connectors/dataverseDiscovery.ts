import { ConnectorError, assertSafeUrl, httpJson } from "@/lib/http";
import type { ChoiceInfo, ColumnInfo, RelationInfo, TableDetail, TableInfo } from "@/modules/connect/types";
import type { SyncContext } from "./types";

/**
 * Dataverse schema discovery through the Web API's metadata entity sets (read-only GETs).
 * Source: Microsoft Learn, "Query table definitions using the Web API" — EntityDefinitions, the
 * Attributes navigation property, the PicklistAttributeMetadata cast with $expand=OptionSet, and
 * ManyToOneRelationships. Metadata queries are not paged. Recorded in docs/INTEGRATIONS.md.
 * Only names, labels and types are read: no record data.
 */
type Row = Record<string, unknown>;
type Label = { UserLocalizedLabel?: { Label?: string } | null; LocalizedLabels?: { Label?: string }[] } | null | undefined;
const label = (l: unknown) => { const v = l as Label; return v?.UserLocalizedLabel?.Label ?? v?.LocalizedLabels?.[0]?.Label ?? undefined; };
export const LOGICAL_NAME = /^[a-z][a-z0-9_]{0,127}$/;

async function metadata(ctx: SyncContext, path: string): Promise<Row[]> {
  const env = assertSafeUrl(String(ctx.source.config.environmentUrl ?? ""));
  if (!/\.dynamics\.com$/i.test(env.hostname)) throw new ConnectorError("config", "environmentUrl must be a *.dynamics.com Dataverse environment");
  if (!ctx.getToken) throw new ConnectorError("config", "No token provider");
  const { data } = await httpJson<{ value?: Row[] }>(`${env.origin}/api/data/v9.2/${path}`, {
    fetchImpl: ctx.fetchImpl, timeoutMs: 90_000,
    headers: { Authorization: `Bearer ${await ctx.getToken(`${env.origin}/.default`)}`, Accept: "application/json", "OData-MaxVersion": "4.0", "OData-Version": "4.0" },
  });
  return data?.value ?? [];
}

export interface SchemaProvider {
  listTables(ctx: SyncContext): Promise<TableInfo[]>;
  describeTable(ctx: SyncContext, logicalName: string): Promise<TableDetail>;
}

export const dataverseSchemaProvider: SchemaProvider = {
  async listTables(ctx) {
    const rows = await metadata(ctx, "EntityDefinitions?$select=LogicalName,DisplayName,EntitySetName,IsCustomEntity,PrimaryIdAttribute,PrimaryNameAttribute");
    return rows.filter((r) => typeof r.LogicalName === "string" && typeof r.EntitySetName === "string" && r.EntitySetName).map((r) => ({
      logicalName: String(r.LogicalName), displayName: label(r.DisplayName), entitySetName: String(r.EntitySetName), custom: r.IsCustomEntity === true,
      primaryId: typeof r.PrimaryIdAttribute === "string" ? r.PrimaryIdAttribute : undefined, primaryName: typeof r.PrimaryNameAttribute === "string" ? r.PrimaryNameAttribute : undefined,
    })).sort((a, b) => a.logicalName.localeCompare(b.logicalName));
  },
  async describeTable(ctx, logicalName) {
    if (!LOGICAL_NAME.test(logicalName)) throw new ConnectorError("config", "Not a valid table logical name");
    const base = `EntityDefinitions(LogicalName='${logicalName}')`;
    const cols = await metadata(ctx, `${base}/Attributes?$select=LogicalName,DisplayName,AttributeType,RequiredLevel,IsCustomAttribute,IsValidForRead`);
    const picks = await metadata(ctx, `${base}/Attributes/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`);
    const rels = await metadata(ctx, `${base}/ManyToOneRelationships?$select=SchemaName,ReferencingAttribute,ReferencedEntity,ReferencingEntityNavigationPropertyName`);
    const columns: ColumnInfo[] = cols.filter((c) => typeof c.LogicalName === "string").map((c) => ({
      name: String(c.LogicalName), label: label(c.DisplayName), type: String(c.AttributeType ?? "Unknown"),
      required: ["ApplicationRequired", "SystemRequired"].includes(String((c.RequiredLevel as { Value?: string } | null)?.Value)), custom: c.IsCustomAttribute === true, readable: c.IsValidForRead !== false,
    })).sort((a, b) => a.name.localeCompare(b.name));
    const choices: ChoiceInfo[] = picks.map((p) => ({
      column: String(p.LogicalName),
      options: (((p.OptionSet as { Options?: Row[] } | null)?.Options) ?? []).filter((o) => typeof o.Value === "number").map((o) => ({ value: o.Value as number, label: label(o.Label) ?? String(o.Value) })),
    }));
    const relations: RelationInfo[] = rels.filter((r) => typeof r.ReferencingAttribute === "string").map((r) => ({
      name: String(r.SchemaName), column: String(r.ReferencingAttribute), target: String(r.ReferencedEntity), navigation: typeof r.ReferencingEntityNavigationPropertyName === "string" ? r.ReferencingEntityNavigationPropertyName : undefined,
    }));
    return { columns, choices, relations };
  },
};
