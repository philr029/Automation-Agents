"use client";

import { useState, useTransition } from "react";
import { tryAgentAction } from "@/app/suite-actions";

type Result = Awaited<ReturnType<typeof tryAgentAction>>;

export function AgentTryout({ agentKey, sample }: { agentKey: string; sample: string }) {
  const [text, setText] = useState(sample), [enquiry, setEnquiry] = useState(""), [task, setTask] = useState("");
  const [result, setResult] = useState<Result | null>(null), [pending, start] = useTransition();
  const run = () => start(async () => { try { setResult(await tryAgentAction(agentKey, { text, enquiry, task })); } catch (e) { setResult({ error: (e as Error).message }); } });
  return (
    <div className="space-y-3">
      <label className="block"><span className="label">Text to work on</span><textarea className="input min-h-28" maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="label">Or an enquiry reference</span><input className="input" placeholder="ENQ-12" value={enquiry} onChange={(e) => setEnquiry(e.target.value)} /></label>
        <label className="block"><span className="label">Extra task wording (optional)</span><input className="input" maxLength={2000} value={task} onChange={(e) => setTask(e.target.value)} /></label>
      </div>
      <button type="button" className="btn btn-primary" disabled={pending || (!text.trim() && !enquiry.trim())} onClick={run}>{pending ? "Running…" : "Try it (dry run)"}</button>
      <p className="text-xs text-ink-3">A dry run may read data through the agent&apos;s permitted tools. Anything it would propose is described, not created.</p>
      <div role="status" aria-live="polite">
        {result && "error" in result && <p className="text-sm text-negative">{result.error}</p>}
        {result && !("error" in result) && (
          <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
            <p className="text-ink-2">Answered by <span className="font-medium text-ink">{result.engine === "model" ? `the model${result.model ? ` (${result.model})` : ""}` : "the built-in rules"}</span>{result.usage.calls ? ` · ${result.usage.inputTokens} input and ${result.usage.outputTokens} output tokens over ${result.usage.calls} call${result.usage.calls > 1 ? "s" : ""}` : " · no model call"}</p>
            <pre className="max-h-80 overflow-auto rounded-md bg-surface-2 p-2 text-xs whitespace-pre-wrap">{JSON.stringify(result.output, null, 2)}</pre>
            {result.toolCalls.length > 0 && <ul className="space-y-0.5 text-xs text-ink-2">{result.toolCalls.map((c, i) => <li key={i}><span className={c.ok ? "text-positive" : "text-negative"}>{c.ok ? "✓" : "✗"}</span> <code>{c.tool}</code> — {c.note}</li>)}</ul>}
            {result.warnings.map((w, i) => <p key={i} className="text-xs text-warning">{w}</p>)}
          </div>
        )}
      </div>
    </div>
  );
}
