import type { Metadata } from "next";
import { Evidence } from "@/components/forensics/evidence";
export const metadata: Metadata = { title: "Evidence" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Evidence id={(await params).id} />; }
