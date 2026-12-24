import type { Metadata } from "next";
import { contact } from "@/app/actions";
import { ActionForm } from "@/components/form";
import { Area, Card, Input } from "@/components/ui";
export const metadata: Metadata = { title: "Contact" };
export default function Contact() { return <div className="mx-auto max-w-xl py-12"><h1>Contact</h1><p className="mt-3 text-muted">Messages are saved for the people who run this service. Please do not include passwords, enrolment codes or details of a security problem on your own computers.</p><div className="mt-8"><Card><ActionForm action={contact} submit="Send message"><Input label="Your name" name="name" autoComplete="name" /><Input label="Email" name="email" type="email" autoComplete="email" /><Input label="Company" name="company" optional autoComplete="organization" /><Area label="Message" name="message" maxLength={4000} /><div className="hidden" aria-hidden="true"><label>Leave empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div></ActionForm></Card></div></div>; }
