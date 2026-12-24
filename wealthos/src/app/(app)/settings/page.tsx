import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Download } from "lucide-react";
import { mfaEnabled } from "@/app/login/actions";
import { buttonVariants, Card, CardBody, CardHeader, PageHeader } from "@/components/ui";
import { SCOPE_LABELS } from "@/lib/ai/agents";
import { configuredProviders, PROVIDER_LABELS, type Provider } from "@/lib/ai/providers";
import { AI_SCOPES } from "@/lib/data/schema";
import { requireContext } from "@/lib/session";
import { TAX_YEARS } from "@/lib/uk/tax-years";
import { AiSettings, DeleteEverything, MfaPanel, SettingsForm, ThemePicker, type FieldSpec } from "./forms";

export const metadata: Metadata = { title: "Settings" };

const PROFILE: FieldSpec[] = [
  { key: "display_name", label: "Name", type: "text", hint: "Shown in greetings and on reports." },
  { key: "date_of_birth", label: "Date of birth", type: "date", hint: "Used for age milestones in projections." },
  { key: "retirement_age", label: "Planned retirement age", type: "number", min: 40, max: 90, step: 1 },
  { key: "annual_salary", label: "Annual salary before tax (£)", type: "number", min: 0 },
  { key: "pension_contribution_pct", label: "Your pension contribution (% of salary)", type: "number", min: 0, max: 100 },
];

const ASSUMPTIONS: FieldSpec[] = [
  { key: "assumed_return_pct", label: "Assumed annual return (%)", type: "number", hint: "Before inflation. An assumption, not a forecast." },
  { key: "assumed_inflation_pct", label: "Assumed inflation (%)", type: "number" },
  { key: "withdrawal_rate_pct", label: "Withdrawal rate (%)", type: "number", min: 0.1, max: 20, hint: "Used to estimate the pot needed for financial independence." },
  { key: "emergency_target_months", label: "Emergency fund target (months)", type: "number", min: 0, max: 36 },
  { key: "concentration_single_pct", label: "Concentration warning (% in one holding)", type: "number", min: 1, max: 100 },
];

export default async function SettingsPage() {
  const ctx = await requireContext();
  const [settings, mfa, jar] = await Promise.all([ctx.store.getSettings(), mfaEnabled(), cookies()]);
  const theme = jar.get("wos-theme")?.value;
  const configured = configuredProviders();
  const taxYear: FieldSpec = {
    key: "tax_year",
    label: "Tax year",
    type: "select",
    hint: "Sets which allowances and bands are used across the app.",
    options: TAX_YEARS.map((t) => ({ value: t.taxYear, label: t.taxYear })),
  };
  return (
    <>
      <PageHeader title="Settings" description={ctx.email ? `Signed in as ${ctx.email}` : "Your profile, assumptions, privacy and security."} />
      <div className="space-y-4">
        <Card>
          <CardHeader title="Profile" description="Used by the simulator, pension and tax calculations." />
          <CardBody>
            <SettingsForm fields={[...PROFILE, taxYear]} values={settings} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Assumptions" description="Defaults for projections and warnings. You can override them per scenario in the simulator." />
          <CardBody>
            <SettingsForm fields={ASSUMPTIONS} values={settings} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Display" />
          <CardBody>
            <ThemePicker current={theme === "light" || theme === "dark" ? theme : "system"} />
          </CardBody>
        </Card>

        <Card id="ai">
          <CardHeader title="AI and privacy" description="Decide whether anything leaves this server, and which areas agents can read." />
          <CardBody>
            <AiSettings
              settings={settings}
              demo={ctx.mode === "demo"}
              providers={(Object.keys(PROVIDER_LABELS) as Provider[]).map((p) => ({ value: p, label: PROVIDER_LABELS[p], configured: configured[p] }))}
              scopes={AI_SCOPES.map((s) => ({ value: s, label: SCOPE_LABELS[s] }))}
            />
          </CardBody>
        </Card>

        <Card id="security">
          <CardHeader title="Two-step verification" description="A second check at sign-in using an authenticator app." />
          <CardBody>
            <MfaPanel enabled={mfa} available={ctx.mode === "supabase"} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Your data" description="Take a copy of everything, or remove it all." />
          <CardBody className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-2">Download every record you have entered as a single JSON file.</p>
              <a href="/api/export" download className={buttonVariants({ variant: "secondary" })}>
                <Download aria-hidden />
                Export all data
              </a>
            </div>
            <div className="border-t border-line pt-5">
              <h3 className="mb-2 text-sm font-semibold text-negative">Delete everything</h3>
              <DeleteEverything demo={ctx.mode === "demo"} />
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
