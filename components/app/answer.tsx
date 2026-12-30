import { Fragment, type ReactNode } from "react";

/** The whole answer has arrived by the end of this, however long it is. */
const REVEAL_MS = 1100;

/**
 * An answer as readable text: paragraphs, lists, bold, and `[1]` as a button
 * that points at its source. Builds elements, never HTML, from model output.
 */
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

  function plain(value: string): ReactNode {
    if (!reveal) return value;
    return value.split(/(\s+)/).map((word, n) =>
      word.trim() ? (
        <span
          key={n}
          className="inline-block animate-word"
          style={{ animationDelay: `${Math.round((spoken++ / words) * REVEAL_MS)}ms` }}
        >
          {word}
        </span>
      ) : (
        word
      ),
    );
  }

  function inline(value: string): ReactNode {
    return value.split(/(\*\*[^*]+\*\*|\[\d+\])/).map((part, n) => {
      const cited = part.match(/^\[(\d+)\]$/);
      if (cited && sources.has(Number(cited[1]))) {
        return (
          <button
            key={n}
            type="button"
            onClick={() => onCite(Number(cited[1]))}
            aria-label={`Show source ${cited[1]}`}
            className="mx-0.5 rounded-md bg-cortex/15 px-1.5 text-sm font-medium tabular-nums text-cortex transition-colors hover:bg-cortex/30"
          >
            {cited[1]}
          </button>
        );
      }
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={n} className="font-semibold">{plain(part.slice(2, -2))}</strong>;
      }
      return <Fragment key={n}>{plain(part)}</Fragment>;
    });
  }

  const blocks: Array<{ kind: "p" | "h" | "ul" | "ol"; lines: string[] }> = [];
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)/);
    const heading = line.match(/^#{1,6}\s+(.*)/);
    const kind = bullet ? "ul" : numbered ? "ol" : heading ? "h" : "p";
    const content = (bullet ?? numbered ?? heading)?.[1] ?? line;
    const last = blocks.at(-1);
    if (!content.trim()) blocks.push({ kind: "p", lines: [] });
    else if (last && last.kind === kind && last.lines.length > 0 && kind !== "h") last.lines.push(content);
    else blocks.push({ kind, lines: [content] });
  }

  return (
    <div className="space-y-4 text-[17px] leading-[1.7]">
      {blocks
        .filter((block) => block.lines.length > 0)
        .map((block, n) => {
          if (block.kind === "h") return <h3 key={n} className="font-display text-lg font-semibold">{inline(block.lines[0])}</h3>;
          if (block.kind === "p") return <p key={n} className="whitespace-pre-wrap text-pretty">{inline(block.lines.join("\n"))}</p>;
          const List = block.kind;
          return (
            <List key={n} className={`space-y-1.5 pl-5 marker:text-muted-foreground ${List === "ul" ? "list-disc" : "list-decimal"}`}>
              {block.lines.map((line, item) => <li key={item} className="pl-1">{inline(line)}</li>)}
            </List>
          );
        })}
    </div>
  );
}
