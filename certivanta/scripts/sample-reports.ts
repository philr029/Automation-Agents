import { mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "./env";
loadEnv();
const out = process.argv[2] ?? "brand/samples"; mkdirSync(out, { recursive: true });
const { asService } = await import("../src/lib/db"), { reportTypes, buildReport, needsAssessment } = await import("../src/lib/reports/data"), { reportPdf } = await import("../src/lib/reports/pdf"), { reportDocx, reportXlsx, reportCsv } = await import("../src/lib/reports/office"), { latestAssessments } = await import("../src/lib/assessments"), { renderCertificate } = await import("../src/lib/academy");
const m = { ref: "RP-000", version: 1 };
await asService(async (q) => {
  const org = (await q("select id from organisations where slug = 'harbourline'"))[0]!.id as string, last = await latestAssessments(q, org), audit = (await q("select id from audits where org_id = $1 and type = 'internal'", [org]))[0]!.id;
  for (const type of Object.keys(reportTypes) as (keyof typeof reportTypes)[]) {
    const code = type === "iso-gap" ? "iso-27001" : needsAssessment.includes(type) ? type : "cyber-essentials", a = last.find((l) => l.framework.code === code)!;
    const r = await buildReport(q, org, type, { assessmentId: a.assessment.id, auditId: audit });
    writeFileSync(`${out}/${type}.pdf`, await reportPdf(r, m)); writeFileSync(`${out}/${type}.docx`, await reportDocx(r, m)); writeFileSync(`${out}/${type}.xlsx`, await reportXlsx(r, m)); writeFileSync(`${out}/${type}.csv`, reportCsv(r));
    console.log(type, r.sections.length, "sections");
  }
  const c = (await q("select code from certificates where org_id = $1 limit 1", [org]))[0]!.code; writeFileSync(`${out}/certificate.pdf`, (await renderCertificate(q, c))!);
});
process.exit(0);
