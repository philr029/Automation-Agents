import "server-only";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { cache } from "react";
import { appUrl, brand } from "./brand";
import { asService } from "./db";
import { gbp } from "./format";
export type Price = { code: string; name: string; category: string; amount: number | null; unit: string; from_price: boolean; description: string; features: string[] };
export const prices = cache(() => asService((q) => q("select * from price_items where active order by position")) as unknown as Promise<Price[]>);
export const words = cache(async () => Object.fromEntries((await asService((q) => q("select key, value from site_content"))).map((r) => [r.key, r.value])) as Record<string, string>);
export const vat = cache(async () => ((await asService((q) => q("select value from settings where key = 'vat'")))[0]?.value ?? { registered: false, rate: 20 }) as { registered: boolean; rate: number });
export const priceText = (p?: Price) => (!p ? "" : p.amount === null ? "By quote" : `${p.from_price ? "from " : ""}${gbp(p.amount)}${p.unit === "fixed" ? "" : ` ${p.unit.replace("per month", "a month")}`}`);
export const vatText = async () => ((await vat()).registered ? "Prices exclude VAT." : "We are not VAT registered, so no VAT is added.");
export const nonce = async () => (await headers()).get("x-nonce") ?? undefined;
/** One place for canonical address, social card and description. */
export const meta = (title: string, description: string, path: string, more: Metadata = {}): Metadata => ({ title, description, alternates: { canonical: path }, openGraph: { title, description, url: path, siteName: brand.name, locale: "en_GB", type: "website", images: [`/api/og?t=${encodeURIComponent(title)}`] }, ...more });
export const crumbLd = (items: { label: string; href?: string }[]) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: items.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.label, ...(c.href ? { item: appUrl() + c.href } : {}) })) });
