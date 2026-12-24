import { Legal } from "@/components/site";
import { Md } from "@/components/ui";
import { brand } from "@/lib/brand";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Accessibility statement", "How accessible Certivanta is, what we have tested and how to tell us about a problem.", "/accessibility");
export default function Page() { return <Legal title="Accessibility" updated="24 December 2026" crumb="Accessibility"><Md src={`
We want everyone to be able to use this website and Certivanta Cloud. We design to the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA.

## What you can do

- Use everything with a keyboard, with a visible outline showing where you are
- Zoom to 200% without losing content
- Read it in light or dark display
- Turn off movement through your device's reduced motion setting
- Read charts as tables, and see status in words as well as colour

## What we have tested

We run automated checks on the main pages in light and dark display, and test keyboard use of the main journeys. Automated checks find only some problems.

We have not yet had an independent audit, or tested with disabled people using their own assistive technology. For that reason we do not claim full conformance.

## Known problems

- PDF reports and certificates are not fully tagged for screen readers. Word versions of reports and policies are available and work better.
- The risk matrix is easier to use on a larger screen. The same risks are always available as a list.
- There are no training videos yet. When we add them they will have captions and transcripts.

## Tell us

If something does not work for you, email ${brand.supportEmail}. Tell us the page and what you use to read it. We will reply within five working days and can send the information in another format.

If you are not happy with our answer, the [Equality Advisory and Support Service](https://www.equalityadvisoryservice.com/) can advise you.`} /></Legal>; }
