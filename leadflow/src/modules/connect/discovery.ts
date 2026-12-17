import { and, eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { LOGICAL_NAME, dataverseSchemaProvider, type SchemaProvider } from "@/connectors/dataverseDiscovery";
import { buildContext } from "@/engine/sync";
import { audit } from "@/lib/store";
import { mockSchemaProvider } from "@/mock/dataverseSchema";
import { ENTITIES, type TableDetail } from "./types";

const { sources, dataverseTables, entityMappings } = schema;
export const schemaProviderFor = (source: { mode: string }): SchemaProvider => (source.mode === "mock" ? mockSchemaProvider : dataverseSchemaProvider);

async function environment(db: Db, sourceId: string) {
  const [s] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!s || s.kind !== "dataverse") throw new Error("Not a Dynamics 365 environment");
  return s;
}

/** List every table in the environment and store names only. Tables that have disappeared are removed. */
export async function discoverTables(db: Db, sourceId: string, actor: string, now = new Date()) {
  const s = await environment(db, sourceId);
  const tables = await schemaProviderFor(s).listTables(await buildContext(db, s, now));
  if (!tables.length) throw new Error("Discovery returned no tables. The application user may lack permission to read table definitions.");
  const known = new Map((await db.select().from(dataverseTables).where(eq(dataverseTables.sourceId, sourceId))).map((t) => [t.logicalName, t]));
  for (const t of tables) {
    const row = { displayName: t.displayName ?? null, entitySetName: t.entitySetName ?? null, custom: t.custom, primaryId: t.primaryId ?? null, primaryName: t.primaryName ?? null, discoveredAt: now };
    if (known.has(t.logicalName)) await db.update(dataverseTables).set(row).where(and(eq(dataverseTables.sourceId, sourceId), eq(dataverseTables.logicalName, t.logicalName)));
    else await db.insert(dataverseTables).values({ sourceId, logicalName: t.logicalName, ...row });
    known.delete(t.logicalName);
  }
  for (const gone of known.keys()) await db.delete(dataverseTables).where(and(eq(dataverseTables.sourceId, sourceId), eq(dataverseTables.logicalName, gone)));
  await audit(db, actor, "dataverse.discovered", { type: "source", id: sourceId }, { tables: tables.length, custom: tables.filter((t) => t.custom).length, removed: [...known.keys()] });
  return { tables: tables.length, custom: tables.filter((t) => t.custom).length, removed: [...known.keys()] };
}

/** Read one table's columns, choices and relationships and store them. */
export async function inspectTable(db: Db, sourceId: string, logicalName: string, actor: string, now = new Date()): Promise<TableDetail> {
  if (!LOGICAL_NAME.test(logicalName)) throw new Error("Not a valid table name");
  const s = await environment(db, sourceId);
  const [known] = await db.select().from(dataverseTables).where(and(eq(dataverseTables.sourceId, sourceId), eq(dataverseTables.logicalName, logicalName)));
  if (!known) throw new Error("Run discovery first: this table is not in the discovered list.");
  const detail = await schemaProviderFor(s).describeTable(await buildContext(db, s, now), logicalName);
  await db.update(dataverseTables).set({ detail, detailAt: now }).where(and(eq(dataverseTables.sourceId, sourceId), eq(dataverseTables.logicalName, logicalName)));
  await audit(db, actor, "dataverse.table_inspected", { type: "source", id: sourceId }, { table: logicalName, columns: detail.columns.length });
  return detail;
}

export type MappingProblem = { field?: string; message: string };
/** A mapping may only name a table and columns that discovery actually found, of a type the field accepts. */
export function mappingProblems(entity: string, columns: Record<string, string>, detail: TableDetail | null | undefined): MappingProblem[] {
  const spec = ENTITIES[entity];
  if (!spec) return [{ message: "Unknown entity" }];
  if (!detail) return [{ message: "Inspect the table first so its columns are known." }];
  const out: MappingProblem[] = [], byName = new Map(detail.columns.map((c) => [c.name, c]));
  for (const f of spec.fields) {
    const name = columns[f.key];
    if (!name) { if (f.required) out.push({ field: f.key, message: `${f.label} is required.` }); continue; }
    const c = byName.get(name);
    if (!c) { out.push({ field: f.key, message: `${f.label}: column '${name}' does not exist in this table.` }); continue; }
    if (!c.readable) out.push({ field: f.key, message: `${f.label}: column '${name}' cannot be read.` });
    if (f.types && !f.types.includes(c.type)) out.push({ field: f.key, message: `${f.label}: column '${name}' is ${c.type}, expected ${f.types.join(" or ")}.` });
  }
  for (const k of Object.keys(columns)) if (!spec.fields.some((f) => f.key === k)) out.push({ field: k, message: `'${k}' is not a field of ${spec.label}.` });
  return out;
}

export async function saveMapping(db: Db, input: { sourceId: string; entity: string; tableName: string; columns: Record<string, string>; mode: string }, actor: string, now = new Date()) {
  await environment(db, input.sourceId);
  const [table] = await db.select().from(dataverseTables).where(and(eq(dataverseTables.sourceId, input.sourceId), eq(dataverseTables.logicalName, input.tableName)));
  if (!table) throw new Error("That table is not in the discovered list for this environment.");
  const columns = Object.fromEntries(Object.entries(input.columns).filter(([, v]) => v));
  const problems = mappingProblems(input.entity, columns, table.detail);
  if (problems.length) throw new Error(problems.map((p) => p.message).join(" "));
  const mode = input.mode === "read_write" ? "read_write" : "read";
  const [existing] = await db.select().from(entityMappings).where(and(eq(entityMappings.sourceId, input.sourceId), eq(entityMappings.entity, input.entity)));
  if (existing) await db.update(entityMappings).set({ tableName: input.tableName, columns, mode, updatedAt: now, updatedBy: actor }).where(eq(entityMappings.id, existing.id));
  else await db.insert(entityMappings).values({ sourceId: input.sourceId, entity: input.entity, tableName: input.tableName, columns, mode, updatedAt: now, updatedBy: actor });
  await audit(db, actor, "mapping.saved", { type: "source", id: input.sourceId }, { entity: input.entity, table: input.tableName, fields: Object.keys(columns), mode });
}

/** Mappings whose table or columns no longer exist after a later discovery: shown as broken, never silently used. */
export async function mappingHealth(db: Db, sourceId: string) {
  const tables = new Map((await db.select().from(dataverseTables).where(eq(dataverseTables.sourceId, sourceId))).map((t) => [t.logicalName, t]));
  return (await db.select().from(entityMappings).where(eq(entityMappings.sourceId, sourceId))).map((m) => {
    const t = tables.get(m.tableName);
    return { ...m, problems: t ? mappingProblems(m.entity, m.columns, t.detail) : [{ message: `Table '${m.tableName}' is no longer in this environment.` }] };
  });
}
