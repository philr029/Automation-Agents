"use client";
import { invite } from "@/app/actions";
import { ActionForm, Copy } from "@/components/form";
import { Input, Select } from "@/components/ui";
export const InviteForm = () => <ActionForm action={invite} submit="Create invitation" done={(s) => <div className="rounded-[10px] bg-raised p-4"><p className="break-all font-mono text-sm" data-testid="invite">{s.data.link}</p><div className="mt-2"><Copy text={s.data.link} label="Copy link" /></div></div>}><Input label="Email" name="email" type="email" /><Select label="Role" name="role" defaultValue="technician" options={[["org_admin", "Organisation administrator"], ["technician", "IT technician"], ["auditor", "Read-only auditor"]]} /></ActionForm>;
