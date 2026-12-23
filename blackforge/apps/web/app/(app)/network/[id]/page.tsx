import { CaptureDetail } from "@/components/network/capture";
export const metadata = { title: "Packet capture" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <CaptureDetail id={(await params).id} />; }
