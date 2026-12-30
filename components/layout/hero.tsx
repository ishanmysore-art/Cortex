import Link from "next/link";
import { ConceptMap } from "@/components/app/concept-map";
import { Button } from "@/components/ui/button";
import type { ConceptGraph } from "@/lib/concepts/graph";

const IDEAS = [
  "sleep", "memory", "attention", "rhythm", "music practice", "habit", "learning", "stress",
  "dreams", "language", "teaching", "curiosity", "deadlines", "focus",
];
const PAIRS: Array<[number, number, number]> = [
  [0, 1, 4], [0, 8, 2], [0, 7, 2], [1, 6, 4], [1, 9, 1], [2, 3, 2], [2, 13, 3], [3, 4, 3], [4, 5, 2],
  [5, 6, 2], [6, 10, 2], [6, 11, 3], [7, 12, 3], [9, 10, 1], [12, 13, 2], [1, 8, 1], [2, 6, 2],
];

/** Sample ideas. A signed-in user's map is drawn from their documents and what they type. */
const EXAMPLE: ConceptGraph = {
  nodes: IDEAS.map((label, n) => ({ id: String(n), label, documents: 1 + (n % 3), answers: n % 4 === 1 ? 1 : 0 })),
  edges: PAIRS.map(([a, b, weight]) => ({ a: String(a), b: String(b), weight })),
};

export function Hero({ isSignedIn }: { isSignedIn: boolean }) {
  return (
    <section className="mx-auto grid w-full max-w-7xl items-center gap-8 px-4 pb-16 pt-6 sm:px-8 lg:min-h-[calc(100dvh-9rem)] lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
      <div>
        <h1 className="animate-rise font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">
          Remember what you thought, and&nbsp;why
        </h1>
        <p className="mt-6 max-w-lg animate-rise text-pretty text-xl leading-relaxed text-muted-foreground [animation-delay:90ms]">
          Give Cortex your notes. It answers from them, shows how your ideas connect, and notices when you change your mind.
        </p>
        <div className="mt-9 flex animate-rise flex-wrap gap-3 [animation-delay:180ms]">
          <Button size="lg" asChild>
            <Link href={isSignedIn ? "/dashboard" : "/signup"}>{isSignedIn ? "Open Cortex" : "Create your account"}</Link>
          </Button>
          {!isSignedIn && (
            <Button variant="secondary" size="lg" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
          )}
        </div>
      </div>
      <figure className="min-w-0">
        <ConceptMap graph={EXAMPLE} className="h-[26rem] sm:h-[34rem]" />
        <figcaption className="mt-2 text-center text-sm text-muted-foreground">An example map. Yours is drawn from your notes and what you type.</figcaption>
      </figure>
    </section>
  );
}
