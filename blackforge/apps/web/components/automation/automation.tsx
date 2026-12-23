"use client";
import { useParam } from "@/lib/params";
import { Page, Tab, Tabs } from "../ui";
import { Health } from "./health";
import { Jobs } from "./jobs";
import { Schedules } from "./schedules";
import { Workflows } from "./workflows";

const TABS = [{ id: "schedules", label: "Schedules" }, { id: "workflows", label: "Workflows" }, { id: "jobs", label: "Jobs" }, { id: "health", label: "Health" }];
export function Automation() {
  const [tab, setTab] = useParam("tab", "schedules"), value = TABS.some((t) => t.id === tab) ? tab : "schedules";
  return (
    <Page title="Automation" sub="Schedules and workflows choose from a fixed list of BLACKFORGE jobs and actions. Nothing here can run a command, a script or code, or call an address you type in.">
      <Tabs value={value} onChange={setTab} tabs={TABS}><Tab id="schedules"><Schedules /></Tab><Tab id="workflows"><Workflows /></Tab><Tab id="jobs"><Jobs /></Tab><Tab id="health"><Health /></Tab></Tabs>
    </Page>
  );
}
