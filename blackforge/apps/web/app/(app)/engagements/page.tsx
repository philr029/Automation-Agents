import type { Metadata } from "next";
import { Engagements } from "@/components/engagements";
export const metadata: Metadata = { title: "Engagements" };
export default function Page() { return <Engagements />; }
