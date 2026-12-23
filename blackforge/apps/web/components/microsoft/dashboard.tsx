"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { day, plural, words } from "@/lib/format";
import { Bars, Segments, TimeChart } from "../charts";
import { Bar, Facts, LinkButton, Notice, Region, Status, Strip } from "../ui";
import { known, reportName, type Snapshot } from "./shared";

const METHODS: Record<string, string> = { microsoftAuthenticatorPush: "Microsoft Authenticator", softwareOneTimePasscode: "Authenticator code", mobilePhone: "Phone", fido2SecurityKey: "Security key", windowsHelloForBusiness: "Windows Hello", email: "Email", hardwareOneTimePasscode: "Hardware token", passKeyDeviceBound: "Passkey" };
const COMPLIANCE: [string, string, string][] = [["compliant", "Compliant", "var(--bf-chart-3)"], ["noncompliant", "Not compliant", "var(--bf-chart-5)"], ["grace", "In grace period", "var(--bf-chart-4)"], ["error", "Error", "var(--bf-chart-2)"], ["unknown", "Unknown", "var(--bf-text-3)"]];
const Missing = ({ what }: { what: string }) => <p className="py-1 text-ink-3">Not measured. This snapshot has no {what} report.</p>;
const YesNo = ({ v, bad = "warn" }: { v: boolean; bad?: "warn" | "crit" }) => <Status tone={v ? "good" : bad}>{v ? "Yes" : "No"}</Status>;
const Grid = ({ children }: { children: ReactNode }) => <div className="mt-6 grid gap-x-10 lg:grid-cols-2">{children}</div>;

export function Overview({ s }: { s: Snapshot }) {
  const { summary: x, findings, missing_reports, warnings } = s.data, high = findings.filter((f) => f.severity === "high").length, score = x.secure_score, device = x.devices, mfa = x.mfa, ca = x.conditional_access;
  return (
    <>
      <Strip items={[
        { label: "Recommendations", value: findings.length, note: `${high} high severity`, tone: high ? "warn" : undefined },
        { label: "MFA registered", value: known(mfa?.registered_percent, "%"), note: mfa ? `${mfa.registered} of ${plural(mfa.users_measured, "account")}` : "No report" },
        { label: "Compliant devices", value: known(device?.compliant_percent, "%"), note: device ? `${device.by_compliance.compliant ?? 0} of ${plural(device.total, "device")}` : "No report" },
        { label: "Secure Score", value: known(score?.percent, "%"), note: score ? "Settings, not actual risk" : "No report" },
        { label: "Global Administrators", value: known(x.roles?.global_administrators), note: "Microsoft advises fewer than five" },
      ]} />
      {missing_reports.length > 0 && <Notice tone="warn" title={`${plural(missing_reports.length, "report")} not included`}>{missing_reports.map(reportName).join(", ")}. Figures that need them say “Not measured”, never zero.</Notice>}
      {warnings.length > 0 && <Notice tone="warn" title="Notes from reading the files"><ul className="list-disc pl-4">{warnings.map((w) => <li key={w} className="[overflow-wrap:anywhere]">{w.replace(/^([a-z_]+): /, (_, k) => `${reportName(k)}: `)}</li>)}</ul></Notice>}
      <Grid>
        <Region title="Identity" note={x.users?.sign_in_data_for ? `Sign-in dates known for ${plural(x.users.sign_in_data_for, "account")}` : undefined}>
          {x.users ? <Facts className="" rows={[["Accounts", known(x.users.total)], ["Enabled", known(x.users.enabled)], ["Disabled", known(x.users.disabled)], [`No sign-in for ${x.users.stale_after_days} days`, known(x.users.stale)]]} /> : <Missing what="users" />}
          {x.guests && <Facts className="" rows={[["Guests", known(x.guests.total)], ["Guests with no recent sign-in", known(x.guests.stale)], ["Invitations not accepted", known(x.guests.pending_invitations)]]} />}
        </Region>
        <Region title="Privileged roles" note={x.roles ? `${plural(x.roles.privileged_users, "account")} with a privileged role` : undefined}>{x.roles ? <Bars data={Object.entries(x.roles.by_role as Record<string, number>).slice(0, 8).map(([name, value]) => ({ name, value }))} /> : <Missing what="role assignments" />}</Region>
        <Region title="Multi-factor authentication" note="Registration shows a method exists. It does not show that MFA is enforced.">
          {mfa ? <div className="space-y-5"><div><p className="mb-1.5 flex justify-between text-label"><span className="text-ink-2">Registered</span><span className="tabular-nums">{mfa.registered} of {mfa.users_measured}</span></p><Bar label="Accounts registered for MFA" value={mfa.registered} max={mfa.users_measured || 1} /></div><Facts className="" rows={[["Administrators not registered", <Status key="a" tone={mfa.administrators_without_mfa ? "crit" : "good"}>{String(mfa.administrators_without_mfa)}</Status>], ["Able to sign in without a password", known(mfa.passwordless_capable)]]} />{Object.keys(mfa.methods).length > 0 && <><h3 className="text-label font-medium">Methods registered</h3><Bars data={Object.entries(mfa.methods as Record<string, number>).map(([name, value]) => ({ name, value, label: METHODS[name] ?? name }))} /></>}</div> : <Missing what="MFA registration" />}
        </Region>
        <Region title="Conditional Access">
          {ca ? <div className="space-y-5"><Segments label="Policies by state" data={[{ name: "enabled", value: ca.enabled, color: "var(--bf-chart-3)" }, { name: "report_only", value: ca.report_only, color: "var(--bf-chart-4)" }, { name: "disabled", value: ca.disabled, color: "var(--bf-text-3)" }]} /><Facts className="" rows={[["One policy requires MFA for everyone", <YesNo key="m" v={ca.mfa_for_all_users} />], ["Legacy authentication blocked for everyone", <YesNo key="l" v={ca.legacy_authentication_blocked} />]]} /><p className="text-cap text-ink-3">“No” means no single enabled policy does this. Several narrower policies, or security defaults, could still cover it.</p></div> : <Missing what="Conditional Access" />}
        </Region>
        <Region title="Devices" note={device ? `${plural(device.total, "device")} enrolled in Intune` : undefined}>
          {device ? <div className="space-y-5"><Segments label="Device compliance" data={COMPLIANCE.map(([k, name, color]) => ({ name, value: device.by_compliance[k] ?? 0, color })).filter((d, i) => d.value || i < 2)} /><Facts className="" rows={[["Not encrypted", known(device.unencrypted)], [`No check-in for ${device.stale_after_days} days`, known(device.stale)], ["Operating systems", Object.entries(device.by_os as Record<string, number>).map(([k, n]) => `${k} ${n}`).join(", ")]]} /></div> : <Missing what="devices" />}
        </Region>
        <Region title="Secure Score" note={score ? `${score.current ?? "–"} of ${score.maximum ?? "–"} points${score.date ? ` on ${day(score.date)}` : ""}` : undefined}>{!score ? <Missing what="Secure Score" /> : score.history.filter((h: any) => h.percent != null).length > 1 ? <TimeChart kind="line" height={200} title="Secure Score history" unit="%" x="date" format={(v) => day(v)} data={score.history.filter((h: any) => h.percent != null)} series={[{ key: "percent", label: "Secure Score", color: "var(--bf-chart-1)" }]} /> : <p className="text-ink-3">This report holds a single day, so there is no trend to draw.</p>}</Region>
        <Region title="Alerts"><p className="text-ink-2">Not measured. None of the reports this page accepts contain security alerts, so nothing can be said about them here. To look for suspicious sign-ins, <Link href="/soc?tab=logs&new=1" className="text-cyan underline">import a sign-in or audit log</Link>.</p></Region>
        <Region title="Licences">{x.licences ? x.licences.products.length ? <div className="overflow-x-auto"><table className="w-full text-left text-label"><thead><tr className="text-cap text-ink-3">{["Product", "Assigned", "Bought", "Spare"].map((h, i) => <th key={h} scope="col" className={i ? "py-1 pl-4 text-right font-medium" : "py-1 font-medium"}>{h}</th>)}</tr></thead><tbody>{x.licences.products.slice(0, 12).map((p: any) => <tr key={p.name} className="border-t border-line"><td className="py-2 [overflow-wrap:anywhere]">{p.name}</td><td className="py-2 pl-4 text-right tabular-nums">{p.assigned}</td><td className="py-2 pl-4 text-right tabular-nums">{p.total}</td><td className="py-2 pl-4 text-right tabular-nums">{p.available}</td></tr>)}</tbody></table></div> : <p className="text-ink-3">The report has no products with usable totals.</p> : <Missing what="licences" />}</Region>
      </Grid>
      <Region title="Most important recommendations" actions={<LinkButton small href={`/microsoft?tab=recommendations&snapshot=${s.id}`}>View all {findings.length}</LinkButton>}><ul>{findings.slice(0, 5).map((f) => <li key={f.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line py-2.5"><span className="min-w-0 flex-1 basis-64 text-label font-medium">{f.title}</span><Status value={f.severity === "informational" ? "info" : f.severity}>{words(f.severity)}</Status></li>)}</ul></Region>
    </>
  );
}
