/**
 * The closing rule and the state derived from it. Pure functions, fixed dates,
 * no database and no model.
 */
import { describe, expect, it } from "vitest";
import {
  CLOSING_RULE,
  DORMANT_AFTER_DAYS,
  beliefStrength,
  deriveBeliefState,
  evaluateClosing,
  requiredContradictions,
  type BeliefEvidence,
  type DoubtEvidence,
  type Occasion,
} from "../lib/claims/belief-state";

const DAY = 86_400_000;
const NOW = "2026-06-01T12:00:00.000Z";
const at = (daysBeforeNow: number) =>
  new Date(Date.parse(NOW) - daysBeforeNow * DAY).toISOString();

let counter = 0;
const occasion = (daysBeforeNow: number, conversationId = `c${++counter}`): Occasion => ({
  occurredAt: at(daysBeforeNow),
  conversationId,
  messageId: `m${++counter}`,
});
const doubt = (
  daysBeforeNow: number,
  extra: Partial<DoubtEvidence> = {},
  conversationId?: string,
): DoubtEvidence => ({
  ...occasion(daysBeforeNow, conversationId),
  relation: "contradicts",
  completedAction: false,
  selfReportedPersistence: false,
  namesSpecificGoal: false,
  ...extra,
});

/** Stated every 91 days for three years, most recently `lastDaysAgo`. */
const years = (lastDaysAgo = 30) =>
  Array.from({ length: 12 }, (_, i) => occasion(lastDaysAgo + i * 91));
/** Exactly the sustained-interest bar: three occasions over 20 days. */
const barely = (lastDaysAgo = 30) =>
  [0, 10, 20].map((offset) => occasion(lastDaysAgo + offset));

const state = (evidence: Partial<BeliefEvidence>, asOf = NOW) =>
  deriveBeliefState(
    { claimType: "interest", support: [], doubts: [], confirmations: [], ...evidence },
    asOf,
  );

describe("the scenarios the rule was specified against", () => {
  it("PhD goal, years, active + a hedge -> contested", () => {
    const result = state({
      claimType: "goal",
      support: years(),
      doubts: [doubt(0, { relation: "casts_doubt_on" })],
    });
    expect(result.state).toBe("contested");
  });

  it("research, years, active + one bare negation -> contested", () => {
    expect(state({ support: years(), doubts: [doubt(0)] }).state).toBe("contested");
  });

  it("research, years, active + negation and a completed action -> closed", () => {
    const result = state({
      support: years(),
      doubts: [doubt(0, { completedAction: true, selfReportedPersistence: true })],
    });
    expect(result.state).toBe("closed");
    expect(result.closeReason).toBe("negation_with_action");
    expect(result.closedAt).toBe(NOW);
  });

  it("research, barely sustained + one bare negation -> contested", () => {
    expect(state({ support: barely(), doubts: [doubt(0)] }).state).toBe("contested");
  });

  it("PhD goal, years, silent for a year -> dormant", () => {
    expect(state({ claimType: "goal", support: years(365) }).state).toBe("dormant");
  });

  it("recent support and nothing against it -> active", () => {
    expect(state({ support: years() }).state).toBe("active");
  });
});

describe("a specific, named goal", () => {
  const no = () => doubt(0, { namesSpecificGoal: true });

  it("closes on one explicit negation", () => {
    const result = state({ claimType: "goal", support: [occasion(20)], doubts: [no()] });
    expect(result).toMatchObject({ state: "closed", closeReason: "specific_goal_negated" });
  });

  it("does not close on a hedge", () => {
    const doubts = [{ ...no(), relation: "casts_doubt_on" as const }];
    expect(state({ claimType: "goal", support: [occasion(20)], doubts }).state).toBe("contested");
  });

  it("still needs more once the goal is stronger than barely sustained", () => {
    expect(state({ claimType: "goal", support: barely(), doubts: [no()] }).state).toBe("closed");
    expect(state({ claimType: "goal", support: years(0), doubts: [no()] }).state).toBe("contested");
  });
});

describe("how much the thresholds matter", () => {
  // Not fitted to data, so the specified outcomes must not hang on exact values.
  const variants = [180, 270, 365, 540, 730].flatMap((halfLife) =>
    [1.5, 2, 3].map((perExtra) => ({
      ...CLOSING_RULE,
      SUPPORT_HALF_LIFE_DAYS: halfLife,
      STRENGTH_PER_EXTRA_CONTRADICTION: perExtra,
    })),
  );

  it.each(variants)("specified outcomes hold at half-life $SUPPORT_HALF_LIFE_DAYS, step $STRENGTH_PER_EXTRA_CONTRADICTION", (rule) => {
    const closes = (support: Occasion[], doubts: DoubtEvidence[]) =>
      evaluateClosing({ support, doubts }, rule).closes;
    const repeated = [doubt(14), doubt(7), doubt(0)];
    expect(closes(years(), [doubt(0, { relation: "casts_doubt_on" })])).toBe(false);
    expect(closes(years(), [doubt(0)])).toBe(false);
    expect(closes(years(), [doubt(0, { completedAction: true })])).toBe(true);
    expect(closes(barely(), [doubt(0)])).toBe(false);
    expect(closes(barely(), repeated)).toBe(true);
    expect(closes([occasion(20)], [doubt(0, { namesSpecificGoal: true })])).toBe(true);
  });
});

describe("repeated negations", () => {
  it("three in one conversation do not close", () => {
    const doubts = [16, 8, 0].map((d) => doubt(d, {}, "same"));
    expect(state({ support: barely(), doubts }).state).toBe("contested");
  });

  it("three across conversations and 14+ days close a barely sustained interest", () => {
    const result = state({ support: barely(), doubts: [doubt(14), doubt(7), doubt(0)] });
    expect(result.state).toBe("closed");
    expect(result.closeReason).toBe("repeated_negation");
  });

  it("do not close when they span less than 14 days", () => {
    const doubts = [doubt(13), doubt(7), doubt(0)];
    expect(state({ support: barely(), doubts }).state).toBe("contested");
  });

  it("do not close when they fall on fewer than three days", () => {
    const doubts = [doubt(14), doubt(0), doubt(0)];
    expect(state({ support: barely(), doubts }).state).toBe("contested");
  });

  it("the same three do not close a belief held for years; a fourth over 19 days does", () => {
    const three = [doubt(20), doubt(10), doubt(5)];
    expect(state({ support: years(40), doubts: three }).state).toBe("contested");
    expect(state({ support: years(40), doubts: [...three, doubt(0)] }).state).toBe("closed");
  });

  it("hedges alone never close, however many there are", () => {
    const doubts = Array.from({ length: 12 }, (_, i) =>
      doubt(i * 7, { relation: "casts_doubt_on" }),
    );
    expect(state({ support: barely(100), doubts }).state).toBe("contested");
  });

  it("a completed action with no explicit negation does not close", () => {
    const doubts = [doubt(0, { relation: "casts_doubt_on", completedAction: true })];
    expect(state({ support: barely(), doubts }).state).toBe("contested");
  });

  it("start counting again after the user restates the belief", () => {
    const result = state({
      support: [...barely(60), occasion(5)],
      doubts: [doubt(20), doubt(10), doubt(0)],
    });
    expect(result.state).toBe("contested");
  });
});

describe("how the bar scales", () => {
  it("never drops below the minimum or rises above the maximum", () => {
    expect(requiredContradictions(0)).toBe(CLOSING_RULE.MIN_CONTRADICTIONS);
    expect(requiredContradictions(1_000)).toBe(CLOSING_RULE.MAX_CONTRADICTIONS);
  });

  it("needs more against a stronger belief and less against a stale one", () => {
    const monthly = (last: number) => Array.from({ length: 36 }, (_, i) => occasion(last + i * 30));
    const bar = (support: Occasion[]) =>
      evaluateClosing({ support, doubts: [doubt(0)] });
    expect(bar(barely(0))).toMatchObject({ required: 3, requiredSpanDays: 14 });
    expect(bar(years(0))).toMatchObject({ required: 4, requiredSpanDays: 19 });
    expect(bar(monthly(0))).toMatchObject({ required: 6, requiredSpanDays: 28 });
    expect(bar(monthly(365))).toMatchObject({ required: 5, requiredSpanDays: 24 });
  });

  it("measures strength in independent occasions, not messages", () => {
    const burst = Array.from({ length: 20 }, () => occasion(0, "one-sitting"));
    expect(beliefStrength(burst, NOW)).toBeCloseTo(1);
  });

  it("lets self-reported duration lower the count by one, never below the minimum", () => {
    const told = doubt(0, { selfReportedPersistence: true });
    expect(evaluateClosing({ support: years(0), doubts: [told] }).required).toBe(3);
    expect(evaluateClosing({ support: barely(0), doubts: [told] }).required).toBe(3);
  });

  it("does not let self-reported duration close anything by itself", () => {
    const doubts = [doubt(0, { selfReportedPersistence: true })];
    expect(state({ support: barely(), doubts }).state).toBe("contested");
  });
});

describe("user confirmation and reopening", () => {
  it("closes on the user's word alone, at any strength", () => {
    const result = state({
      support: years(),
      confirmations: [{ kind: "ended", occurredAt: at(0) }],
    });
    expect(result).toMatchObject({ state: "closed", closeReason: "user_confirmed" });
  });

  it("settles a contested belief when the user says it still holds", () => {
    const result = state({
      support: years(),
      doubts: [doubt(5)],
      confirmations: [{ kind: "still_holds", occurredAt: at(1) }],
    });
    expect(result.state).toBe("active");
  });

  it("reopens a closed interest on new explicit support", () => {
    const closing = [doubt(60, { completedAction: true })];
    expect(state({ support: barely(90), doubts: closing }).state).toBe("closed");
    const reopened = state({ support: [...barely(90), occasion(1)], doubts: closing });
    expect(reopened).toMatchObject({ state: "active", reopenCount: 1, closedAt: null });
  });

  it("reopens on the user's word and does not reuse the old evidence to close again", () => {
    const result = state({
      support: barely(90),
      doubts: [doubt(60, { completedAction: true }), doubt(0)],
      confirmations: [{ kind: "still_holds", occurredAt: at(10) }],
    });
    expect(result).toMatchObject({ state: "contested", reopenCount: 1 });
  });

  it("stays closed however long ago it closed", () => {
    const doubts = [doubt(900, { completedAction: true })];
    expect(state({ support: barely(950), doubts }).state).toBe("closed");
  });
});

describe("dormancy", () => {
  it.each(["goal", "interest", "belief", "sustained_interest"] as const)(
    "%s goes dormant just after its window, not on it",
    (claimType) => {
      const window = DORMANT_AFTER_DAYS[claimType];
      expect(state({ claimType, support: [occasion(window)] }).state).toBe("active");
      expect(state({ claimType, support: [occasion(window + 1)] }).state).toBe("dormant");
    },
  );

  it("an unresolved doubt also goes quiet", () => {
    expect(state({ support: years(300), doubts: [doubt(200)] }).state).toBe("dormant");
  });
});

describe("derivation", () => {
  it("gives the same result when recomputed, in any input order, without mutating input", () => {
    const evidence: BeliefEvidence = {
      claimType: "interest",
      support: barely(),
      doubts: [doubt(14), doubt(7), doubt(0)],
      confirmations: [{ kind: "still_holds", occurredAt: at(25) }],
    };
    const before = structuredClone(evidence);
    const first = deriveBeliefState(evidence, NOW);
    expect(deriveBeliefState(evidence, NOW)).toEqual(first);
    expect(
      deriveBeliefState(
        { ...evidence, support: [...evidence.support].reverse(), doubts: [...evidence.doubts].reverse() },
        NOW,
      ),
    ).toEqual(first);
    expect(evidence).toEqual(before);
  });

  it("ignores anything after the date it is asked about", () => {
    const evidence = { support: years(), doubts: [doubt(0, { completedAction: true })] };
    expect(state(evidence, at(1)).state).toBe("active");
    expect(state(evidence).state).toBe("closed");
  });

  it("does not use time of day", () => {
    const hour = (h: string) =>
      state(
        { support: barely(), doubts: [{ ...doubt(0), occurredAt: `2026-05-31T${h}:00:00.000Z` }] },
        "2026-06-01T12:00:00.000Z",
      );
    const comparable = ({ state: name, closeReason, reopenCount }: ReturnType<typeof hour>) => ({
      name,
      closeReason,
      reopenCount,
    });
    expect(comparable(hour("03"))).toEqual(comparable(hour("12")));
  });
});
