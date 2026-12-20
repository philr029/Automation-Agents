import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Card, CardBody, PageHeader } from "@/components/ui";
import { AGENTS, SCOPE_LABELS } from "@/lib/ai/agents";
import { MAX_QUESTION } from "@/lib/ai/prompt";
import { configuredProviders, PROVIDER_LABELS } from "@/lib/ai/providers";
import { formatDate } from "@/lib/dates";
import { getPageData } from "@/lib/page-data";
import { AgentsPanel } from "./agents-panel";

export const metadata: Metadata = { title: "AI Intelligence" };

export default async function AiPage() {
  const { ctx, data } = await getPageData();
  const s = data.settings;
  const configured = configuredProviders()[s.ai_provider];
  const status =
    ctx.mode === "demo"
      ? "Demonstration mode: every insight is calculated on this server and nothing is sent to an AI provider."
      : !s.ai_consent
        ? "You have not given consent to share data with an AI provider. Insights are calculated on this server and nothing leaves it."
        : !configured
          ? `Consent is on, but ${PROVIDER_LABELS[s.ai_provider]} is not configured on the server, so insights are calculated locally.`
          : `Consent given${s.ai_consent_at ? ` on ${formatDate(s.ai_consent_at.slice(0, 10))}` : ""}. Summary figures for the areas you allow are sent to ${PROVIDER_LABELS[s.ai_provider]} to be put into words. Raw transactions and account details are never sent.`;
  return (
    <>
      <PageHeader title="AI Intelligence" description="Seven specialist agents that explain your figures. Every number is calculated by the app's own tested functions; the AI only writes the explanation." />
      <Card className="mb-4">
        <CardBody className="flex items-start gap-3 text-sm text-ink-2">
          <ShieldCheck className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
          <p>
            {status}{" "}
            <Link href="/settings#ai" className="text-accent underline-offset-2 hover:underline">
              Change AI settings
            </Link>
          </p>
        </CardBody>
      </Card>
      <AgentsPanel
        maxLength={MAX_QUESTION}
        agents={AGENTS.map((a) => ({
          key: a.key,
          name: a.name,
          summary: a.summary,
          starter: a.starter,
          reads: a.scopes.filter((x) => s.ai_scopes.includes(x)).map((x) => SCOPE_LABELS[x]),
          withheld: a.scopes.filter((x) => !s.ai_scopes.includes(x)).map((x) => SCOPE_LABELS[x]),
        }))}
      />
    </>
  );
}
