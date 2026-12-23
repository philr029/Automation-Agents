import type { ToolMeta } from "../types";
import { area, maker, select, toggle } from "./shared";
const t = maker("encoding");
export const encoding: ToolMeta[] = [
  t(1, "base64", "Base64 encoder and decoder", "Convert text to Base64 and back, including the URL-safe alphabet.", "base64 encode decode base64url", {
    instructions: ["Choose encode or decode.", "Paste the text.", "Copy the result."],
    limitations: ["Base64 is an encoding, not encryption. Anyone can reverse it.", "Decoded data that is not text is shown as a hexadecimal dump of the first 512 bytes."],
    fields: [select("mode", "Direction", [["encode", "Text to Base64"], ["decode", "Base64 to text"]]), select("variant", "Alphabet", [["standard", "Standard (+ and /)"], ["url", "URL-safe (- and _)"]], "standard", { showWhen: { field: "mode", in: ["encode"] }, help: "Decoding accepts both." }), { ...toggle("padding", "Add = padding", true), showWhen: { field: "mode", in: ["encode"] } }, area()],
    example: { mode: "decode", input: "QkxBQ0tGT1JHRSDigJQgaW50ZWxsaWdlbmNlLCBpbnZlc3RpZ2F0aW9uLCBkZWZlbmNl" } }),
  t(2, "url-encode", "URL encoder and decoder", "Percent-encode or decode text and break a web address into its parts.", "url percent uri query encode decode", {
    instructions: ["Choose encode or decode.", "Pick what kind of text it is.", "Paste the text. Addresses are also split into parts."],
    limitations: ["The address is never opened or checked for safety."],
    fields: [select("mode", "Direction", [["encode", "Encode"], ["decode", "Decode"]]), select("scope", "Kind of text", [["component", "One value (component)"], ["uri", "Whole address"], ["form", "Form data (spaces as +)"]]), area({ rows: 5 })],
    example: { mode: "decode", scope: "component", input: "https://example.com/search?q=caf%C3%A9%20menu&next=https%3A%2F%2Fexample.org%2Flogin" } }),
  t(3, "html-entities", "HTML entity converter", "Escape text for HTML or turn entities back into characters.", "html entity escape unescape", {
    instructions: ["Choose encode or decode.", "Paste the text."],
    limitations: ["Knows the 252 named entities of HTML 4 plus &apos;. Rarer HTML 5 names are left unchanged and listed.", "Escaping for HTML text is not enough inside scripts, styles or unquoted attributes."],
    fields: [select("mode", "Direction", [["encode", "Text to entities"], ["decode", "Entities to text"]]), { ...toggle("nonAscii", "Also encode characters outside ASCII"), showWhen: { field: "mode", in: ["encode"] } }, area()],
    example: { mode: "encode", nonAscii: true, input: "<a href=\"https://example.com/?a=1&b=2\">Café – 5 € off</a>" } }),
  t(4, "unicode-inspector", "Unicode inspector", "List every character in a text and flag hidden, direction-changing and look-alike characters.", "unicode homoglyph zero-width bidi confusable invisible trojan", {
    instructions: ["Paste suspicious text, a domain or source code.", "Read the findings.", "Copy the cleaned text if needed."],
    limitations: ["Look-alike detection covers common Cyrillic, Greek and full-width letters, not the complete Unicode confusables list.", "The character table shows the first 2,000 characters."],
    fields: [area({ rows: 5 })], example: { input: "Sign in at ex\u0430mple.com\u200B \u202Etxt.exe" } }),
  t(5, "hex", "Hex converter", "Convert text to hexadecimal bytes and back.", "hex hexadecimal bytes dump", {
    instructions: ["Choose a direction.", "Paste text or hexadecimal. Spaces, colons, 0x and \\x are accepted."],
    fields: [select("mode", "Direction", [["encode", "Text to hex"], ["decode", "Hex to text"]]), select("separator", "Separator", [["space", "Space"], ["none", "None"], ["colon", "Colon"], ["0x", "0x prefix"]], "space", { showWhen: { field: "mode", in: ["encode"] } }), { ...toggle("upper", "Upper case"), showWhen: { field: "mode", in: ["encode"] } }, area({ maxLength: 500_000 })],
    example: { mode: "decode", input: "42 4c 41 43 4b 46 4f 52 47 45" } }),
  t(6, "binary", "Binary converter", "Convert text or whole numbers to binary and back.", "binary bits base2 number", {
    instructions: ["Choose a direction.", "Paste the value."],
    limitations: ["Numbers are whole and unsigned, up to 10,000 digits."],
    fields: [select("mode", "Direction", [["text-bin", "Text to binary"], ["bin-text", "Binary to text"], ["dec-bin", "Decimal number to binary"], ["bin-dec", "Binary to decimal number"]]), area({ rows: 5, maxLength: 200_000 })],
    example: { mode: "text-bin", input: "Forge" } }),
  t(7, "ascii", "ASCII converter", "Convert text to ASCII codes and back.", "ascii codes decimal octal characters", {
    instructions: ["Choose a direction and number base.", "Paste text, or codes separated by spaces or commas."],
    limitations: ["ASCII has 128 characters. Anything else is reported rather than guessed."],
    fields: [select("mode", "Direction", [["encode", "Text to codes"], ["decode", "Codes to text"]]), select("base", "Number base", [["10", "Decimal"], ["16", "Hexadecimal"], ["8", "Octal"]]), area({ rows: 5, maxLength: 200_000 })],
    example: { mode: "encode", base: "10", input: "Hello, SOC\n" } }),
  t(8, "colour", "RGB and HEX colour converter", "Convert between HEX, RGB and HSL and check text contrast.", "color colour rgb hex hsl contrast wcag accessibility", {
    instructions: ["Enter a colour such as #00D9FF, rgb(0, 217, 255), 0,217,255 or hsl(189, 100%, 50%)."],
    limitations: ["Transparency is reported but ignored in contrast figures.", "CSS colour names are not supported."],
    fields: [{ id: "input", label: "Colour", type: "text", required: true, placeholder: "#00D9FF", maxLength: 100 }], example: { input: "#00D9FF" } }),
  t(9, "csv-to-json", "CSV to JSON converter", "Turn a CSV table into JSON records.", "csv json convert table", {
    instructions: ["Paste CSV.", "Leave the delimiter on automatic unless the result looks wrong."],
    limitations: ["Up to 50,000 rows.", "Number conversion skips values with leading zeros or too many digits so nothing is lost."],
    fields: [select("delimiter", "Delimiter", [["auto", "Detect automatically"], [",", "Comma"], [";", "Semicolon"], ["\t", "Tab"], ["|", "Pipe"]]), toggle("header", "First row has headings", true), toggle("types", "Convert numbers, true, false and empty cells", true), area()],
    example: { input: "host,address,owner,critical\nweb-01,192.0.2.10,\"Ops, UK\",true\ndb-01,192.0.2.20,\"Data \"\"core\"\" team\",true\nkiosk,198.51.100.7,,false" } }),
  t(10, "json-to-csv", "JSON to CSV converter", "Turn JSON records into a CSV table that is safe to open in a spreadsheet.", "json csv export formula injection", {
    instructions: ["Paste a JSON array of objects.", "Keep formula protection on if the file will be opened in Excel or similar."],
    limitations: ["Nested objects become dotted columns. Arrays are written as JSON text.", "Formula protection adds a leading apostrophe to risky text, which changes those cells."],
    fields: [select("delimiter", "Delimiter", [[",", "Comma"], [";", "Semicolon"], ["\t", "Tab"]]), { ...toggle("neutralise", "Protect against spreadsheet formulas", true), help: "Text starting with =, +, - or @ gets a leading apostrophe." }, area()],
    example: { input: "[{\"name\":\"web-01\",\"net\":{\"ip\":\"192.0.2.10\"},\"note\":\"ok\"},{\"name\":\"db-01\",\"net\":{\"ip\":\"192.0.2.20\"},\"note\":\"=HYPERLINK(\\\"https://example.com\\\")\"}]" } }),
];
