"use client";

import { useState } from "react";
import type { SearchResult } from "@/app/actions/search";
import { Prose } from "@/components/app/prose";
import { cn } from "@/lib/utils";

/** Longer than this and the passage starts folded. */
const FOLD_AT_CHARS = 340;

export function SearchResultRow({ result, order }: { result: SearchResult; order: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const percent = Math.round(result.similarity * 100);
  const isLong = result.content.length > FOLD_AT_CHARS;
  const delay = { animationDelay: `${order * 60}ms` };

  return (
    <li className="animate-rise py-7" style={delay}>
      {/* Cut by height, with a fade: counting lines does not work across formulas. */}
      <div className={cn(isLong && !isOpen && "max-h-44 overflow-hidden [mask-image:linear-gradient(to_bottom,black_65%,transparent)]")}>
        <Prose text={result.content} className="space-y-3 text-lg leading-relaxed" />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="min-w-0 break-words font-medium text-source">
          {result.document_title}
          {result.page_start && (
            <span className="font-normal text-muted-foreground">
              , page {result.page_start}
              {result.page_end && result.page_end !== result.page_start ? ` to ${result.page_end}` : ""}
            </span>
          )}
        </span>
        <span className="flex items-center gap-2 text-muted-foreground">
          <span aria-hidden className="h-1 w-20 overflow-hidden rounded-full bg-foreground/10">
            <span className="block h-full origin-left animate-grow rounded-full bg-source" style={{ width: `${percent}%`, ...delay }} />
          </span>
          {percent}% match
        </span>
        {isLong && (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className="min-h-9 underline underline-offset-4 hover:text-you pointer-coarse:min-h-11"
          >
            {isOpen ? "Show less" : "Show whole passage"}
          </button>
        )}
      </div>
    </li>
  );
}
