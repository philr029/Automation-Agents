/**
 * Read rows from a mapped Dataverse table. Read-only (GET), and only the mapped columns.
 *
 * Verified against Microsoft Learn, "Select columns by using OData" and "Page results by using OData":
 *   GET [org]/api/data/v9.2/<EntitySetName>?$select=col,_lookup_value
 *   Prefer: odata.include-annotations="OData.Community.Display.V1.FormattedValue"
 *   formatted value arrives as "<property>@OData.Community.Display.V1.FormattedValue"
 *   more rows: follow "@odata.nextLink" unchanged until it is absent
 * Not yet run against a real environment.
 */
import { ConnectorError, assertSafeUrl, httpJson } from "@/lib/http";
import type { SyncContext } from "./types";
import type { ColumnInfo, TableInfo } from "@/modules/connect/types";
import { LOGICAL_NAME } from "./dataverseDiscovery";

export type Cell = { value: string | number | boolean | null; label?: string };
export type RecordRow = Record<string, Cell>;
export interface RecordProvider { list(ctx: SyncContext, table: TableInfo, columns: ColumnInfo[]): Promise<RecordRow[]> }

const LOOKUPS = ["Lookup", "Customer", "Owner"];
const FMT = "@OData.Community.Display.V1.FormattedValue";
const MAX_PAGES = 40;
type Page = { value?: Record<string, unknown>[]; "@odata.nextLink"?: string };
/** The property a column is read through: lookups are exposed as _name_value. */
export const propertyFor = (c: ColumnInfo) => (LOOKUPS.includes(c.type) ? `_${c.name}_value` : c.name);

export const dataverseRecordProvider: RecordProvider = {
  async list(ctx, table, columns) {
    const env = assertSafeUrl(String(ctx.source.config.environmentUrl ?? ""));
    if (!/\.dynamics\.com$/i.test(env.hostname)) throw new ConnectorError("config", "The environment address must be an https address ending in dynamics.com");
    if (!table.entitySetName || !/^[a-z][a-z0-9_]{0,127}$/.test(table.entitySetName)) throw new ConnectorError("config", "The table has no usable entity set name. Run discovery again.");
    if (!columns.length || columns.some((c) => !LOGICAL_NAME.test(c.name))) throw new ConnectorError("config", "No valid columns to read");
    if (!ctx.getToken) throw new ConnectorError("config", "No token provider");
    const headers = { Authorization: `Bearer ${await ctx.getToken(`${env.origin}/.default`)}`, Accept: "application/json", "OData-MaxVersion": "4.0", "OData-Version": "4.0", Prefer: `odata.include-annotations="${FMT.slice(1)}"` };
    let url: string | undefined = `${env.origin}/api/data/v9.2/${table.entitySetName}?$select=${columns.map(propertyFor).join(",")}`;
    const out: RecordRow[] = [];
    for (let page = 0; url; page++) {
      if (page >= MAX_PAGES) throw new ConnectorError("protocol", `More than ${MAX_PAGES} pages of rows; refusing to continue`);
      if (new URL(url).origin !== env.origin) throw new ConnectorError("protocol", "Paging link points at a different host");
      const res: { data?: Page | null } = await httpJson<Page>(url, { fetchImpl: ctx.fetchImpl, timeoutMs: 90_000, headers }), data = res.data;
      if (!Array.isArray(data?.value)) throw new ConnectorError("protocol", "The response had no list of rows");
      for (const r of data!.value!) {
        const row: RecordRow = {};
        for (const c of columns) {
          const p = propertyFor(c), v = r[p], f = r[`${p}${FMT}`];
          row[c.name] = { value: typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : null, ...(typeof f === "string" ? { label: f } : {}) };
        }
        out.push(row);
      }
      url = typeof data!["@odata.nextLink"] === "string" ? data!["@odata.nextLink"] : undefined;
    }
    return out;
  },
};
