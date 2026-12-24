import { describe, expect, it } from "vitest";
import { evaluate, lookupKeys, matchOs, matchSoftware, type AdvisoryProduct } from "../../src/lib/match";
import { compareVersions as c, key } from "../../src/lib/match/version";
const adv = (vendor: string, product: string, rows: any[], over: Partial<AdvisoryProduct> = {}): AdvisoryProduct => ({ cve_id: "CVE-2099-0001", source: "cve-cna", vendor, product, vkey: key(vendor), pkey: key(product), platforms: [], versions: { rows }, published_at: "2099-01-01", ...over });
const app = (name: string, version: string, publisher: string, source = "registry") => ({ name, version, publisher, source });
describe("version comparison", () => {
  it.each([["1.10", "1.9", 1], ["7.12.0", "7.12", 0], ["24.08", "24.8", 0], ["137.0.7151.68", "137.0.7151.7", 1], ["1.0.2k", "1.0.2", 1], ["2.0-rc1", "2.0", -1], ["24.08 (x64)", "24.08", 0], ["v18.2", "18.2", 0], ["10.0.22631.3880", "10.0.22631.4037", -1]])("%s against %s", (a, b, r) => expect(c(a, b)).toBe(r));
  it.each(["https://aka.ms/OfficeSecurityReleases", "n/a", "", "see notes", "*"])("refuses to guess at %s", (v) => expect(c("16.0", v)).toBeNull());
});
describe("affected ranges, as written in real CVE records", () => {
  it("treats Chrome's repeated version as everything before the fix", () => { const r = [{ version: "137.0.7151.68", lessThan: "137.0.7151.68", status: "affected" }]; expect(evaluate("136.0.1.1", r)).toMatchObject({ state: "affected", fixed: "137.0.7151.68" }); expect(evaluate("137.0.7151.68", r).state).toBe("unaffected"); });
  it("keeps separate release lines apart", () => { const r = [{ version: "unspecified", lessThan: "128.3.1", status: "affected" }, { version: "unspecified", lessThan: "115.16.1", status: "affected" }]; expect(evaluate("115.16.1", r).state).toBe("unaffected"); expect(evaluate("115.16.0", r)).toMatchObject({ state: "affected", fixed: "115.16.1", sure: true }); expect(evaluate("128.3.0", r)).toMatchObject({ fixed: "128.3.1" }); expect(evaluate("102.0", r)).toMatchObject({ state: "affected", sure: false }); });
  it("does not invent a fixed version when only the last affected one is published", () => expect(evaluate("24.003.20054", [{ version: "0", lessThanOrEqual: "24.003.20054", status: "affected" }])).toMatchObject({ state: "affected", fixed: null }));
  it("ignores records with no version information", () => expect(evaluate("6.0", [{ version: "n/a", status: "affected" }]).state).toBe("unaffected"));
  it("honours versions listed as safe", () => expect(evaluate("2.5", [{ version: "2.0", lessThan: "3.0", status: "affected" }, { version: "2.5", status: "unaffected" }]).state).toBe("unaffected"));
});
describe("software matching", () => {
  const seven = [adv("7-Zip", "7-Zip", [{ version: "24.08 (x64)", status: "affected" }])];
  it("confirms only on name, publisher and vendor range together", () => { expect(matchSoftware(app("7-Zip 24.08 (x64)", "24.08", "Igor Pavlov"), seven)[0]).toMatchObject({ confidence: "confirmed", fixed: null }); expect(matchSoftware(app("7-Zip 24.09 (x64)", "24.09", "Igor Pavlov"), seven)).toEqual([]); expect(matchSoftware(app("7-Zip 24.08 (x64)", "24.08", "Someone Else"), seven)).toEqual([]); });
  it("marks third-party ranges and uncurated products as potential", () => {
    const r = [{ version: "0", lessThan: "6.23", status: "affected" }];
    expect(matchSoftware(app("WinRAR 6.11 (64-bit)", "6.11.0", "win.rar GmbH"), [adv("rarlab", "winrar", r, { source: "cve-adp" })])[0]!.confidence).toBe("potential");
    expect(matchSoftware(app("Contoso Viewer 4.0", "4.0", "Contoso Ltd"), [adv("Contoso", "Contoso Viewer", [{ version: "0", lessThan: "5", status: "affected" }])])[0]).toMatchObject({ confidence: "potential", fixed: "5" });
  });
  it("does not match a same-named product from another vendor", () => expect(matchSoftware(app("Contoso Viewer", "4.0", "Contoso Ltd"), [adv("Fabrikam", "Contoso Viewer", [{ version: "0", lessThan: "5", status: "affected" }])])).toEqual([]));
  it("never compares Linux distribution packages with upstream versions", () => { expect(lookupKeys(app("openssl", "3.0.2-0ubuntu1", "Ubuntu", "dpkg"))).toEqual([]); expect(matchSoftware(app("7-Zip", "24.08", "Igor Pavlov", "dpkg"), seven)).toEqual([]); });
  it("reports an unusable range as potential, and only while it is recent", () => { const o = (d: string) => [adv("Microsoft", "Microsoft 365 Apps for Enterprise", [{ version: "16.0.1", lessThan: "https://aka.ms/OfficeSecurityReleases", status: "affected" }], { published_at: d })], a = app("Microsoft 365 Apps for enterprise - en-gb", "16.0.17328.20162", "Microsoft Corporation"), now = Date.parse("2026-06-01"); expect(matchSoftware(a, o("2026-05-20"), now)[0]).toMatchObject({ confidence: "potential", fixed: null }); expect(matchSoftware(a, o("2025-01-01"), now)).toEqual([]); });
});
describe("records that looked like matches but were not", () => {
  it("does not read Apple security update names as versions", () => { for (const lessThan of ["2020", "2021-005"]) expect(evaluate("26.7", [{ version: "unspecified", lessThan, status: "affected" }]).state).toBe("incomparable"); const mac = { platform: "macos", name: "macOS", build: "14.3", arch: "arm64", server: false }; expect(matchOs(mac, [adv("Apple", "macOS", [{ version: "unspecified", lessThan: "2021-005", status: "affected" }])])).toEqual([]); expect(matchOs(mac, [adv("Apple", "macOS", [{ version: "0", lessThan: "26.3", status: "affected" }])])[0]!.confidence).toBe("potential"); expect(matchOs(mac, [adv("Apple", "macOS", [{ version: "0", lessThan: "14.8.2", status: "affected" }, { version: "0", lessThan: "26.1", status: "affected" }])])[0]).toMatchObject({ confidence: "confirmed", fixed: "14.8.2" }); });
  it("reads Adobe's 2020 line as version 20", () => { const r = [adv("Adobe", "Acrobat Reader", [{ version: "unspecified", lessThanOrEqual: "2020.013.20074", status: "affected" }, { version: "unspecified", lessThanOrEqual: "None", status: "affected" }], { published_at: "2021-02-11" })], a = (v: string) => app("Adobe Acrobat (64-bit)", v, "Adobe"); expect(matchSoftware(a("25.001.20432"), r, Date.parse("2026-01-01"))).toEqual([]); expect(matchSoftware(a("20.013.20064"), r)[0]!.confidence).toBe("confirmed"); });
});
describe("Windows matching", () => {
  const os = { platform: "windows", name: "Windows 11 Pro", build: "10.0.22631.3737", arch: "amd64", server: false }, row = (p: string, hi: string, lo = "10.0.22631.0", platforms = ["x64-based Systems"]) => adv("Microsoft", p, [{ version: lo, lessThan: hi, status: "affected" }], { platforms });
  it("does not accuse a hotpatched computer", () => {
    const usual = row("Windows 11 Version 23H2", "10.0.22631.4000"), hot = { ...usual, source: "msrc", versions: { rows: [{ version: "10.0.22631.0", lessThan: "10.0.22631.3900", status: "affected", hotpatch: true }] } }, at = (build: string) => matchOs({ ...os, build }, [usual, hot]);
    expect(at("10.0.22631.3900")).toEqual([]); expect(at("10.0.22631.4000")).toEqual([]); // either fix is enough
    expect(at("10.0.22631.3800")[0]).toMatchObject({ confidence: "confirmed", fixed: "10.0.22631.4000" });
    expect(at("10.0.22631.3950")).toMatchObject([{ confidence: "potential", fixed: "10.0.22631.4000" }]);
    expect(matchOs({ ...os, build: "10.0.22631.3950" }, [usual, hot, { ...row("Windows 11 Version 23H2", "10.0.22631.3950"), source: "msrc", cve_id: "CVE-2099-7777" }])[0]!.confidence).toBe("confirmed"); // a known ordinary build cannot be a hotpatch
    const server = { ...hot, product: "Windows Server 2025", versions: { rows: [{ version: "10.0.22631.0", lessThan: "10.0.22631.100", status: "affected" }] } }; expect(matchOs({ ...os, build: "10.0.22631.3800" }, [usual, server])[0]!.confidence).toBe("confirmed"); // a server's fix says nothing about a laptop
  });
  it("confirms against the exact build and names the fixed build", () => expect(matchOs(os, [row("Windows 11 Version 23H2", "10.0.22631.3880")])[0]).toMatchObject({ confidence: "confirmed", fixed: "10.0.22631.3880", softwareKey: "os" }));
  it("ignores other builds, servers, processor types and patched systems", () => { expect(matchOs(os, [row("Windows 10 Version 22H2", "10.0.19045.4651", "10.0.0"), row("Windows 11 Version 24H2", "10.0.26100.1000", "10.0.0"), row("Windows Server 2022, 23H2 Edition", "10.0.22631.9999"), row("Windows 11 Version 23H2", "10.0.22631.3880", "10.0.22631.0", ["ARM64-based Systems"])])).toEqual([]); expect(matchOs({ ...os, build: "10.0.22631.3880" }, [row("Windows 11 Version 23H2", "10.0.22631.3880")])).toEqual([]); });
});
