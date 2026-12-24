import { Legal } from "@/components/site";
import { Md, Note } from "@/components/ui";
import { brand } from "@/lib/brand";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Terms", "The main terms for using the Certivanta website, software, training and consultancy.", "/terms");
export default function Page() { return <Legal title="Terms" updated="24 December 2026" crumb="Terms"><div className="mb-10 max-w-3xl"><Note tone="warn" title="Draft for review">These terms are a starting point written in plain English. A solicitor must review them before anyone is asked to accept them.</Note></div><Md src={`
## The short version

We help organisations prepare. We do not certify, and we do not promise that a certification body will pass you. You own your records and can take them with you.

## Using the website and free tools

The free tools give general results based on your answers. They are not professional, legal or certification advice. Please do not rely on them alone for an important decision.

## Your account

Keep your sign-in details private and turn on MFA. Your administrator controls who can use your workspace. Tell us quickly if you think someone else has got in.

## Your records

You own what you put in. You allow us to store and process it so that we can provide the service. You confirm that you have the right to upload it. Do not upload unlawful material or malware.

## Acceptable use

Do not try to reach another organisation's records, get around limits, or test our security without written permission. Our [security page](/security#report) explains how to report a problem.

## Artificial intelligence

AI drafts and answers can be wrong. A person in your organisation must check them before use. The assistant cannot approve a policy or confirm that you comply with anything.

## Training

Course licences are for named people. A certificate shows that someone completed our course and passed its assessment. It is not an accredited qualification.

## Consultancy

Each piece of work has its own written quote or agreement, which sets out the scope, price and dates. If that agreement and these terms disagree, the agreement applies.

## Certification bodies

You choose and pay your own certification body. Its decision, timetable and fees are not ours.

## Price and payment

Prices are shown in pounds. We tell you whether VAT applies. Software is billed monthly in advance, and you can cancel before the next month begins.

## If something goes wrong

We will provide the service with reasonable care and skill. Limits on liability will be set out here after legal review. Nothing in these terms limits liability that the law does not allow to be limited, such as for death or personal injury caused by negligence.

## Ending

You can export your data and close your workspace at any time. We delete it after a waiting period of 30 days, apart from records the law requires us to keep.

## Law

The law of England and Wales applies. ${brand.name}'s legal name and registered address will be added before launch.`} /></Legal>; }
