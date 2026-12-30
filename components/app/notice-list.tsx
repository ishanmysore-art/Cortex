"use client";

import { useState, useTransition } from "react";
import { Check, Lightbulb, X } from "lucide-react";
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
  belief_check: "A question",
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
    <article
      className={cn(
        "rounded-xl border p-5",
        notice.belief ? "border-accent/50 bg-accent/5" : "border-border/60",
        isPending && "opacity-50",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-foreground/65">
            <Lightbulb className="h-3.5 w-3.5" aria-hidden />
            {KIND_LABELS[notice.kind] ?? notice.kind}
          </p>
          {/* The notice IS its evidence: a counted statement about the user's
              own material, not a conclusion drawn from it. */}
          <p
            className={cn(
              "text-pretty",
              notice.belief ? "text-lg font-medium leading-snug tracking-tight" : "text-sm leading-relaxed",
            )}
          >
            {notice.belief ? beliefQuestion(notice.belief.statement) : `${notice.confidenceMethod}.`}
          </p>
          {notice.belief && (
            <p className="mt-1.5 text-xs text-foreground/65">
              {notice.confidenceMethod}
            </p>
          )}
          {isAnswered && (
            <p className="mt-1.5 text-xs text-foreground/65">Kept</p>
          )}
        </div>

        {!isAnswered && notice.belief && (
          <div className="flex shrink-0 gap-2">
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
              className="w-8 px-0!"
              aria-label="Dismiss this question"
              disabled={isPending}
              onClick={() => run(dismissNotice)}
            >
              <X className="h-4 w-4 shrink-0" aria-hidden />
            </Button>
          </div>
        )}

        {!isAnswered && !notice.belief && (
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(acceptNotice)}>
              <Check className="mr-1.5 h-3.5 w-3.5" /> Useful
            </Button>
            <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(dismissNotice)}>
              <X className="mr-1.5 h-3.5 w-3.5" /> Not useful
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </article>
  );
}

export function NoticeList({ notices }: { notices: NoticeItem[] }) {
  if (notices.length === 0) return null;

  return (
    <div className="grid gap-3">
      {notices.map((notice) => (
        <NoticeRow key={notice.id} notice={notice} />
      ))}
    </div>
  );
}
