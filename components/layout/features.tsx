import type { ReactNode } from "react";

/** One dated remark on the thread below. */
function Remark({ date, children, tone }: { date: string; children: ReactNode; tone: "you" | "doubt" | "cortex" }) {
  return (
    <li className="on-scroll relative grid gap-1 pb-14 pl-10 last:pb-0 sm:grid-cols-[9rem_1fr] sm:gap-10 sm:pl-0">
      <p className="text-muted-foreground sm:pt-2 sm:text-right">{date}</p>
      {tone !== "cortex" && (
        <svg aria-hidden preserveAspectRatio="none" viewBox="0 0 2 100" className="absolute left-[7px] top-4 h-full w-0.5 sm:left-[10.1875rem] sm:top-5">
          <path d="M1 0V100" pathLength={1} strokeDasharray="1" stroke="var(--control)" strokeWidth="2" className="draw-on-scroll" />
        </svg>
      )}
      <span
        aria-hidden
        className={`absolute left-0 top-1.5 h-4 w-4 rounded-full border-2 sm:left-[9.75rem] sm:top-3.5 ${
          tone === "you" ? "border-you bg-you" : tone === "doubt" ? "border-you bg-background" : "border-cortex bg-cortex"
        }`}
      />
      <div className="sm:pl-4">{children}</div>
    </li>
  );
}

export function Features() {
  return (
    <>
      <section className="border-y border-border bg-surface py-20 sm:py-28">
        <div className="mx-auto max-w-5xl px-4 sm:px-8">
          <h2 className="max-w-2xl font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            People change their minds. Notes don&rsquo;t keep up.
          </h2>
          <p className="mt-4 max-w-xl text-pretty text-lg leading-relaxed text-muted-foreground">
            Cortex keeps your goals and opinions with their dates. When something new cuts against one, it asks you once,
            then takes your word for it.
          </p>

          <ol className="relative mt-16">
            <Remark date="March" tone="you">
              <p className="font-display text-2xl font-medium tracking-tight sm:text-3xl"><q>I want to do a PhD</q></p>
            </Remark>
            <Remark date="September" tone="doubt">
              <p className="font-display text-2xl font-medium tracking-tight sm:text-3xl"><q>I&rsquo;m not sure a PhD is for me</q></p>
            </Remark>
            <Remark date="The next day" tone="cortex">
              <p className="text-cortex">Cortex asks</p>
              <p className="mt-1 font-display text-2xl font-medium tracking-tight sm:text-3xl">Do you still want to do a PhD?</p>
              <p className="mt-3 max-w-md text-muted-foreground">Answer either way, or ignore it. Nothing you said is rewritten or deleted.</p>
            </Remark>
          </ol>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-x-16 gap-y-12 px-4 py-20 sm:px-8 sm:py-28 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="font-display text-4xl font-semibold leading-tight tracking-tight">Answers you can check</h2>
          <p className="mt-4 max-w-md text-pretty text-lg leading-relaxed text-muted-foreground">
            Every answer comes from your documents or from what you&rsquo;ve told Cortex, and points to the words it used. If
            neither says, Cortex tells you so.
          </p>
        </div>
        <figure className="on-scroll">
          <p className="border-l-[3px] border-you pl-4 font-display text-2xl font-medium tracking-tight">
            Why did I drop the evening study plan?
          </p>
          <p className="mt-5 pl-[19px] text-lg leading-relaxed">
            You found you remembered less after late sessions{" "}
            <span className="rounded-md bg-cortex/15 px-1.5 text-base font-medium text-cortex">1</span> and moved them to the
            morning in week three.
          </p>
          <p className="mt-5 flex items-start gap-2.5 border-t border-border pl-[19px] pt-4">
            <span className="rounded-md bg-cortex/15 px-1.5 font-medium text-cortex">1</span>
            <span>
              <span className="block font-medium text-source">Study log, week 2</span>
              <span className="text-muted-foreground">Late again. Went over it at breakfast and half of it was gone.</span>
            </span>
          </p>
          <figcaption className="mt-4 pl-[19px] text-sm text-muted-foreground">An example answer and its source.</figcaption>
        </figure>
      </section>
    </>
  );
}
