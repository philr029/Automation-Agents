import type { MetadataRoute } from "next";
import { appUrl, demoMode } from "@/lib/brand";
export const dynamic = "force-dynamic";
/** Demonstration copies are never indexed. */
export default function robots(): MetadataRoute.Robots { return demoMode() ? { rules: { userAgent: "*", disallow: "/" } } : { rules: { userAgent: "*", allow: ["/", "/api/og"], disallow: ["/app", "/admin", "/account", "/api/", "/login", "/verify/", "/invite", "/reset"] }, sitemap: `${appUrl()}/sitemap.xml` }; }
