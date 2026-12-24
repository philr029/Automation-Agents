import { Logo } from "@/components/ui";
export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="app flex min-h-dvh flex-col"><header className="wrap py-4"><Logo /></header><main id="main" className="wrap flex-1 pb-16 pt-6">{children}</main></div>;
}
