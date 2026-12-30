"use client";

import { useState, useTransition, ViewTransition } from "react";
import { X } from "lucide-react";
import { endClaim, reaffirmClaim } from "@/app/actions/claims";
import { acceptNotice, dismissNotice } from "@/app/actions/notices";
import { Button } from "@/components/ui/button";
import { beliefQuestion } from "@/lib/notices/question";
import { cn } from "@/lib/utils";

export type NoticeItem = {
  id: string;
  kind: string;
  confidenceMethod: string;
  response: string;
  /** Set only for a question about a belief. */
  belief?: { claimId: string; statement: string };
};

const KIND_LABELS: Record<string, string> = {
  concept_connection: "Ideas that travel together",
  recurring_concept: "Keeps coming up",
  belief_check: "Cortex has a question for you",
};

function NoticeRow({ notice }: { notice: NoticeItem }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isAnswered = notice.response !== "pending";

  /** The user's answer is recorded first; the question is only then settled. */
  async function answer(record: typeof endClaim, claimId: string) {
    const result = await record(claimId);
    return "error" in result ? result : acceptNotice(notice.id);
  }

  function run(action: (id: string) => Promise<{ error?: string } | { success: true }>) {
    setError(null);
    startTransition(async () => {
      const result = await action(notice.id);
      if ("error" in result && typeof result.error === "string") setError(result.error);
    });
  }

  return (
    <li
      className={cn(
        "flex flex-col gap-4 py-5 transition-opacity sm:flex-row sm:items-center sm:justify-between",
        notice.belief ? "rounded-2xl bg-cortex/10 px-5 sm:px-7 sm:py-7" : "border-b border-border",
        isPending && "opacity-50",
      )}
    >
        <div className="min-w-0">
          <p className="text-sm text-cortex">{KIND_LABELS[notice.kind] ?? notice.kind}</p>
          {/* The notice IS its evidence: a counted statement about the user's
              own material, not a conclusion drawn from it. */}
          <p className={cn("mt-1 text-pretty", notice.belief ? "font-display text-2xl font-semibold leading-snug tracking-tight sm:text-3xl" : "text-lg")}>
            {notice.belief ? beliefQuestion(notice.belief.statement) : `${notice.confidenceMethod}.`}
          </p>
          {notice.belief && <p className="mt-2 text-muted-foreground">{notice.confidenceMethod}</p>}
          {isAnswered && <p className="mt-1 text-sm text-muted-foreground">You found this useful</p>}
          {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        </div>

        {!isAnswered && notice.belief && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={isPending}
              onClick={() => run(() => answer(reaffirmClaim, notice.belief!.claimId))}
            >
              Yes, still
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={isPending}
              onClick={() => run(() => answer(endClaim, notice.belief!.claimId))}
            >
              No, that&rsquo;s ended
            </Button>
            <Button
              variant="ghost"
              size="sm"
                            aria-label="Dismiss this question"
              disabled={isPending}
              onClick={() => run(dismissNotice)}
            >
              <X className="h-4 w-4 shrink-0" aria-hidden />
            </Button>
          </div>
        )}

        {!isAnswered && !notice.belief && (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(acceptNotice)}>
              Useful
            </Button>
            <Button variant="ghost" size="sm" disabled={isPending} onClick={() => run(dismissNotice)}>
              Not useful
            </Button>
          </div>
        )}
    </li>
  );
}

export function NoticeList({ notices }: { notices: NoticeItem[] }) {
  if (notices.length === 0) return null;

  return (
    <ul className="space-y-2">
      {notices.map((notice) => (
        <ViewTransition key={notice.id}>
          <NoticeRow notice={notice} />
        </ViewTransition>
      ))}
    </ul>
  );
}
