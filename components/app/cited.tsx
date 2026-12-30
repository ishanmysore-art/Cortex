"use client";

import { useId, useState } from "react";
import { Inline } from "@/components/app/prose";
import type { SynthesisPoint } from "@/lib/folders/types";
import { cn } from "@/lib/utils";

/** A statement and the passages it rests on. A number opens the exact words. */
export function Cited({
  text,
  points,
  sources,
  className,
}: {
  text: string;
  points: string[];
  sources: Map<string, { number: number; title: string; point: SynthesisPoint }>;
  className?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const panelId = useId();
  const shown = open ? sources.get(open) : undefined;

  return (
    <div>
      <p className={cn("text-pretty", className)}>
        <Inline text={text} />{" "}
        {points.map((id) => {
          const source = sources.get(id);
          if (!source) return null;
          return (
            <button
              key={id}
              type="button"
              aria-expanded={open === id}
              aria-controls={panelId}
              aria-label={`Source ${source.number}, ${source.title}`}
              onClick={() => setOpen(open === id ? null : id)}
              className={cn(
                "relative mr-1 rounded-md px-1.5 text-sm font-medium tabular-nums text-cortex transition-colors after:absolute after:-inset-x-0.5 after:-inset-y-2.5 hover:bg-cortex/30",
                open === id ? "bg-cortex/30" : "bg-cortex/15",
              )}
            >
              {source.number}
            </button>
          );
        })}
      </p>
      <div id={panelId}>
        {shown && (
          <blockquote key={open} className="mt-3 animate-pop border-l-[3px] border-source bg-source/5 px-4 py-3 text-base leading-relaxed">
            <p>&ldquo;<Inline text={shown.point.quote} />&rdquo;</p>
            <footer className="mt-1 text-sm">
              <a href={`#${shown.point.documentId}`} className="font-medium text-source underline-offset-4 hover:underline">
                {shown.title}
              </a>
              {shown.point.page && /\.pdf$/i.test(shown.title) && <span className="text-muted-foreground">, page {shown.point.page}</span>}
            </footer>
          </blockquote>
        )}
      </div>
    </div>
  );
}
