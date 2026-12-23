import type { Metadata } from "next";
import { Article } from "@/components/knowledge/article";
export const metadata: Metadata = { title: "Note" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Article key={id} id={id} />; }
