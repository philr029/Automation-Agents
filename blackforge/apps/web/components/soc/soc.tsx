"use client";
import { Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, Page, Tab, Tabs } from "@/components/ui";
import { useGet } from "@/lib/api";
import { useCan } from "@/lib/me";
import { Alerts } from "./alerts";
import { Incidents } from "./incidents";
import { Logs } from "./logs";
import { EntityMap } from "./map";
import { Risks } from "./risks";
import { Rules } from "./rules";
import { useUrl } from "./shared";

const SUB: Record<string, string> = {
  alerts: "Suspicious activity found in imported logs. Check the evidence, then dismiss it, mark it triaged or escalate it.",
  incidents: "Investigations, from first report to review.",
  logs: "Import log files, search their events and see what the detection rules noticed.",
  risks: "What could go wrong, how much it would matter and what is being done about it.",
  rules: "What each detection looks for, and the ordinary activity that can set it off.",
  map: "Accounts, addresses and hosts that alerts have in common.",
};
export function Soc() {
  const url = useUrl(), router = useRouter(), can = useCan(), raw = url.get("tab", "alerts"), tab = raw in SUB ? raw : "alerts";
  const fresh = useGet<{ total: number }>("/alerts?status=new&limit=1", { refetchInterval: 60_000 }), active = useGet<{ total: number }>("/incidents?status=new,investigating,contained&limit=1");
  const create = () => url.set({ new: "1" });
  return (
    <Page title="Security operations" sub={SUB[tab]} actions={can && (tab === "incidents" ? <Button kind="primary" icon={Plus} onClick={create}>New incident</Button> : tab === "logs" ? <Button kind="primary" icon={Upload} onClick={create}>Import logs</Button> : tab === "risks" ? <Button kind="primary" icon={Plus} onClick={create}>New risk</Button> : tab === "alerts" ? <Button icon={Upload} onClick={() => router.push("/soc?tab=logs&new=1")}>Import logs</Button> : null)}>
      <Tabs value={tab} onChange={(t) => router.replace(t === "alerts" ? "/soc" : `/soc?tab=${t}`, { scroll: false })} tabs={[{ id: "alerts", label: "Alerts", count: fresh.data?.total }, { id: "incidents", label: "Incidents", count: active.data?.total }, { id: "logs", label: "Logs" }, { id: "map", label: "Entity map" }, { id: "risks", label: "Risks" }, { id: "rules", label: "Detection rules" }]}>
        <Tab id="alerts"><Alerts /></Tab><Tab id="incidents"><Incidents /></Tab><Tab id="logs"><Logs /></Tab><Tab id="map"><EntityMap /></Tab><Tab id="risks"><Risks /></Tab><Tab id="rules"><Rules /></Tab>
      </Tabs>
    </Page>
  );
}
