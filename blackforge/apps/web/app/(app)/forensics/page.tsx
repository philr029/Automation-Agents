import type { Metadata } from "next";
import { Forensics } from "@/components/forensics";
export const metadata: Metadata = { title: "Forensics" };
export default function Page() { return <Forensics />; }
