"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { deleteEntity, saveEntity } from "@/app/actions";
import { Button, Input, Label, Select, Textarea } from "@/components/ui";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

export type FieldType = "text" | "number" | "money" | "percent" | "date" | "select" | "textarea" | "checkbox" | "weights";

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  required?: boolean;
  /** Empty input is stored as null instead of "" or 0. */
  nullable?: boolean;
  help?: string;
  placeholder?: string;
  half?: boolean;
  /** For selects whose stored value is a number. */
  numeric?: boolean;
  defaultValue?: unknown;
}

type Values = Record<string, unknown>;

const weightsToText = (w: unknown): string =>
  w && typeof w === "object" ? Object.entries(w as Record<string, number>).map(([k, v]) => `${k}: ${v}`).join(", ") : "";

function textToWeights(s: string): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const part of s.split(",")) {
    const [k, v] = part.split(":").map((x) => x.trim());
    const n = Number(v);
    if (k && Number.isFinite(n) && n > 0) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

function initial(fields: FieldDef[], record?: Values): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const f of fields) {
    const v = record?.[f.name] ?? f.defaultValue;
    if (f.type === "checkbox") out[f.name] = Boolean(v);
    else if (f.type === "weights") out[f.name] = weightsToText(v);
    else out[f.name] = v == null ? "" : String(v);
  }
  return out;
}

function coerce(fields: FieldDef[], state: Record<string, string | boolean>): Values {
  const out: Values = {};
  for (const f of fields) {
    const raw = state[f.name];
    if (f.type === "checkbox") out[f.name] = Boolean(raw);
    else if (f.type === "weights") out[f.name] = textToWeights(String(raw));
    else if (f.type === "number" || f.type === "money" || f.type === "percent") {
      out[f.name] = raw === "" ? (f.nullable ? null : f.required ? NaN : 0) : Number(raw);
    } else if (f.numeric) out[f.name] = raw === "" ? null : Number(raw);
    else out[f.name] = raw === "" && f.nullable ? null : raw;
  }
  return out;
}

export function EntityDialog({
  table,
  fields,
  record,
  title,
  description,
  trigger,
  fixed,
  transform,
}: {
  table: string;
  fields: FieldDef[];
  record?: Values & { id: string };
  title: string;
  description?: string;
  trigger?: React.ReactNode;
  /** Values merged in on save without showing a field (e.g. account_id). */
  fixed?: Values;
  /** Last-step adjustment, named so it stays serialisable. */
  transform?: "signedByType";
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [state, setState] = React.useState(() => initial(fields, record));
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const formId = React.useId();

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setState(initial(fields, record));
      setErrors({});
      setFormError(null);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    let values: Values = { ...coerce(fields, state), ...fixed };
    if (transform === "signedByType" && typeof values.amount === "number") {
      const abs = Math.abs(values.amount);
      values = { ...values, amount: values.type === "income" ? abs : -abs };
    }
    start(async () => {
      const res = await saveEntity(table, record?.id ?? null, values);
      if (res.ok) {
        setOpen(false);
        router.refresh();
      } else {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error ?? "Could not save.");
      }
    });
  };

  const remove = () => {
    if (!record || !window.confirm("Delete this record? This cannot be undone.")) return;
    start(async () => {
      const res = await deleteEntity(table, record.id);
      if (res.ok) {
        setOpen(false);
        router.refresh();
      } else setFormError(res.error ?? "Could not delete.");
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        {trigger ??
          (record ? (
            <Button variant="ghost" size="icon-sm" aria-label={`Edit ${String(record.name ?? record.description ?? "record")}`}>
              <Pencil />
            </Button>
          ) : (
            <Button variant="primary">
              <Plus />
              {title}
            </Button>
          ))}
      </DialogTrigger>
      <DialogContent title={title} description={description}>
        <form onSubmit={submit} noValidate className="grid grid-cols-2 gap-x-3 gap-y-4">
          {fields.map((f) => {
            const id = `${formId}-${f.name}`;
            const err = errors[f.name];
            const common = {
              id,
              name: f.name,
              "aria-invalid": err ? true : undefined,
              "aria-describedby": err ? `${id}-err` : f.help ? `${id}-help` : undefined,
            };
            const value = state[f.name];
            const set = (v: string | boolean) => setState((s) => ({ ...s, [f.name]: v }));
            return (
              <div key={f.name} className={f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}>
                {f.type === "checkbox" ? (
                  <label htmlFor={id} className="flex items-center gap-2.5 text-sm text-ink">
                    <input {...common} type="checkbox" checked={Boolean(value)} onChange={(e) => set(e.target.checked)} className="size-4 accent-[var(--accent)]" />
                    {f.label}
                  </label>
                ) : (
                  <>
                    <Label htmlFor={id}>
                      {f.label}
                      {f.required ? <span className="text-ink-3"> (required)</span> : null}
                    </Label>
                    {f.type === "select" ? (
                      <Select {...common} value={String(value)} onChange={(e) => set(e.target.value)}>
                        {f.nullable ? <option value="">None</option> : null}
                        {f.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    ) : f.type === "textarea" ? (
                      <Textarea {...common} value={String(value)} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} />
                    ) : (
                      <Input
                        {...common}
                        type={f.type === "date" ? "date" : f.type === "text" || f.type === "weights" ? "text" : "number"}
                        inputMode={f.type === "money" || f.type === "percent" || f.type === "number" ? "decimal" : undefined}
                        step={f.type === "money" ? "0.01" : f.type === "text" || f.type === "date" || f.type === "weights" ? undefined : "any"}
                        value={String(value)}
                        onChange={(e) => set(e.target.value)}
                        placeholder={f.placeholder}
                        required={f.required}
                      />
                    )}
                  </>
                )}
                {err ? (
                  <p id={`${id}-err`} className="mt-1 text-xs text-negative">
                    {err}
                  </p>
                ) : f.help ? (
                  <p id={`${id}-help`} className="mt-1 text-xs text-ink-3">
                    {f.help}
                  </p>
                ) : null}
              </div>
            );
          })}
          {formError ? (
            <p role="alert" className="col-span-2 rounded-xl bg-negative-soft px-3 py-2 text-sm text-negative">
              {formError}
            </p>
          ) : null}
          <div className="col-span-2 flex items-center justify-between gap-2 pt-1">
            {record ? (
              <Button variant="danger" onClick={remove} disabled={pending}>
                <Trash2 />
                Delete
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
