/**
 * The state of anything the user can change their mind about.
 *
 * State is DERIVED, never stored: it is a pure function of what the user said,
 * the links between those statements, the user's own confirmations, and the date
 * being asked about. Nothing here reads a clock, so recomputing always agrees.
 *
 *   active    recent support, nothing unresolved against it
 *   contested evidence against it, not enough to close
 *   dormant   no recent evidence either way
 *   closed    enough evidence against it, the user said so, or a newer view of
 *             theirs took its place
 *
 * No signal here is a mood, a tone, or a time of day, and none may be added.
 */
import { namesSameSpecific } from "@/lib/claims/grounding";
import {
  doubtingClaimIds,
  isDoubt,
  isReplacing,
  type ClaimLinkRelation,
  type ClaimType,
  type ReplacingRelation,
} from "@/lib/claims/types";

const DAY_MS = 86_400_000;

export const BELIEF_CLAIM_TYPES = [
  "interest",
  "goal",
  "belief",
  "sustained_interest",
  "hypothesis",
  "preference",
  "open_question",
] as const;
export type BeliefClaimType = (typeof BELIEF_CLAIM_TYPES)[number];

export function isBeliefClaimType(value: unknown): value is BeliefClaimType {
  return (BELIEF_CLAIM_TYPES as readonly unknown[]).includes(value);
}

/**
 * Days without evidence before a belief is dormant. Judgement calls, not fitted
 * to data. Views are restated less often than things a person is pursuing.
 */
export const DORMANT_AFTER_DAYS: Record<BeliefClaimType, number> = {
  goal: 180,
  interest: 180,
  sustained_interest: 180,
  belief: 365,
  hypothesis: 180,
  preference: 365,
  open_question: 180,
};

export const CLOSING_RULE = {
  /** The floor for closing on repetition: messages, conversations and days. */
  MIN_CONTRADICTIONS: 3,
  /** The ceiling, so a long-held belief can still end without a confirmation. */
  MAX_CONTRADICTIONS: 6,
  /** The span required at the floor. It grows in proportion to the count. */
  MIN_SPAN_DAYS: 14,
  /** Old support counts for half as much after this long. */
  SUPPORT_HALF_LIFE_DAYS: 365,
  /** Strength at which a belief is only just sustained. */
  BASELINE_STRENGTH: 3,
  /** Extra strength that demands one more contradiction. */
  STRENGTH_PER_EXTRA_CONTRADICTION: 2,
  /** "Since summer" is worth this much; observed repetition is worth more. */
  SELF_REPORTED_PERSISTENCE_CREDIT: 1,
} as const;

export type ClosingRule = { readonly [K in keyof typeof CLOSING_RULE]: number };

/** One time the user said something. */
export type Occasion = {
  occurredAt: string;
  conversationId: string | null;
  messageId: string | null;
};

export type DoubtEvidence = Occasion & {
  relation: "casts_doubt_on" | "contradicts";
  /** The user reported something they had already done about it. */
  completedAction: boolean;
  /** The user said how long this had been true ("since summer"). */
  selfReportedPersistence: boolean;
  /** The belief is a goal about one named thing, and the user named it here. */
  namesSpecificGoal: boolean;
};

export type Confirmation = { kind: "ended" | "still_holds"; occurredAt: string };

/** A newer statement that took this one's place. */
export type Replacement = Occasion & { relation: ReplacingRelation };

export type BeliefEvidence = {
  claimType: BeliefClaimType;
  support: Occasion[];
  doubts: DoubtEvidence[];
  confirmations: Confirmation[];
  replacements?: Replacement[];
};

export type CloseReason =
  | "user_confirmed"
  | "negation_with_action"
  | "specific_goal_negated"
  | "repeated_negation"
  | "revised"
  | "settled";

/** A moment the belief ended or came back. */
export type Transition = { at: string; closed: CloseReason | null };
export type BeliefStateName = "active" | "contested" | "dormant" | "closed";

export type BeliefState = {
  state: BeliefStateName;
  closedAt: string | null;
  closeReason: CloseReason | null;
  /** How many times it has closed and come back. */
  reopenCount: number;
  lastEvidenceAt: string | null;
  /** Every time it ended or came back, oldest first. */
  transitions: Transition[];
  /** Decayed count of independent occasions, as of the date asked about. */
  strength: number;
};

const time = (value: string) => Date.parse(value);
const utcDay = (value: string) => new Date(value).toISOString().slice(0, 10);

/**
 * Independent occasions of support, each decaying with age.
 *
 * An occasion is one conversation on one day, so twenty messages in a sitting
 * count once.
 */
export function beliefStrength(
  support: Occasion[],
  asOf: string,
  rule: ClosingRule = CLOSING_RULE,
): number {
  const latest = new Map<string, number>();
  for (const item of support) {
    const said = time(item.occurredAt);
    if (said > time(asOf)) continue;
    const key = `${item.conversationId}|${utcDay(item.occurredAt)}`;
    latest.set(key, Math.max(latest.get(key) ?? 0, said));
  }
  let strength = 0;
  // Sorted so floating-point addition does not depend on input order.
  for (const said of [...latest.values()].sort((a, b) => a - b)) {
    const ageDays = (time(asOf) - said) / DAY_MS;
    strength += 2 ** (-ageDays / rule.SUPPORT_HALF_LIFE_DAYS);
  }
  return strength;
}

/** How many separate contradictions it takes to end a belief this strong. */
export function requiredContradictions(
  strength: number,
  rule: ClosingRule = CLOSING_RULE,
): number {
  const extra = Math.floor(
    Math.max(0, strength - rule.BASELINE_STRENGTH) /
      rule.STRENGTH_PER_EXTRA_CONTRADICTION,
  );
  return Math.min(rule.MAX_CONTRADICTIONS, rule.MIN_CONTRADICTIONS + extra);
}

export type ClosingDecision = {
  closes: boolean;
  reason: Exclude<CloseReason, "user_confirmed" | "revised" | "settled"> | null;
  required: number;
  requiredSpanDays: number;
};

/**
 * THE CLOSING RULE: does this evidence end this belief?
 *
 * `doubts` are those since the belief was last supported or confirmed, and every
 * one is already known to cover the whole belief — scope is settled when a link
 * is made, not here. Goals, interests and beliefs share this rule.
 *
 *   1. With no explicit negation, never. Hedges only contest.
 *   2. An explicit negation plus a completed action closes, at any strength.
 *   3. An explicit negation of a goal about one named thing ("I'm not applying to
 *      Stanford") closes it, unless the goal is strong enough that its bar has
 *      risen above the minimum. Choosing not to do one specific thing is a
 *      decision; "I'm done with research" may not be.
 *   4. Otherwise negations must repeat across enough separate messages,
 *      conversations and days, over a long enough span. The bar rises with the
 *      belief's strength, measured when it was first contradicted so that simply
 *      waiting cannot lower it.
 *
 * A user's own confirmation also closes, and so does a view that takes this one's
 * place. Both are handled by `deriveBeliefState`.
 */
export function evaluateClosing(
  { support, doubts }: { support: Occasion[]; doubts: DoubtEvidence[] },
  rule: ClosingRule = CLOSING_RULE,
): ClosingDecision {
  const negations = doubts
    .filter((item) => item.relation === "contradicts")
    .sort((a, b) => time(a.occurredAt) - time(b.occurredAt));

  const base = negations.length
    ? requiredContradictions(beliefStrength(support, negations[0].occurredAt, rule), rule)
    : rule.MIN_CONTRADICTIONS;
  const credit = doubts.some((item) => item.selfReportedPersistence)
    ? rule.SELF_REPORTED_PERSISTENCE_CREDIT
    : 0;
  const required = Math.max(rule.MIN_CONTRADICTIONS, base - credit);
  // From the unreduced count: a self-report does not shorten what is observed.
  const requiredSpanDays = Math.ceil(
    (rule.MIN_SPAN_DAYS * base) / rule.MIN_CONTRADICTIONS,
  );
  const decide = (reason: ClosingDecision["reason"]): ClosingDecision => ({
    closes: reason !== null,
    reason,
    required,
    requiredSpanDays,
  });

  if (negations.length === 0) return decide(null);
  if (doubts.some((item) => item.completedAction)) return decide("negation_with_action");
  if (base === rule.MIN_CONTRADICTIONS && negations.some((item) => item.namesSpecificGoal)) {
    return decide("specific_goal_negated");
  }

  const distinct = (key: (item: DoubtEvidence) => string | null) =>
    new Set(negations.map(key)).size;
  const spanDays =
    (time(negations[negations.length - 1].occurredAt) - time(negations[0].occurredAt)) / DAY_MS;

  const repeated =
    distinct((item) => item.messageId) >= required &&
    distinct((item) => item.conversationId) >= required &&
    distinct((item) => utcDay(item.occurredAt)) >= required &&
    spanDays >= requiredSpanDays;
  return decide(repeated ? "repeated_negation" : null);
}

type Event =
  | { order: 0; at: number; support: Occasion }
  | { order: 1; at: number; doubt: DoubtEvidence }
  | { order: 2; at: number; replacement: Replacement }
  | { order: 3; at: number; confirmation: Confirmation };

/**
 * Replays the evidence in the order it was said.
 *
 * New support, or the user saying it still holds, resolves earlier doubts and
 * reopens a closed belief. Evidence later than `asOf` is ignored.
 */
export function deriveBeliefState(evidence: BeliefEvidence, asOf: string): BeliefState {
  const events: Event[] = [
    ...evidence.support.map((support) => ({ order: 0 as const, at: time(support.occurredAt), support })),
    ...evidence.doubts.map((doubt) => ({ order: 1 as const, at: time(doubt.occurredAt), doubt })),
    ...(evidence.replacements ?? []).map((replacement) => ({
      order: 2 as const,
      at: time(replacement.occurredAt),
      replacement,
    })),
    ...evidence.confirmations.map((confirmation) => ({
      order: 3 as const,
      at: time(confirmation.occurredAt),
      confirmation,
    })),
  ]
    .filter((event) => event.at <= time(asOf))
    // Same instant: support, then doubt, then the new view, then the user's own word.
    .sort((a, b) => a.at - b.at || a.order - b.order);

  const support: Occasion[] = [];
  let openDoubts: DoubtEvidence[] = [];
  let closed: { at: string; reason: CloseReason } | null = null;
  const transitions: Transition[] = [];

  const affirm = (at: string) => {
    if (closed) transitions.push({ at, closed: null });
    closed = null;
    openDoubts = [];
  };
  const close = (at: string, reason: CloseReason) => {
    closed = { at, reason };
    transitions.push({ at, closed: reason });
  };

  for (const event of events) {
    if (event.order === 0) {
      support.push(event.support);
      affirm(event.support.occurredAt);
    } else if (event.order === 1) {
      if (closed) continue;
      openDoubts.push(event.doubt);
      const { reason } = evaluateClosing({ support, doubts: openDoubts });
      if (reason) close(event.doubt.occurredAt, reason);
    } else if (event.order === 2) {
      if (!closed) close(event.replacement.occurredAt, event.replacement.relation === "revises" ? "revised" : "settled");
    } else if (event.confirmation.kind === "still_holds") {
      affirm(event.confirmation.occurredAt);
    } else if (!closed) {
      close(event.confirmation.occurredAt, "user_confirmed");
    }
  }

  const last = events.at(-1)?.at ?? null;
  // Widened by hand: TypeScript cannot see the assignment inside `affirm`.
  const closure = closed as { at: string; reason: CloseReason } | null;
  const quiet =
    last === null || time(asOf) - last > DORMANT_AFTER_DAYS[evidence.claimType] * DAY_MS;

  return {
    state: closure ? "closed" : quiet ? "dormant" : openDoubts.length > 0 ? "contested" : "active",
    closedAt: closure?.at ?? null,
    closeReason: closure?.reason ?? null,
    reopenCount: transitions.filter((item) => item.closed === null).length,
    transitions,
    lastEvidenceAt: last === null ? null : new Date(last).toISOString(),
    strength: beliefStrength(support, asOf),
  };
}

// ---------------------------------------------------------------------------
// Stored rows -> evidence
// ---------------------------------------------------------------------------

type ObservationRef = { context: { conversationId?: string; messageId?: string } | null } | null;

export type EvidenceRow = {
  claim_id: string;
  observation_id: string;
  occurred_at: string;
  true_time_text: string | null;
  observations: ObservationRef;
};
export type LinkRow = {
  from_claim_id: string;
  to_claim_id: string;
  relation: ClaimLinkRelation;
  observation_id: string;
  occurred_at: string;
  excerpt: string;
  action_excerpt: string | null;
  observations: ObservationRef;
};
export type ConfirmationRow = { source_id: string | null; event_type: string; occurred_at: string };

/** Which user corrections speak to whether a belief holds. Archiving only hides. */
export const CONFIRMATION_EVENTS: Record<string, Confirmation["kind"]> = {
  claim_ended: "ended",
  claim_retracted: "ended",
  claim_reaffirmed: "still_holds",
  claim_restored: "still_holds",
};

const occasionOf = (row: { occurred_at: string; observations: ObservationRef }): Occasion => ({
  occurredAt: row.occurred_at,
  conversationId: row.observations?.context?.conversationId ?? null,
  messageId: row.observations?.context?.messageId ?? null,
});

/**
 * State for every interest, goal and belief.
 *
 * `claims` must be all of the user's claims: a link counts only while the
 * statement it came from still stands. A statement whose role is to doubt
 * another ("I'm done with research") is evidence, so it gets no state itself.
 */
export function deriveBeliefStates(
  {
    claims,
    evidence,
    links,
    confirmations,
  }: {
    claims: Array<{ id: string; claimType: ClaimType; status: string; statement: string }>;
    evidence: EvidenceRow[];
    links: LinkRow[];
    confirmations: ConfirmationRow[];
  },
  asOf: string,
): Map<string, BeliefState> {
  const standing = new Set(claims.filter((c) => c.status === "active").map((c) => c.id));
  const counted = links.filter((link) => standing.has(link.from_claim_id));
  const doubting = doubtingClaimIds(counted);
  const doubtObservations = new Set(
    counted.filter((link) => isDoubt(link.relation)).map((link) => link.observation_id),
  );
  const statements = new Map(claims.map((claim) => [claim.id, claim.statement]));
  const persistent = new Set(
    evidence
      .filter((row) => /\b(since|for)\b/i.test(row.true_time_text ?? ""))
      .map((row) => `${row.claim_id}|${row.observation_id}`),
  );

  const byClaim = new Map<string, BeliefEvidence>();
  for (const claim of claims) {
    if (!isBeliefClaimType(claim.claimType) || doubting.has(claim.id)) continue;
    byClaim.set(claim.id, { claimType: claim.claimType, support: [], doubts: [], confirmations: [], replacements: [] });
  }
  for (const row of evidence) {
    const belief = byClaim.get(row.claim_id);
    // Inferences made before links existed may have counted a negation as support.
    if (belief?.claimType === "sustained_interest" && doubtObservations.has(row.observation_id)) continue;
    belief?.support.push(occasionOf(row));
  }
  for (const row of counted) {
    const target = byClaim.get(row.to_claim_id);
    if (!target) continue;
    if (isReplacing(row.relation)) target.replacements!.push({ ...occasionOf(row), relation: row.relation });
    else if (!isDoubt(row.relation)) target.support.push(occasionOf(row));
    else {
      target.doubts.push({
        ...occasionOf(row),
        relation: row.relation,
        completedAction: row.action_excerpt !== null,
        namesSpecificGoal:
          target.claimType === "goal" &&
          namesSameSpecific(statements.get(row.to_claim_id) ?? "", row.excerpt),
        selfReportedPersistence: persistent.has(`${row.from_claim_id}|${row.observation_id}`),
      });
    }
  }
  for (const row of confirmations) {
    const kind = CONFIRMATION_EVENTS[row.event_type];
    if (kind && row.source_id) {
      byClaim.get(row.source_id)?.confirmations.push({ kind, occurredAt: row.occurred_at });
    }
  }

  return new Map([...byClaim].map(([id, item]) => [id, deriveBeliefState(item, asOf)]));
}
