import type { Metadata } from "next";
import { Library } from "@/components/knowledge/library";
export const metadata: Metadata = { title: "Knowledge base" };
export default function Page() { return <Library />; }
