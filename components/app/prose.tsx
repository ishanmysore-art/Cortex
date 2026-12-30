import { Fragment, type CSSProperties, type ReactNode } from "react";
import katex from "katex";
import { splitMath, tidyMath } from "@/lib/math";
import { cn } from "@/lib/utils";

/** Stands in for a formula while the text around it is split up. */
const FORMULA = /\uE000(\d+)\uE001/;

type Formula = { value: string; display: boolean };

function setAside(text: string) {
  const formulas: Formula[] = [];
  const rest = splitMath(tidyMath(text))
    .map((part) => {
      if (part.kind === "text") return part.value.replace(/[\uE000\uE001]/g, "");
      formulas.push(part);
      const mark = `\uE000${formulas.length - 1}\uE001`;
      return part.display ? `\n${mark}\n` : mark;
    })
    .join("");
  return { rest, formulas };
}

/** A formula as it would be printed, or its source when it cannot be drawn. */
function MathFormula({ value, display, style }: Formula & { style?: CSSProperties }) {
  let html: string;
  try {
    // KaTeX escapes what it is given, and `trust` stays off, so this is safe for any text.
    html = katex.renderToString(value, { displayMode: display, throwOnError: true, strict: "ignore", maxExpand: 200 });
  } catch {
    return <code className="break-words font-mono text-[0.9em]">{value}</code>;
  }
  return (
    <span
      style={style}
      className={cn(display ? "block overflow-x-auto overflow-y-hidden py-1" : "inline-block max-w-full overflow-x-auto overflow-y-hidden align-middle", style && "animate-word")}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

type Options = {
  /** Draws the words between formulas and bold. */
  plain?: (value: string) => ReactNode;
  formulaStyle?: () => CSSProperties;
};

function inline(value: string, formulas: Formula[], { plain = (text) => text, formulaStyle }: Options, flat = false): ReactNode {
  return value.split(/(\*\*[^*]+\*\*|\uE000\d+\uE001)/).map((part, n) => {
    const formula = formulas[Number(part.match(FORMULA)?.[1])];
    if (formula && part.startsWith("\uE000")) {
      return <MathFormula key={n} value={formula.value} display={formula.display && !flat} style={formulaStyle?.()} />;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={n} className="font-semibold">{inline(part.slice(2, -2), formulas, { plain, formulaStyle }, flat)}</strong>;
    }
    return <Fragment key={n}>{plain(part.replace(/\\\$/g, "$"))}</Fragment>;
  });
}

/** One run of text with its formulas drawn. Goes inside a paragraph, heading or quote. */
export function Inline({ text }: { text: string }) {
  const { rest, formulas } = setAside(text);
  return inline(rest.replace(/\n(\uE000\d+\uE001)\n/g, " $1 "), formulas, {}, true);
}

type Block = { kind: "p" | "h" | "ul" | "ol" | "table" | "formula"; lines: string[]; from?: number };

function blocksOf(text: string) {
  const blocks: Block[] = [];
  let isOpen = false;
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      isOpen = false;
      continue;
    }
    const bullet = line.match(/^\s*[-*•]\s+(.*)/);
    const numbered = line.match(/^\s*(\d+)[.)]\s+(.*)/);
    const heading = line.match(/^#{1,6}\s+(.*)/);
    const kind = /^\uE000\d+\uE001$/.test(line.trim())
      ? "formula"
      : bullet ? "ul" : numbered ? "ol" : heading ? "h" : /^\s*\|.*\|\s*$/.test(line) ? "table" : "p";
    const content = bullet?.[1] ?? numbered?.[2] ?? heading?.[1] ?? line;
    const last = blocks.at(-1);
    if (isOpen && last?.kind === kind && kind !== "h" && kind !== "formula") last.lines.push(content);
    else blocks.push({ kind, lines: [content], from: numbered ? Number(numbered[1]) : undefined });
    isOpen = true;
  }
  return blocks;
}

/**
 * Text as it reads on a page: paragraphs, lists, tables, bold and formulas.
 * Only KaTeX ever produces HTML; everything else is built as elements.
 */
export function Prose({ text, className, ...options }: { text: string; className?: string } & Options) {
  const { rest, formulas } = setAside(text);
  const draw = (value: string) => inline(value, formulas, options);

  return (
    <div className={cn("space-y-4 break-words", className)}>
      {blocksOf(rest).map((block, n) => {
        if (block.kind === "h") return <h3 key={n} className="font-display text-lg font-semibold">{draw(block.lines[0])}</h3>;
        if (block.kind === "formula") return <div key={n}>{draw(block.lines[0].trim())}</div>;
        if (block.kind === "p") return <p key={n} className="whitespace-pre-wrap text-pretty">{draw(block.lines.join("\n"))}</p>;
        if (block.kind === "table") {
          const rows = block.lines
            .filter((line) => !/^[\s|:-]+$/.test(line))
            .map((line) => line.trim().slice(1, -1).split(/(?<!\\)\|/));
          return (
            <div key={n} className="overflow-x-auto">
              <table className="text-left">
                <tbody>
                  {rows.map((cells, row) => (
                    <tr key={row} className="border-b border-border">
                      {cells.map((cell, column) => <td key={column} className="py-2 pr-6 align-top">{draw(cell.trim())}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const List = block.kind;
        return (
          <List key={n} start={block.from} className={cn("space-y-1.5 pl-[2.25em] marker:text-muted-foreground", List === "ul" ? "list-disc" : "list-decimal")}>
            {block.lines.map((line, item) => <li key={item} className="pl-1">{draw(line)}</li>)}
          </List>
        );
      })}
    </div>
  );
}
