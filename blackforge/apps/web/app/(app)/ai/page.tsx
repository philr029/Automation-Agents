import { Suspense } from "react";
import { ForgeAI } from "@/components/ai";
export const metadata = { title: "Forge AI" };
export default function Page() { return <Suspense><ForgeAI /></Suspense>; }
