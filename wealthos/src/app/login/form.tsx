"use client";

import { useActionState } from "react";
import { Button, Input, Label } from "@/components/ui";
import { signIn, verifyMfa, type AuthState } from "./actions";

const initial: AuthState = {};

export function SignInForm() {
  const [state, action, pending] = useActionState(signIn, initial);
  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
      </div>
      <div>
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {state.error ? (
        <p role="alert" className="rounded-xl bg-negative-soft px-3 py-2 text-sm text-negative">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

export function VerifyForm() {
  const [state, action, pending] = useActionState(verifyMfa, initial);
  return (
    <form action={action} className="space-y-4">
      <div>
        <Label htmlFor="code">6-digit code</Label>
        <Input id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required autoFocus className="tabular text-center text-lg tracking-[0.4em]" />
      </div>
      {state.error ? (
        <p role="alert" className="rounded-xl bg-negative-soft px-3 py-2 text-sm text-negative">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="w-full" disabled={pending}>
        {pending ? "Checking…" : "Verify"}
      </Button>
    </form>
  );
}
