import { ActionForm, Input } from "@/components/client";
import { requestReset } from "../actions";
export const metadata = { title: "Reset your password", robots: { index: false } };
export default function Page() { return <div className="max-w-md"><h1>Reset your password</h1><p className="mb-6 mt-2 text-muted">Enter your email and we will send you a link.</p><ActionForm action={requestReset} submit="Send the link"><Input name="email" label="Email" type="email" autoComplete="username" required /></ActionForm></div>; }
