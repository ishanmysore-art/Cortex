import type { ReactNode } from "react";
import { Prose } from "@/components/app/prose";

/** The whole answer has arrived by the end of this, however long it is. */
const REVEAL_MS = 1100;

/** An answer as readable text, with `[1]` as a button that points at its source. */
export function Answer({
  text,
  reveal,
  onCite,
  sources,
}: {
  text: string;
  /** Bring the words in one after another. For an answer that just arrived. */
  reveal: boolean;
  sources: Set<number>;
  onCite: (index: number) => void;
}) {
  const words = Math.max(text.split(/\s+/).length, 1);
  let spoken = 0;
  const delay = () => ({ animationDelay: `${Math.round((spoken++ / words) * REVEAL_MS)}ms` });

  function plain(value: string): ReactNode {
    return value.split(/(\[\d+\])/).map((part, n) => {
      const cited = Number(part.match(/^\[(\d+)\]$/)?.[1]);
      if (sources.has(cited)) {
        return (
          <button
            key={n}
            type="button"
            onClick={() => onCite(cited)}
            aria-label={`Show source ${cited}`}
            className="mx-0.5 rounded-md bg-cortex/15 px-1.5 text-sm font-medium tabular-nums text-cortex transition-colors hover:bg-cortex/30"
          >
            {cited}
          </button>
        );
      }
      if (!reveal) return part;
      return part.split(/(\s+)/).map((word, m) =>
        word.trim() ? (
          <span key={`${n}.${m}`} className="inline-block animate-word" style={delay()}>
            {word}
          </span>
        ) : (
          word
        ),
      );
    });
  }

  return <Prose text={text} plain={plain} formulaStyle={reveal ? delay : undefined} className="text-[17px] leading-[1.7]" />;
}
