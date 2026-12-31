/**
 * Deterministic guards that decide whether a model-proposed claim is really
 * something the user said.
 *
 * The epistemic boundary this milestone exists to hold cannot be delegated to a
 * prompt. These functions are pure, unit-tested, and run on every candidate:
 *
 *   1. the excerpt must be literally present in the user's message
 *   2. the sentence containing it must carry an explicit first-person stance
 *      marker — the user speaking about their own thinking
 *   3. that sentence must not be reporting someone else's view
 *
 * Guard 3 is what stops "I read a paper arguing that retrieval practice
 * improves memory" from becoming "the user believes retrieval practice improves
 * memory". Guard 2 stops a bare fact ("Transformers are used in ChatGPT") from
 * becoming a belief.
 *
 * Both guards are conservative on purpose. Missing a real claim costs nothing
 * permanent; inventing one corrupts the record of how this person thinks.
 */

/**
 * Explicit first-person stance markers. A claim is only accepted when the user
 * is visibly speaking for themselves; "I" alone is not enough, because "I read
 * that X" is also first person.
 */
const STANCE_MARKERS: RegExp[] = [
  /\bi\s+(think|believe|feel|reckon|hold|maintain|argue|suspect|doubt|disagree|agree)\b/,
  /\bi'?m\s+(interested|curious|convinced|skeptical|sceptical|trying|working|planning|hoping|learning|building)\b/,
  /\bi\s+(want|need|plan|intend|hope|aim|prefer|like|love|care|wonder|struggle)\b/,
  /\bi'?ve\s+(come to|always|never|been)\b/,
  /\bi'?d\s+(like|prefer|rather)\b/,
  /\bmy\s+(goal|view|position|take|opinion|belief|hunch|plan|intent|intention|sense)\b/,
  /\bin\s+my\s+(view|opinion|experience|mind)\b/,
  /\bi\s+am\s+(interested|curious|convinced|skeptical|sceptical|trying|working|planning)\b/,
  // Explicit self-description: "I'm a researcher", "I am new to this".
  /\bi'?m\s+(a|an|the|new|not|still|fairly|quite|very|pretty)\b/,
  /\bi\s+am\s+(a|an|the|new|not|still|fairly|quite|very|pretty)\b/,
  // Explicit endings and refusals: "I'm done with X", "I no longer want X".
  /\bi(?:'?m|\s+am)\s+(done|finished|leaving|quitting|dropping|giving up|no longer)\b/,
  /\bi\s+(no longer|quit|gave up|stopped)\b/,
  /\bi\s+(don'?t|do not|never)\s+(want|think|believe|like|love|care|plan|intend|enjoy)\b/,
  // The same stances with an adverb: "I still believe X", "I really want X".
  /\bi\s+(still|really|also|genuinely|honestly|truly|definitely)\s+(think|believe|feel|suspect|doubt|wonder|want|plan|intend|hope|prefer|like|love|care|enjoy)\b/,
  // Doubt about one's own direction. "I'm wondering what X is" is a question.
  /\bi(?:'?m|\s+am)\s+(wondering\s+(whether|if)|questioning|doubting|having second thoughts|reconsidering|rethinking)\b/,
  /\bi\s+(might|may)\s+(quit|leave|stop|drop|give up)\b/,
  /\bi'?ve\s+(stopped|quit|left|given up|lost interest|dropped|changed my mind)\b/,
  // Explicit circumstances: "I work at Google".
  /\bi\s+(work|study)\s+(at|in|for|on|with)\b/,
  // Changing one's mind: "I used to think X", "I've realised X", "I was wrong".
  /\bi\s+(used to|now)\s+(think|believe|feel|suspect|want|love|like|care|prefer|enjoy)\b/,
  /\bi(?:'?ve|\s+have)?\s+(?:now\s+|just\s+|finally\s+)?(reali[sz]ed|decided|concluded|changed my mind|come around)\b/,
  /\bi\s+was\s+wrong\b/,
  /\bi(?:'?m|\s+am)\s+(?:now\s+|more\s+|less\s+|almost\s+)?(sure|certain|confident|leaning)\b/,
];

const OPENING = String.raw`^\W*(?:(?:but|so|and|or|ok|okay|hm+|well|oh|wait|ah|like|then)\b[\s,]*)*`;
/** "maybe X": an idea offered as tentative, without an "I". */
const TENTATIVE = new RegExp(`${OPENING}(maybe|perhaps|possibly|probably|i guess|i'm guessing|my guess)\\b`);
/** "X, like I said": standing by one's own statement. "I told you to" is an order. */
const INSISTING =
  /\b(?:as|like) i (?:said|told you|mentioned)\b|\bi (?:did |already |just |literally )*(?:tell|told|say|said)(?: you)?(?: (?:that|this|it|so|already|before|earlier))*\W*$/;
/** "turns out X": something newly concluded. */
const CONCLUDING = new RegExp(`${OPENING}(?:it )?(?:turns|turned) out\\b|${OPENING}actually\\b|${OPENING}on second thought\\b`);
/** Everything ahead of the statement itself is one of those openings. */
const OPENED_BY = new RegExp(`${OPENING}(?:maybe|perhaps|possibly|probably|i guess|i'm guessing|my guess is|(?:it )?(?:turns|turned) out|actually|on second thought)?(?: that)?[\\s,]*$`);

const plain = (text: string) => normalizeApostrophes(text).toLowerCase().trim();
/** Asks something, or asks Cortex for something. */
const isAsking = (text: string) => /\?\s*$/.test(text) || /^\W*(?:maybe|perhaps|actually)\W+(?:you|can|could|what|how|why|tell|show|explain|give|find)\b/.test(text);

/** Whether a sentence offers an idea as tentative, however it is phrased. */
export function isTentative(sentence: string): boolean {
  return TENTATIVE.test(plain(sentence));
}

/**
 * Whether a quote is the part of its sentence the user takes a stance on.
 *
 * "I" covers its sentence. "Turns out" and "maybe" cover only what they open: in
 * "turns out tests help, they caught a bug", the bug is a fact, not a view.
 */
export function carriesStance(sentence: string, excerpt: string): boolean {
  const [whole, quote] = [plain(sentence), plain(excerpt)];
  if (STANCE_MARKERS.some((pattern) => pattern.test(whole)) || hasStanceMarker(excerpt)) return true;
  const before = whole.slice(0, Math.max(whole.indexOf(quote), 0));
  return before.trim() === "" || OPENED_BY.test(before);
}

/** Words that say a view has changed. Without them a new view is only another view. */
const REVISING =
  /\bused to (?:think|believe|feel|want|love|like|care|prefer|suspect|say)\b|\bchanged my mind\b|\bi was wrong\b|\bi(?:'ve| have)? (?:now |just |finally )?(?:reali[sz]ed|come around)\b|\b(?:turns|turned) out\b|^\W*(?:(?:but|so|and|oh|wait|ok|okay|well|no)\b[\s,]*)*actually\b|\bon second thought\b|\bi now (?:think|believe|want|prefer|feel|suspect)\b|\bi no longer (?:think|believe|want|prefer|feel|suspect)\b|\b(?:don't|do not) (?:think|believe|want|prefer)\b.*\b(?:anymore|any more)\b|\binstead of\b|\bnot .{1,80}\b(?:anymore|any more|after all)\b/;
export function saysViewChanged(sentence: string): boolean {
  return REVISING.test(plain(sentence));
}

/**
 * Markers that the sentence is relaying someone else's position. Their presence
 * disqualifies the sentence even when a stance marker is also present, because
 * disentangling "I read X and agree" from "I read X" is exactly the judgement
 * this layer must not make on the user's behalf.
 */
const REPORTED_SPEECH_MARKERS: RegExp[] = [
  /\bi\s+(read|saw|heard|watched|found|encountered|came across|skimmed)\b/,
  /\baccording to\b/,
  /\bthe\s+(paper|article|author|study|book|post|talk|video|docs?|documentation)\b/,
  /\bthey\s+(say|said|argue|argued|claim|claimed|found)\b/,
  /\b(argues?|argued|claims?|claimed|suggests?|suggested|states?|reports?|posits?)\s+that\b/,
  /\bit\s+(says|said)\b/,
  /\bciting\b/,
];

/** Splits on sentence terminators and newlines, keeping each piece's offset. */
export function sentenceSpans(text: string): Array<{ start: number; end: number; text: string }> {
  const spans: Array<{ start: number; end: number; text: string }> = [];
  const pattern = /[^.!?\n]+[.!?]*\n*|\n+/g;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    const raw = match[0];
    if (raw.trim().length === 0) continue;
    spans.push({ start, end: start + raw.length, text: raw });
  }
  return spans.length > 0 ? spans : [{ start: 0, end: text.length, text }];
}

/** The sentence containing a span, used as the window both guards inspect. */
export function containingSentence(text: string, charStart: number, charEnd: number): string {
  const spans = sentenceSpans(text);
  const covering = spans.filter((span) => span.start < charEnd && span.end > charStart);
  return covering.length > 0 ? covering.map((span) => span.text).join(" ") : text;
}

/** Phones type ’ where the patterns here expect '. */
export function normalizeApostrophes(text: string): string {
  return text.replace(/[‘’]/g, "'");
}

export function hasStanceMarker(sentence: string): boolean {
  const normalized = plain(sentence);
  if (STANCE_MARKERS.some((pattern) => pattern.test(normalized))) return true;
  // These carry no "I" of their own, so a question must not slip through.
  return !isAsking(normalized) && [TENTATIVE, INSISTING, CONCLUDING].some((pattern) => pattern.test(normalized));
}

export function hasReportedSpeechMarker(sentence: string): boolean {
  const normalized = normalizeApostrophes(sentence).toLowerCase();
  return REPORTED_SPEECH_MARKERS.some((pattern) => pattern.test(normalized));
}

/**
 * Locates the excerpt in the message.
 *
 * Case-insensitive so a model that reformats capitalisation still resolves, but
 * the returned span always indexes the message's own characters — the stored
 * excerpt is sliced from the source, never taken from the model.
 */
export function locateExcerpt(
  content: string,
  excerpt: string,
): { charStart: number; charEnd: number } | null {
  const needle = excerpt.trim();
  if (!needle) return null;
  const charStart = content.toLowerCase().indexOf(needle.toLowerCase());
  if (charStart === -1) return null;
  const charEnd = charStart + needle.length;
  if (charEnd > content.length) return null;
  return { charStart, charEnd };
}

/**
 * Words that frame a statement rather than say what it is about. "User wants to
 * X" is a fair restatement of "I'd like to X"; the X is what must match.
 */
const FRAME_WORDS = new Set(
  (
    "a an the and or but of to in on at for with by from into about as is are was were be been being am " +
    "do does did doing done has have had not no longer never it its this that these those there their them they " +
    "he she his her him my me i im ive id you your we our user users who what which how when where why whether " +
    "think thinks thinking believe believes feel feels want wants wanting like likes prefer prefers " +
    "interested interest interests curious trying try tries understand understanding working work works " +
    "goal goals plan plans planning hope hopes intend intends care cares wonder wonders suspect suspects sure " +
    "say says said tell told get getting go going make apply applying applied anymore more very really just own " +
    "dont doesnt didnt isnt arent wasnt werent cant wont wouldnt couldnt shouldnt havent hasnt hadnt keep keeps still now"
  ).split(" "),
);

function stem(word: string): string {
  return word.replace(/(ing|ed|es|s|e)$/, "").replace(/(.)\1$/, "$1");
}

/** Light stems of the words that carry a sentence's subject. */
export function contentStems(text: string): Set<string> {
  const words =
    normalizeApostrophes(text)
      .toLowerCase()
      .replace(/'/g, "")
      .match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((word) => !FRAME_WORDS.has(word)).map(stem));
}

const NEGATED = /\b(not|no|never|cannot|without)\b|n't\b/;

/**
 * The same word, once a slip of the keys is put right. People type "strethces"
 * and the restatement says "stretches"; that is not a new subject.
 */
function sameWordMistyped(a: string, b: string): boolean {
  if (a[0] !== b[0] || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length && [...a].sort().join("") === [...b].sort().join("")) return true;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;
  return Math.max(a.length, b.length) - start - end <= 1;
}

/**
 * Whether a statement only restates what the user said.
 *
 * Every subject word must come from the user's sentence, and a negation there
 * must survive. "User needs more guidance" is not a restatement of "I'm not sure
 * research is for me".
 *
 * A sentence that gives an old view and a new one ("I no longer think X, I think
 * Y") is negated in one half only, so there the half that was quoted decides.
 */
export function isStatementGrounded(statement: string, sentence: string, excerpt?: string): boolean {
  const said = [...contentStems(sentence)];
  if ([...contentStems(statement)].some((word) => !said.some((other) => other === word || sameWordMistyped(word, other)))) {
    return false;
  }
  const negated = (text: string) => NEGATED.test(plain(text));
  const half = excerpt && saysViewChanged(sentence) ? clauseHolding(sentence, excerpt) : null;
  return negated(statement) === negated(half ?? sentence);
}

/** The clause an excerpt opens, if it starts where a clause does. */
function clauseHolding(sentence: string, excerpt: string): string | null {
  const start = sentence.indexOf(excerpt);
  if (start <= 0 || !/(?:[,;:]|\b(?:but|and|now|so)\b|[-\u2013\u2014])\s*$/i.test(sentence.slice(0, start))) return null;
  return excerpt;
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** An ISO date only when day, month and year are all stated, else null. */
function completeDate(text: string): string | null {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const long = text.match(/\b([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
  let parts: [number, number, number];
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (long && MONTHS.includes(long[1].toLowerCase())) {
    parts = [Number(long[3]), MONTHS.indexOf(long[1].toLowerCase()) + 1, Number(long[2])];
  } else return null;
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  // Rejects dates that do not exist, which Date would silently roll over.
  if (date.getUTCMonth() !== parts[1] - 1 || date.getUTCDate() !== parts[2]) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * When a claim was true, if the user said so.
 *
 * Returns nothing unless the words are in the message. A vague period is kept as
 * words with no date: "since summer" must not become a day nobody mentioned.
 */
export function groundTrueTime(
  message: string,
  proposed: string | null | undefined,
): { trueTimeText?: string; trueFrom?: string; trueTo?: string } {
  const span = proposed ? locateExcerpt(message, proposed) : null;
  if (!span || span.charEnd - span.charStart > 200) return {};
  const trueTimeText = message.slice(span.charStart, span.charEnd);
  const date = completeDate(trueTimeText);
  if (date && /\bsince\b/i.test(trueTimeText)) return { trueTimeText, trueFrom: date };
  if (date && /\buntil\b/i.test(trueTimeText)) return { trueTimeText, trueTo: date };
  return { trueTimeText };
}

const CALENDAR = new Set(
  (
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june " +
    "july august september october november december"
  ).split(" "),
);
/** Capitalised, but a field or a degree rather than one particular thing. */
const GENERAL_NAMES = new Set(
  "phd phds md mds mba mbas ma ms msc mfa ba bs bsc jd gre ai agi ml nlp llm llms cs hci ux ui hr pr vr ar it pi".split(" "),
);

/** Particular named things in a text: "Stanford", not "PhD", "AI" or "March". */
export function specificNames(text: string): string[] {
  const words = normalizeApostrophes(text).match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  return words
    .slice(1) // The first word is capitalised whatever it is.
    .filter((word) => /^[A-Z]/.test(word) && !/^I('|$)/.test(word))
    .map((word) => word.toLowerCase().replace(/'s$/, ""))
    .filter((word) => !CALENDAR.has(word) && !GENERAL_NAMES.has(word));
}

/** Whether a goal is about particular named things and the user named them all. */
export function namesSameSpecific(goal: string, said: string): boolean {
  const names = specificNames(goal);
  const words = new Set(normalizeApostrophes(said).toLowerCase().replace(/'s\b/g, "").match(/[a-z][a-z'-]*/g) ?? []);
  return names.length > 0 && names.every((name) => words.has(name));
}
