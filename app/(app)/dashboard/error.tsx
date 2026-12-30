"use client";

import { useEffect } from "react";
import { MessageScreen } from "@/components/app/message-screen";
import { Button } from "@/components/ui/button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard route error", { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <MessageScreen title="That didn’t load" action={<Button type="button" onClick={reset}>Try again</Button>}>
      Your notes are safe. Trying again usually fixes it.
    </MessageScreen>
  );
}
