import type { MetadataRoute } from "next";
import { brand } from "@/lib/brand";

/**
 * Web app manifest: lets staff install the suite from the browser onto a phone, tablet or computer.
 * It names the application and its icons only; it carries no data and is served without a session.
 * Icons are PNG renderings of public/brand/mark.svg (see public/brand/README.md).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: brand.full,
    short_name: brand.appShortName,
    description: brand.description,
    lang: "en-GB",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: brand.themeColor.dark,
    theme_color: brand.themeColor.dark,
    categories: ["business", "productivity"],
    icons: [
      { src: "/brand/app/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/app/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Today", url: "/today" },
      { name: "Approval Centre", url: "/review" },
      { name: "All Enquiries", url: "/enquiries" },
      { name: "Notifications", url: "/notifications" },
      { name: "Search", url: "/search" },
    ],
  };
}
