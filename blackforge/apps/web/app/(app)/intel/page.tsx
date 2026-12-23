import type { Metadata } from "next";
import { Intel } from "@/components/intel/intel";
export const metadata: Metadata = { title: "Threat intelligence" };
export default function Page() { return <Intel />; }
