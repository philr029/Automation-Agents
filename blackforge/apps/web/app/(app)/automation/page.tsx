import type { Metadata } from "next";
import { Automation } from "@/components/automation/automation";
export const metadata: Metadata = { title: "Automation" };
export default function Page() { return <Automation />; }
