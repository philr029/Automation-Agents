/**
 * Brand configuration. The single place product naming and logo files are set.
 *
 * LOGO STATUS: no official PR AI logo files were supplied with the repository,
 * so `public/brand/` holds a plain typeset placeholder wordmark. To apply the
 * real brand, replace the files listed in public/brand/README.md keeping the
 * same file names. Nothing else needs to change. Do not restyle supplied
 * assets: the <Logo> component renders them at their natural proportions.
 */
export const brand = {
  parent: "PR AI",
  product: "WealthOS",
  full: "PR AI — WealthOS",
  tagline: "Your money. Your future. Your intelligence.",
  description: "A private financial command centre for investments, savings, pensions, spending and long-term wealth.",
  logo: {
    light: "/brand/logo-light.svg",
    dark: "/brand/logo-dark.svg",
    mark: "/brand/mark.svg",
    /** Natural size of the logo files, used to preserve proportions. */
    width: 148,
    height: 28,
  },
  themeColor: { light: "#f5f5f7", dark: "#000000" },
} as const;
