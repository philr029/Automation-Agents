import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOut, verifyMfa } from "@/app/actions";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm } from "@/components/form";
import { Card, Input } from "@/components/ui";
import { getSession } from "@/lib/auth";
export const metadata: Metadata = { title: "Enter your code" };
export default async function Verify() { const s = await getSession(); if (!s) redirect("/login"); if (!s.mfaEnabled || s.mfaPassed) redirect("/app"); return <AuthFrame title="Enter your code" intro="Open your authenticator app and type the 6-digit code."><Card><ActionForm action={verifyMfa} submit="Continue"><Input label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus /></ActionForm></Card><form action={signOut} className="mt-4"><button className="link min-h-6">Sign in as someone else</button></form></AuthFrame>; }
