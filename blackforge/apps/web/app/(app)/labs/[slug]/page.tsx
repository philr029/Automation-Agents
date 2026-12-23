import type { Metadata } from "next";
import { LabView } from "@/components/labs/lab";
export const metadata: Metadata = { title: "Lab" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params; return <LabView key={slug} slug={slug} />; }
