/**
 * Brand configuration: the single place product naming and logo files are set.
 *
 * LOGO STATUS: no official PR AI logo files were supplied with the repository, so `public/brand/`
 * holds the same plain typeset placeholder wordmark used by PR AI — WealthOS. Replace the files
 * listed in public/brand/README.md, keeping the file names; nothing else needs to change.
 */
export const brand = {
  parent: "PR AI",
  product: "Dynamics Automation Suite",
  full: "PR AI — Dynamics Automation Suite",
  /** The lead reconciliation module keeps the name it was built under. */
  leadModule: "LeadFlow",
  /** Name under the icon once installed (kept short: home screens truncate at about 12 characters). */
  appShortName: "PR AI Suite",
  description: "Lead automation, reconciliation and AI workflow platform for Dynamics 365 (internal).",
  logo: { light: "/brand/logo-light.svg", dark: "/brand/logo-dark.svg", mark: "/brand/mark.svg", width: 56, height: 28 },
  themeColor: { light: "#f5f5f7", dark: "#000000" },
  themeCookie: "prai-theme",
} as const;
export type ThemeChoice = "system" | "light" | "dark";
