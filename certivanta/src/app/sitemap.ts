import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/brand";
import { articles, isoFrameworks, kbArticles } from "@/lib/content";
import { asService } from "@/lib/db";
import { freeTools, siteServices } from "@/lib/services";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> { const u = (p: string, d?: string) => ({ url: appUrl() + p, ...(d ? { lastModified: d } : {}) }), courses = await asService((q) => q("select slug from courses where status = 'published'")); return [...["/", "/about", "/services", "/industries", "/iso", "/academy", "/software", "/pricing", "/assessments", "/resources", "/blog", "/help", "/faq", "/support", "/contact", "/book", "/privacy", "/cookies", "/terms", "/accessibility", "/security", "/status", "/verify"].map((p) => u(p)), ...siteServices.map((s) => u(`/${s.slug}`)), ...isoFrameworks().map((f) => u(`/iso/${f.code}`, f.verifiedOn)), ...freeTools.map((t) => u(`/assessments/${t.slug}`)), ...courses.map((c) => u(`/academy/${c.slug}`)), ...articles().map((a) => u(`/blog/${a.slug}`, a.published)), ...kbArticles().map((a) => u(`/help/${a.slug}`))]; }
