import { AuthFrame } from "@/components/auth-frame";
export const metadata = { title: "Offline" };
export default function Offline() { return <AuthFrame title="You’re offline" sub="BLACKFORGE keeps investigation records on the server only, so they need a connection. Nothing sensitive is stored on this device."><a href="/" className="text-cyan underline">Try again</a></AuthFrame>; }
