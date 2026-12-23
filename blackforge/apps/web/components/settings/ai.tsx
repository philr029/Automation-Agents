"use client";
import { useEffect, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { num } from "@/lib/format";
import { useCan } from "@/lib/me";
import { TimeChart } from "../charts";
import { Bar, Button, Field, Input, Load, Notice, Region, Select, Strip, Toggle, useToast } from "../ui";

interface Status { enabled: boolean; provider: string | null; monthly_budget_usd: number; available: Record<string, string>; active: string | null; model: string | null; spent_usd: number; daily: { day: string; cost: number; tokens: number }[] }
const PROVIDERS: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI" }, usd = (n: number) => `$${n.toFixed(n > 0 && n < 0.1 ? 4 : 2)}`;
export function Ai() { const q = useGet<Status>("/ai/status"); return <Load q={q}>{(s) => <View s={s} />}</Load>; }
function View({ s }: { s: Status }) {
  const keys = Object.keys(s.available), admin = useCan("org.admin"), left = Math.max(0, s.monthly_budget_usd - s.spent_usd), used = s.monthly_budget_usd ? s.spent_usd / s.monthly_budget_usd : 1;
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * 86400_000).toISOString().slice(0, 10)), by = Object.fromEntries(s.daily.map((d) => [d.day, d]));
  // The shared chart cuts off axis numbers of five digits or more, so larger amounts are drawn in thousands.
  const thousands = s.daily.some((d) => d.tokens >= 5000), scale = (n: number) => (thousands ? Math.round(n / 100) / 10 : n);
  return (
    <>
      <Strip items={[{ label: "Answering now", value: <span className="text-title">{s.active ? PROVIDERS[s.active] ?? s.active : "Your library only"}</span>, note: s.active ? s.model : s.enabled ? "No provider key" : "Turned off" }, { label: "Estimated spend this month", value: usd(s.spent_usd), note: "Worked out from token counts" }, { label: "Monthly budget", value: usd(s.monthly_budget_usd), note: `${usd(left)} left` }]} />
      {!keys.length && <Notice tone="warn" title="No provider key is set">Forge AI still answers from your own articles, glossary and lessons, and sends nothing anywhere. To use a model, an administrator adds <span className="data">BF_ANTHROPIC_API_KEY</span> to the API service’s environment. Keys are never entered or shown here.</Notice>}
      {!s.enabled && <Notice title="Forge AI models are turned off">Questions are answered from your library only. Nothing is sent to a provider.</Notice>}
      {s.enabled && keys.length > 0 && used >= 0.8 && <Notice tone={used >= 1 ? "crit" : "warn"} title={used >= 1 ? "This month’s budget is used up" : "This month’s budget is nearly used up"}>{used >= 1 ? "New questions are refused until next month or until the budget is raised." : "New questions are refused once spending reaches the budget."}</Notice>}
      <div className="mt-6 grid gap-x-10 lg:grid-cols-2">
        <Region title="Limits" note={admin ? "Applies to everyone in the workspace" : "Only owners and administrators can change this"}><Policy key={`${s.enabled}${s.monthly_budget_usd}${s.provider}`} s={s} admin={admin} /></Region>
        <Region title="Usage, last 30 days" note={`${thousands ? "Thousands of tokens" : "Tokens"} sent and received each day`}>{s.daily.length ? <TimeChart title="Tokens used each day" height={190} x="day" format={(v) => new Date(`${v}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} data={days.map((day) => ({ day, tokens: scale(by[day]?.tokens ?? 0) }))} series={[{ key: "tokens", label: "Tokens", color: "var(--bf-chart-1)" }]} unit={thousands ? " thousand" : ""} /> : <p className="text-ink-3">No provider has been used in the last 30 days, so there is nothing to draw.</p>}{s.daily.length > 0 && <p className="mt-2 text-label text-ink-2">{num(s.daily.reduce((a, d) => a + d.tokens, 0))} tokens, about {usd(s.daily.reduce((a, d) => a + d.cost, 0))}.</p>}<div className="mt-5"><p className="mb-1.5 flex justify-between text-label"><span className="text-ink-2">Budget used this month</span><span className="tabular-nums">{usd(s.spent_usd)} of {usd(s.monthly_budget_usd)}</span></p><Bar label="Budget used" value={s.spent_usd} max={s.monthly_budget_usd || 1} tone={used >= 0.8 ? "warn" : "cyan"} /></div></Region>
      </div>
    </>
  );
}
function Policy({ s, admin }: { s: Status; admin: boolean }) {
  const toast = useToast(), [enabled, setEnabled] = useState(s.enabled), [budget, setBudget] = useState(String(s.monthly_budget_usd)), [provider, setProvider] = useState(s.provider ?? ""), n = Number(budget), bad = budget.trim() === "" || !(n >= 0 && n <= 1000);
  const m = useSend("PUT", "/ai/policy", { refresh: ["/ai/status", "/dashboard"], body: () => ({ enabled, monthly_budget_usd: n, provider: provider || null }), onSuccess: () => toast("Forge AI limits saved") }), dirty = enabled !== s.enabled || n !== s.monthly_budget_usd || provider !== (s.provider ?? "");
  useEffect(() => { m.reset(); }, [enabled, budget, provider]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (k: string) => `${PROVIDERS[k]}${s.available[k] ? ` (${s.available[k]})` : ", no key set"}`;
  return <form noValidate onSubmit={(e) => { e.preventDefault(); if (!bad) m.mutate(undefined); }} className="space-y-5">
    <Toggle label="Allow Forge AI to use a provider" help="When off, answers come only from your library." checked={enabled} disabled={!admin} onChange={setEnabled} />
    <Field label="Provider" required help={provider && !s.available[provider] ? `${PROVIDERS[provider]} has no key, so another configured provider is used instead, or your library if there is none.` : "Automatic uses whichever provider has a key, Anthropic first."}>{({ required: _, ...p }) => <Select {...p} disabled={!admin} value={provider} onChange={(e) => setProvider(e.target.value)} blank="Automatic" options={["anthropic", "openai"].map((v) => ({ value: v, label: name(v) }))} />}</Field>
    <Field label="Monthly budget in US dollars" required error={bad ? "Enter an amount from 0 to 1,000." : undefined} help="Checked before each question. A long answer can go slightly over.">{(p) => <Input {...p} disabled={!admin} type="number" inputMode="decimal" min={0} max={1000} step="0.5" value={budget} onChange={(e) => setBudget(e.target.value)} />}</Field>
    {m.error && <Notice tone="crit">{m.error.message}</Notice>}{admin && <Button kind="primary" type="submit" busy={m.isPending} disabled={!dirty || bad}>Save limits</Button>}
  </form>;
}
