import { stepLabel, type HistoryStep, type Thread } from "@/lib/claims/history";
import { cn } from "@/lib/utils";

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

/** "8 months", for a silence long enough to mention. */
function span(days: number) {
  if (days < 365) return `${Math.round(days / 30.4)} months`;
  const years = Math.round(days / 365);
  return years === 1 ? "a year" : `${years} years`;
}

const TURNS = new Set<HistoryStep["kind"]>(["changed", "surer", "answered"]);
const AGAINST = new Set<HistoryStep["kind"]>(["doubt", "against"]);

/** Shape says what happened, so colour is never the only cue. */
function Mark({ step, isNow }: { step: HistoryStep; isNow: boolean }) {
  if (step.kind === "ended" || step.closed) {
    return <span aria-hidden className="absolute left-0 top-3 h-0.5 w-3.5 bg-control" />;
  }
  if (TURNS.has(step.kind)) {
    return (
      <span
        aria-hidden
        className={cn("absolute left-0 top-1.5 h-3.5 w-3.5 rotate-45 border-2 border-you", isNow ? "bg-you" : "bg-background")}
      />
    );
  }
  const tentative = step.claimType === "hypothesis" || step.claimType === "open_question" || AGAINST.has(step.kind);
  return (
    <span
      aria-hidden
      className={cn(
        "absolute left-0 top-1.5 h-3.5 w-3.5 rounded-full border-2 border-you",
        isNow && !tentative ? "bg-you" : "bg-background",
        tentative && "border-dashed",
      )}
    />
  );
}

/** One subject, from the first thing they said about it to where they stand. */
export function ThoughtThread({ thread, reasons }: { thread: Thread; reasons: Map<string, string> }) {
  const nowAt = thread.steps.findLastIndex(
    (step) => step.claimId === thread.now?.claimId && step.quote === thread.now?.quote && !AGAINST.has(step.kind),
  );

  return (
    <article aria-label={thread.now?.quote ?? thread.steps[0].quote ?? "A view that ended"}>
      <ol className="relative">
        {thread.steps.map((step, index) => {
          const isNow = index === nowAt;
          const reason = step.messageId ? reasons.get(step.messageId) : undefined;
          return (
            <li key={`${step.at}-${step.kind}-${index}`} className="relative pb-7 pl-8 last:pb-0">
              {index < thread.steps.length - 1 && (
                <span aria-hidden className="absolute bottom-[-0.375rem] left-1.5 top-1.5 w-px bg-border" />
              )}
              {step.quietDays !== null && (
                <p className="relative -mt-1 mb-5 text-sm text-muted-foreground">
                  <span aria-hidden className="absolute -left-8 top-0 h-5 w-3.5 bg-background" />
                  <span aria-hidden className="absolute -left-[1.625rem] top-0 h-5 border-l-2 border-dotted border-control" />
                  Nothing for {span(step.quietDays)}
                </p>
              )}
              <div className="relative">
                <span aria-hidden className="absolute -left-8 top-0">
                  <Mark step={step} isNow={isNow} />
                </span>
                <p className="text-[15px] text-muted-foreground">
                  <span className={cn(TURNS.has(step.kind) && "font-medium text-you")}>{stepLabel(step)}</span>
                  <span aria-hidden> · </span>
                  <time dateTime={step.at}>{formatDate(step.at)}</time>
                </p>
                {step.quote && (
                  <p
                    className={cn(
                      "mt-1 break-words text-pretty font-display tracking-tight",
                      isNow ? "text-2xl font-medium leading-snug sm:text-3xl" : "text-xl leading-snug text-muted-foreground",
                    )}
                  >
                    <q>{step.quote}</q>
                  </p>
                )}
                {reason && !step.quote?.includes(reason) && (
                  <p className="mt-2 border-l-[3px] border-you/50 pl-3 leading-relaxed">
                    <span className="text-muted-foreground">Your reason: </span>
                    <q>{reason}</q>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {!thread.now && <p className="mt-4 pl-8 text-muted-foreground">You don&rsquo;t hold this any more.</p>}
    </article>
  );
}
