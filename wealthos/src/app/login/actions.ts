"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appMode, env } from "@/lib/env";
import { limit } from "@/lib/security/rate-limit";
import { createUserClient } from "@/lib/supabase/server";

export interface AuthState {
  error?: string;
  /** Returned by enrolment so the page can show the QR code and secret. */
  enrol?: { factorId: string; qr: string; secret: string };
  message?: string;
}

const credentials = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });
const code = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}

// One deliberately vague message for every failure, so the form does not
// reveal whether an email address has an account.
const GENERIC = "Those details were not recognised.";

export async function signIn(_prev: AuthState, form: FormData): Promise<AuthState> {
  if (appMode() !== "supabase") return { error: "Sign-in is not configured." };
  const parsed = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return { error: GENERIC };
  const email = parsed.data.email.toLowerCase();
  const ip = await clientIp();
  if (!limit("login", `ip:${ip}`).allowed || !limit("login", `email:${email}`).allowed) {
    return { error: "Too many attempts. Wait 15 minutes and try again." };
  }
  const allowed = env.allowedEmails();
  if (allowed.length > 0 && !allowed.includes(email)) return { error: GENERIC };

  const supabase = await createUserClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: parsed.data.password });
  if (error) return { error: GENERIC };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") redirect("/login/verify");
  redirect("/");
}

export async function verifyMfa(_prev: AuthState, form: FormData): Promise<AuthState> {
  const parsed = code.safeParse(form.get("code"));
  if (!parsed.success) return { error: "Enter the 6-digit code from your authenticator app." };
  if (!limit("login", `mfa:${await clientIp()}`).allowed) return { error: "Too many attempts. Wait 15 minutes and try again." };
  const supabase = await createUserClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp?.find((f) => f.status === "verified");
  if (!factor) redirect("/login");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data });
  if (error) return { error: "That code was not accepted. Check the time on your device and try again." };
  redirect("/");
}

export async function signOut(): Promise<void> {
  if (appMode() === "supabase") {
    const supabase = await createUserClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}

/* ------------------------- Two-step verification ------------------------- */

/** Whether the signed-in user has a verified authenticator. */
export async function mfaEnabled(): Promise<boolean> {
  if (appMode() !== "supabase") return false;
  const supabase = await createUserClient();
  const { data } = await supabase.auth.mfa.listFactors();
  return (data?.totp ?? []).some((f) => f.status === "verified");
}

const TOO_MANY: AuthState = { error: "Too many attempts. Wait a few minutes and try again." };

export async function startMfaEnrolment(): Promise<AuthState> {
  if (appMode() !== "supabase") return { error: "Two-step verification needs a connected database." };
  const supabase = await createUserClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return { error: "Your session has ended. Sign in again." };
  if (!limit("login", `mfa:${user.user.id}`).allowed) return TOO_MANY;
  // Clear any half-finished enrolment so a fresh QR code can be issued.
  const { data: existing } = await supabase.auth.mfa.listFactors();
  for (const f of existing?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Authenticator ${Date.now()}` });
  if (error || !data) return { error: "Could not start setup. Try again." };
  return { enrol: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

export async function confirmMfaEnrolment(factorId: string, value: string): Promise<AuthState> {
  const parsed = code.safeParse(value);
  if (!parsed.success || !z.string().uuid().safeParse(factorId).success) return { error: "Enter the 6-digit code from your authenticator app." };
  const supabase = await createUserClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return { error: "Your session has ended. Sign in again." };
  if (!limit("login", `mfa:${user.user.id}`).allowed) return TOO_MANY;
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: parsed.data });
  if (error) return { error: "That code was not accepted. Try again with a fresh code." };
  return { message: "Two-step verification is on." };
}

export async function removeMfa(): Promise<AuthState> {
  if (appMode() !== "supabase") return { error: "Not available." };
  const supabase = await createUserClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return { error: "Your session has ended. Sign in again." };
  if (!limit("login", `mfa:${user.user.id}`).allowed) return TOO_MANY;
  const { data } = await supabase.auth.mfa.listFactors();
  for (const f of data?.all ?? []) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) return { error: "Could not turn it off. Sign in again and retry." };
  }
  return { message: "Two-step verification is off." };
}
