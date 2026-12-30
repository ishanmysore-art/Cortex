"use client";

import { useEffect } from "react";
import { MessageScreen } from "@/components/app/message-screen";
import { Button } from "@/components/ui/button";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Unhandled application error", { message: error.message, digest: error.digest });
  }, [error]);

  return (
    <MessageScreen title="That didn’t work" action={<Button type="button" onClick={reset}>Try again</Button>}>
      Cortex couldn&rsquo;t finish loading this page. Your notes are safe.
    </MessageScreen>
  );
}
