/**
 * Cyber Essentials readiness criteria, written in our own words from the NCSC "Requirements for IT Infrastructure" v3.3 (in force from 27 April 2026).
 * These are prompts for preparation. They are not the official questions, and a result here is not certification.
 */
export const ceSource = { version: "3.3", effective: "2026-04-27", reviewed: "2026-12-24", ncsc: "https://www.ncsc.gov.uk/cyberessentials/resources", iasme: "https://iasme.co.uk/cyber-essentials/" };
export type Signal = "firewall" | "encryption" | "antivirus" | "updates";
export type Control = { id: string; title: string; ask: string; why: string; signal?: Signal; critical?: boolean };
export type Theme = { id: string; title: string; intro: string; controls: Control[] };
export const themes: Theme[] = [
  { id: "firewalls", title: "Firewalls", intro: "Only the network services you need can be reached from the internet.", controls: [
    { id: "FW1", title: "Every device is behind a firewall", ask: "Is every in-scope device protected by a correctly set up firewall, or a network device with firewall functions?", why: "Unprotected services are found and attacked automatically.", signal: "firewall", critical: true },
    { id: "FW2", title: "Default passwords are changed", ask: "Have the default administrator passwords on firewalls and routers been changed to strong, unique ones, or has remote administration been switched off?", why: "Default passwords are public knowledge.", critical: true },
    { id: "FW3", title: "Administration is not open to the internet", ask: "Is firewall administration blocked from the internet, unless there is a documented need and it is protected by MFA or a short list of trusted addresses?", why: "An exposed administration page lets an attacker open the whole network.", critical: true },
    { id: "FW4", title: "Incoming connections are blocked by default", ask: "Are unauthenticated incoming connections blocked by default?", why: "Anything not deliberately allowed should not get in." },
    { id: "FW5", title: "Rules are approved and removed when finished", ask: "Is each rule that allows incoming traffic approved, documented with a business reason, and removed when it is no longer needed?", why: "Forgotten rules are a common way in." },
    { id: "FW6", title: "Software firewalls are on for untrusted networks", ask: "Do devices used on untrusted networks, such as public Wi-Fi, have a software firewall switched on?", why: "Away from the office, the device's own firewall is the only one.", signal: "firewall" }] },
  { id: "configuration", title: "Secure configuration", intro: "Computers, network devices and cloud services are set up to reduce weaknesses.", controls: [
    { id: "SC1", title: "Unused accounts are removed", ask: "Are unnecessary user accounts, such as guest accounts and unused administrator accounts, removed or disabled?", why: "Accounts nobody watches are easy to misuse." },
    { id: "SC2", title: "Default and guessable passwords are changed", ask: "Have all default or guessable account passwords been changed?", why: "They are the first thing an attacker tries.", critical: true },
    { id: "SC3", title: "Unneeded software is removed", ask: "Is software that is not needed removed or disabled, including applications, system utilities and network services?", why: "Every extra program needs updating and can be attacked." },
    { id: "SC4", title: "Auto-run is switched off", ask: "Is auto-run disabled, so that files cannot start without the user agreeing?", why: "It stops downloads and USB sticks running code by themselves." },
    { id: "SC5", title: "People sign in before they reach data", ask: "Must every user be authenticated before they can reach organisational data or services?", why: "Access without sign-in cannot be controlled or traced." },
    { id: "SC6", title: "Devices lock and resist guessing", ask: "Do devices need a password, PIN or biometric to unlock, with protection against repeated guesses? A credential used only to unlock a device should be at least 6 characters.", why: "A lost device should not give away its contents." }] },
  { id: "updates", title: "Security update management", intro: "Devices and software are not open to known problems that already have a fix.", controls: [
    { id: "UM1", title: "Software is licensed and supported", ask: "Is all in-scope software licensed and still supported with security updates by its maker?", why: "Unsupported software never gets fixed.", critical: true },
    { id: "UM2", title: "Unsupported software is removed or isolated", ask: "Is software removed when support ends, or taken out of scope by a separated network with no internet access?", why: "Known problems in old software stay open for good.", critical: true },
    { id: "UM3", title: "Automatic updates are on", ask: "Are automatic updates switched on wherever possible?", why: "It is the most reliable way to stay current." },
    { id: "UM4", title: "Important updates are in place within 14 days", ask: "Are updates installed within 14 days of release when the vendor calls the problem critical or high risk, when its CVSS v3 base score is 7 or more, or when the vendor gives no detail?", why: "Attackers often use a new problem within days.", signal: "updates", critical: true }] },
  { id: "access", title: "User access control", intro: "Accounts belong to authorised people and give only the access they need.", controls: [
    { id: "UA1", title: "New accounts are approved", ask: "Is there a process to create and approve user accounts?", why: "It keeps a record of who should have access." },
    { id: "UA2", title: "Everyone signs in with their own credentials", ask: "Are users authenticated with unique credentials before they get access?", why: "Shared accounts cannot be traced to a person." },
    { id: "UA3", title: "Leavers and idle accounts are removed", ask: "Are accounts removed or disabled when a person leaves, or after a set period without use?", why: "Old accounts are a quiet way back in." },
    { id: "UA4", title: "MFA protects cloud services", ask: "Is multi-factor authentication used for every user of every cloud service that offers it?", why: "It stops most attacks that use stolen passwords. Not using available MFA on a cloud service is reported by IASME as an automatic failure.", critical: true },
    { id: "UA5", title: "Administrators use separate accounts", ask: "Do administrators use a separate account for administration only, and never for email or web browsing?", why: "It keeps powerful access away from everyday risks." },
    { id: "UA6", title: "Special access is reviewed", ask: "Is special access removed when it is no longer needed, for example when someone changes role?", why: "Access builds up unless someone checks it." },
    { id: "UA7", title: "Passwords are protected", ask: "Are passwords protected against guessing, and either at least 12 characters, or at least 8 with common passwords blocked, or used with MFA? No maximum length should be set.", why: "Length and MFA matter more than complexity rules." }] },
  { id: "malware", title: "Malware protection", intro: "Known malware and untrusted software cannot run.", controls: [
    { id: "MP1", title: "Every device has a protection method", ask: "Is anti-malware software, or an approved list of applications, active on every in-scope device?", why: "One of the two must be in place on each device.", signal: "antivirus", critical: true },
    { id: "MP2", title: "Anti-malware is current and blocks threats", ask: "Where anti-malware is used, is it kept up to date in line with the vendor's guidance, and set to stop malware running and connections to malicious websites?", why: "Protection that is out of date misses new threats.", signal: "antivirus" },
    { id: "MP3", title: "Application lists are maintained", ask: "Where an approved list is used, are only approved, signed applications allowed to run, and is the list kept current?", why: "The list only helps if it reflects what you use." }] },
];
export const controls = themes.flatMap((t) => t.controls.map((c) => ({ ...c, theme: t.id })));
export const controlById = (id: string) => controls.find((c) => c.id === id);
export const ceStatus: Record<string, { label: string; tone: "good" | "warn" | "bad" | "info" }> = { met: { label: "Met", tone: "good" }, partial: { label: "Partly met", tone: "warn" }, not_met: { label: "Not met", tone: "bad" }, not_applicable: { label: "Does not apply", tone: "info" } };
/** Counts only answers a person has verified. Unanswered never counts as met. */
export function readiness(answers: { control_id: string; status: string; verified_at: unknown }[]) {
  const by = new Map(answers.map((a) => [a.control_id, a])), used = controls.filter((c) => by.get(c.id)?.status !== "not_applicable"), met = used.filter((c) => by.get(c.id)?.status === "met"), verified = met.filter((c) => by.get(c.id)?.verified_at);
  return { total: used.length, met: met.length, verified: verified.length, unanswered: controls.filter((c) => !by.has(c.id)).length, blockers: used.filter((c) => c.critical && by.has(c.id) && by.get(c.id)!.status !== "met").map((c) => c.id), percent: used.length ? Math.round((verified.length / used.length) * 100) : 0 };
}
