/** Verbs whose base form is not just the third person without its "s". */
const BASE_FORMS: Record<string, string> = {
  wants: "want", needs: "need", hopes: "hope", plans: "plan", intends: "intend", aims: "aim",
  loves: "love", likes: "like", enjoys: "enjoy", prefers: "prefer", cares: "care",
  thinks: "think", believes: "believe", feels: "feel", suspects: "suspect", doubts: "doubt", wonders: "wonder",
  works: "work", studies: "study",
};

/** The user, or someone they mentioned: rewriting these could change the meaning. */
const AMBIGUOUS = /\b(they|them|their|theirs|themselves|he|she|his|her|him)\b/i;
const NEGATIVE = /\b(not|no|never|longer)\b|n't\b/i;

/**
 * Turns a recorded belief into one plain, neutral question about it.
 *
 * "User wants to do a PhD." -> "Do you still want to do a PhD?" Anything that
 * cannot be turned around safely is quoted as it stands.
 */
export function beliefQuestion(statement: string): string {
  const text = statement.trim();
  const repeated = text.match(/^User has repeatedly said they are (.+?)\.?$/);
  if (repeated) return `Are you still ${repeated[1]}?`;

  const match = text.match(/^User (\w+) (.+?)\.?$/);
  if (match && !AMBIGUOUS.test(text) && !NEGATIVE.test(text)) {
    const [, verb, rest] = match;
    if (verb === "is") return `Are you still ${rest}?`;
    if (Object.hasOwn(BASE_FORMS, verb)) return `Do you still ${BASE_FORMS[verb]} ${rest}?`;
  }
  return `Does this still hold? "${text}"`;
}
