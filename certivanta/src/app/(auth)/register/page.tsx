import Link from "next/link";
import { ActionForm, Input, Tick } from "@/components/client";
import { register } from "../actions";
export const metadata = { title: "Create an account", robots: { index: false } };
export default function Page() { return <div className="max-w-md"><h1>Create your account</h1><p className="mb-6 mt-2 text-muted">You will be the administrator. You can invite colleagues once you are in.</p>
  <ActionForm action={register} submit="Create account"><Input name="name" label="Your name" autoComplete="name" required /><Input name="organisation" label="Organisation" autoComplete="organization" required /><Input name="employees" label="Number of employees" type="number" min={1} inputMode="numeric" optional /><Input name="email" label="Work email" type="email" autoComplete="username" required /><Input name="password" label="Password" type="password" autoComplete="new-password" help="At least 12 characters. Three random words work well." required /><Tick name="terms" label={<>I agree to the <Link className="link" href="/terms">terms</Link> and have read the <Link className="link" href="/privacy">privacy notice</Link>.</>} /></ActionForm>
  <p className="mt-6 text-muted">Already have an account? <Link className="link" href="/login">Sign in</Link></p></div>; }
