import { Chat, type Msg } from "@/components/chat";
import { Head, Note } from "@/components/ui";
import { providerName, usage } from "@/lib/assistant";
import { dbFor, requireOrg } from "@/lib/auth";
import { brand } from "@/lib/brand";
export const metadata = { title: "AI assistant" };
const examples = ["What is preventing us from being ready for Cyber Essentials?", "Which ISO 27001 policies are missing?", "Create a 90-day implementation plan", "Summarise our highest business risks", "Show employees who have not completed cybersecurity training"];
export default async function Page() {
  const s = await requireOrg(), u = await usage(s.org.id), h = await dbFor(s, (q) => q("select role, content, sources, provider from (select * from ai_messages order by created_at desc limit 30) x order by created_at"));
  return <><Head title={brand.assistant} intro="Ask about your assessments, risks, policies and training. It only sees what you can see." />{s.org.aiEnabled ? <><div className="mb-6"><Note title="A helper, not an assessor">It cannot approve anything, mark a control as met or decide certification. Every answer links to the records behind it. {u.used} of {u.cap} questions used this month{u.pence > 0 && `, costing £${(u.pence / 100).toFixed(2)}`}.</Note></div><Chat examples={s.org.role === "employee" ? ["What training do I need to finish?", "What does our acceptable use policy say?"] : examples} who={`Provider: ${providerName()}`} history={h.map((m) => ({ role: m.role, text: m.content, sources: m.sources, provider: m.provider })) as Msg[]} /></> : <Note tone="warn" title="Turned off">An administrator has turned the assistant off for your organisation. They can turn it on in Settings.</Note>}</>;
}
