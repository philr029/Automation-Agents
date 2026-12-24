import "server-only";
const types = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv; charset=utf-8", json: "application/json; charset=utf-8", md: "text/markdown; charset=utf-8" };
// Streamed, because hosts limit the size of a buffered response.
export const download = (body: Uint8Array | string, name: string, ext: keyof typeof types) => new Response(new Blob([typeof body === "string" ? body : new Uint8Array(body)]).stream(), { headers: { "content-type": types[ext], "content-disposition": `attachment; filename="${name.replace(/[^\w .-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 100) || "download"}.${ext}"` } });
export const refuse = (status: number, text: string) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
