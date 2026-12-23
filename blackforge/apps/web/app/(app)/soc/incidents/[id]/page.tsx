import { IncidentDetail } from "@/components/soc/incident";
export const metadata = { title: "Incident" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <IncidentDetail id={(await params).id} />; }
