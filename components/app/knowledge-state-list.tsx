"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** Rows shown before asking for the rest. */
const COLLAPSED_ROWS = 8;
const MAX_DOTS = 12;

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
      <p className="text-muted-foreground">Nothing yet. Ideas appear once Cortex has read a document.</p>
    );
  }

  return (
    <>
      <table className="w-full text-left">
        <caption className="sr-only">Ideas, how often you have met them, and how often they were cited</caption>
        <thead className="text-sm text-muted-foreground">
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-4 font-normal">Idea</th>
            <th scope="col" className="py-2 pr-4 font-normal">Met</th>
            <th scope="col" className="py-2 pr-4 font-normal">Cited</th>
            <th scope="col" className="hidden py-2 text-right font-normal sm:table-cell">Last met</th>
          </tr>
        </thead>
        <tbody>
          {(showAll ? states : states.slice(0, COLLAPSED_ROWS)).map((state) => (
            <tr key={state.conceptId} className="border-b border-border/60">
              <th scope="row" className="w-1/2 py-3 pr-4 font-medium">
                <Link href={`/dashboard/search?q=${encodeURIComponent(state.label)}`} className="underline-offset-4 hover:text-source hover:underline">
                  {state.label}
                </Link>
              </th>
              <td className="py-3 pr-4">
                <Dots
                  count={state.encounterCount}
                  title={`Met ${state.encounterCount} times in ${state.encounterDocumentCount} documents`}
                  className="bg-source"
                />
              </td>
              <td className="py-3 pr-4">
                <Dots
                  count={state.retrievalCount}
                  title={`Cited ${state.retrievalCount} times in ${state.retrievalAnswerCount} answers`}
                  className="bg-cortex"
                />
              </td>
              <td className="hidden whitespace-nowrap py-3 text-right text-sm text-muted-foreground sm:table-cell">
                {formatDate(state.lastEncounteredAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {states.length > COLLAPSED_ROWS && (
        <Button variant="ghost" size="sm" className="-ml-3 mt-2" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${states.length}`}
        </Button>
      )}
    </>
  );
}

/** One dot per occasion, up to a point, with the number always beside them. */
function Dots({ count, title, className }: { count: number; title: string; className: string }) {
  return (
    <span className="flex items-center gap-2" title={title}>
      <span className="w-4 text-right text-sm tabular-nums text-muted-foreground">{count}</span>
      <span aria-hidden className="hidden gap-1 sm:flex">
        {Array.from({ length: Math.min(count, MAX_DOTS) }, (_, n) => (
          <span key={n} className={`h-2 w-2 rounded-full ${className}`} />
        ))}
      </span>
    </span>
  );
}
