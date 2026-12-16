import { test as base, expect } from "@playwright/test";

/**
 * Fails any test whose page logs a console error or a CSP violation. This is
 * the production-CSP check: a blocked script or style shows up here.
 */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") problems.push(m.text());
      });
      page.on("pageerror", (e) => problems.push(String(e)));
      await use(problems);
      expect(problems, "console errors or CSP violations").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
