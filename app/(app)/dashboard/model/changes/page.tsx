import Link from "next/link";
import { ModelTabs } from "@/components/app/model-tabs";
import { Page } from "@/components/app/page";
import { ThoughtThread } from "@/components/app/thought-thread";
import { Button } from "@/components/ui/button";
import { buildThreads, loadHistoryRows, loadStatedReasons, standingOn, type Standing } from "@/lib/claims";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "How your thinking changed | Cortex",
  description: "Each change of mind, in your own words and in order.",
};

const PATH = "/dashboard/model/changes";
const pad = (value: number) => String(value).padStart(2, "0");
const isoDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const formatDate = (value: Date | string) =>
  new Date(value).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

/** The last moment of a day the user picked, or null if it is not a real one. */
function endOfDay(value: string | undefined): Date | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
  return isoDay(date) === value ? date : null;
}

function monthsBefore(from: Date, months: number) {
  const date = new Date(from.getFullYear(), from.getMonth() - months, 1);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(from.getDate(), lastDay));
  return date;
}

function Since({ since }: { since: Standing["since"] }) {
  if (since.kind === "changed") {
    return (
      <p className="mt-1.5 text-pretty">
        <span className="font-medium text-you">Changed on {formatDate(since.at)}: </span>
        <q>{since.quote}</q>
      </p>
    );
  }
  const text = { same: "Still true, as far as you've said.", ended: "You've since let this go.", doubted: "You've had doubts since." }[since.kind];
  return <p className="mt-1.5 text-muted-foreground">{text}</p>;
}

export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ on?: string | string[] }> }) {
  const { on } = await searchParams;
  const supabase = await createClient();
  const now = new Date();
  // Left to throw: half a history would look like a whole one.
  const rows = await loadHistoryRows(supabase);
  const threads = buildThreads(rows, now.toISOString());
  const moved = threads.filter((thread) => thread.moved);
  const steady = threads.length - moved.length;
  const reasons = await loadStatedReasons(supabase, moved);

  const picked = endOfDay(typeof on === "string" ? on : undefined);
  const day = picked && picked > now ? now : picked;
  const standing = day ? standingOn(rows, day.toISOString(), now.toISOString()) : [];
  const firstSaid = rows.evidence.reduce<string | null>((first, row) => (!first || row.occurred_at < first ? row.occurred_at : first), null);
  const shortcuts = [1, 3, 6, 12]
    .map((months) => ({ label: months === 12 ? "A year ago" : months === 1 ? "A month ago" : `${months} months ago`, date: monthsBefore(now, months) }))
    .filter((item) => firstSaid && new Date(firstSaid) <= item.date);

  return (
    <Page>
      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-10 sm:px-8">
        <h1 className="font-display text-4xl font-semibold tracking-tight">How your thinking changed</h1>
        <p className="mt-2 max-w-prose text-pretty text-muted-foreground">
          Every time you changed your mind, became sure, had doubts or let something go, in your own words.
        </p>
        <ModelTabs current="Over time" />

        {moved.length > 0 ? (
          <div className="mt-12 max-w-3xl divide-y divide-border">
            {moved.map((thread) => (
              <div key={thread.id} className="py-12 first:pt-0 last:pb-0">
                <ThoughtThread thread={thread} reasons={reasons} />
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-12 max-w-prose border-l-[3px] border-you/50 pl-4 text-lg leading-relaxed text-muted-foreground">
            <p>
              {threads.length === 0
                ? "Nothing here yet. Tell Cortex what you think as it comes to you, even a half-formed maybe."
                : "Nothing has changed yet."}{" "}
              When you say something like &ldquo;maybe it&rsquo;s X&rdquo; and later &ldquo;turns out it&rsquo;s Y&rdquo;, both are kept here, in order.
            </p>
            <Link href="/dashboard" className="mt-3 inline-flex min-h-11 items-center font-medium text-you underline-offset-4 hover:underline">
              Say what you&rsquo;re thinking
            </Link>
          </div>
        )}
        {steady > 0 && (
          <p className="mt-10 text-muted-foreground">
            {steady === 1 ? "One other thing you've said hasn't" : `${steady} other things you've said haven't`} changed.{" "}
            <Link href="/dashboard/model" className="font-medium text-foreground underline underline-offset-4">
              See where you stand now
            </Link>
          </p>
        )}

        {firstSaid && (
          <section id="look-back" className="mt-20 scroll-mt-24 border-t border-border pt-10">
            <h2 className="font-display text-2xl font-semibold tracking-tight">What did you think back then?</h2>
            <p className="mt-1.5 max-w-prose text-pretty leading-relaxed text-muted-foreground">
              Pick a day to see what you held at the time, using only what you had said by then.
            </p>
            <form action={`${PATH}#look-back`} className="mt-5 flex flex-wrap items-end gap-3">
              <label className="text-sm text-muted-foreground">
                Day
                <input
                  key={day ? isoDay(day) : "none"}
                  type="date"
                  name="on"
                  required
                  defaultValue={day ? isoDay(day) : undefined}
                  min={isoDay(new Date(firstSaid))}
                  max={isoDay(now)}
                  className="mt-1 block h-11 rounded-[10px] border border-control bg-surface px-3 text-base text-foreground"
                />
              </label>
              <Button type="submit">Show me</Button>
              {shortcuts.map((item) => (
                <Button key={item.label} asChild variant="ghost">
                  <Link href={`${PATH}?on=${isoDay(item.date)}`} scroll={false}>
                    {item.label}
                  </Link>
                </Button>
              ))}
            </form>

            {day && (
              <div className="mt-9" aria-live="polite">
                <h3 className="font-display text-xl font-medium tracking-tight">On {formatDate(day)}</h3>
                {standing.length === 0 ? (
                  <p className="mt-2 text-muted-foreground">You hadn&rsquo;t told Cortex anything by then.</p>
                ) : (
                  <ul className="mt-5 max-w-3xl space-y-7">
                    {standing.map((item) => (
                      <li key={item.claimId} className="border-l-2 border-you pl-5">
                        <p className="break-words text-pretty font-display text-xl leading-snug tracking-tight">
                          <q>{item.quote}</q>
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">You said this on {formatDate(item.at)}</p>
                        <Since since={item.since} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </Page>
  );
}
