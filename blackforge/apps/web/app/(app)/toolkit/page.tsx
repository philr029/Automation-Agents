import { Suspense } from "react";
import { Toolkit } from "@/components/toolkit";
export const metadata = { title: "Toolkit" };
export default function Page() { return <Suspense><Toolkit /></Suspense>; }
