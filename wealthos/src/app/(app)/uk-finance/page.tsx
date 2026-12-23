import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { SourceLine } from "@/components/source-line";
import { Badge, Card, CardBody, CardHeader, Note, PageHeader, Progress } from "@/components/ui";
import { cn } from "@/lib/cn";
import { taxYearBounds, formatDate, daysBetween, todayISO } from "@/lib/dates";
import { formatGBP, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";
import { isaUsage, pensionUsage, type AllowanceUsage } from "@/lib/uk/tax";
import { CURRENT_TAX_YEAR, getTaxYear, hasTaxYear, REFERENCE_LINKS, TAX_YEARS, type Sourced } from "@/lib/uk/tax-years";
import { Calculators } from "./calculators";

export const metadata: Metadata = { title: "UK Finance" };

function Usage({ title, usage, note }: { title: string; usage: AllowanceUsage; note?: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium">{title}</span>
        <span className="tabular text-[13px] text-ink-3">
          {formatGBP(usage.used)} of {formatGBP(usage.limit)}
        </span>
      </div>
      <Progress value={usage.usedRatio} label={`${title} used`} tone={usage.over ? "negative" : "accent"} />
      <p className="mt-1 text-[13px] text-ink-3">{usage.over ? `Recorded contributions are ${formatGBP(usage.used - usage.limit)} over the limit. Check your records.` : `${formatGBP(usage.remaining)} left.`}{note ? ` ${note}` : ""}</p>
    </div>
  );
}

function Topic({ title, rows, source, children }: { title: string; rows: [string, string][]; source: Sourced<unknown>; children?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="space-y-3">
        <dl className="space-y-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 text-sm">
              <dt className="text-ink-2">{k}</dt>
              <dd className="tabular text-right">{v}</dd>
            </div>
          ))}
        </dl>
        {children}
        <SourceLine items={[source]} />
      </CardBody>
    </Card>
  );
}

const pct = (n: number) => `${n}%`;

export default async function UkFinancePage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { data, now } = await getPageData();
  const requested = (await searchParams).year;
  const year = requested && hasTaxYear(requested) ? requested : hasTaxYear(data.settings.tax_year) ? data.settings.tax_year : CURRENT_TAX_YEAR;
  const r = getTaxYear(year);
  const today = todayISO(now);
  const bounds = taxYearBounds(year);
  const isa = isaUsage(data.investmentTxs, data.accounts, r);
  const pension = pensionUsage(data.investmentTxs, data.accounts, r);
  const dividends = sum(data.investmentTxs.filter((t) => t.type === "dividend" && t.date >= bounds.start && t.date <= bounds.end && data.accounts.find((a) => a.id === t.account_id)?.type === "gia").map((t) => t.amount));
  const it = r.incomeTax.value;
  // Bands are stored as taxable income; above the taper the allowance is gone, so taxable = total.
  const asTotal = (taxable: number) => (taxable > it.taperThreshold ? taxable : taxable + it.personalAllowance);
  const inYear = today >= bounds.start && today <= bounds.end;
  return (
    <>
      <PageHeader title="UK Finance" description="Allowances, thresholds and rates by tax year, each with its GOV.UK source. Educational reference, not tax advice." />
      <nav aria-label="Tax year" className="no-print mb-4 flex flex-wrap gap-2">
        {TAX_YEARS.map((t) => (
          <Link
            key={t.taxYear}
            href={`/uk-finance?year=${t.taxYear}`}
            aria-current={t.taxYear === year ? "page" : undefined}
            className={cn("rounded-full border px-3.5 py-1.5 text-sm", t.taxYear === year ? "border-accent bg-accent-soft font-medium text-accent" : "border-line bg-surface text-ink-2 hover:bg-surface-2")}
          >
            {t.taxYear}
            {t.status === "announced" ? " (announced)" : t.status === "current" ? " (current)" : ""}
          </Link>
        ))}
      </nav>
      <Note kind="warning" className="mb-4">
        Tax rules change. Figures marked &quot;search only&quot; or &quot;not verified&quot; could not be checked against the GOV.UK page itself when this was built, so open the source link before relying on any of them.
        {r.status === "announced" ? " This tax year uses announced figures that may change before they take effect." : ""}
      </Note>

      <Card className="mb-4">
        <CardHeader
          title={`Your allowances, ${r.label}`}
          description={`${formatDate(bounds.start)} to ${formatDate(bounds.end)}${inYear ? ` · ${daysBetween(today, bounds.end)} days left` : ""}. Counted from the contributions you have recorded.`}
        />
        <CardBody className="grid gap-6 md:grid-cols-2">
          <Usage title="ISA allowance" usage={isa.overall} note="Across all your ISAs." />
          <Usage title="Lifetime ISA" usage={isa.lifetime} note={`Counts towards the ISA allowance; ${r.isa.value.lifetimeIsaBonusPct}% government bonus.`} />
          <Usage title="Pension annual allowance" usage={pension} note="Include employer contributions." />
          <div>
            <div className="mb-1.5 flex items-baseline justify-between text-sm">
              <span className="font-medium">Dividend allowance</span>
              <span className="tabular text-[13px] text-ink-3">
                {formatGBP(dividends)} of {formatGBP(r.dividends.value.allowance)}
              </span>
            </div>
            <Progress value={dividends / Math.max(1, r.dividends.value.allowance)} label="Dividend allowance used" />
            <p className="mt-1 text-[13px] text-ink-3">Dividends recorded in general investment accounts. ISA and pension dividends are not taxed.</p>
          </div>
        </CardBody>
      </Card>

      <Calculators key={year} rules={r} salary={data.settings.annual_salary} pensionPct={data.settings.pension_contribution_pct} />

      <h2 className="mb-3 mt-8 text-lg font-semibold tracking-tight">Rates and thresholds, {r.taxYear}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Topic
          title="Income Tax"
          source={r.incomeTax}
          rows={[
            ["Personal Allowance", formatGBP(it.personalAllowance)],
            ...it.bands.map((b, i): [string, string] => [
              `${b.name} (${b.ratePct}%)`,
              b.upTo == null ? `over ${formatGBP(asTotal(it.bands[i - 1].upTo!))}` : `up to ${formatGBP(asTotal(b.upTo))}`,
            ]),
            ["Allowance reduced above", formatGBP(it.taperThreshold)],
          ]}
        >
          <p className="text-[13px] text-ink-3">Band limits shown as total income for someone with the full Personal Allowance. Scotland sets its own bands.</p>
        </Topic>
        <Topic
          title="National Insurance (employee)"
          source={r.nationalInsurance}
          rows={[
            ["Starts above", `${formatGBP(r.nationalInsurance.value.primaryThreshold)} a year`],
            ["Main rate", pct(r.nationalInsurance.value.mainRatePct)],
            ["Upper earnings limit", `${formatGBP(r.nationalInsurance.value.upperEarningsLimit)} a year`],
            ["Rate above the limit", pct(r.nationalInsurance.value.upperRatePct)],
          ]}
        />
        <Topic
          title="ISAs"
          source={r.isa}
          rows={[
            ["Overall yearly limit", formatGBP(r.isa.value.overallLimit)],
            ["Lifetime ISA limit", formatGBP(r.isa.value.lifetimeIsaLimit)],
            ["Lifetime ISA bonus", pct(r.isa.value.lifetimeIsaBonusPct)],
            ["Junior ISA limit", formatGBP(r.isa.value.juniorIsaLimit)],
          ]}
        />
        <Topic
          title="Pensions"
          source={r.pension}
          rows={[
            ["Annual allowance", formatGBP(r.pension.value.annualAllowance)],
            ["Money purchase annual allowance", formatGBP(r.pension.value.moneyPurchaseAnnualAllowance)],
            ["Taper starts (adjusted income)", formatGBP(r.pension.value.taperAdjustedIncome)],
            ["Minimum tapered allowance", formatGBP(r.pension.value.taperMinimumAllowance)],
            ["Lump sum allowance", formatGBP(r.pension.value.lumpSumAllowance)],
          ]}
        />
        <Topic
          title="Workplace pension auto-enrolment"
          source={r.autoEnrolment}
          rows={[
            ["Enrolled if you earn over", formatGBP(r.autoEnrolment.value.earningsTrigger)],
            ["Qualifying earnings", `${formatGBP(r.autoEnrolment.value.qualifyingLower)} to ${formatGBP(r.autoEnrolment.value.qualifyingUpper)}`],
            ["Minimum total contribution", pct(r.autoEnrolment.value.minTotalPct)],
            ["Of which employer at least", pct(r.autoEnrolment.value.minEmployerPct)],
          ]}
        />
        <Topic title="State Pension" source={r.statePension} rows={[["Full new State Pension", `£${r.statePension.value.fullNewWeekly.toFixed(2)} a week`], ["Yearly equivalent", formatGBP(r.statePension.value.fullNewWeekly * 52)]]} />
        <Topic
          title="Capital Gains Tax (shares)"
          source={r.capitalGains}
          rows={[
            ["Annual exempt amount", formatGBP(r.capitalGains.value.annualExemptAmount)],
            ["Basic rate taxpayers", pct(r.capitalGains.value.basicRatePct)],
            ["Higher and additional rate", pct(r.capitalGains.value.higherRatePct)],
          ]}
        />
        <Topic
          title="Dividends"
          source={r.dividends}
          rows={[
            ["Dividend allowance", formatGBP(r.dividends.value.allowance)],
            ["Basic rate", pct(r.dividends.value.ordinaryPct)],
            ["Higher rate", pct(r.dividends.value.upperPct)],
            ["Additional rate", pct(r.dividends.value.additionalPct)],
          ]}
        />
        <Topic
          title="Savings interest"
          source={r.savings}
          rows={[
            ["Personal Savings Allowance, basic rate", formatGBP(r.savings.value.psaBasic)],
            ["Higher rate", formatGBP(r.savings.value.psaHigher)],
            ["Additional rate", formatGBP(r.savings.value.psaAdditional)],
            ["Starting rate band for savings", formatGBP(r.savings.value.startingRateBand)],
            ["Tax rates on interest", `${r.savings.value.basicPct}% / ${r.savings.value.higherPct}% / ${r.savings.value.additionalPct}%`],
          ]}
        />
        <Card>
          <CardHeader title="Official guidance" description="GOV.UK pages for each topic." />
          <CardBody>
            <ul className="space-y-2 text-sm">
              {REFERENCE_LINKS.map((l) => (
                <li key={l.url} className="flex items-start gap-2">
                  <Badge className="mt-0.5 shrink-0">{l.topic}</Badge>
                  <a href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline">
                    {l.title}
                    <ExternalLink className="size-3 shrink-0" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
