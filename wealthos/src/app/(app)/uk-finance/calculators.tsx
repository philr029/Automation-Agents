"use client";

import * as React from "react";
import { Card, CardBody, CardHeader, Input, Label, Note, Select } from "@/components/ui";
import { formatGBP, formatPct } from "@/lib/money";
import { capitalGainsTax, dividendTax, takeHome } from "@/lib/uk/tax";
import type { TaxYearRules } from "@/lib/uk/tax-years";

function Num({ label, value, onChange, step = "100" }: { label: string; value: number; onChange: (n: number) => void; step?: string }) {
  const id = React.useId();
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="decimal" min={0} step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Math.max(0, Number(e.target.value)))} />
    </div>
  );
}

const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className={strong ? "flex justify-between border-t border-line pt-2 text-[15px] font-semibold" : "flex justify-between text-sm"}>
    <dt className={strong ? "" : "text-ink-2"}>{label}</dt>
    <dd className="tabular">{value}</dd>
  </div>
);

const n = (v: number) => (Number.isFinite(v) ? v : 0);

export function Calculators({ rules, salary, pensionPct }: { rules: TaxYearRules; salary: number; pensionPct: number }) {
  const [gross, setGross] = React.useState(salary);
  const [pct, setPct] = React.useState(pensionPct);
  const [gain, setGain] = React.useState(5000);
  const [dividends, setDividends] = React.useState(1500);
  const [band, setBand] = React.useState<"basic" | "higher" | "additional">("basic");
  const th = takeHome(n(gross), n(pct), rules);
  const cgt = capitalGainsTax(n(gain), band !== "basic", rules);
  const div = dividendTax(n(dividends), band, rules);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Take-home pay" description={`Estimate for ${rules.taxYear}, England, Wales and Northern Ireland.`} />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Num label="Salary (£ a year)" value={gross} onChange={setGross} step="500" />
            <Num label="Pension (% of salary)" value={pct} onChange={setPct} step="0.5" />
          </div>
          <dl className="space-y-2">
            <Row label="Pension contribution" value={formatGBP(th.pensionContribution)} />
            <Row label="Income Tax" value={formatGBP(th.incomeTax)} />
            <Row label="National Insurance" value={formatGBP(th.nationalInsurance)} />
            <Row label="Highest band reached" value={th.marginalBand} />
            <Row label="Tax and NI as share of salary" value={formatPct(th.effectiveRate)} />
            <Row label="Take-home a year" value={formatGBP(th.net)} strong />
            <Row label="Take-home a month" value={formatGBP(th.netMonthly)} />
          </dl>
          <Note kind="assumption">Standard Personal Allowance, one job, no student loan, and the pension taken by salary sacrifice. Scottish rates differ. Payroll works per pay period, so payslips can differ slightly.</Note>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Tax outside an ISA or pension" description="Gains on shares and dividends in a general account." />
        <CardBody className="space-y-4">
          <div>
            <Label htmlFor="band">Your Income Tax band</Label>
            <Select id="band" value={band} onChange={(e) => setBand(e.target.value as typeof band)}>
              <option value="basic">Basic rate</option>
              <option value="higher">Higher rate</option>
              <option value="additional">Additional rate</option>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Num label="Gains this year (£)" value={gain} onChange={setGain} />
            <Num label="Dividends this year (£)" value={dividends} onChange={setDividends} />
          </div>
          <dl className="space-y-2">
            <Row label="Gains above the exempt amount" value={formatGBP(cgt.taxable)} />
            <Row label="Capital Gains Tax" value={formatGBP(cgt.tax)} />
            <Row label="Dividends above the allowance" value={formatGBP(div.taxable)} />
            <Row label="Dividend tax" value={formatGBP(div.tax)} />
            <Row label="Estimated total" value={formatGBP(cgt.tax + div.tax)} strong />
          </dl>
          <Note kind="assumption">Applies one rate to the whole amount. In practice a gain or dividend can straddle two bands, and losses can be offset.</Note>
        </CardBody>
      </Card>
    </div>
  );
}
