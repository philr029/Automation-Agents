/** Metadata only: safe to import anywhere, with no tool code attached. */
import type { CategoryId, ToolMeta } from "./types";
import { additional } from "./meta/additional";
import { developer } from "./meta/developer";
import { encoding } from "./meta/encoding";
import { forensics } from "./meta/forensics";
import { network } from "./meta/network";
import { security } from "./meta/security";
export const categories: { id: CategoryId; label: string; description: string }[] = [
  { id: "encoding", label: "Encoding and conversion", description: "Change text and data from one form to another." },
  { id: "developer", label: "Developer tools", description: "Format, check and compare code and structured data." },
  { id: "network", label: "Network", description: "Plan addresses and review network configuration." },
  { id: "security", label: "Security", description: "Check files, passwords, tokens, certificates and web settings." },
  { id: "forensics", label: "Forensics and analysis", description: "Examine files, emails, logs and captures." },
  { id: "additional", label: "Additional tools", description: "Inventories, references, redaction and evidence handling." },
];
export const toolMeta: ToolMeta[] = [...encoding, ...developer, ...network, ...security, ...forensics, ...additional];
export const getToolMeta = (slug: string): ToolMeta | undefined => toolMeta.find((t) => t.slug === slug);
