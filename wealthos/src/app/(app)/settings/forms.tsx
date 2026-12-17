"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { deleteAllData, saveSettings, setTheme, type ActionResult } from "@/app/actions";
import { confirmMfaEnrolment, removeMfa, startMfaEnrolment, type AuthState } from "@/app/login/actions";
import { Badge, Button, Input, Label, Select } from "@/components/ui";
import type { Settings } from "@/lib/data/schema";

function useSave() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<ActionResult | null>(null);
  const save = (patch: Partial<Settings>) =>
    start(async () => {
      const res = await saveSettings(patch);
      setResult(res);
      if (res.ok) router.refresh();
    });
  return { pending, result, save };
}

function SaveRow({ pending, result }: { pending: boolean; result: ActionResult | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
      <span role="status" className={result && !result.ok ? "text-[13px] text-negative" : "text-[13px] text-ink-3"}>
        {result ? (result.ok ? "Saved" : result.error) : ""}
      </span>
    </div>
  );
}

export interface FieldSpec {
  key: keyof Settings;
  label: string;
  type: "text" | "number" | "date" | "select";
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
}

/** A plain settings form: every field maps to one key of the settings row. */
export function SettingsForm({ fields, values }: { fields: FieldSpec[]; values: Partial<Settings> }) {
  const { pending, result, save } = useSave();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const patch: Record<string, unknown> = {};
        for (const f of fields) {
          const raw = String(form.get(f.key) ?? "").trim();
          patch[f.key] = f.type === "number" ? (raw === "" ? Number.NaN : Number(raw)) : f.type === "date" ? raw || null : raw;
        }
        save(patch as Partial<Settings>);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `set-${f.key}`;
          const value = values[f.key];
          const error = errors[f.key];
          const described = [f.hint ? `${id}-hint` : null, error ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
          return (
            <div key={f.key}>
              <Label htmlFor={id}>{f.label}</Label>
              {f.type === "select" ? (
                <Select id={id} name={f.key} defaultValue={String(value ?? "")} aria-describedby={described}>
                  {f.options!.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id={id}
                  name={f.key}
                  type={f.type}
                  inputMode={f.type === "number" ? "decimal" : undefined}
                  defaultValue={value == null ? "" : String(value)}
                  min={f.min}
                  max={f.max}
                  step={f.step ?? (f.type === "number" ? "any" : undefined)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={described}
                />
              )}
              {f.hint ? (
                <p id={`${id}-hint`} className="mt-1 text-xs text-ink-3">
                  {f.hint}
                </p>
              ) : null}
              {error ? (
                <p id={`${id}-err`} className="mt-1 text-xs text-negative">
                  {error}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
      <SaveRow pending={pending} result={result} />
    </form>
  );
}

export function ThemePicker({ current }: { current: "light" | "dark" | "system" }) {
  const router = useRouter();
  const [value, setValue] = React.useState(current);
  const [pending, start] = React.useTransition();
  return (
    <fieldset disabled={pending}>
      <legend className="mb-2 text-[13px] font-medium text-ink-2">Appearance</legend>
      <div className="flex flex-wrap gap-2">
        {(["system", "light", "dark"] as const).map((t) => (
          <label key={t} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
            <input
              type="radio"
              name="theme"
              value={t}
              checked={value === t}
              onChange={() => {
                setValue(t);
                start(async () => {
                  await setTheme(t);
                  router.refresh();
                });
              }}
              className="sr-only"
            />
            {t === "system" ? "Match device" : t === "light" ? "Light" : "Dark"}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AiSettings({
  settings,
  providers,
  scopes,
  demo,
}: {
  settings: Pick<Settings, "ai_consent" | "ai_provider" | "ai_scopes">;
  providers: { value: Settings["ai_provider"]; label: string; configured: boolean }[];
  scopes: { value: Settings["ai_scopes"][number]; label: string }[];
  demo: boolean;
}) {
  const { pending, result, save } = useSave();
  const [consent, setConsent] = React.useState(settings.ai_consent);
  const [provider, setProvider] = React.useState(settings.ai_provider);
  const [allowed, setAllowed] = React.useState<string[]>(settings.ai_scopes);
  const chosen = providers.find((p) => p.value === provider)!;
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const patch: Partial<Settings> = { ai_provider: provider, ai_scopes: allowed as Settings["ai_scopes"] };
        // Only touch consent (and its timestamp and audit entry) when it changed.
        if (consent !== settings.ai_consent) patch.ai_consent = consent;
        save(patch);
      }}
    >
      {demo ? <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">Demonstration mode never contacts an AI provider, whatever is set here.</p> : null}
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-5 shrink-0 accent-[var(--accent)]" />
        <span className="text-sm">
          <span className="font-medium">I agree to send summary figures to the AI provider chosen below</span>
          <span className="mt-0.5 block text-ink-3">
            Only totals and ratios calculated by this app for the areas ticked below are sent — never account numbers, provider logins or individual transactions. The provider processes them under its own terms. You can withdraw
            this at any time; without it, insights are calculated on this server only.
          </span>
        </span>
      </label>

      <div className="max-w-sm">
        <Label htmlFor="ai-provider">AI provider</Label>
        <Select id="ai-provider" value={provider} onChange={(e) => setProvider(e.target.value as Settings["ai_provider"])} aria-describedby="ai-provider-status">
          {providers.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
        <p id="ai-provider-status" className="mt-1.5 text-xs text-ink-3">
          {chosen.configured ? <Badge tone="positive">Configured on the server</Badge> : <Badge tone="warning">Not configured on the server</Badge>}{" "}
          {chosen.configured ? "" : "Add its API key to the server environment to use it. Keys are never entered or shown here."}
        </p>
      </div>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-ink-2">Areas agents may read</legend>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {scopes.map((s) => (
            <label key={s.value} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={allowed.includes(s.value)}
                onChange={(e) => setAllowed((a) => (e.target.checked ? [...a, s.value] : a.filter((x) => x !== s.value)))}
                className="size-5 accent-[var(--accent)]"
              />
              {s.label}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink-3">This applies to locally calculated insights too: an agent never sees an area that is switched off.</p>
      </fieldset>
      <SaveRow pending={pending} result={result} />
    </form>
  );
}

export function MfaPanel({ enabled, available }: { enabled: boolean; available: boolean }) {
  const router = useRouter();
  const [state, setState] = React.useState<AuthState>({});
  const [code, setCode] = React.useState("");
  const [pending, start] = React.useTransition();
  if (!available) return <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink-2">Two-step verification is managed by the sign-in service and is not available in demonstration mode.</p>;
  const run = (fn: () => Promise<AuthState>) =>
    start(async () => {
      const next = await fn();
      // Keep the QR code on screen if the code was wrong.
      setState((prev) => (next.error && prev.enrol ? { ...prev, error: next.error } : next));
      if (next.message) {
        setCode("");
        router.refresh();
      }
    });
  return (
    <div className="space-y-4">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        Status: {enabled ? <Badge tone="positive">On</Badge> : <Badge tone="warning">Off</Badge>}
        <span className="text-ink-3">{enabled ? "You are asked for a code from your authenticator app each time you sign in." : "Turn this on so a stolen password alone cannot open your finances."}</span>
      </p>
      {state.enrol ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => confirmMfaEnrolment(state.enrol!.factorId, code));
          }}
        >
          <p className="text-sm text-ink-2">Scan this code with an authenticator app, then enter the 6-digit code it shows.</p>
          {/* The QR code is an SVG data URI generated by the sign-in service. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={state.enrol.qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded-xl bg-white p-2" />
          <p className="text-xs text-ink-3">
            Cannot scan? Enter this key by hand: <code className="break-all font-mono text-ink-2">{state.enrol.secret}</code>
          </p>
          <div className="max-w-[200px]">
            <Label htmlFor="mfa-code">6-digit code</Label>
            <Input id="mfa-code" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </div>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Checking…" : "Turn on"}
          </Button>
        </form>
      ) : enabled ? (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Turn off two-step verification? Your account will be protected by your password alone.")) run(removeMfa);
          }}
        >
          Turn off two-step verification
        </Button>
      ) : (
        <Button variant="primary" disabled={pending} onClick={() => run(startMfaEnrolment)}>
          {pending ? "Starting…" : "Set up two-step verification"}
        </Button>
      )}
      <p role="status" className={state.error ? "text-[13px] text-negative" : "text-[13px] text-ink-3"}>
        {state.error ?? state.message ?? ""}
      </p>
    </div>
  );
}

export function DeleteEverything({ demo }: { demo: boolean }) {
  const router = useRouter();
  const [text, setText] = React.useState("");
  const [pending, start] = React.useTransition();
  const [result, setResult] = React.useState<ActionResult | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await deleteAllData(text);
          setResult(res);
          if (res.ok) {
            setText("");
            router.refresh();
          }
        });
      }}
    >
      <p className="text-sm text-ink-2">
        This permanently deletes every account, holding, transaction, goal, scenario, snapshot and setting you have entered. It cannot be undone. Export your data first if you may want it again.
        {demo ? " In demonstration mode this clears the sample data until the server restarts." : ""}
      </p>
      <div className="max-w-[240px]">
        <Label htmlFor="delete-confirm">Type DELETE to confirm</Label>
        <Input id="delete-confirm" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="danger" disabled={pending || text !== "DELETE"}>
          {pending ? "Deleting…" : "Delete all my data"}
        </Button>
        <span role="status" className={result && !result.ok ? "text-[13px] text-negative" : "text-[13px] text-ink-3"}>
          {result ? (result.ok ? result.message : result.error) : ""}
        </span>
      </div>
    </form>
  );
}
