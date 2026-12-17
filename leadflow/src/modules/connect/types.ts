/** Shapes shared by Dataverse schema discovery, mapping and the pages that show them. Client-safe. */
export type ColumnInfo = { name: string; label?: string; type: string; required: boolean; custom: boolean; readable: boolean };
export type ChoiceInfo = { column: string; options: { value: number; label: string }[] };
export type RelationInfo = { name: string; column: string; target: string; navigation?: string };
export type TableDetail = { columns: ColumnInfo[]; choices: ChoiceInfo[]; relations: RelationInfo[] };
export type TableInfo = { logicalName: string; displayName?: string; entitySetName?: string; custom: boolean; primaryId?: string; primaryName?: string };

/**
 * Business entities an administrator can map to a Dataverse table. The suite never assumes a table
 * name for these: `suggest` only pre-selects a standard table when discovery finds it, and the
 * administrator confirms. `fields` are the suite's own names; each is mapped to a discovered column.
 */
export type EntitySpec = { label: string; description: string; suggest?: string; fields: { key: string; label: string; required?: boolean; types?: string[] }[] };
const TEXT = ["String", "Memo"], NUM = ["Integer", "BigInt", "Decimal", "Double"], MONEY = ["Money", "Decimal", "Double"], DATE = ["DateTime"], CHOICE = ["Picklist", "State", "Status", "Boolean"], LOOKUP = ["Lookup", "Customer", "Owner"];
export const ENTITIES: Record<string, EntitySpec> = {
  course: { label: "Course", description: "A course or programme offered for sale. Usually a custom table.", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "title", label: "Title", required: true, types: TEXT }, { key: "code", label: "Course code", types: TEXT },
    { key: "description", label: "Description", types: TEXT }, { key: "outcomes", label: "Learning outcomes", types: TEXT }, { key: "qualification", label: "Qualification", types: [...TEXT, ...CHOICE, ...LOOKUP] },
    { key: "accreditation", label: "Accreditation", types: [...TEXT, ...CHOICE, ...LOOKUP] }, { key: "duration", label: "Duration", types: [...TEXT, ...NUM] }, { key: "entryRequirements", label: "Entry requirements", types: TEXT },
    { key: "deliveryMethod", label: "Delivery method", types: [...TEXT, ...CHOICE] }, { key: "category", label: "Category", types: [...TEXT, ...CHOICE, ...LOOKUP] }, { key: "status", label: "Status", types: CHOICE },
    { key: "approvedForWeb", label: "Approved for the website", types: CHOICE }, { key: "modifiedOn", label: "Last modified", types: DATE },
  ] },
  price: { label: "Price", description: "A price for a course. May be the standard price list item table or a custom one.", suggest: "productpricelevel", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "course", label: "Course (lookup or code)", required: true, types: [...LOOKUP, ...TEXT] }, { key: "amount", label: "Amount", required: true, types: MONEY },
    { key: "priceList", label: "Price list", types: [...LOOKUP, ...TEXT, ...CHOICE] }, { key: "currency", label: "Currency", types: [...LOOKUP, ...TEXT] }, { key: "vatInclusive", label: "Includes VAT", types: CHOICE },
    { key: "validFrom", label: "Effective from", types: DATE }, { key: "validTo", label: "Expires", types: DATE }, { key: "audience", label: "Audience (public, corporate, customer-specific)", types: [...CHOICE, ...TEXT] },
    { key: "approvedForWeb", label: "Approved for the website", types: CHOICE },
  ] },
  session: { label: "Course date", description: "A scheduled delivery of a course, with capacity.", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "course", label: "Course", required: true, types: LOOKUP }, { key: "startsAt", label: "Start", required: true, types: DATE },
    { key: "endsAt", label: "End", types: DATE }, { key: "location", label: "Location", types: [...TEXT, ...LOOKUP, ...CHOICE] }, { key: "deliveryMethod", label: "Delivery method", types: [...TEXT, ...CHOICE] },
    { key: "capacity", label: "Capacity", types: NUM }, { key: "booked", label: "Places booked", types: NUM }, { key: "status", label: "Status", types: CHOICE },
  ] },
  booking: { label: "Booking", description: "A booking of a person or organisation on a course date.", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "session", label: "Course date", required: true, types: LOOKUP }, { key: "customer", label: "Customer", types: LOOKUP },
    { key: "places", label: "Places", types: NUM }, { key: "status", label: "Status", types: CHOICE }, { key: "createdOn", label: "Created", types: DATE },
  ] },
  product: { label: "Product", description: "A product catalogue item.", suggest: "product", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "name", label: "Name", required: true, types: TEXT }, { key: "number", label: "Product number", types: TEXT }, { key: "description", label: "Description", types: TEXT },
  ] },
  priceList: { label: "Price list", description: "A named list of prices.", suggest: "pricelevel", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "name", label: "Name", required: true, types: TEXT }, { key: "validFrom", label: "Begins", types: DATE }, { key: "validTo", label: "Ends", types: DATE },
  ] },
  campaign: { label: "Marketing campaign", description: "A campaign enquiries can be attributed to.", suggest: "campaign", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "name", label: "Name", required: true, types: TEXT }, { key: "code", label: "Campaign code", types: TEXT },
  ] },
  opportunity: { label: "Opportunity", description: "A sales opportunity.", suggest: "opportunity", fields: [
    { key: "id", label: "Record id", required: true, types: ["Uniqueidentifier"] }, { key: "name", label: "Topic", required: true, types: TEXT }, { key: "customer", label: "Customer", types: LOOKUP }, { key: "value", label: "Estimated value", types: MONEY }, { key: "status", label: "Status", types: CHOICE },
  ] },
};
