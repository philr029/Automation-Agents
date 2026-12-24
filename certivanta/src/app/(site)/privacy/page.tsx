import { Legal } from "@/components/site";
import { Md, Note } from "@/components/ui";
import { brand } from "@/lib/brand";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Privacy notice", "How Certivanta collects, uses, keeps and protects personal data, and the rights you have.", "/privacy");
export default function Page() { return <Legal title="Privacy notice" updated="24 December 2026" crumb="Privacy"><div className="mb-10 max-w-3xl"><Note tone="warn" title="Draft for review">This notice describes how the product works today. A qualified adviser must review it, and the company details below must be completed, before the service is offered to the public.</Note></div><Md src={`
## Who we are

${brand.name} is the trading name for this service. The legal name, company number, registered address and ICO registration number will be added here before launch. Contact us about privacy at ${brand.privacyEmail}.

For enquiries, bookings, accounts and billing, we decide how your data is used, so we are the controller. For records that customers put in their own workspace, the customer is the controller and we are their processor.

## What we collect and why

| What | Why | Our reason in law | How long |
|---|---|---|---|
| Enquiry and booking details: name, email, organisation, phone, your message | To reply and arrange a call | Steps before a contract, or our legitimate interest in answering you | 24 months after the last contact |
| Free assessment results, only if you ask us to email them | To send your report and answer questions about it | Legitimate interests, because you asked for it | 24 months |
| Marketing choice | To send updates you asked for | Consent, which you can withdraw at any time | Until you withdraw it, then a record that you did |
| Account details: name, email, password (stored only in scrambled form), security settings | To give you access and keep the account safe | Contract | While the account is open, then up to 30 days |
| Training progress, assessment answers and certificates | To deliver training and let others check a certificate | Contract with your employer, or with you | While the organisation is a customer, unless it asks for deletion |
| Activity records: sign-ins, changes, IP address | Security and accountability | Legitimate interests | Sign-in sessions: 30 days after they end. Workspace audit logs follow the customer's setting |
| Invoices and payments | To run the business and meet tax rules | Legal obligation | Normally 6 years |

We do not store card numbers. When card payments are switched on, Stripe will handle them on its own pages.

## Website statistics

We count page views without cookies. We store the page, the site you came from and the date. We do not store your IP address with it, build a profile, or follow you to other sites. If your browser sends Do Not Track or Global Privacy Control, we do not count you.

## Artificial intelligence

${brand.assistant} answers from records in your own workspace that you are allowed to see. If a customer's administrator turns on an outside AI provider, the question and the relevant extracts are sent to it after we remove common identifiers such as email addresses and phone numbers. Automatic removal is not perfect, so please do not type sensitive personal data. We do not use AI to make decisions about you.

## Who we share it with

We use suppliers for hosting, database, email, payments and, where switched on, AI. The current list, with locations, will be published here before launch. We do not sell personal data.

If a supplier processes data outside the UK, we will use a transfer method allowed by UK law, such as an adequacy regulation or the International Data Transfer Agreement, and say so in the list.

## Your rights

You can ask us for a copy of your data, to correct it, delete it, limit how it is used, or move it. You can object to our use of legitimate interests. You can withdraw consent at any time.

Write to ${brand.privacyEmail}. We reply within one month. If your data is in an employer's workspace, we will pass your request to them.

If you are unhappy with how we use your data, please complain to us first and we will acknowledge it within 30 days. You can also complain to the Information Commissioner's Office at [ico.org.uk](https://ico.org.uk/make-a-complaint/).

## Changes

We will change this page when the product changes, and tell customers about anything important.`} /></Legal>; }
