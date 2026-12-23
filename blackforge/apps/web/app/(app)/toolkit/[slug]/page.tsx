import { getToolMeta } from "@blackforge/toolkit/meta";
import { notFound } from "next/navigation";
import { ToolPage } from "@/components/toolkit/tool";
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P) { return { title: getToolMeta((await params).slug)?.name ?? "Toolkit" }; }
export default async function Page({ params }: P) { const { slug } = await params; if (!getToolMeta(slug)) notFound(); return <ToolPage key={slug} slug={slug} />; }
