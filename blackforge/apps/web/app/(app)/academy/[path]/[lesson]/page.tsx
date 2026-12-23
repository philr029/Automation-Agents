import type { Metadata } from "next";
import { LessonView } from "@/components/academy/lesson";
export const metadata: Metadata = { title: "Lesson" };
export default async function Page({ params }: { params: Promise<{ path: string; lesson: string }> }) { const p = await params; return <LessonView key={`${p.path}/${p.lesson}`} path={p.path} slug={p.lesson} />; }
