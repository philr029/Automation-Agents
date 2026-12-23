"use client";
import { Button, Notice } from "@/components/ui";
export default function PageError({ reset }: { error: Error; reset: () => void }) { return <div className="p-6"><Notice tone="crit" title="This page stopped working" action={<Button small onClick={reset}>Reload page</Button>}>Your saved records are not affected.</Notice></div>; }
