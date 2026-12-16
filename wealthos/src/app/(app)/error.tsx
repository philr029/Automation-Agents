"use client";

import { TriangleAlert } from "lucide-react";
import { Button, Card, EmptyState } from "@/components/ui";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card>
      <EmptyState
        icon={<TriangleAlert />}
        title="This page could not be loaded"
        body={
          <>
            Nothing has been changed or lost. Try again; if it keeps happening, check the Automations screen for the health status.
            {error.digest ? <span className="mt-2 block font-mono text-xs">Reference: {error.digest}</span> : null}
          </>
        }
        action={
          <Button variant="primary" onClick={reset}>
            Try again
          </Button>
        }
      />
    </Card>
  );
}
