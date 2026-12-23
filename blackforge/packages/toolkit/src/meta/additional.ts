import type { ToolMeta } from "../types";
import { area, file, maker, select, toggle } from "./shared";
const t = maker("additional");
const b64 = (s: string) => btoa(s);
export const additional: ToolMeta[] = [
  t(51, "software-inventory", "Software inventory viewer", "Review a list of installed software for old, duplicate or incomplete entries.", "software inventory assets installed programs eol", {
    instructions: ["Export installed software as CSV or JSON with name and version columns.", "Paste it or choose the file."],
    limitations: ["Flags a short list of well-known unsupported products only. It does not look up vulnerabilities.", "Up to 20,000 entries."],
    fields: [area({ required: false, label: "Inventory", rows: 12 }), file({ accept: ".csv,.json" }, 20)],
    example: { input: "Name,Version,Publisher,Install Date\nMozilla Firefox,124.0,Mozilla,2024-03-20\n7-Zip,19.00,Igor Pavlov,2019-05-01\n7-Zip,23.01,Igor Pavlov,2023-08-10\nAdobe Flash Player,32.0.0.465,Adobe,2020-10-01\nPython 2.7.18,2.7.18,Python Software Foundation,2020-06-01\nLab Helper,,," } }),
  t(52, "sbom", "SBOM viewer", "Read a software bill of materials in CycloneDX or SPDX format.", "sbom cyclonedx spdx components licences dependencies", {
    timeoutMs: 15000, instructions: ["Paste a CycloneDX or SPDX JSON file, or choose one.", "Review components, licences and gaps."],
    limitations: ["Reads CycloneDX JSON and SPDX 2 JSON. XML, tag-value and SPDX 3 are not supported.", "Licence notes are a prompt for review, not legal advice.", "The dependency graph is drawn for up to 150 components."],
    fields: [area({ required: false, label: "SBOM JSON", rows: 12, maxLength: 5_000_000 }), file({ accept: ".json,.cdx,.spdx" }, 30)],
    example: { input: JSON.stringify({ bomFormat: "CycloneDX", specVersion: "1.5", version: 1, metadata: { timestamp: "2024-03-14T09:26:53Z", component: { "bom-ref": "app", type: "application", name: "demo-app", version: "1.0.0" } }, components: [{ "bom-ref": "a", type: "library", name: "sample-http", version: "2.1.0", purl: "pkg:npm/sample-http@2.1.0", licenses: [{ license: { id: "MIT" } }] }, { "bom-ref": "b", type: "library", name: "sample-parser", version: "0.9.1", purl: "pkg:npm/sample-parser@0.9.1", licenses: [{ license: { id: "GPL-3.0-only" } }] }, { "bom-ref": "c", type: "library", name: "sample-util" }], dependencies: [{ ref: "app", dependsOn: ["a", "c"] }, { ref: "a", dependsOn: ["b"] }] }, null, 2) } }),
  t(53, "dependency-advisories", "Dependency advisory viewer", "Turn npm audit, pip-audit or OSV output into a clear list.", "npm audit pip-audit osv vulnerability cve advisory", {
    instructions: ["Run npm audit --json, pip-audit -f json or osv-scanner --format json.", "Paste the output or choose the file."],
    limitations: ["Shows only what the scanner reported. It does not look anything up.", "pip-audit does not report severity, so it is shown as unknown."],
    fields: [area({ required: false, label: "Scanner output", rows: 12, maxLength: 5_000_000 }), file({ accept: ".json" }, 30)],
    example: { input: JSON.stringify({ auditReportVersion: 2, vulnerabilities: { "sample-parser": { name: "sample-parser", severity: "high", isDirect: false, via: [{ title: "Prototype pollution in sample-parser", url: "https://example.com/advisories/1", severity: "high", range: "<1.0.0", cvss: { score: 7.5 }, cwe: ["CWE-1321"] }], effects: ["sample-http"], range: "<1.0.0", fixAvailable: true }, "sample-http": { name: "sample-http", severity: "high", isDirect: true, via: ["sample-parser"], effects: [], range: "<=2.1.0", fixAvailable: { name: "sample-http", version: "3.0.0", isSemVerMajor: true } } }, metadata: { vulnerabilities: { high: 2, total: 2 } } }, null, 2) } }),
  t(54, "jwk", "JWK metadata viewer", "Read the details of a JSON Web Key or key set without showing secrets.", "jwk jwks key rsa ec thumbprint jose", {
    sensitive: true, instructions: ["Paste a JWK or a JWKS.", "Check for warnings about private keys."],
    limitations: ["Private values are detected but never shown.", "Does not check that the key works or who owns it.", "Up to 100 keys."],
    fields: [area({ label: "JWK or JWKS", rows: 10, maxLength: 500_000 })],
    example: { input: JSON.stringify({ keys: [{ kty: "EC", crv: "P-256", kid: "demo-1", use: "sig", alg: "ES256", x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" }, { kty: "oct", kid: "demo-2", alg: "HS256", k: "c3ludGhldGljLWRlbW8ta2V5" }] }, null, 2) } }),
  t(55, "file-extensions", "File extension reference", "Look up what a file extension is and whether it is risky to open.", "file extension type reference risk attachment", {
    instructions: ["Type an extension, a file name or a word such as archive.", "Leave it empty to list everything."],
    limitations: ["About 120 common types. An extension is only a label: use the file metadata viewer to check real contents."],
    fields: [{ id: "query", label: "Search", type: "text", placeholder: "lnk, report.docm or archive", maxLength: 255 }, toggle("risky", "Only show types that need care")], example: { query: "invoice.pdf.lnk" } }),
  t(56, "mime-inspector", "MIME type inspector", "Explain a MIME type and compare it with a file's real contents.", "mime content-type media type charset multipart", {
    live: false, instructions: ["Paste a Content-Type value, or choose a file.", "Use both to check that they agree."],
    limitations: ["File detection uses the first bytes and covers common formats only."],
    fields: [{ id: "input", label: "MIME type or Content-Type header", type: "text", mono: true, placeholder: "text/html; charset=utf-8", maxLength: 1000 }, file({ label: "File to compare (optional)" }, 100)],
    example: { input: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", file: { name: "report.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", base64: b64("%PDF-1.7\n% synthetic sample\n") } } }),
  t(57, "time-zones", "Time zone converter", "Convert a time between zones, with clock changes handled.", "time zone convert utc dst london bangkok meeting", {
    instructions: ["Enter a date and time.", "Choose the zone it is in.", "List the zones to convert to, one per line."],
    limitations: ["Uses the time zone rules built into your browser. Very recent rule changes may be missing."],
    fields: [{ id: "time", label: "Date and time", type: "text", required: true, placeholder: "2024-03-14 09:30", maxLength: 60 }, { id: "from", label: "From zone", type: "text", default: "Europe/London", maxLength: 64 }, { id: "to", label: "To zones", type: "textarea", default: "UTC\nEurope/London\nAmerica/New_York\nAsia/Bangkok\nAsia/Tokyo\nAustralia/Sydney", rows: 6, maxLength: 3000 }],
    example: { time: "2024-10-27 01:30", from: "Europe/London" } }),
  t(58, "redaction", "Data redaction", "Replace personal and secret data with consistent placeholders.", "redact anonymise mask pii secrets gdpr privacy", {
    sensitive: true, timeoutMs: 15000, instructions: ["Paste the text.", "Choose what to remove and add your own terms.", "Read the result carefully before sharing it."],
    limitations: ["Finds common patterns only. Names, addresses and unusual formats are missed unless you add them as custom terms.", "The same value always gets the same placeholder within one run, so links between lines remain visible.", "Only plain text is handled, not documents or images."],
    fields: [area({ label: "Text", rows: 12 }), toggle("emails", "Email addresses", true), toggle("ips", "IP and MAC addresses", true), toggle("tokens", "Keys, tokens and passwords", true), toggle("cards", "Payment card numbers", true), toggle("ukIds", "UK National Insurance and phone numbers", true), { id: "custom", label: "Custom terms", type: "textarea", rows: 3, maxLength: 20_000, help: "One per line. Upper and lower case are treated the same." }],
    example: { input: "alice@example.com signed in from 192.0.2.44.\nCard 4111 1111 1111 1111, NI number QQ 12 34 56 C.\nAuthorization: Bearer demo-token-000111222333\nLater alice@example.com phoned 020 7946 0958 about Project Heron.", custom: "Project Heron" } }),
  t(59, "evidence-organiser", "Security evidence organiser", "Build a manifest of evidence files with checksums and reference numbers.", "evidence chain custody manifest hash forensic export", {
    live: false, timeoutMs: 120000, instructions: ["Enter a case reference and choose the files.", "Run the tool.", "Save the CSV or JSON manifest with the evidence."],
    limitations: ["Creates a manifest only. The files are not copied, stored or changed.", "File times come from your device and can be altered.", "This supports a chain of custody but is not one by itself. Up to 500 files of 512 MiB each."],
    fields: [{ id: "case", label: "Case reference", type: "text", maxLength: 60, placeholder: "CASE-2024-001" }, { id: "prefix", label: "Evidence ID prefix", type: "text", default: "EV", maxLength: 12 }, { id: "start", label: "First number", type: "number", default: 1, min: 1, max: 99999, step: 1 }, { id: "collector", label: "Collected by (optional)", type: "text", maxLength: 100 }, file({ id: "files", label: "Evidence files", required: true, multiple: true }, 512)],
    example: { case: "CASE-2024-001", prefix: "EV", start: 1, files: [{ name: "auth.log", type: "text/plain", base64: b64("Mar 14 09:26:53 web-01 sshd[811]: Failed password for root from 192.0.2.44\n") }, { name: "notes.txt", type: "text/plain", base64: b64("Collected from web-01 at 10:00 UTC\n") }] } }),
  t(60, "config-compare", "Configuration comparison", "Compare two configuration files by setting instead of by line.", "config json yaml ini env diff compare drift settings", {
    sensitive: true, instructions: ["Paste both versions. The formats may differ.", "Leave the format on automatic unless it is wrong."],
    limitations: ["Lists are compared by position unless you ignore list order.", "Values whose names suggest a secret are hidden, but check the result before sharing it.", "Comments are ignored. Shows up to 2,000 differences."],
    fields: [select("format", "Format", [["auto", "Detect automatically"], ["json", "JSON"], ["yaml", "YAML"], ["ini", "INI or properties"], ["env", ".env"]]), area({ id: "left", label: "Before" }), area({ id: "right", label: "After" }), toggle("ignoreListOrder", "Ignore the order of lists"), toggle("hideSecrets", "Hide values that look secret", true)],
    example: { left: "{\"server\":{\"port\":8080,\"tls\":true},\"debug\":false,\"db_password\":\"example-one\",\"origins\":[\"https://example.com\"]}", right: "server:\n  port: 8443\n  tls: true\ndebug: true\ndb_password: example-two\norigins:\n  - https://example.com\n  - https://example.org\n" } }),
];
