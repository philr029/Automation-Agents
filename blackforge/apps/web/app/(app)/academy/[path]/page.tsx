import type { Metadata } from "next";
import { PathView } from "@/components/academy/path";
export const metadata: Metadata = { title: "Learning path" };
export default async function Page({ params }: { params: Promise<{ path: string }> }) { return <PathView slug={(await params).path} />; }
