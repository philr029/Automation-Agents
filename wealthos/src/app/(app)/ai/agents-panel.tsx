"use client";

import * as React from "react";
import { Bot, Cloud, HardDrive } from "lucide-react";
import { Badge, Button, Card, CardBody, Note, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AgentAnswer } from "@/lib/ai/run";
import { askAgent } from "./actions";

export interface AgentCard {
  key: string;
  name: string;
  summary: string;
  starter: string;
  reads: string[];
  withheld: string[];
}

export function AgentsPanel({ agents, maxLength }: { agents: AgentCard[]; maxLength: number }) {
  const [active, setActive] = React.useState(agents[0].key);
  const [question, setQuestion] = React.useState("");
  const [answers, setAnswers] = React.useState<Record<string, AgentAnswer>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const agent = agents.find((a) => a.key === active)!;
  const answer = answers[active];

  const ask = (q: string) => {
    setError(null);
    start(async () => {
      const res = await askAgent(active, q);
      if (res.ok) setAnswers((a) => ({ ...a, [active]: res.answer }));
      else setError(res.error);
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <div role="tablist" aria-label="Agents" aria-orientation="vertical" className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        {agents.map((a) => (
          <button
            key={a.key}
            type="button"
            role="tab"
            id={`tab-${a.key}`}
            aria-selected={a.key === active}
            aria-controls="agent-panel"
            onClick={() => {
              setActive(a.key);
              setQuestion("");
              setError(null);
            }}
            className={cn(
              "min-h-11 shrink-0 rounded-2xl border px-4 py-3 text-left transition-colors lg:w-full",
              a.key === active ? "border-accent bg-accent-soft" : "border-line bg-surface hover:bg-surface-2",
            )}
          >
            <span className={cn("block whitespace-nowrap text-sm font-medium lg:whitespace-normal", a.key === active ? "text-accent" : "text-ink")}>{a.name}</span>
            <span className="mt-0.5 hidden text-[13px] leading-snug text-ink-3 lg:block">{a.summary}</span>
          </button>
        ))}
      </div>

      <Card id="agent-panel" role="tabpanel" aria-labelledby={`tab-${agent.key}`} className="min-w-0">
        <CardBody className="space-y-4">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
              <Bot className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="text-[17px] font-semibold tracking-tight">{agent.name}</h2>
              <p className="text-sm text-ink-3">{agent.summary}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-3">
                Can read:
                {agent.reads.length ? agent.reads.map((r) => <Badge key={r}>{r}</Badge>) : <Badge>None of your data</Badge>}
                {agent.withheld.map((r) => (
                  <Badge key={r} tone="warning">
                    {r}: switched off
                  </Badge>
                ))}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(question);
            }}
            className="space-y-2"
          >
            <label htmlFor="agent-q" className="block text-[13px] font-medium text-ink-2">
              Your question (optional)
            </label>
            <Textarea id="agent-q" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={maxLength} placeholder={agent.starter} rows={2} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-ink-3">Leave empty for a general review. Agents cannot move money, trade or change anything.</span>
              <Button type="submit" variant="primary" disabled={pending}>
                {pending ? "Working…" : answer ? "Ask again" : "Run agent"}
              </Button>
            </div>
          </form>

          {error ? (
            <p role="alert" className="rounded-xl bg-negative-soft px-3 py-2 text-sm text-negative">
              {error}
            </p>
          ) : null}

          <div aria-live="polite" className="space-y-3">
            {answer ? (
              <>
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4 text-[13px] text-ink-3">
                  {answer.source === "ai" ? (
                    <Badge tone="accent">
                      <Cloud className="size-3" aria-hidden />
                      Written by {answer.provider}
                    </Badge>
                  ) : (
                    <Badge>
                      <HardDrive className="size-3" aria-hidden />
                      Calculated locally
                    </Badge>
                  )}
                  {answer.reason ? <span>{answer.reason}</span> : <span>The figures were calculated by the app; the wording was written by the AI provider.</span>}
                </div>
                {answer.insights.map((i, n) => (
                  <Note key={n} kind={i.kind}>
                    {i.text}
                  </Note>
                ))}
                <p className="text-xs leading-relaxed text-ink-3">Educational information only, not regulated financial advice. Projections are not guarantees.</p>
              </>
            ) : null}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
