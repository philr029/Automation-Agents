import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { brand } from "@/lib/brand";
export async function GET(req: Request) {
  const t = (new URL(req.url).searchParams.get("t") ?? brand.tagline).slice(0, 110), font = await readFile(path.join(process.cwd(), "node_modules/geist/dist/fonts/geist-sans/Geist-SemiBold.ttf"));
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#081426", color: "#F8FAFC", fontFamily: "Geist" }}><div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 40 }}><svg width="60" height="60" viewBox="0 0 64 64"><path d="M49.34 45.54A22 22 0 1 1 49.34 18.46" fill="none" stroke="#F8FAFC" strokeWidth="9" /><path d="M55.77 22.36A22 22 0 0 1 55.77 41.64" fill="none" stroke="#10B981" strokeWidth="9" /></svg>{brand.name}</div><div style={{ display: "flex", fontSize: t.length > 60 ? 62 : 80, lineHeight: 1.05, letterSpacing: "-0.04em", maxWidth: 960 }}>{t}</div><div style={{ display: "flex", fontSize: 28, color: "#9DABBE" }}>{brand.tagline}</div></div>, { width: 1200, height: 630, fonts: [{ name: "Geist", data: font, weight: 600 }], headers: { "cache-control": "public, max-age=86400" } });
}
