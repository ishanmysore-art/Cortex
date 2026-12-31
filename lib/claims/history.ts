/**
 * How someone's thinking moved, replayed from what they said.
 *
 * Nothing here is stored or summarised by a model. A history is a pure function
 * of dated statements, the links between them, and the user's own corrections,
 * so every step can be shown with the words it rests on.
 */
import {
  deriveBeliefStates,
  type BeliefState,
  type CloseReason,
  type ConfirmationRow,
  type EvidenceRow,
  type LinkRow,
} from "@/lib/claims/belief-state";
import { contentStems, sentenceSpans } from "@/lib/claims/grounding";
import { doubtingClaimIds, isDoubt, isReplacing, type ClaimType } from "@/lib/claims/types";

const DAY_MS = 86_400_000;
/** A silence worth mentioning between two steps. */
export const QUIET_DAYS = 90;

export type HistoryRows = {
  claims: Array<{ id: string; claimType: ClaimType; status: string; statement: string; assertedBy: "user" | "cortex" }>;
  evidence: Array<EvidenceRow & { excerpt: string | null; source_message_id: string | null }>;
  links: Array<LinkRow & { source_message_id: string | null }>;
  confirmations: ConfirmationRow[];
};

export type StepKind =
  | "first"
  | "again"
  | "doubt"
  | "against"
  /** A new view took the place of the one before. */
  | "changed"
  | "surer"
  | "answered"
  | "ended"
  | "returned"
  | "confirmed";

export type HistoryStep = {
  kind: StepKind;
  at: string;
  claimId: string;
  claimType: ClaimType;
  /** The user's own words. Null when they pressed a button instead. */
  quote: string | null;
  messageId: string | null;
  /** For a run of the same thing said again. */
  times: number;
  /** Set when this step ended the belief by itself. */
  closed: CloseReason | null;
  /** Days of silence before this, when it was long. */
  quietDays: number | null;
};

export type Thread = {
  id: string;
  claimIds: string[];
  steps: HistoryStep[];
  /** Whether anything moved, as opposed to being said once or repeated. */
  moved: boolean;
  movedAt: string;
  /** The view held now, or null if it ended. */
  now: { claimId: string; quote: string; state: BeliefState["state"] } | null;
};

const time = (value: string) => Date.parse(value);
const REPEATS = new Set<StepKind>(["first", "again", "confirmed"]);
/** Same instant: what was said, then what it did. */
const ORDER: StepKind[] = ["first", "again", "changed", "surer", "answered", "doubt", "against", "returned", "confirmed", "ended"];

/** Everything known by the end of a moment, so the past is not read with hindsight. */
export function rowsAsOf(rows: HistoryRows, asOf: string): HistoryRows {
  const known = <T extends { occurred_at: string }>(items: T[]) => items.filter((item) => time(item.occurred_at) <= time(asOf));
  const evidence = known(rows.evidence);
  const said = new Set(evidence.map((row) => row.claim_id));
  return {
    claims: rows.claims.filter((claim) => said.has(claim.id)),
    evidence,
    links: known(rows.links),
    confirmations: known(rows.confirmations),
  };
}

/** Only the user's own statements, and none they said were not theirs. */
function own(rows: HistoryRows) {
  return new Map(
    rows.claims.filter((claim) => claim.assertedBy === "user" && claim.status !== "retracted").map((claim) => [claim.id, claim]),
  );
}

/**
 * One thread per subject: a statement, whatever took its place, and everything
 * said for or against either.
 *
 * Only a change joins two statements into one thread. A doubt can bear on two
 * things at once, so joining on doubts would run separate subjects together.
 */
export function buildThreads(rows: HistoryRows, asOf: string): Thread[] {
  const known = rowsAsOf(rows, asOf);
  const claims = own(known);
  const states = deriveBeliefStates(known, asOf);
  const links = known.links.filter((link) => claims.has(link.from_claim_id) && claims.has(link.to_claim_id));
  const doubting = doubtingClaimIds(links);

  const parent = new Map([...claims.keys()].map((id) => [id, id]));
  const rootOf = (id: string): string => (parent.get(id) === id ? id : rootOf(parent.get(id)!));
  for (const link of links) {
    if (isReplacing(link.relation)) parent.set(rootOf(link.from_claim_id), rootOf(link.to_claim_id));
  }
  const members = new Map<string, string[]>();
  for (const id of claims.keys()) {
    if (doubting.has(id)) continue;
    members.set(rootOf(id), [...(members.get(rootOf(id)) ?? []), id]);
  }

  const threads: Thread[] = [];
  for (const claimIds of members.values()) {
    const inside = new Set(claimIds);
    const steps: HistoryStep[] = [];
    const add = (step: Pick<HistoryStep, "kind" | "at" | "claimId"> & Partial<HistoryStep>) =>
      steps.push({
        claimType: claims.get(step.claimId)!.claimType,
        quote: null, messageId: null, times: 1, closed: null, quietDays: null,
        ...step,
      });

    for (const id of claimIds) {
      const said = known.evidence
        .filter((row) => row.claim_id === id)
        .sort((a, b) => time(a.occurred_at) - time(b.occurred_at));
      said.forEach((row, index) => {
        const turn = links.find(
          (link) => link.from_claim_id === id && link.observation_id === row.observation_id && isReplacing(link.relation),
        );
        const target = turn && claims.get(turn.to_claim_id);
        add({
          kind: !turn
            ? index === 0 ? "first" : "again"
            : turn.relation === "revises" ? "changed" : target!.claimType === "open_question" ? "answered" : "surer",
          at: row.occurred_at,
          claimId: id,
          quote: row.excerpt ?? claims.get(id)!.statement,
          messageId: row.source_message_id,
        });
      });

      for (const link of links) {
        if (link.to_claim_id !== id || isReplacing(link.relation) || inside.has(link.from_claim_id)) continue;
        add({
          kind: isDoubt(link.relation) ? (link.relation === "contradicts" ? "against" : "doubt") : "again",
          at: link.occurred_at,
          claimId: id,
          quote: link.excerpt,
          messageId: link.source_message_id,
        });
      }

      for (const { at, closed } of states.get(id)?.transitions ?? []) {
        if (closed === "revised" || closed === "settled") continue; // The new view is the step.
        if (closed === "user_confirmed") {
          add({ kind: "ended", at, claimId: id, closed });
          continue;
        }
        // Coming back or ending was done by something said at that moment.
        const cause = steps.find((step) => step.claimId === id && step.at === at && (closed ? step.kind === "against" || step.kind === "doubt" : step.kind === "again"));
        if (closed) {
          if (cause) cause.closed = closed;
        } else if (cause) cause.kind = "returned";
        else add({ kind: "returned", at, claimId: id });
      }
      for (const row of known.confirmations) {
        const came = steps.some((step) => step.kind === "returned" && step.at === row.occurred_at);
        if (row.source_id === id && row.event_type === "claim_reaffirmed" && !came) {
          add({ kind: "confirmed", at: row.occurred_at, claimId: id });
        }
      }
    }

    steps.sort((a, b) => time(a.at) - time(b.at) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    const told = collapse(steps);
    if (told.length === 0) continue;

    const held = claimIds
      .filter((id) => claims.get(id)!.status === "active" && states.get(id)?.state !== "closed")
      .flatMap((id) => {
        const mine = told.filter((step) => step.claimId === id && !isAgainst(step));
        const quote = mine.findLast((step) => step.quote)?.quote;
        // Saying it still holds counts, with or without new words.
        return quote ? [{ id, quote, at: mine.at(-1)!.at }] : [];
      })
      .sort((a, b) => time(b.at) - time(a.at))[0];
    const moves = told.filter((step) => !REPEATS.has(step.kind));
    threads.push({
      // The first statement's, so the thread keeps its name as it grows.
      id: told[0].claimId,
      claimIds: [...claimIds].sort(),
      steps: told,
      moved: moves.length > 0,
      movedAt: (moves.at(-1) ?? told.at(-1)!).at,
      now: held
        ? { claimId: held.id, quote: held.quote, state: states.get(held.id)?.state ?? "active" }
        : null,
    });
  }
  return threads.sort((a, b) => time(b.movedAt) - time(a.movedAt) || a.id.localeCompare(b.id));
}

const isAgainst = (step: HistoryStep) => step.kind === "doubt" || step.kind === "against";

/** Folds a run of repeats into one step, and marks long silences. */
function collapse(steps: HistoryStep[]): HistoryStep[] {
  const told: HistoryStep[] = [];
  let previousAt: string | null = null;
  for (const step of steps) {
    const quiet = previousAt === null ? 0 : Math.floor((time(step.at) - time(previousAt)) / DAY_MS);
    const last = told.at(-1);
    previousAt = step.at;
    if (step.kind === "again" && last?.kind === "again" && last.claimId === step.claimId && quiet < QUIET_DAYS) {
      Object.assign(last, { times: last.times + 1, at: step.at, quote: step.quote, messageId: step.messageId });
      continue;
    }
    told.push({ ...step, quietDays: quiet >= QUIET_DAYS ? quiet : null });
  }
  return told;
}

export type Standing = {
  claimId: string;
  claimType: ClaimType;
  quote: string;
  /** When they had last said it, as of the day asked about. */
  at: string;
  state: BeliefState["state"];
  /** What became of it between that day and `now`. */
  since: { kind: "same" | "ended" | "doubted" } | { kind: "changed"; quote: string; at: string };
};

/** What the user held on a day, in the words they had used by then. */
export function standingOn(rows: HistoryRows, day: string, now: string): Standing[] {
  const then = rowsAsOf(rows, day);
  const claims = own(then);
  const states = deriveBeliefStates(then, day);
  const doubting = doubtingClaimIds(then.links.filter((link) => claims.has(link.from_claim_id)));
  const statesNow = deriveBeliefStates(rows, now);
  const standing: Standing[] = [];

  for (const [id, claim] of claims) {
    const state = states.get(id);
    if (doubting.has(id) || state?.state === "closed") continue;
    const said = then.evidence.filter((row) => row.claim_id === id).sort((a, b) => time(b.occurred_at) - time(a.occurred_at))[0];
    const today = statesNow.get(id);
    const replacement = rows.links
      .filter((link) => link.to_claim_id === id && isReplacing(link.relation) && time(link.occurred_at) > time(day))
      .sort((a, b) => time(b.occurred_at) - time(a.occurred_at))[0];
    standing.push({
      claimId: id,
      claimType: claim.claimType,
      quote: said.excerpt ?? claim.statement,
      at: said.occurred_at,
      state: state?.state ?? "active",
      since:
        today?.state === "closed"
          ? replacement && (today.closeReason === "revised" || today.closeReason === "settled")
            ? { kind: "changed", quote: replacement.excerpt, at: replacement.occurred_at }
            : { kind: "ended" }
          : { kind: today?.state === "contested" && state?.state !== "contested" ? "doubted" : "same" },
    });
  }
  return standing.sort((a, b) => time(b.at) - time(a.at) || a.claimId.localeCompare(b.claimId));
}

const REASON =
  /\b(?:because|now that|since i|after (?:reading|talking|seeing|working|trying|taking|watching|hearing|doing|learning|going|speaking)|when i (?:reali[sz]ed|saw|learned|found|tried))\b[^.!?\n]*/i;

/**
 * Why they changed their mind, only if they said so, exactly as they said it.
 * What they happened to read that week is not a reason they gave.
 */
export function statedReason(message: string): string | null {
  for (const sentence of sentenceSpans(message)) {
    const reason = sentence.text.match(REASON)?.[0].trim();
    if (reason && reason.split(/\s+/).length > 2) return reason;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Answering "how has my view changed?"
// ---------------------------------------------------------------------------

const ABOUT_ME = /\b(i|i'm|i've|i'd|my|me)\b/i;
const ABOUT_CHANGE =
  /\b(chang(?:e|ed|es|ing)|evolv\w*|shift\w*|used to|over time|any ?more|still|before|previously|originally|at first|back (?:in|then)|ago|last (?:week|month|year|spring|summer|autumn|fall|winter)|in (?:january|february|march|april|may|june|july|august|september|october|november|december|20\d\d))\b/i;
/** Words of the question itself, not what it is about. */
const ASKING_WORDS = contentStems(
  "change changed changes changing evolve evolved shift shifted view views mind opinion opinions idea ideas thought thoughts believed " +
    "over time still before previously originally first back then ago last week month year spring summer autumn fall winter " +
    "january february march april may june july august september october november december " +
    "happened different much many ever since wanted show explain summarize summarise describe did was",
);

export const asksAboutChange = (question: string) => ABOUT_ME.test(question) && ABOUT_CHANGE.test(question);

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** The last moment of a month or year a question names, or null. "In March" is the latest March begun. */
export function timeNamed(question: string, now: Date): Date | null {
  const named = question.toLowerCase().match(
    new RegExp(`\\b(?:in|by|during|around|last|of|early|late|mid)\\s+(?:(${MONTHS.join("|")})(?:\\s+(20\\d\\d))?|(20\\d\\d))\\b`),
  );
  if (!named) return null;
  const month = named[1] ? MONTHS.indexOf(named[1]) : 11;
  let year = Number(named[2] ?? named[3] ?? now.getFullYear());
  if (!named[2] && !named[3] && new Date(year, month, 1) > now) year -= 1;
  const end = new Date(year, month + 1, 1, 0, 0, 0, -1);
  return end > now ? (new Date(year, named[1] ? month : 0, 1) > now ? null : now) : end;
}

/** What a question is about, leaving out the words that only ask it. */
const subjectOf = (question: string) =>
  [...contentStems(question)].filter((word) => !ASKING_WORDS.has(word) && !/^\d+$/.test(word));

/** What they held at a time, for a model to read. Null if they had said nothing on it. */
export function describeStanding(standing: Standing[], question: string, day: string, formatDate: (at: string) => string): string | null {
  const subject = subjectOf(question);
  const about = standing.filter((item) => {
    const words = contentStems(item.quote);
    return subject.length === 0 || subject.some((word) => words.has(word));
  });
  if (about.length === 0) return null;
  const lines = about.slice(0, 12).map((item) => {
    const since = {
      same: "Not changed since.",
      ended: "They have since let it go.",
      doubted: "They have had doubts since.",
      changed: item.since.kind === "changed" ? `Changed on ${formatDate(item.since.at)}: "${item.since.quote}"` : "",
    }[item.since.kind];
    return `- "${item.quote}" (last said by then on ${formatDate(item.at)}). ${since}`;
  });
  return `What the user held on ${formatDate(day)}:\n${lines.join("\n")}`;
}

/** The threads a question is about, or the latest ones if it names no subject. */
export function threadsAbout(threads: Thread[], question: string, limit = 6): Thread[] {
  const moved = threads.filter((thread) => thread.moved);
  const subject = subjectOf(question);
  if (subject.length === 0) return moved.slice(0, limit);
  return moved
    .map((thread) => {
      const words = contentStems(thread.steps.map((step) => step.quote ?? "").join(" "));
      return { thread, shared: subject.filter((word) => words.has(word)).length };
    })
    .filter((item) => item.shared > 0)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, limit)
    .map((item) => item.thread);
}

/** What each step did, in a few words. Shared by the page and by Ask. */
export function stepLabel(step: HistoryStep): string {
  const ended = step.closed && step.closed !== "user_confirmed" ? ", and it ended there" : "";
  switch (step.kind) {
    case "first":
      return step.claimType === "hypothesis" ? "You wondered" : step.claimType === "open_question" ? "You asked yourself" : "You said";
    case "again":
      return step.times > 1 ? `You said it ${step.times} more times` : "You said it again";
    case "doubt":
      return `You had doubts${ended}`;
    case "against":
      return `You said otherwise${ended}`;
    case "changed":
      return "You changed your mind";
    case "surer":
      return "You became sure";
    case "answered":
      return "You found an answer";
    case "ended":
      return "You marked it as ended";
    case "returned":
      return "You came back to it";
    case "confirmed":
      return "You confirmed it still holds";
  }
}

/** A thread as dated lines, for a model to read. Only the user's own words. */
export function describeThread(thread: Thread, reasons: Map<string, string>, formatDate: (at: string) => string): string {
  const lines = thread.steps.map((step) => {
    const reason = step.messageId ? reasons.get(step.messageId) : undefined;
    const quote = step.quote ? `: "${step.quote}"` : "";
    const why = reason && !step.quote?.includes(reason) ? ` Their reason: "${reason}"` : "";
    return `- ${formatDate(step.at)}. ${stepLabel(step)}${quote}.${why}`;
  });
  return `How the user's view changed, oldest first:\n${lines.join("\n")}\n${thread.now ? `They hold now: "${thread.now.quote}"` : "It has ended. They do not hold it now."}`;
}
