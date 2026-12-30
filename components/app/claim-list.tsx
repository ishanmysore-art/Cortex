"use client";

import { useState, useTransition, ViewTransition } from "react";
import { Archive, ChevronRight, CircleCheck, RotateCcw, Undo2 } from "lucide-react";
import {
  archiveClaim,
  endClaim,
  reaffirmClaim,
  restoreClaim,
  retractClaim,
} from "@/app/actions/claims";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Evidence = {
  id: string;
  excerpt: string | null;
  occurredAt: string;
};

/** Something the user said that counts against the claim it is shown under. */
type DoubtItem = {
  id: string;
  statement: string;
  relation: "casts_doubt_on" | "contradicts";
  excerpt: string | null;
  lastStatedAt: string;
};

export type ClaimListItem = {
  id: string;
  claimType: string;
  assertedBy: "user" | "cortex";
  confidence: number;
  confidenceMethod: string;
  statement: string;
  status: string;
  firstStatedAt: string;
  lastStatedAt: string;
  evidenceCount: number;
  evidence: Evidence[];
  /** Derived on read. Absent when the claim is not a belief or it is unknown. */
  belief?: { state: string; closedAt: string | null; closeReason: string | null };
  doubts?: DoubtItem[];
};

const TYPE_LABELS: Record<string, string> = {
  belief: "Belief",
  goal: "Goal",
  interest: "Interest",
  preference: "Preference",
  open_question: "Open question",
  hypothesis: "Hypothesis",
  self_description: "Self-description",
  note: "Note",
  sustained_interest: "Recurring theme",
};

const CLOSE_REASONS: Record<string, string> = {
  user_confirmed: "you said it ended",
  negation_with_action: "you said so and acted on it",
  specific_goal_negated: "you said you are not doing it",
  repeated_negation: "you said so on several separate occasions",
  revised: "you changed your mind",
  settled: "you made up your mind",
};

/** Said after the type. Statuses that are the user's own doing need no reason. */
const CLOSED_LABELS: Record<string, string> = {
  archived: ", set aside",
  retracted: ", marked as not you",
  unsupported: ", no longer enough evidence",
};

function beliefLabel(belief: NonNullable<ClaimListItem["belief"]>) {
  if (belief.state === "contested") return ". You have had doubts since";
  if (belief.state === "dormant") return ", not mentioned recently";
  if (belief.state === "closed" && belief.closedAt && belief.closeReason) {
    return `. Ended ${formatDate(belief.closedAt)}: ${CLOSE_REASONS[belief.closeReason]}`;
  }
  return "";
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** Runs one correction at a time on a claim, keeping any error to show. */
function useClaimAction(claimId: string) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: (id: string) => Promise<{ error?: string } | { success: true }>) {
    setError(null);
    startTransition(async () => {
      const result = await action(claimId);
      if ("error" in result && typeof result.error === "string") setError(result.error);
    });
  }
  return { isPending, error, run };
}

function ErrorText({ children }: { children: string | null }) {
  if (!children) return null;
  return (
    <p role="alert" className="mt-2 text-sm text-destructive">
      {children}
    </p>
  );
}

type Run = ReturnType<typeof useClaimAction>["run"];

const archiveItem = (run: Run) => ({
  label: "Archive",
  description: "Set it aside. You can restore it later.",
  icon: <Archive className="h-4 w-4" />,
  onSelect: () => run(archiveClaim),
});

const notMeItem = (run: Run) => ({
  label: "Not me",
  description: "Cortex got this wrong. You can restore it later.",
  icon: <Undo2 className="h-4 w-4" />,
  onSelect: () => run(retractClaim),
});

function DoubtRow({ doubt }: { doubt: DoubtItem }) {
  const { isPending, error, run } = useClaimAction(doubt.id);

  return (
    <li className={cn("relative pl-7 transition-opacity", isPending && "opacity-50")}>
      {/* A branch off the statement it is about. */}
      <span aria-hidden className="absolute -top-3 left-1 h-6 w-4 rounded-bl-xl border-b-2 border-l-2 border-you/50" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-pretty text-lg leading-snug">
            {doubt.excerpt ? <q>{doubt.excerpt}</q> : doubt.statement}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {doubt.relation === "contradicts" ? "You said otherwise" : "You had doubts"} on {formatDate(doubt.lastStatedAt)}
          </p>
        </div>
        <ActionMenu
          label={`More actions for: ${doubt.statement}`}
          disabled={isPending}
          items={[archiveItem(run), notMeItem(run)]}
        />
      </div>
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

function ClaimRow({ claim }: { claim: ClaimListItem }) {
  const { isPending, error, run } = useClaimAction(claim.id);
  const isClosed = claim.status !== "active";
  const isInferred = claim.assertedBy === "cortex";
  const hasEnded = !isClosed && claim.belief?.state === "closed";
  const isHeld = !isClosed && !hasEnded;
  const hasMenuOnly = isHeld && !isInferred && !claim.belief;

  // The user's own words lead. The restated version is kept with the evidence.
  const quote = isInferred ? null : claim.evidence[0]?.excerpt;

  return (
    <li className={cn("relative grid gap-x-8 pb-10 pl-7 transition-opacity last:pb-0 md:grid-cols-[8.5rem_minmax(0,1fr)] md:pl-0", isPending && "opacity-50")}>
      <p className="mb-1 text-sm tabular-nums text-muted-foreground md:mb-0 md:pt-2 md:text-right">
        {formatDate(claim.firstStatedAt)}
      </p>
      <span
        aria-hidden
        className={cn(
          "absolute left-0 top-1 h-3.5 w-3.5 rounded-full border-2 bg-background md:left-[9.0625rem] md:top-3",
          isInferred ? "border-dashed border-cortex" : isHeld ? "border-you" : "border-control",
          isHeld && !isInferred && claim.belief?.state !== "dormant" && "bg-you",
        )}
      />
      <article className="min-w-0 md:pl-6">
      <div className={cn("flex gap-3 sm:flex-row sm:items-start sm:justify-between", hasMenuOnly ? "items-start justify-between" : "flex-col")}>
        <div className="min-w-0">
          <p
            className={cn(
              "break-words font-display text-pretty tracking-tight",
              isHeld ? "text-2xl font-medium leading-snug" : "text-xl leading-snug text-muted-foreground",
            )}
          >
            {quote ? <q>{quote}</q> : claim.statement}
          </p>
          {/* An inferred claim must never be mistaken for something the user said. */}
          <p className="mt-1.5 text-sm text-muted-foreground">
            {isInferred && (
              <span className="font-medium text-cortex">
                Cortex worked this out, {Math.round(claim.confidence * 100)}% confident.{" "}
              </span>
            )}
            {TYPE_LABELS[claim.claimType] ?? claim.claimType}
            {!isInferred && claim.evidenceCount > 1 && `, said ${claim.evidenceCount} times`}
            {!isClosed && claim.belief && beliefLabel(claim.belief)}
            {isClosed && CLOSED_LABELS[claim.status]}
          </p>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-1">
          {isClosed || hasEnded ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={isPending}
              onClick={() => run(isClosed ? restoreClaim : reaffirmClaim)}
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden />{" "}
              {isClosed ? "Restore" : "Reopen"}
            </Button>
          ) : (
            <>
              {/* An inference is Cortex's own guess, so saying it is wrong comes
                  first. What the user said is more likely to have run its course. */}
              {isInferred ? (
                <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(retractClaim)}>
                  Reject
                </Button>
              ) : (
                claim.belief && (
                  <Button variant="secondary" size="sm" disabled={isPending} onClick={() => run(endClaim)}>
                    This ended
                  </Button>
                )
              )}
              <ActionMenu
                label={`More actions for: ${claim.statement}`}
                disabled={isPending}
                items={[
                  ...(isInferred && claim.belief
                    ? [
                        {
                          label: "This ended",
                          description: "It was true, but not any more.",
                          icon: <CircleCheck className="h-4 w-4" />,
                          onSelect: () => run(endClaim),
                        },
                      ]
                    : []),
                  archiveItem(run),
                  ...(isInferred ? [] : [notMeItem(run)]),
                ]}
              />
            </>
          )}
        </div>
      </div>

      {claim.doubts && (
        <ul className="mt-4 space-y-4">
          {claim.doubts.map((doubt) => (
            <DoubtRow key={doubt.id} doubt={doubt} />
          ))}
        </ul>
      )}

      {(claim.evidence.length > 0 || isInferred) && (
        <details className="group mt-2">
          <summary className="-ml-1 inline-flex min-h-9 list-none items-center gap-1 rounded-md px-1 text-sm text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden />
            Why Cortex has this
          </summary>
          <div className="mt-1 animate-pop rounded-xl bg-surface p-4 text-[15px]">
            {/* The reasoning is a sentence built from the evidence counts, not an
                opaque score, so it can be checked rather than trusted. */}
            <p className="text-muted-foreground">
              {isInferred ? claim.confidenceMethod : <>Recorded as: {claim.statement}</>}
            </p>
            <ul className="mt-3 space-y-3">
              {claim.evidence.map((item) => (
                <li key={item.id}>
                  {item.excerpt && <q>{item.excerpt}</q>}
                  <span className="block text-sm text-muted-foreground">You wrote this on {formatDate(item.occurredAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      <ErrorText>{error}</ErrorText>
      </article>
    </li>
  );
}

export function ClaimList({ claims }: { claims: ClaimListItem[] }) {
  if (claims.length === 0) {
    return (
      <p className="max-w-prose border-l-[3px] border-you/50 pl-4 text-lg leading-relaxed text-muted-foreground">
        Nothing yet. When you say something like &ldquo;I want to&hellip;&rdquo; or &ldquo;I think&hellip;&rdquo; in
        Ask, it&rsquo;s kept here with the date.
      </p>
    );
  }

  return (
    <ol className="relative before:absolute before:bottom-0 before:left-1.5 before:top-2 before:w-px before:bg-border md:before:left-[9.4375rem]">
      {claims.map((claim) => (
        // Named, so a statement travels when it moves between sections.
        <ViewTransition key={claim.id} name={`claim-${claim.id}`}>
          <ClaimRow claim={claim} />
        </ViewTransition>
      ))}
    </ol>
  );
}
