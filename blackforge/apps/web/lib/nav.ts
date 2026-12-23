import { Anvil, BookOpen, Bot, Cloud, FileText, Fingerprint, FlaskConical, Gauge, GraduationCap, Network, Radar, Settings, ShieldAlert, Siren, Target, Workflow, type LucideIcon } from "lucide-react";

export interface NavItem { href: string; label: string; icon: LucideIcon; keys?: string; children?: { href: string; label: string }[] }
export const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [
    { href: "/", label: "Command centre", icon: Gauge, keys: "G H" },
    { href: "/ai", label: "Forge AI", icon: Bot, keys: "G F" },
    { href: "/toolkit", label: "Toolkit", icon: Anvil, keys: "G T" },
  ] },
  { group: "Investigate", items: [
    { href: "/soc", label: "Security operations", icon: Siren, keys: "G S" },
    { href: "/network", label: "Network analysis", icon: Network, keys: "G N" },
    { href: "/forensics", label: "Forensics", icon: Fingerprint, keys: "G D" },
    { href: "/intel", label: "Threat intelligence", icon: Radar, keys: "G I" },
  ] },
  { group: "Assess", items: [
    { href: "/engagements", label: "Engagements", icon: Target, keys: "G E" },
    { href: "/findings", label: "Findings", icon: ShieldAlert, keys: "G V" },
    { href: "/reports", label: "Reports", icon: FileText, keys: "G R" },
  ] },
  { group: "Develop", items: [
    { href: "/academy", label: "Academy", icon: GraduationCap, keys: "G A" },
    { href: "/labs", label: "Labs", icon: FlaskConical, keys: "G L" },
    { href: "/knowledge", label: "Knowledge base", icon: BookOpen, keys: "G K" },
  ] },
  { group: "Operate", items: [
    { href: "/automation", label: "Automation", icon: Workflow, keys: "G O" },
    { href: "/microsoft", label: "Microsoft security", icon: Cloud, keys: "G M" },
    { href: "/settings", label: "Settings", icon: Settings, keys: "G ," },
  ] },
];
export const ITEMS = NAV.flatMap((g) => g.items);
/** Things the command palette can start from anywhere. Pages open the matching dialog when they see ?new=1. */
export const CREATE = [
  { label: "New incident", href: "/soc?tab=incidents&new=1" }, { label: "Import logs", href: "/soc?tab=logs&new=1" }, { label: "New finding", href: "/findings?new=1" }, { label: "New engagement", href: "/engagements?new=1" },
  { label: "New case", href: "/forensics?new=1" }, { label: "New note", href: "/knowledge?new=1" }, { label: "Upload packet capture", href: "/network?new=1" }, { label: "Generate report", href: "/reports?new=1" },
];
