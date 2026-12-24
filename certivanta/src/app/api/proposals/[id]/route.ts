import { dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { isId } from "@/lib/records";
import { proposalPdf } from "@/lib/reports/pdf";
import { download, refuse } from "@/lib/respond";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) { const { id } = await params, s = await getSession(); if (!s?.platformRole || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return refuse(403, "Not allowed"); if (!isId(id)) return refuse(404, "Not found"); const [p] = await dbFor(s, (q) => q("select * from proposals where id = $1", [id])); return p ? download(await proposalPdf({ ref: p.ref, title: p.title, kind: p.kind, client: p.client_name, summary: p.summary ?? "", items: p.items, thirdParty: p.third_party_note ?? "", vatRate: p.vat_rate, validUntil: p.valid_until }), `${p.ref} ${p.title}`, "pdf") : refuse(404, "Not found"); }
