import { AlertDetail } from "@/components/soc/alert";
export const metadata = { title: "Alert" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <AlertDetail id={(await params).id} />; }
