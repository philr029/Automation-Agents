import { z } from "zod";

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const sourceSchema = z.object({
  title: z.string().min(3),
  publisher: z.string().min(2),
  url: z.url().startsWith("https://"),
  /** Version or publication date as stated by the publisher; "not stated" if it is not. */
  version: z.string(),
  accessed: date,
});

/** One original readiness question. Text must be our own wording, never a standard's. */
export const questionSchema = z.object({
  id: z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)+$/),
  section: z.string().min(2),
  text: z.string().min(15).endsWith("?"),
  help: z.string().min(30),
  /** Reference identifier only (e.g. "Clause 6.1.2", "User access control"). */
  reference: z.string(),
  evidence: z.array(z.string().min(5)).min(1),
  weight: z.number().int().min(1).max(5),
  /** If true, anything other than yes/na is a blocker regardless of the average. */
  mandatory: z.boolean(),
  /** Can this be answered "not applicable"? */
  allowNa: z.boolean(),
  /** Only asked when an earlier question has one of these answers. */
  condition: z
    .object({ questionId: z.string(), in: z.array(z.enum(["yes", "partial", "no", "na", "unknown"])).min(1) })
    .optional(),
  remediation: z.object({
    title: z.string().min(5),
    detail: z.string().min(30),
    priority: z.enum(["critical", "high", "medium", "low"]),
    effortDays: z.number().min(0.25).max(60),
  }),
});
export const frameworkSchema = z.object({
  code: slug,
  name: z.string(),
  shortName: z.string(),
  kind: z.enum(["cyber-essentials", "iso", "ai", "training"]),
  version: z.string(),
  effectiveDate: z.string(),
  verifiedOn: date,
  summary: z.string().min(60),
  who: z.string().min(40),
  /** What the preparation involves, in our own words. */
  stages: z.array(z.object({ title: z.string(), detail: z.string().min(30) })).min(3),
  disclaimer: z.string().min(40),
  keyFacts: z.array(z.object({ label: z.string(), value: z.string() })).min(2),
  sources: z.array(sourceSchema).min(1),
  questions: z.array(questionSchema).min(8),
});

export const mappingSchema = z.object({
  /** A theme such as "Access control" and the question ids across frameworks that one piece of evidence can support. */
  theme: z.string(),
  description: z.string().min(30),
  questionIds: z.array(z.string()).min(2),
  confidence: z.enum(["strong", "partial"]),
  rationale: z.string().min(30),
  /** Mappings are always drafts until a named consultant verifies them in the platform. */
  status: z.literal("draft"),
});

const choice = z.object({ text: z.string().min(2), outcome: z.string().min(20), best: z.boolean() });
export const mcqSchema = z
  .object({
    question: z.string().min(12),
    options: z.array(z.string().min(1)).min(3).max(5),
    answer: z.number().int().min(0),
    explanation: z.string().min(30),
  })
  .refine((q) => q.answer < q.options.length, "answer index out of range")
  .refine((q) => new Set(q.options).size === q.options.length, "duplicate options");
export const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), md: z.string().min(80) }),
  z.object({ type: z.literal("callout"), title: z.string(), md: z.string().min(30) }),
  z.object({
    type: z.literal("demo"),
    title: z.string(),
    steps: z.array(z.object({ title: z.string(), detail: z.string().min(20) })).min(3),
  }),
  z.object({
    type: z.literal("scenario"),
    title: z.string(),
    setup: z.string().min(60),
    choices: z.array(choice).min(3).max(4).refine((c) => c.filter((x) => x.best).length === 1, "exactly one best choice"),
  }),
  z.object({ type: z.literal("check"), quiz: mcqSchema }),
]);
export const courseSchema = z
  .object({
    slug,
    title: z.string(),
    category: z.enum(["Artificial Intelligence", "Cybersecurity", "Compliance", "Productivity"]),
    level: z.enum(["Foundation", "Intermediate", "Advanced"]),
    flagship: z.boolean(),
    summary: z.string().min(60).max(260),
    audience: z.string().min(20),
    minutes: z.number().int().min(15).max(240),
    priceGBP: z.number().min(19.99).max(199),
    passMark: z.number().int().min(60).max(100),
    refresherMonths: z.number().int().min(0).max(36),
    reviewedOn: date,
    objectives: z.array(z.string().min(15)).min(3),
    lessons: z.array(z.object({ slug, title: z.string(), minutes: z.number().int().min(3), blocks: z.array(blockSchema).min(3) })).min(3),
    assessment: z.array(mcqSchema).min(8),
    resources: z.array(z.object({ slug, title: z.string(), md: z.string().min(200) })).min(1),
    sources: z.array(sourceSchema).min(1),
  })
  .superRefine((c, ctx) => {
    const types = c.lessons.flatMap((l) => l.blocks.map((b) => b.type));
    for (const t of ["demo", "scenario", "check"] as const)
      if (!types.includes(t)) ctx.addIssue({ code: "custom", message: `course has no ${t} block` });
    if (c.flagship && (c.lessons.length < 6 || c.assessment.length < 12))
      ctx.addIssue({ code: "custom", message: "flagship needs >=6 lessons and >=12 assessment questions" });
    const answers = new Set(c.assessment.map((q) => q.answer));
    if (answers.size < 3) ctx.addIssue({ code: "custom", message: "correct answers cluster on too few positions" });
  });

export const articleSchema = z.object({
  slug,
  title: z.string().max(80),
  description: z.string().min(80).max(170),
  category: z.enum(["Cyber Essentials", "ISO standards", "AI governance", "Cybersecurity", "Automation", "Risk and audit"]),
  published: date,
  reviewBy: date,
  readMinutes: z.number().int().min(3),
  /** Markdown: ## and ### headings, lists, bold, links, tables. */
  body: z.string().min(3500),
  faqs: z.array(z.object({ q: z.string().endsWith("?"), a: z.string().min(40) })).min(2),
  relatedServices: z.array(z.enum(["cyber-essentials", "cyber-essentials-plus", "iso", "ai-consultancy", "ai-governance", "ai-training", "automation", "academy", "software", "cybersecurity"])).min(1),
  sources: z.array(sourceSchema).min(1),
});

export const policySchema = z.object({
  slug,
  title: z.string(),
  category: z.enum(["Security", "AI", "Data", "Continuity", "Quality", "People"]),
  summary: z.string().min(40),
  reviewMonths: z.number().int().min(6).max(24),
  requiresAcknowledgement: z.boolean(),
  /** Markdown with {{organisation}}, {{owner}}, {{approver}}, {{effective_date}}, {{review_date}} placeholders. */
  body: z.string().min(2000).includes("{{organisation}}"),
});

export const kbSchema = z.object({
  slug, title: z.string(), category: z.enum(["Getting started", "Assessments", "Evidence", "Training", "Reports", "Account and security", "Billing"]),
  summary: z.string().min(30), body: z.string().min(400),
});

export type Framework = z.infer<typeof frameworkSchema>;
export type Question = z.infer<typeof questionSchema>;
export type Mapping = z.infer<typeof mappingSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Block = z.infer<typeof blockSchema>;
export type Mcq = z.infer<typeof mcqSchema>;
export type Article = z.infer<typeof articleSchema>;
export type PolicyTemplate = z.infer<typeof policySchema>;
export type KbArticle = z.infer<typeof kbSchema>;
export type Source = z.infer<typeof sourceSchema>;
