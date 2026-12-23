"use client";
import { useEffect } from "react";
import { useParam } from "@/lib/params";
import { Page, Tab, Tabs } from "../ui";
import { Ai } from "./ai";
import { Audit } from "./audit";
import { Data } from "./data";
import { Members } from "./members";
import { Profile } from "./profile";
import { Security } from "./security";
import { Usage } from "./usage";

const TABS = [{ id: "profile", label: "Profile" }, { id: "security", label: "Security" }, { id: "members", label: "Members" }, { id: "ai", label: "Forge AI" }, { id: "usage", label: "Usage" }, { id: "data", label: "Your data" }, { id: "audit", label: "Audit log" }];
export function Settings() {
  const [tab, setTab] = useParam("tab", "profile"), value = TABS.some((t) => t.id === tab) ? tab : "profile";
  // The tab row scrolls sideways on a phone, so bring the open tab into view.
  useEffect(() => { const el = document.querySelector<HTMLElement>('main [role="tab"][data-state="active"]'), row = el?.closest<HTMLElement>('[role="tablist"]'); if (el && row) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2; }, [value]);
  return (
    <Page title="Settings">
      <Tabs value={value} onChange={setTab} tabs={TABS}><Tab id="profile"><Profile /></Tab><Tab id="security"><Security /></Tab><Tab id="members"><Members /></Tab><Tab id="ai"><Ai /></Tab><Tab id="usage"><Usage /></Tab><Tab id="data"><Data /></Tab><Tab id="audit"><Audit /></Tab></Tabs>
    </Page>
  );
}
