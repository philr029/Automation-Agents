/**
 * UK tax rules, one entry per tax year. THIS FILE IS DATA, NOT LOGIC.
 *
 * Rules for maintaining it:
 *  - Never edit a figure without a GOV.UK / HMRC / legislation.gov.uk source.
 *  - Every rule carries its source URL, a verification date and HOW it was
 *    verified. The UI shows all three next to the figure.
 *  - `page`     = the figure was read on the source page itself.
 *    `search`   = the figure appeared in a search extract attributed to that
 *                 page, but the page itself was not opened.
 *    `unverified` = carried forward from an earlier year, not re-checked.
 *  - Add a new year by copying the latest one and re-verifying every line.
 *  - Figures cover England, Wales and Northern Ireland. Scottish income tax
 *    bands differ and are not modelled.
 *
 * Verification note for the entries below: on 16 Dec 2026 www.gov.uk was not
 * reachable from the build environment, so nothing could be read on the page.
 * Figures marked `search` were confirmed via gov.uk-restricted web search.
 * Re-verify against the linked pages before relying on them.
 */

export type VerificationMethod = "page" | "search" | "unverified";

export interface Sourced<T> {
  value: T;
  source: string;
  verifiedOn: string;
  method: VerificationMethod;
  note?: string;
}

export interface TaxBand {
  /** Upper limit of TAXABLE income (after allowances) for this band; null = no limit. */
  upTo: number | null;
  ratePct: number;
  name: string;
}

export interface TaxYearRules {
  taxYear: string;
  label: string;
  status: "past" | "current" | "announced";
  incomeTax: Sourced<{
    personalAllowance: number;
    taperThreshold: number;
    /** £1 of allowance lost per this many £ of income above the threshold. */
    taperPerPounds: number;
    bands: TaxBand[];
  }>;
  nationalInsurance: Sourced<{
    primaryThreshold: number;
    upperEarningsLimit: number;
    mainRatePct: number;
    upperRatePct: number;
  }>;
  isa: Sourced<{ overallLimit: number; lifetimeIsaLimit: number; lifetimeIsaBonusPct: number; juniorIsaLimit: number }>;
  pension: Sourced<{
    annualAllowance: number;
    moneyPurchaseAnnualAllowance: number;
    taperThresholdIncome: number;
    taperAdjustedIncome: number;
    taperMinimumAllowance: number;
    lumpSumAllowance: number;
  }>;
  autoEnrolment: Sourced<{
    earningsTrigger: number;
    qualifyingLower: number;
    qualifyingUpper: number;
    minTotalPct: number;
    minEmployerPct: number;
  }>;
  statePension: Sourced<{ fullNewWeekly: number }>;
  capitalGains: Sourced<{ annualExemptAmount: number; basicRatePct: number; higherRatePct: number }>;
  dividends: Sourced<{ allowance: number; ordinaryPct: number; upperPct: number; additionalPct: number }>;
  savings: Sourced<{
    psaBasic: number;
    psaHigher: number;
    psaAdditional: number;
    startingRateBand: number;
    basicPct: number;
    higherPct: number;
    additionalPct: number;
  }>;
}

const V = "2026-12-16";
const RATES = "https://www.gov.uk/government/publications/rates-and-allowances-income-tax/income-tax-rates-and-allowances-current-and-past";
const PENSION_RATES = "https://www.gov.uk/government/publications/rates-and-allowances-pension-schemes/pension-schemes-rates";
const ANNEX_A_2026 =
  "https://www.gov.uk/government/publications/budget-2026-overview-of-tax-legislation-and-rates-ootlar/annex-a-rates-and-allowances";
const SAVINGS = "https://www.gov.uk/apply-tax-free-interest-on-savings/how-much-is-tax-free";
const CGT = "https://www.gov.uk/guidance/capital-gains-tax-rates-and-allowances";

const standardBands: TaxBand[] = [
  { name: "Basic rate", upTo: 37_700, ratePct: 20 },
  { name: "Higher rate", upTo: 125_140, ratePct: 40 },
  { name: "Additional rate", upTo: null, ratePct: 45 },
];

export const TAX_YEARS: TaxYearRules[] = [
  {
    taxYear: "2025-26",
    label: "2025 to 2026",
    status: "past",
    incomeTax: {
      value: { personalAllowance: 12_570, taperThreshold: 100_000, taperPerPounds: 2, bands: standardBands },
      source: RATES,
      verifiedOn: V,
      method: "search",
    },
    nationalInsurance: {
      value: { primaryThreshold: 12_570, upperEarningsLimit: 50_270, mainRatePct: 8, upperRatePct: 2 },
      source: "https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2025-to-2026",
      verifiedOn: V,
      method: "search",
      note: "Employee Class 1, category A.",
    },
    isa: {
      value: { overallLimit: 20_000, lifetimeIsaLimit: 4_000, lifetimeIsaBonusPct: 25, juniorIsaLimit: 9_000 },
      source: "https://www.gov.uk/individual-savings-accounts",
      verifiedOn: V,
      method: "search",
      note: "Lifetime ISA figures for this year were not separately confirmed.",
    },
    pension: {
      value: {
        annualAllowance: 60_000,
        moneyPurchaseAnnualAllowance: 10_000,
        taperThresholdIncome: 200_000,
        taperAdjustedIncome: 260_000,
        taperMinimumAllowance: 10_000,
        lumpSumAllowance: 268_275,
      },
      source: PENSION_RATES,
      verifiedOn: V,
      method: "search",
      note: "Taper thresholds for this year were not separately confirmed.",
    },
    autoEnrolment: {
      value: { earningsTrigger: 10_000, qualifyingLower: 6_240, qualifyingUpper: 50_270, minTotalPct: 8, minEmployerPct: 3 },
      source: "https://www.gov.uk/workplace-pensions/what-you-your-employer-and-the-government-pay",
      verifiedOn: V,
      method: "unverified",
      note: "Carried from the 2026 to 2027 review, which says the band 'continues to be set at' these values.",
    },
    statePension: {
      value: { fullNewWeekly: 230.25 },
      source: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2026-to-2027/proposed-benefit-and-pension-rates-2026-to-2027",
      verifiedOn: V,
      method: "search",
    },
    capitalGains: {
      value: { annualExemptAmount: 3_000, basicRatePct: 18, higherRatePct: 24 },
      source: CGT,
      verifiedOn: V,
      method: "search",
      note: "Rates for this year were not separately confirmed; 18%/24% has applied to shares since 30 October 2024.",
    },
    dividends: {
      value: { allowance: 500, ordinaryPct: 8.75, upperPct: 33.75, additionalPct: 39.35 },
      source: RATES,
      verifiedOn: V,
      method: "search",
    },
    savings: {
      value: { psaBasic: 1_000, psaHigher: 500, psaAdditional: 0, startingRateBand: 5_000, basicPct: 20, higherPct: 40, additionalPct: 45 },
      source: SAVINGS,
      verifiedOn: V,
      method: "unverified",
      note: "Seen on the current page only, not for this specific year.",
    },
  },
  {
    taxYear: "2026-27",
    label: "2026 to 2027",
    status: "current",
    incomeTax: {
      value: { personalAllowance: 12_570, taperThreshold: 100_000, taperPerPounds: 2, bands: standardBands },
      source: "https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027",
      verifiedOn: V,
      method: "search",
    },
    nationalInsurance: {
      value: { primaryThreshold: 12_570, upperEarningsLimit: 50_270, mainRatePct: 8, upperRatePct: 2 },
      source: "https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027",
      verifiedOn: V,
      method: "search",
      note: "Employee Class 1, category A.",
    },
    isa: {
      value: { overallLimit: 20_000, lifetimeIsaLimit: 4_000, lifetimeIsaBonusPct: 25, juniorIsaLimit: 9_000 },
      source: "https://www.gov.uk/individual-savings-accounts",
      verifiedOn: V,
      method: "search",
      note: "The Lifetime ISA limit counts towards the overall limit. Open between 18 and 39; pay in until 50.",
    },
    pension: {
      value: {
        annualAllowance: 60_000,
        moneyPurchaseAnnualAllowance: 10_000,
        taperThresholdIncome: 200_000,
        taperAdjustedIncome: 260_000,
        taperMinimumAllowance: 10_000,
        lumpSumAllowance: 268_275,
      },
      source: PENSION_RATES,
      verifiedOn: V,
      method: "search",
    },
    autoEnrolment: {
      value: { earningsTrigger: 10_000, qualifyingLower: 6_240, qualifyingUpper: 50_270, minTotalPct: 8, minEmployerPct: 3 },
      source:
        "https://www.gov.uk/government/publications/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-202627/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-202627",
      verifiedOn: V,
      method: "search",
    },
    statePension: {
      value: { fullNewWeekly: 241.3 },
      source: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2026-to-2027/proposed-benefit-and-pension-rates-2026-to-2027",
      verifiedOn: V,
      method: "search",
    },
    capitalGains: {
      value: { annualExemptAmount: 3_000, basicRatePct: 18, higherRatePct: 24 },
      source: CGT,
      verifiedOn: V,
      method: "search",
    },
    dividends: {
      value: { allowance: 500, ordinaryPct: 10.75, upperPct: 35.75, additionalPct: 39.35 },
      source: "https://www.gov.uk/tax-on-dividends",
      verifiedOn: V,
      method: "search",
      note: "Ordinary and upper rates rose by 2 points from 6 April 2026.",
    },
    savings: {
      value: { psaBasic: 1_000, psaHigher: 500, psaAdditional: 0, startingRateBand: 5_000, basicPct: 20, higherPct: 40, additionalPct: 45 },
      source: SAVINGS,
      verifiedOn: V,
      method: "search",
    },
  },
  {
    taxYear: "2027-28",
    label: "2027 to 2028",
    status: "announced",
    incomeTax: {
      value: { personalAllowance: 12_570, taperThreshold: 100_000, taperPerPounds: 2, bands: standardBands },
      source: ANNEX_A_2026,
      verifiedOn: V,
      method: "search",
      note: "Thresholds are frozen until 5 April 2031.",
    },
    nationalInsurance: {
      value: { primaryThreshold: 12_570, upperEarningsLimit: 50_270, mainRatePct: 8, upperRatePct: 2 },
      source: ANNEX_A_2026,
      verifiedOn: V,
      method: "search",
      note: "Subject to secondary legislation expected in early 2027.",
    },
    isa: {
      value: { overallLimit: 20_000, lifetimeIsaLimit: 4_000, lifetimeIsaBonusPct: 25, juniorIsaLimit: 9_000 },
      source: "https://www.gov.uk/government/publications/tax-free-savings-newsletter-24/tax-free-savings-newsletter-24-october-2026",
      verifiedOn: V,
      method: "search",
      note: "The planned £12,000 cash ISA cap from April 2027 was reported as cancelled at Budget 2026. Confirm before relying on it.",
    },
    pension: {
      value: {
        annualAllowance: 60_000,
        moneyPurchaseAnnualAllowance: 10_000,
        taperThresholdIncome: 200_000,
        taperAdjustedIncome: 260_000,
        taperMinimumAllowance: 10_000,
        lumpSumAllowance: 268_275,
      },
      source: ANNEX_A_2026,
      verifiedOn: V,
      method: "unverified",
      note: "Annual allowance and MPAA not confirmed for this year; no change was found.",
    },
    autoEnrolment: {
      value: { earningsTrigger: 10_000, qualifyingLower: 6_240, qualifyingUpper: 50_270, minTotalPct: 8, minEmployerPct: 3 },
      source:
        "https://www.gov.uk/government/publications/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-2027-to-2028/review-of-the-automatic-enrolment-earnings-trigger-and-qualifying-earnings-band-for-2027-to-2028",
      verifiedOn: V,
      method: "search",
    },
    statePension: {
      value: { fullNewWeekly: 250.7 },
      source: "https://www.gov.uk/government/publications/benefit-and-pension-rates-2027-to-2028/proposed-benefit-and-pension-rates-2027-to-2028",
      verifiedOn: V,
      method: "search",
      note: "Proposed rate.",
    },
    capitalGains: {
      value: { annualExemptAmount: 3_000, basicRatePct: 18, higherRatePct: 24 },
      source: ANNEX_A_2026,
      verifiedOn: V,
      method: "unverified",
      note: "Rates confirmed by search; the annual exempt amount was not confirmed for this year.",
    },
    dividends: {
      value: { allowance: 500, ordinaryPct: 10.75, upperPct: 35.75, additionalPct: 39.35 },
      source: ANNEX_A_2026,
      verifiedOn: V,
      method: "unverified",
      note: "Ordinary and upper rates confirmed by search; allowance and additional rate not confirmed for this year.",
    },
    savings: {
      value: { psaBasic: 1_000, psaHigher: 500, psaAdditional: 0, startingRateBand: 5_000, basicPct: 22, higherPct: 42, additionalPct: 47 },
      source: "https://www.legislation.gov.uk/ukpga/2026/11",
      verifiedOn: V,
      method: "search",
      note: "22/42/47% is the enacted position (Finance Act 2026). Budget 2026 announced 24/44/49% from 6 April 2027, not yet legislated when checked.",
    },
  },
];

export const CURRENT_TAX_YEAR = "2026-27";

export const getTaxYear = (taxYear: string): TaxYearRules =>
  TAX_YEARS.find((t) => t.taxYear === taxYear) ?? TAX_YEARS.find((t) => t.taxYear === CURRENT_TAX_YEAR)!;

export const hasTaxYear = (taxYear: string): boolean => TAX_YEARS.some((t) => t.taxYear === taxYear);

/** General reference pages shown in the UK Finance centre. */
export const REFERENCE_LINKS: { topic: string; title: string; url: string }[] = [
  { topic: "Income Tax", title: "Income Tax rates and Personal Allowances", url: "https://www.gov.uk/income-tax-rates" },
  { topic: "Income Tax", title: "Scottish Income Tax", url: "https://www.gov.uk/scottish-income-tax" },
  { topic: "National Insurance", title: "National Insurance rates and categories", url: "https://www.gov.uk/national-insurance-rates-letters" },
  { topic: "ISAs", title: "Individual Savings Accounts (ISAs)", url: "https://www.gov.uk/individual-savings-accounts" },
  { topic: "ISAs", title: "Lifetime ISA", url: "https://www.gov.uk/lifetime-isa" },
  { topic: "Pensions", title: "Tax on your private pension contributions", url: "https://www.gov.uk/tax-on-your-private-pension" },
  { topic: "Pensions", title: "Workplace pensions", url: "https://www.gov.uk/workplace-pensions" },
  { topic: "Pensions", title: "Check your State Pension age", url: "https://www.gov.uk/state-pension-age" },
  { topic: "Capital Gains Tax", title: "Capital Gains Tax rates and allowances", url: CGT },
  { topic: "Dividends", title: "Tax on dividends", url: "https://www.gov.uk/tax-on-dividends" },
  { topic: "Savings", title: "Tax on savings interest", url: "https://www.gov.uk/apply-tax-free-interest-on-savings" },
];
