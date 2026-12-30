"use client";

import { useState, useTransition } from "react";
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
};

function beliefLabel(belief: NonNullable<ClaimListItem["belief"]>) {
  if (belief.state === "contested") return " · You have since cast doubt on this";
  if (belief.state === "dormant") return " · Not mentioned recently";
  if (belief.state === "closed" && belief.closedAt && belief.closeReason) {
    return ` · Ended ${formatDate(belief.closedAt)}: ${CLOSE_REASONS[belief.closeReason]}`;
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
    <p role="alert" className="mt-2 text-xs text-destructive">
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
    <li className={cn("border-l-2 border-border pl-4", isPending && "opacity-50")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {doubt.relation === "contradicts" ? "You said otherwise" : "You had doubts"} ·{" "}
            {formatDate(doubt.lastStatedAt)}
          </p>
          <p className="mt-0.5 text-sm text-pretty">
            {doubt.excerpt ? <q>{doubt.excerpt}</q> : doubt.statement}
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

  return (
    <article
      className={cn(
        "rounded-xl border p-5",
        isHeld && !isInferred ? "border-border bg-surface" : "border-border/60",
        isInferred && "border-dashed",
        isPending && "opacity-50",
      )}
    >
      <div
        className={cn(
          "flex gap-3 sm:flex-row sm:items-start sm:justify-between",
          hasMenuOnly ? "items-start justify-between" : "flex-col",
        )}
      >
        <div className="min-w-0">
          {/* An inferred claim must never be mistaken for something the user
              said, so it is labelled before it is read. */}
          {isInferred && (
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">
              Cortex inferred this · {Math.round(claim.confidence * 100)}% confidence
            </p>
          )}
          <p
            className={cn(
              "text-pretty",
              isHeld ? "text-lg font-medium leading-snug tracking-tight" : "text-base text-foreground/80",
            )}
          >
            {claim.statement}
          </p>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {TYPE_LABELS[claim.claimType] ?? claim.claimType} ·{" "}
            {isInferred ? "From statements since " : "Stated "}
            {formatDate(claim.firstStatedAt)}
            {!isInferred && claim.evidenceCount > 1 && ` · Said ${claim.evidenceCount} times`}
            {!isClosed && claim.belief && beliefLabel(claim.belief)}
            {isClosed && ` · ${claim.status === "unsupported" ? "no longer enough evidence" : claim.status}`}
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
        <ul className="mt-4 space-y-3">
          {claim.doubts.map((doubt) => (
            <DoubtRow key={doubt.id} doubt={doubt} />
          ))}
        </ul>
      )}

      {(claim.evidence.length > 0 || isInferred) && (
        <details className="group mt-3 text-sm">
          <summary className="-mx-1 inline-flex cursor-pointer list-none items-center gap-1 rounded-md px-1 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight
              className="h-3.5 w-3.5 transition-transform group-open:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
            Why Cortex has this ({claim.evidenceCount})
          </summary>
          {/* The reasoning is a sentence built from the evidence counts, not an
              opaque score, so it can be checked rather than trusted. */}
          {isInferred && (
            <p className="mt-2 text-muted-foreground">{claim.confidenceMethod}</p>
          )}
          <ul className="mt-2 space-y-3 border-l-2 border-border pl-4">
            {claim.evidence.map((item) => (
              <li key={item.id}>
                <span className="block text-xs text-muted-foreground">
                  You wrote · {formatDate(item.occurredAt)}
                </span>
                {item.excerpt && <q className="mt-0.5 block">{item.excerpt}</q>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <ErrorText>{error}</ErrorText>
    </article>
  );
}

export function ClaimList({ claims }: { claims: ClaimListItem[] }) {
  if (claims.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
        Cortex has not recorded anything you have explicitly said about your own thinking yet.
        Statements like &ldquo;I think…&rdquo;, &ldquo;I want to…&rdquo;, or &ldquo;I&rsquo;m
        trying to understand…&rdquo; in Ask are what it picks up.
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {claims.map((claim) => (
        <ClaimRow key={claim.id} claim={claim} />
      ))}
    </div>
  );
}
