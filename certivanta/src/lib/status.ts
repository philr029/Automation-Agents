import type { Tone } from "./modules";
export const assessmentStatus: Record<string, [string, Tone]> = { draft: ["In progress", "info"], submitted: ["Waiting for review", "warn"], returned: ["Returned", "warn"], approved: ["Approved", "good"] };
export const policyStatus: Record<string, [string, Tone]> = { draft: ["Draft", "neutral"], in_review: ["In review", "warn"], approved: ["Approved", "info"], published: ["Published", "good"] };
export const ticketStatus: Record<string, [string, Tone]> = { open: ["Open", "info"], waiting: ["Waiting for you", "warn"], resolved: ["Resolved", "good"], closed: ["Closed", "neutral"] };
export const slaText = (t: { first_response_due: Date | null; first_response_at: Date | null; status: string }): [string, Tone] | null => (t.first_response_at ? ["Replied", "good"] : ["resolved", "closed"].includes(t.status) || !t.first_response_due ? null : new Date(t.first_response_due) < new Date() ? ["Reply overdue", "bad"] : ["Reply due", "info"]);
