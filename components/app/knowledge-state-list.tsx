"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Rows shown before asking for the rest. */
const COLLAPSED_ROWS = 5;

export type KnowledgeStateItem = {
  conceptId: string;
  label: string;
  encounterCount: number;
  encounterDocumentCount: number;
  retrievalCount: number;
  retrievalAnswerCount: number;
  lastEncounteredAt: string | null;
  lastRetrievedAt: string | null;
};

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * Counts and dates only.
 *
 * Deliberately not sorted or styled as a ranking of how well anything is known:
 * the log supports "you have met this eight times", not "you know this well".
 */
export function KnowledgeStateList({ states }: { states: KnowledgeStateItem[] }) {
  const [showAll, setShowAll] = useState(false);

  if (states.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        Nothing yet. Upload documents and ask questions, and Cortex will track how often each idea
        shows up in your material and in its answers.
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">
            Concepts, how often you have encountered them, and how often they have been cited
          </caption>
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="py-2 pr-4 text-left font-medium">
                Concept
              </th>
              <th scope="col" className="whitespace-nowrap py-2 pl-4 text-right font-medium">
                Encountered
              </th>
              <th scope="col" className="whitespace-nowrap py-2 pl-4 text-right font-medium">
                Cited
              </th>
              <th scope="col" className="whitespace-nowrap py-2 pl-4 text-right font-medium">
                Last seen
              </th>
            </tr>
          </thead>
          <tbody>
            {(showAll ? states : states.slice(0, COLLAPSED_ROWS)).map((state) => (
              <tr key={state.conceptId} className="border-t border-border/60">
                <td className="py-2 pr-4">{state.label}</td>
                <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums text-muted-foreground">
                  {state.encounterCount}
                  <span className="ml-1 hidden text-xs sm:inline">
                    ({state.encounterDocumentCount} doc
                    {state.encounterDocumentCount === 1 ? "" : "s"})
                  </span>
                </td>
                <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums text-muted-foreground">
                  {state.retrievalCount}
                  {state.retrievalAnswerCount > 0 && (
                    <span className="ml-1 hidden text-xs sm:inline">
                      ({state.retrievalAnswerCount} answer
                      {state.retrievalAnswerCount === 1 ? "" : "s"})
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap py-2 pl-4 text-right text-xs text-muted-foreground">
                  {formatDate(state.lastEncounteredAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {states.length > COLLAPSED_ROWS && (
        <Button
          variant="ghost"
          size="sm"
          className="-ml-3 mt-2"
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show fewer" : `Show all ${states.length}`}
        </Button>
      )}
    </>
  );
}
