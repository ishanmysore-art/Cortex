import { hasStanceMarker, normalizeApostrophes } from "@/lib/claims/grounding";

/** The whole reply when someone told Cortex something and it was recorded. */
export const NOTED_REPLY = "Noted.";

/** Says "I", but wants something back. */
const ASKING =
  /\?|\b(can|could|would|will) you\b|\byou to\b|\bplease\b|\b(want|need|like|trying|love|hoping) to (know|find|see|hear|ask|understand|figure|check|look)\b/;

/**
 * Whether a message only tells, and asks for nothing.
 *
 * Every sentence has to be the person speaking for themselves. When unsure this
 * says no, because "Noted" in reply to a question would be worse than a plain
 * "I couldn't find that".
 */
export function isOnlyAStatement(message: string): boolean {
  const text = normalizeApostrophes(message).toLowerCase();
  if (ASKING.test(text)) return false;
  const sentences = text.split(/[.!\n]+/).filter((sentence) => sentence.trim());
  return sentences.length > 0 && sentences.every(hasStanceMarker);
}
