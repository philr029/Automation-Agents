"use client";
import { useEffect } from "react";
import { useParam } from "@/lib/params";
import { Page, Tab, Tabs } from "../ui";
import { Advisories } from "./advisories";
import { Attack } from "./attack";
import { Software, Watchlist } from "./inventory";
import { Saved } from "./saved";
import { Sources } from "./sources";

const TABS = [{ id: "advisories", label: "Advisories" }, { id: "saved", label: "Saved" }, { id: "attack", label: "ATT&CK coverage" }, { id: "watchlist", label: "Watchlist" }, { id: "software", label: "Software" }, { id: "sources", label: "Sources" }];
export function Intel() {
  const [tab, setTab] = useParam("tab", "advisories"), value = TABS.some((t) => t.id === tab) ? tab : "advisories";
  // The tab row scrolls sideways on a phone, so bring the open tab into view.
  useEffect(() => { const el = document.querySelector<HTMLElement>('main [role="tab"][data-state="active"]'), row = el?.closest<HTMLElement>('[role="tablist"]'); if (el && row) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2; }, [value]);
  return (
    <Page title="Threat intelligence" sub="Published advisories from public sources, matched by name against what you run. An advisory is not evidence that you are affected.">
      <Tabs value={value} onChange={setTab} tabs={TABS}>
        <Tab id="advisories"><Advisories /></Tab><Tab id="saved"><Saved /></Tab><Tab id="attack"><Attack /></Tab><Tab id="watchlist"><Watchlist /></Tab><Tab id="software"><Software /></Tab><Tab id="sources"><Sources /></Tab>
      </Tabs>
    </Page>
  );
}
