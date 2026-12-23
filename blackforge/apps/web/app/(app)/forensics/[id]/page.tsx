import type { Metadata } from "next";
import { ForensicCase } from "@/components/forensics/case";
export const metadata: Metadata = { title: "Case" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <ForensicCase id={(await params).id} />; }
