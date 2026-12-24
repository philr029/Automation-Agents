import type { Metadata } from "next";
import Link from "next/link";
import { docs } from "@/lib/docs";
export const metadata: Metadata = { title: "Documentation" };
export default function Docs() { return <div className="py-12"><h1>Documentation</h1><ul className="mt-8 max-w-3xl divide-y divide-line border-y border-line">{Object.entries(docs).map(([k, d]) => <li key={k}><Link href={`/docs/${k}`} className="block py-4 hover:text-accent"><span className="text-lg font-medium">{d.title}</span><span className="block text-muted">{d.summary}</span></Link></li>)}</ul></div>; }
