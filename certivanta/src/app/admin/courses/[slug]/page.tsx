import { notFound } from "next/navigation";
import { CourseEditor } from "@/components/course-editor";
import { Head } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
export const metadata = { title: "Edit course" };
export default async function Page({ params }: { params: Promise<{ slug: string }> }) { const { slug } = await params, s = await requirePlatform(), [c] = await dbFor(s, (q) => q("select * from courses where slug = $1", [slug])); if (!c) notFound(); return <><Head crumbs={[{ href: "/admin/courses", label: "Courses" }, { label: c.title }]} title={c.title} intro="Learners see changes as soon as you save a published course." /><CourseEditor key={c.version} slug={slug} version={c.version} status={c.status} maxAttempts={c.max_attempts} content={c.content} /></>; }
