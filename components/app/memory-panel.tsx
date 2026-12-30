"use client";

import { useRef, useState, useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { archiveMemory, addMemory } from "@/app/actions/memories";
import { Button } from "@/components/ui/button";

type Memory = { id: string; content: string };

export function MemoryPanel({ memories }: { memories: Memory[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await addMemory(formData);
      if ("error" in result && typeof result.error === "string") setError(result.error);
      else formRef.current?.reset();
    });
  }

  function remove(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await archiveMemory(id);
      if ("error" in result && typeof result.error === "string") setError(result.error);
    });
  }

  return (
    <details className="group mt-4 shrink-0 border-t border-border pt-2">
      <summary className="flex min-h-11 list-none items-center gap-2 px-3 text-sm text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-4 w-4 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
        Things to remember{memories.length > 0 && ` (${memories.length})`}
      </summary>
      <div className="max-h-[40vh] overflow-y-auto px-3 pb-2">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Cortex uses these in every answer. Only what you add here is included.
        </p>
        {memories.length > 0 && (
          <ul className="mt-2 divide-y divide-border">
            {memories.map((memory) => (
              <li key={memory.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                <span className="min-w-0 break-words">{memory.content}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Forget: ${memory.content}`}
                  disabled={isPending}
                  onClick={() => remove(memory.id)}
                >
                  Forget
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form ref={formRef} action={submit} className="mt-2 space-y-2">
          <label className="sr-only" htmlFor="memory-content">Something to remember</label>
          <textarea
            id="memory-content"
            name="content"
            maxLength={1000}
            rows={2}
            required
            disabled={isPending}
            placeholder="I prefer short answers"
            className="field-sizing-content min-h-16 w-full resize-none rounded-[10px] border border-control bg-surface px-3 py-2 text-base placeholder:text-muted-foreground focus:border-you disabled:opacity-50 md:text-sm"
          />
          <Button type="submit" variant="secondary" size="sm" disabled={isPending}>Remember this</Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      </div>
    </details>
  );
}
