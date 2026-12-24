import { renderCertificate } from "@/lib/academy";
import { dbFor, getSession } from "@/lib/auth";
import { download, refuse } from "@/lib/respond";
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) { const { code } = await params, s = await getSession(); if (!s?.org || (s.mfaEnabled && !s.mfaPassed)) return refuse(401, "Sign in first"); const pdf = await dbFor(s, (q) => renderCertificate(q, code)); return pdf ? download(pdf, `Certificate ${code}`, "pdf") : refuse(404, "Not found"); }
