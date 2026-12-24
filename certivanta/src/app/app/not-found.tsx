import { LinkButton } from "@/components/ui";
export default function NotFound() { return <div className="max-w-xl"><h1>We could not find that</h1><p className="mb-5 mt-2 text-muted">It may have been removed, or it may belong to an organisation you are not signed in to.</p><LinkButton href="/app">Go to the overview</LinkButton></div>; }
