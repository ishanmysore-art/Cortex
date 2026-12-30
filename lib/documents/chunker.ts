import { getEncoding } from "js-tiktoken";
import type { SourcePage } from "@/lib/documents/parsers";

export function chunkText(text: string, maxTokens: number = 800): string[] {
  return chunkTextWithMetadata(text, { maxTokens }).map((chunk) => chunk.content);
}

export type DocumentChunk = {
  content: string;
  chunkIndex: number;
  charStart: number;
  charEnd: number;
  tokenCount: number;
  pageStart: number | null;
  pageEnd: number | null;
};

type ChunkingOptions = {
  maxTokens?: number;
  overlapTokens?: number;
  pages?: SourcePage[];
};

type Segment = { content: string; start: number; end: number };

/**
 * Preserves source offsets for citations while retaining a modest token overlap
 * between chunks. Chunks are derived from paragraph/sentence boundaries first,
 * then token-sliced only when a single unit is too large.
 */
export function chunkTextWithMetadata(
  text: string,
  { maxTokens = 700, overlapTokens = 100, pages = [] }: ChunkingOptions = {},
): DocumentChunk[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const enc = getEncoding("cl100k_base");
  const chunks: DocumentChunk[] = [];

  try {
    const segments = splitSegments(normalized, enc, maxTokens);
    let current: Segment[] = [];
    let currentTokens = 0;
    let carry = "";

    const commit = () => {
      if (current.length === 0) return;
      const sourceContent = joinSegments(current, normalized);
      const content = carry ? `${carry}\n\n${sourceContent}` : sourceContent;
      const start = current[0].start;
      const end = current[current.length - 1].end;
      const pageRange = getPageRange(start, end, pages);
      chunks.push({
        content,
        chunkIndex: chunks.length,
        charStart: start,
        charEnd: end,
        tokenCount: enc.encode(content).length,
        pageStart: pageRange?.start ?? null,
        pageEnd: pageRange?.end ?? null,
      });
      carry = tailOf(current, normalized, enc, overlapTokens);
      current = [];
      currentTokens = 0;
    };

    for (const segment of segments) {
      const tokenCount = enc.encode(segment.content).length;
      if (currentTokens > 0 && currentTokens + tokenCount > maxTokens) {
        commit();
      }
      current.push(segment);
      currentTokens += tokenCount;
    }
    commit();
  } finally {
    // js-tiktoken's public type does not expose an explicit disposer.
  }

  return chunks.filter((chunk) => chunk.content.length > 0);
}

/** Segments as they stood in the source, with its own breaks between them. */
function joinSegments(segments: Segment[], source: string) {
  return segments
    .map((segment, n) => {
      if (n === 0) return segment.content;
      const gap = source.slice(segments[n - 1].end, segment.start);
      return (/^\s+$/.test(gap) ? gap.replace(/\n{3,}/g, "\n\n") : " ") + segment.content;
    })
    .join("")
    .trim();
}

/** What the next chunk repeats: whole trailing lines, or else words, but never part of a formula. */
function tailOf(segments: Segment[], source: string, enc: ReturnType<typeof getEncoding>, maxTokens: number) {
  let from = segments.length;
  let tokens = 0;
  while (from > 0) {
    tokens += enc.encode(segments[from - 1].content).length;
    if (tokens > maxTokens) break;
    from--;
  }
  // A formula without the words that lead into it is a poor way to start.
  while (from < segments.length && segments[from].content.startsWith("$$")) from++;
  if (from < segments.length) return joinSegments(segments.slice(from), source);
  const last = segments[segments.length - 1].content;
  if (last.includes("$")) return "";
  return enc.decode(enc.encode(last).slice(-maxTokens)).replace(/^\S*\s/, "").trim();
}

function splitSegments(text: string, enc: ReturnType<typeof getEncoding>, maxTokens: number): Segment[] {
  // A displayed formula can span lines and must stay whole.
  const paragraphs = [...text.matchAll(/(?:\$\$[^$]{1,4000}\$\$|[^\n])+(?:\n+|$)/g)]
    .map((match) => ({ content: match[0].trim(), start: match.index ?? 0 }))
    .filter((segment) => segment.content.length > 0)
    .map((segment) => ({ ...segment, end: segment.start + segment.content.length }));

  return paragraphs.flatMap((paragraph) => splitOversizedSegment(paragraph, enc, maxTokens));
}

function splitOversizedSegment(segment: Segment, enc: ReturnType<typeof getEncoding>, maxTokens: number): Segment[] {
  if (enc.encode(segment.content).length <= maxTokens) return [segment];

  const sentenceMatches = [...segment.content.matchAll(/[\s\S]+?(?:[.!?]+(?:\s+|$)|$)/g)];
  const sentences = sentenceMatches.length > 0
    ? sentenceMatches.map((match) => ({
        content: match[0].trim(),
        start: segment.start + (match.index ?? 0),
        end: segment.start + (match.index ?? 0) + match[0].trim().length,
      }))
    : [segment];

  return sentences.flatMap((sentence) => {
    const tokens = enc.encode(sentence.content);
    if (tokens.length <= maxTokens) return [sentence];

    const pieces: Segment[] = [];
    let searchFrom = 0;
    for (let index = 0; index < tokens.length; index += maxTokens) {
      const content = enc.decode(tokens.slice(index, index + maxTokens)).trim();
      const relativeStart = Math.max(searchFrom, sentence.content.indexOf(content, searchFrom));
      pieces.push({
        content,
        start: sentence.start + relativeStart,
        end: sentence.start + relativeStart + content.length,
      });
      searchFrom = relativeStart + content.length;
    }
    return pieces;
  });
}

function getPageRange(start: number, end: number, pages: SourcePage[]) {
  const matched = pages.filter((page) => page.charEnd >= start && page.charStart <= end);
  if (matched.length === 0) return null;
  return { start: matched[0].page, end: matched[matched.length - 1].page };
}
