"use client";

import { type Ref, ViewTransition } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Where a question is written. The same box on Home and on Ask, so sending from
 * Home carries it across instead of replacing it.
 */
export function Composer({
  value,
  onChange,
  onSend,
  busy,
  placeholder,
  inputRef,
  rows = 1,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: (question: string) => void;
  busy?: boolean;
  placeholder: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  rows?: number;
  className?: string;
}) {
  const ready = value.trim() !== "" && !busy;

  return (
    <ViewTransition name="composer" share="composer" default="none">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) onSend(value.trim());
        }}
        className={cn(
          "flex items-end gap-2 rounded-2xl border border-control bg-surface-elevated p-2 transition-colors focus-within:border-you has-[textarea:focus-visible]:ring-1 has-[textarea:focus-visible]:ring-you",
          className,
        )}
      >
        <label htmlFor="question" className="sr-only">Ask your notes</label>
        <textarea
          ref={inputRef}
          id="question"
          rows={rows}
          maxLength={6000}
          value={value}
          placeholder={placeholder}
          aria-describedby="question-hint"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (ready) onSend(value.trim());
          }}
          className="field-sizing-content max-h-52 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-base leading-6 outline-none placeholder:text-muted-foreground"
        />
        <span id="question-hint" className="sr-only">Enter sends. Shift and Enter starts a new line.</span>
        <button
          type="submit"
          disabled={!ready}
          aria-label="Ask"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-you text-on-you transition duration-200 hover:brightness-110 active:scale-90 disabled:bg-foreground/10 disabled:text-muted-foreground"
        >
          <ArrowUp className="h-5 w-5" aria-hidden />
        </button>
      </form>
    </ViewTransition>
  );
}
