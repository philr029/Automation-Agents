import { Legal } from "@/components/site";
import { Md } from "@/components/ui";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Cookies", "The few cookies Certivanta uses, and why there is no cookie banner.", "/cookies");
export default function Page() { return <Legal title="Cookies" updated="24 December 2026" crumb="Cookies"><Md src={`
We use only cookies that make the site work or remember a choice you made. There are no advertising or tracking cookies, so there is no banner.

| Name | What it does | When it is set | How long |
|---|---|---|---|
| cv_session | Keeps you signed in. The live site adds the prefix __Host- | When you sign in | Until you sign out or the session ends |
| theme | Remembers light or dark display | When you change the display | 1 year |
| cv_oauth | Protects sign-in with Microsoft or Google | Only while you use that option | 10 minutes |

We also keep a small copy of the site's pages and icons on your device so that a clear message appears when you are offline. It holds no workspace records.

## Page statistics

We count visits without cookies. Our [privacy notice](/privacy) explains what is recorded.

## Turning cookies off

You can block or delete cookies in your browser. The public site will still work, but you will not be able to sign in.

If we ever want to add an optional cookie, we will ask you first and keep it off until you agree.`} /></Legal>; }
