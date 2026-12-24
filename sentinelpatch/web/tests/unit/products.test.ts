import { expect, test } from "vitest";
import { osLabel, productName } from "@/lib/format";
import { byProduct } from "@/lib/reports";
test("a product name drops its own version and nothing else", () => {
  expect(productName("7-Zip 24.08 (x64)", "24.08")).toBe("7-Zip");
  expect(productName("Mozilla Firefox (x64 en-GB)", "121.0")).toBe("Mozilla Firefox");
  expect(productName("Windows 11 Pro", "22631.2861")).toBe("Windows 11 Pro");
  expect(productName("Google Chrome", "120.0")).toBe("Google Chrome");
  expect(productName("24.08", "24.08")).toBe("24.08");
});
test("one product is one row, with the highest fixed version compared as a version", () => {
  const r = (name: string, v: string, fixed: string | null, device_id: string, cve_id: string) => ({ name, v, fixed, device_id, cve_id });
  expect(byProduct([r("7-Zip 9.20", "9.20", "9.38", "a", "CVE-1"), r("7-Zip 24.08 (x64)", "24.08", "24.09", "b", "CVE-2"), r("7-Zip 24.08 (x64)", "24.08", null, "a", "CVE-2"), r("Zoom", "5", "6", "a", "CVE-3")])).toEqual([
    { name: "7-Zip", fixed: "24.09", devices: 2, cves: 2 }, { name: "Zoom", fixed: "6", devices: 1, cves: 1 }]);
});
test("a system version is not said twice", () => { expect(osLabel("macOS 26.7.3", "26.7.3")).toBe("macOS 26.7.3"); expect(osLabel("Windows 11 Pro", "22631.1")).toBe("Windows 11 Pro 22631.1"); expect(osLabel(null, null)).toBe("System not reported"); });
