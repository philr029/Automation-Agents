import type { ToolMeta } from "../types";
import { area, maker, select, toggle } from "./shared";
const t = maker("developer");
const indent = select("indent", "Indentation", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"], ["min", "Minified"]]);
export const developer: ToolMeta[] = [
  t(11, "json-formatter", "JSON formatter and validator", "Check JSON, find the exact position of an error and tidy the layout.", "json format validate lint pretty minify", {
    instructions: ["Paste JSON.", "If it is invalid, go to the line and column shown.", "Copy the formatted result."],
    limitations: ["Strict JSON only: comments and trailing commas are errors.", "Up to 1,000 levels of nesting."],
    fields: [indent, toggle("sort", "Sort property names"), area({ rows: 12 })],
    example: { input: "{\"name\":\"blackforge\",\"ports\":[443,8443],\"tls\":{\"min\":\"1.2\",\"hsts\":true},\"serial\":12345678901234567890}" } }),
  t(12, "xml-formatter", "XML formatter and validator", "Check that XML is well formed and tidy the layout.", "xml format validate wellformed xxe", {
    instructions: ["Paste XML.", "Fix any error at the line and column shown.", "Copy the formatted result."],
    limitations: ["Checks that the document is well formed. It does not validate against a DTD or schema.", "Entities declared in a DOCTYPE are deliberately never expanded or loaded."],
    fields: [select("indent", "Indentation", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"], ["min", "Minified"]]), area({ rows: 12 })],
    example: { input: "<?xml version=\"1.0\"?><inventory><host id=\"1\"><name>web-01</name><ip>192.0.2.10</ip></host><!-- lab --><host id=\"2\"><name>db-01</name></host></inventory>" } }),
  t(13, "yaml-validator", "YAML validator", "Check YAML, spot values that parsers read differently, and view it as JSON.", "yaml yml validate lint kubernetes", {
    instructions: ["Paste one or more YAML documents.", "Review errors and warnings.", "Compare the JSON view with what you intended."],
    limitations: ["Follows YAML 1.2. Checks syntax only, not Kubernetes, Compose or other schemas.", "Custom tags are kept as plain values. At most 50 documents are shown."],
    fields: [area({ rows: 12, maxLength: 1_000_000 })],
    example: { input: "service: web\nreplicas: 3\ncountry: NO\nversion: 1.10\nports:\n  - 443\n  - 8443\nlimits: {cpu: 500m, memory: 256Mi}\n" } }),
  t(14, "regex-tester", "Regex tester", "Test a JavaScript regular expression against sample text.", "regex regexp pattern match replace", {
    instructions: ["Enter a pattern without surrounding slashes.", "Add flags such as g, i or m.", "Paste sample text. Optionally add a replacement."],
    limitations: ["Uses the JavaScript regex engine; other languages differ slightly.", "Stops after 2 seconds, which usually means the pattern backtracks badly and could be a denial-of-service risk.", "Lists up to 1,000 matches."],
    timeoutMs: 2000,
    fields: [{ id: "pattern", label: "Pattern", type: "text", required: true, mono: true, maxLength: 5000 }, { id: "flags", label: "Flags", type: "text", default: "g", mono: true, maxLength: 8, help: "Any of d g i m s u v y." }, { id: "replacement", label: "Replacement (optional)", type: "text", mono: true, maxLength: 5000, help: "Use $1 or $<name> for groups." }, area({ label: "Sample text", maxLength: 500_000 })],
    example: { pattern: "(?<user>\\w+) from (?<ip>\\d{1,3}(?:\\.\\d{1,3}){3})", flags: "g", replacement: "$<user> from [ip]", input: "Failed password for root from 192.0.2.44 port 50212\nAccepted key for alice from 198.51.100.9 port 40022" } }),
  t(15, "timestamp", "Unix timestamp converter", "Convert Unix, Windows and written dates into each other.", "unix epoch timestamp date filetime time", {
    instructions: ["Enter a number or a date such as 2024-03-31T01:30:00Z.", "Choose the unit if automatic detection is wrong.", "Choose a time zone for the local view."],
    limitations: ["Written dates without a time zone are read as being in the chosen time zone.", "Automatic detection works from the size of the number, so very old or far-future values may need a manual unit.", "Results are rounded down to the millisecond."],
    fields: [{ id: "input", label: "Timestamp or date", type: "text", required: true, mono: true, maxLength: 100 }, select("unit", "Unit", [["auto", "Detect automatically"], ["s", "Seconds"], ["ms", "Milliseconds"], ["us", "Microseconds"], ["ns", "Nanoseconds"], ["filetime", "Windows FILETIME"]]), { id: "zone", label: "Time zone", type: "text", default: "Europe/London", maxLength: 64 }],
    example: { input: "1700000000", unit: "auto", zone: "Europe/London" } }),
  t(16, "uuid", "UUID generator", "Generate random (v4) or time-ordered (v7) unique identifiers.", "uuid guid v4 v7 identifier random", {
    instructions: ["Choose a version.", "Set how many you need.", "Run the tool."],
    limitations: ["Version 7 identifiers reveal when they were created.", "UUIDs are identifiers, not passwords or access tokens."], live: false,
    fields: [select("version", "Version", [["4", "Version 4 (random)"], ["7", "Version 7 (time-ordered)"]]), { id: "count", label: "How many", type: "number", default: 5, min: 1, max: 1000, step: 1 }, toggle("upper", "Upper case")],
    example: { version: "7", count: 5 } }),
  t(17, "text-compare", "Text comparison", "Compare two texts line by line.", "diff compare text changes", {
    instructions: ["Paste the original on the left and the changed text on the right.", "Ignore case or spacing if they do not matter."],
    limitations: ["Very different texts over about 20,000 lines may be too large to compare."], timeoutMs: 15000,
    fields: [area({ id: "left", label: "Original" }), area({ id: "right", label: "Changed" }), toggle("ignoreCase", "Ignore upper and lower case"), toggle("ignoreSpace", "Ignore spacing"), toggle("context", "Only show changes with 3 lines around them")],
    example: { left: "PermitRootLogin yes\nPasswordAuthentication yes\nX11Forwarding no\n", right: "PermitRootLogin no\nPasswordAuthentication no\nX11Forwarding no\nMaxAuthTries 3\n" } }),
  t(18, "markdown", "Markdown previewer", "Preview Markdown and review its headings and links.", "markdown preview md readme", {
    instructions: ["Paste Markdown.", "Read the preview, outline and link list."],
    limitations: ["The preview is cleaned before display, so embedded HTML or scripts may not appear.", "Links are listed but not checked."],
    fields: [area({ rows: 14, maxLength: 500_000 })],
    example: { input: "# Incident summary\n\n**Status:** contained\n\n## Timeline\n\n1. Alert raised\n2. Host isolated\n\n| Host | Address |\n| --- | --- |\n| web-01 | 192.0.2.10 |\n\nSee the [runbook](https://example.com/runbook).\n" } }),
  t(19, "sql-formatter", "SQL formatter", "Lay out SQL so it is easier to read and review.", "sql format query database", {
    instructions: ["Choose the database type.", "Paste SQL.", "Copy the formatted result."],
    limitations: ["Only changes layout and keyword case. It does not run or check the query.", "Unusual vendor syntax may not be recognised."],
    fields: [select("dialect", "Database", [["sql", "Standard SQL"], ["postgresql", "PostgreSQL"], ["mysql", "MySQL"], ["mariadb", "MariaDB"], ["sqlite", "SQLite"], ["transactsql", "SQL Server"], ["plsql", "Oracle PL/SQL"], ["bigquery", "BigQuery"], ["snowflake", "Snowflake"]]), select("keywords", "Keywords", [["upper", "Upper case"], ["lower", "Lower case"], ["preserve", "Leave as written"]]), select("indent", "Indentation", [["2", "2 spaces"], ["4", "4 spaces"], ["tab", "Tab"]]), area({ maxLength: 200_000 })],
    example: { dialect: "postgresql", input: "select u.id,u.email,count(l.id) as failures from users u left join logins l on l.user_id=u.id and l.ok=false where u.active=true group by u.id,u.email having count(l.id)>5 order by failures desc limit 20" } }),
  t(20, "http-status", "HTTP status reference", "Look up HTTP status codes and what they mean in a log.", "http status code 404 500 redirect", {
    instructions: ["Type a code, a class such as 4xx, or a word.", "Leave it empty to list everything."],
    limitations: ["Lists standard codes. Servers and CDNs also use their own, such as 499 or 520."],
    fields: [{ id: "query", label: "Search", type: "text", placeholder: "404, 5xx or redirect", maxLength: 100 }], example: { query: "4xx" } }),
];
