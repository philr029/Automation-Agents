import type { Metadata } from "next";
import { Microsoft } from "@/components/microsoft/microsoft";
export const metadata: Metadata = { title: "Microsoft security" };
export default function Page() { return <Microsoft />; }
