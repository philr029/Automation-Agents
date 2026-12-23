import type { Metadata } from "next";
import { Engagement } from "@/components/engagements/detail";
export const metadata: Metadata = { title: "Engagement" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Engagement id={(await params).id} />; }
