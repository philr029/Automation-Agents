/** The one place the business identity lives. The name is provisional: see BUSINESS_PLAN.md. */
export const brand = {
  name: "Certivanta",
  tagline: "Training. Compliance. Confidence.",
  assistant: "Certivanta Intelligence",
  academy: "Certivanta Academy",
  description: "UK consultancy, training and software for Cyber Essentials, ISO standards and responsible AI.",
  /** Placeholders until the business has real contact details. */
  email: "hello@certivanta.example",
  supportEmail: "support@certivanta.example",
  securityEmail: "security@certivanta.example",
  privacyEmail: "privacy@certivanta.example",
} as const;
export const appUrl = () => (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const demoMode = () => process.env.DEMO_MODE === "true";
