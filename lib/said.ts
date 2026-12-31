/** Things the user has told Cortex, as evidence beside their documents. */

const SAID_PREFIX = "You, ";
/** Keeps these apart from document passages, whose ids are chunk ids. */
export const SAID_ID_PREFIX = "said:";

export const saidDate = (at: string) =>
  new Date(at).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export const saidTitle = (at: string) => `${SAID_PREFIX}${saidDate(at)}`;

/** Whether a stored source title names the user rather than a document. */
export const isSaidTitle = (title: string) => /^You, [A-Z][a-z]+ \d{1,2}, \d{4}$/.test(title);

export type Said = { id: string; text: string; at: string };

type SaidRows = {
  messages: Array<{ id: string; content: string; created_at: string }>;
  claims: Array<{
    id: string;
    statement: string;
    status: string;
    last_stated_at: string;
    claim_evidence: Array<{ source_message_id: string | null }>;
  }>;
  memories: Array<{ id: string; content: string; updated_at: string }>;
};

const QUESTION_START =
  /^(what|who|whom|whose|when|where|why|which|how|is|are|was|were|do|does|did|can|could|would|will|should|has|have|summari[sz]e|list|show|find|compare|explain|tell me|give me)\b/i;

/** False for a message that only asks. Asking about something is not saying it. */
export function saysSomething(message: string) {
  const sentences = message.match(/[^.!?\n]+[.!?]*/g) ?? [];
  return sentences.some((sentence) => {
    const text = sentence.trim();
    return /[\p{L}\p{N}]/u.test(text) && !text.endsWith("?") && !QUESTION_START.test(text);
  });
}

/**
 * Everything the user has said that still stands, newest first.
 *
 * A message whose every statement they have since ended is left out: quoting it
 * would present as current something they took back. So is anything that only
 * repeats the current message, which would be echoed straight back.
 */
export function collectSaid({ messages, claims, memories }: SaidRows, current = ""): Said[] {
  const standing = new Map<string, boolean>();
  for (const claim of claims) {
    for (const { source_message_id: id } of claim.claim_evidence) {
      if (id) standing.set(id, (standing.get(id) ?? false) || claim.status === "active");
    }
  }
  const loaded = new Set(messages.map((message) => message.id));
  const said: Said[] = [
    ...messages
      .filter((message) => saysSomething(message.content) && standing.get(message.id) !== false)
      .map((message) => ({ id: message.id, text: message.content, at: message.created_at })),
    ...memories.map((memory) => ({ id: memory.id, text: memory.content, at: memory.updated_at })),
    // Outlives its message when a conversation is deleted.
    ...claims
      .filter((claim) => claim.status === "active" && !claim.claim_evidence.some((row) => loaded.has(row.source_message_id ?? "")))
      .map((claim) => ({ id: claim.id, text: claim.statement, at: claim.last_stated_at })),
  ];
  const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const seen = new Set([keyOf(current)]);
  return said
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .filter(({ text }) => {
      const key = keyOf(text);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
