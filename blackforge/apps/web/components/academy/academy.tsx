"use client";
import { useEffect } from "react";
import { useGet } from "@/lib/api";
import { useParam } from "@/lib/params";
import { Page, Tab, Tabs } from "../ui";
import { Badges } from "./badges";
import { Certifications } from "./certifications";
import { External } from "./external";
import { Learn } from "./learn";
import { Plan } from "./plan";
import { Review } from "./review";

export function Academy() {
  const [tab, setTab] = useParam("tab", "learn"), due = useGet<{ items: unknown[] }>("/learn/flashcards/due", { staleTime: 30_000 });
  const tabs = [{ id: "learn", label: "Learn" }, { id: "review", label: "Review", count: due.data?.items.length }, { id: "plan", label: "Plan" }, { id: "certifications", label: "Certifications" }, { id: "badges", label: "Badges" }, { id: "external", label: "Other platforms" }];
  // On a phone the row of tabs scrolls, so bring the current one into view.
  useEffect(() => { const t = document.querySelector<HTMLElement>("main [role=tab][data-state=active]"), row = t?.parentElement; if (t && row && row.scrollWidth > row.clientWidth) row.scrollLeft = t.offsetLeft - row.clientWidth / 2 + t.offsetWidth / 2; }, [tab]);
  return (
    <Page title="Academy" sub="Original lessons, spaced review and a study plan. Your progress is private to you.">
      <Tabs value={tabs.some((t) => t.id === tab) ? tab : "learn"} onChange={setTab} tabs={tabs}>
        <Tab id="learn"><Learn /></Tab><Tab id="review"><Review /></Tab><Tab id="plan"><Plan /></Tab>
        <Tab id="certifications"><Certifications /></Tab><Tab id="badges"><Badges /></Tab><Tab id="external"><External /></Tab>
      </Tabs>
    </Page>
  );
}
