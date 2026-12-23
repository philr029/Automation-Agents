import type { Metadata } from "next";
import { AdvisoryDetail } from "@/components/intel/detail";
export const metadata: Metadata = { title: "Advisory" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <AdvisoryDetail id={(await params).id} />; }
