import type { Metadata } from "next";
import { Finding } from "@/components/findings/detail";
export const metadata: Metadata = { title: "Finding" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <Finding id={(await params).id} />; }
