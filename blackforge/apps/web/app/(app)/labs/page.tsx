import type { Metadata } from "next";
import { Labs } from "@/components/labs/labs";
export const metadata: Metadata = { title: "Labs" };
export default function Page() { return <Labs />; }
