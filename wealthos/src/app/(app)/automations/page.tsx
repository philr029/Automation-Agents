import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, CircleX, Clock, LoaderCircle, Play } from "lucide-react";
import { markNotificationsRead } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Badge, Card, CardBody, CardHeader, Note, PageHeader, TableWrap, Td, Th } from "@/components/ui";
import { env } from "@/lib/env";
import { JOBS } from "@/lib/jobs/registry";
import { requireContext } from "@/lib/session";
import { runJobNow, setJobEnabled } from "./actions";

export const metadata: Metadata = { title: "Automations" };

const when = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso)) + " UTC" : "—";

function Status({ status }: { status: "running" | "succeeded" | "failed" }) {
  return status === "succeeded" ? (
    <Badge tone="positive">
      <CircleCheck className="size-3" aria-hidden />
      Succeeded
    </Badge>
  ) : status === "failed" ? (
    <Badge tone="negative">
      <CircleX className="size-3" aria-hidden />
      Failed
    </Badge>
  ) : (
    <Badge tone="accent">
      <LoaderCircle className="size-3" aria-hidden />
      Running
    </Badge>
  );
}

export default async function AutomationsPage() {
  const ctx = await requireContext();
  const [runs, settings, notifications] = await Promise.all([
    ctx.store.list("job_runs", { orderBy: "started_at", limit: 200 }),
    ctx.store.list("job_settings"),
    ctx.store.list("notifications", { orderBy: "created_at", limit: 30 }),
  ]);
  const enabled = new Map(settings.map((s) => [s.job_key, s.enabled]));
  const name = new Map(JOBS.map((j) => [j.key, j.name]));
  const scheduler = Boolean(env.cronSecret());
  const unread = notifications.filter((n) => !n.read).length;
  return (
    <>
      <PageHeader title="Automations" description="Scheduled jobs that keep the app current and raise reminders. They read your data and write snapshots and notifications; none can move money." />
      {!scheduler ? (
        <Note kind="warning" className="mb-4">
          The scheduler is not configured on this server (no CRON_SECRET), so jobs will not run on their own. You can still run each one by hand below. See docs/DEPLOYMENT.md.
        </Note>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {JOBS.map((job) => {
          const on = enabled.get(job.key) ?? true;
          const last = runs.find((r) => r.job_key === job.key);
          return (
            <Card key={job.key} data-job={job.key}>
              <CardBody className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-[17px] font-semibold tracking-tight">{job.name}</h2>
                  <Badge tone={on ? "positive" : "neutral"}>{on ? "On" : "Off"}</Badge>
                </div>
                <p className="flex-1 text-sm leading-relaxed text-ink-3">{job.description}</p>
                <dl className="space-y-1 text-[13px]">
                  <div className="flex items-center gap-2 text-ink-2">
                    <Clock className="size-3.5 text-ink-3" aria-hidden />
                    <dt className="sr-only">Schedule</dt>
                    <dd>{job.schedule}</dd>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-ink-3">
                    <dt>Last run:</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      {last ? (
                        <>
                          {when(last.started_at)} <Status status={last.status} />
                        </>
                      ) : (
                        "Never"
                      )}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  <ActionButton action={runJobNow.bind(null, job.key)} variant="secondary" size="sm" pendingLabel="Running…">
                    <Play />
                    Run now
                  </ActionButton>
                  <ActionButton action={setJobEnabled.bind(null, job.key, !on)} variant="ghost" size="sm">
                    {on ? "Switch off" : "Switch on"}
                  </ActionButton>
                </div>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card className="mt-4" id="notifications">
        <CardHeader
          title="Notifications"
          description="Reminders and results raised by the jobs above."
          action={
            unread > 0 ? (
              <ActionButton action={markNotificationsRead} variant="secondary" size="sm">
                Mark all read
              </ActionButton>
            ) : undefined
          }
        />
        <CardBody>
          {notifications.length === 0 ? (
            <p className="text-sm text-ink-3">No notifications yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {notifications.map((n) => (
                <li key={n.id} className="py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium">
                      {!n.read ? <span className="mr-2 inline-block size-2 rounded-full bg-accent align-middle" aria-label="Unread" role="img" /> : null}
                      {n.title}
                    </span>
                    <span className="shrink-0 text-[13px] text-ink-3">{when(n.created_at)}</span>
                  </div>
                  {n.body ? <p className="mt-0.5 text-ink-2">{n.body}</p> : null}
                  {n.href ? (
                    <Link href={n.href} className="mt-1 inline-block text-[13px] text-accent">
                      Open
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader title="Run history" description="The latest 40 runs, with what each one did." />
        {runs.length === 0 ? (
          <p className="px-5 pb-5 pt-3 text-sm text-ink-3">No job has run yet.</p>
        ) : (
          <TableWrap label="Job run history" className="mt-2">
            <thead>
              <tr>
                <Th>Started</Th>
                <Th>Job</Th>
                <Th>Trigger</Th>
                <Th>Status</Th>
                <Th numeric>Attempts</Th>
                <Th>Log</Th>
              </tr>
            </thead>
            <tbody>
              {runs.slice(0, 40).map((r) => (
                <tr key={r.id}>
                  <Td className="whitespace-nowrap">{when(r.started_at)}</Td>
                  <Td>{name.get(r.job_key) ?? r.job_key}</Td>
                  <Td className="text-ink-2">{r.trigger === "manual" ? "Manual" : "Schedule"}</Td>
                  <Td>
                    <Status status={r.status} />
                  </Td>
                  <Td numeric>{r.attempts}</Td>
                  <Td className="max-w-[320px] text-[13px] text-ink-2">{r.status === "failed" ? r.error : r.log}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </>
  );
}
