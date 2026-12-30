export type MathPart = { kind: "text"; value: string } | { kind: "math"; value: string; display: boolean };

/**
 * Formulas between dollar signs. As in Pandoc, a single dollar only opens one
 * when no space follows, and only closes one when no digit does, so "$5 and
 * $10" stays money.
 */
const MATH = /\$\$([\s\S]+?)\$\$|(?<![\\$])\$(?![\s$])((?:\\[\s\S]|[^$\\\n]|\n(?!\s*\n))+?)(?<!\s)\$(?![\d$])/g;

/** Splits text into prose and LaTeX formulas, in order. Loses nothing but the dollar signs. */
export function splitMath(text: string): MathPart[] {
  const parts: MathPart[] = [];
  let end = 0;
  for (const match of text.matchAll(MATH)) {
    if (match.index > end) parts.push({ kind: "text", value: text.slice(end, match.index) });
    parts.push({ kind: "math", value: (match[1] ?? match[2]).trim(), display: match[1] !== undefined });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ kind: "text", value: text.slice(end) });
  return parts;
}

/** The same text with every formula replaced by a space. */
export function withoutMath(text: string) {
  return splitMath(text).map((part) => (part.kind === "text" ? part.value : " ")).join("");
}

/**
 * Puts what a model wrote into the one notation used here.
 *
 * Models also write \( \) and \[ \], and inside JSON they sometimes forget to
 * double a backslash, which turns the start of \frac or \times into a control
 * character.
 */
export function tidyMath(text: string) {
  return text
    .replace(/\u0008(?=[a-z])/g, "\\b")
    .replace(/\u000c(?=[a-z])/g, "\\f")
    .replace(/\u000b(?=[a-z])/g, "\\v")
    .replace(/\t(?=(?:imes|heta|ext|ilde|frac|o|an|au|op)\b)/g, "\\t")
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, formula: string) => `$$${formula.trim()}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, formula: string) => `$${formula.trim()}$`);
}
