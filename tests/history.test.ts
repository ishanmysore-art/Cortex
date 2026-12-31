/**
 * How thinking changed: what is captured, what may replace what, and the history
 * replayed from it. Fixed dates. The model's output is always a fixture.
 */
import { describe, expect, it } from "vitest";
import { deriveBeliefStates } from "../lib/claims/belief-state";
import { groundClaimCandidates, hasStanceMarker } from "../lib/claims";
import { isStatementGrounded } from "../lib/claims/grounding";
import {
  asksAboutChange,
  buildThreads,
  describeThread,
  standingOn,
  statedReason,
  threadsAbout,
  timeNamed,
  describeStanding,
  type HistoryRows,
} from "../lib/claims/history";
import { groundLinkProposals, type PriorBelief, type RawLinkProposal } from "../lib/claims/linker";
import type { ClaimLinkRelation, ClaimType } from "../lib/claims/types";

const NOW = "2026-12-30T12:00:00.000Z";

// The way people type, slip included.
const MAYBE = "maybe tides are just the moon strethcing the sea";
const SURE = "but it's the moon stretching the sea, which i did tell you";

describe("how people really type", () => {
  it.each([
    MAYBE, SURE, "I used to think tests were a waste of time", "turns out naps help", "I was wrong about tests",
    "I've realised naps do help", "actually it's gravity", "hmm perhaps it's gravity", "it's gravity, like I said", "i guess it's gravity",
  ])("records: %s", (text) => expect(hasStanceMarker(text)).toBe(true));

  it.each([
    "what does a tide do", "tides", "maybe you can summarise this", "maybe tides are wind?",
    "I told you to summarise it", "Transformers are used in ChatGPT", "actually can you show me the notes",
  ])("does not record: %s", (text) => expect(hasStanceMarker(text)).toBe(false));

  const only = (message: string, claimType: string, statement: string, excerpt = message) =>
    groundClaimCandidates([{ claimType, statement, excerpt }], message).candidates[0];

  it("keeps the restatement when only a typing slip was put right", () => {
    expect(only(MAYBE, "hypothesis", "User suspects tides are just the moon stretching the sea.").statement).toBe(
      "User suspects tides are just the moon stretching the sea.",
    );
  });
  it("still refuses a word the user did not say", () => {
    expect(isStatementGrounded("User thinks currents warm the sea.", MAYBE)).toBe(false);
  });
  it("never records a maybe as a belief", () => {
    expect(only(MAYBE, "belief", "User thinks tides are just the moon stretching the sea.").claimType).toBe("hypothesis");
  });
  it("reads the new half of a sentence that gives up an old view", () => {
    const message = "I don't think naps are lazy anymore, I think naps are useful";
    expect(only(message, "belief", "User thinks naps are useful.", "I think naps are useful").statement).toBe("User thinks naps are useful.");
  });
  it("restates a refusal without falling back to a bare quote", () => {
    const message = "I don't want to do research anymore.";
    expect(only(message, "goal", "User doesn't want to do research anymore.").statement).toBe("User doesn't want to do research anymore.");
  });
  it("starts a quote at the statement, not at the word that joined it on", () => {
    expect(only("I'm leaving because I like building things", "preference", "User likes building things.", "because I like building things").excerpt).toBe(
      "I like building things",
    );
  });
  it("records the view that turned out, not the fact beside it", () => {
    const message = "turns out tests help, they caught two bugs";
    expect(only(message, "belief", "User thinks tests help.", "tests help")).toBeDefined();
    expect(only(message, "belief", "User thinks they caught two bugs.", "they caught two bugs")).toBeUndefined();
    expect(only(SURE, "belief", "User thinks it's the moon stretching the sea.", "it's the moon stretching the sea")).toBeDefined();
  });
  it("cannot be used to trim a denial off a view", () => {
    const message = "I don't think naps are useful";
    expect(only(message, "belief", "User thinks naps are useful.", "think naps are useful").statement).toBe(`User said: "${message}"`);
  });
});

describe("which statement may take another's place", () => {
  const relationOf = (message: string, claimType: ClaimType, statement: string, target: PriorBelief, raw: Partial<RawLinkProposal>) =>
    groundLinkProposals(
      [{ claimIndex: 0, targetIndex: 0, relation: "revises", excerpt: message, coversWholeTarget: true, completedActionExcerpt: null, ...raw }],
      { message, claims: [{ claimType, statement, excerpt: message, charStart: 0, charEnd: message.length }], beliefs: [target] },
    ).links[0]?.link.relation;
  const TIDES: PriorBelief = { id: "h", claimType: "hypothesis", statement: "User suspects tides are just the moon stretching the sea." };
  const TESTS: PriorBelief = { id: "t", claimType: "belief", statement: "User thinks tests are a waste of time." };
  const PHD: PriorBelief = { id: "p", claimType: "goal", statement: "User wants to do a PhD." };
  const NAPS: PriorBelief = { id: "n", claimType: "open_question", statement: "User wonders whether naps help memory." };

  it.each(["settles", "supports"])("becoming sure of a maybe settles it (model said %s)", (relation) =>
    expect(relationOf(SURE, "belief", "User thinks it is the moon stretching the sea.", TIDES, { relation })).toBe("settles"));
  it("repeating a maybe does not", () =>
    expect(relationOf("maybe it's the moon stretching the sea", "hypothesis", "User suspects it.", TIDES, { relation: "settles" })).toBeUndefined());
  it("answers a question", () =>
    expect(relationOf("I'm convinced naps help memory", "belief", "User thinks naps help memory.", NAPS, { relation: "settles" })).toBe("settles"));
  it("replaces a view when the user says it changed", () =>
    expect(relationOf("I used to think tests were a waste, now I think they save time", "belief", "User thinks tests save time.", TESTS, {})).toBe("revises"));
  it("leaves two views standing when they do not say so", () =>
    expect(relationOf("I think tests save time", "belief", "User thinks tests save time.", TESTS, {})).toBeUndefined());
  it("does not replace a view of something else", () =>
    expect(relationOf("I changed my mind, I want pasta", "goal", "User wants pasta.", PHD, {})).toBeUndefined());
  it("treats no longer thinking something as dropping it, not as a new view", () =>
    expect(relationOf("I don't think tests are a waste of time anymore", "belief", "User doesn't think tests are a waste of time anymore.", TESTS, {})).toBe("contradicts"));
  it("takes finding out that something is not so as a new view", () =>
    expect(relationOf("turns out tests aren't a waste of time, they caught a bug", "belief", "User thinks tests aren't a waste of time.", TESTS, {})).toBe("revises"));
  it("does not take another maybe as a doubt", () =>
    expect(relationOf("maybe tests are fun", "hypothesis", "User suspects tests are fun.", TESTS, { relation: "casts_doubt_on" })).toBeUndefined());
  it("treats giving something up as ending it, not replacing it", () =>
    expect(relationOf("I changed my mind, I no longer want to do a PhD", "goal", "User no longer wants to do a PhD.", PHD, {})).toBe("contradicts"));
});

/** Builds the stored rows from a list of what was said. */
function history(
  said: Array<{
    id: string; on: string; text: string; type?: ClaimType; claim?: string; status?: string; assertedBy?: "user" | "cortex";
    links?: Array<[ClaimLinkRelation, string]>;
  }>,
  pressed: Array<[string, string, string]> = [],
): HistoryRows {
  const rows: HistoryRows = { claims: [], evidence: [], links: [], confirmations: [] };
  for (const item of said) {
    const claimId = item.claim ?? item.id;
    const ref = {
      observation_id: `o-${item.id}`, occurred_at: `${item.on}T10:00:00.000Z`, excerpt: item.text, source_message_id: `m-${item.id}`,
      observations: { context: { conversationId: `c-${item.id}`, messageId: `m-${item.id}` } },
    };
    if (!rows.claims.some((claim) => claim.id === claimId)) {
      rows.claims.push({ id: claimId, claimType: item.type ?? "belief", status: item.status ?? "active", statement: item.text, assertedBy: item.assertedBy ?? "user" });
    }
    rows.evidence.push({ ...ref, claim_id: claimId, true_time_text: null });
    for (const [relation, target] of item.links ?? []) {
      rows.links.push({ ...ref, from_claim_id: claimId, to_claim_id: target, relation, action_excerpt: null });
    }
  }
  rows.confirmations = pressed.map(([event_type, source_id, on]) => ({ event_type, source_id, occurred_at: `${on}T11:00:00.000Z` }));
  return rows;
}
const told = (rows: HistoryRows, asOf = NOW) => buildThreads(rows, asOf).map((thread) => thread.steps.map((step) => step.kind));

const tests = history([
  { id: "a", on: "2026-03-01", text: "I think tests are a waste of time" },
  { id: "a2", on: "2026-03-09", text: "I still think tests are a waste of time", claim: "a" },
  { id: "d", on: "2026-09-10", text: "I'm not sure tests are a waste", links: [["casts_doubt_on", "a"]] },
  { id: "b", on: "2026-10-01", text: "I used to think tests were a waste, now I think they save me", links: [["revises", "a"]] },
  { id: "x", on: "2026-05-01", text: "I like tea", type: "interest" },
]);

describe("buildThreads", () => {
  it("shows a turn from maybe to sure", () => {
    const [thread] = buildThreads(
      history([
        { id: "q", on: "2026-12-29", text: MAYBE, type: "hypothesis" },
        { id: "s", on: "2026-12-30", text: SURE, links: [["settles", "q"]] },
      ]),
      NOW,
    );
    expect(thread.steps.map((step) => [step.kind, step.quote])).toEqual([["first", MAYBE], ["surer", SURE]]);
    expect(thread.now).toMatchObject({ claimId: "s", quote: SURE });
  });

  it("puts a whole change of mind in order, and keeps other subjects apart", () => {
    const [changed, tea] = buildThreads(tests, NOW);
    expect(changed.steps.map((step) => step.kind)).toEqual(["first", "again", "doubt", "changed"]);
    expect(changed.steps[2].quietDays).toBe(185);
    expect(changed.now?.claimId).toBe("b");
    expect([changed.moved, tea.moved]).toEqual([true, false]);
  });

  it("does not know the future", () => {
    expect(told(tests, "2026-04-01T00:00:00Z")).toEqual([["first", "again"]]);
  });

  it("folds repeats, and shows ending and coming back", () => {
    const rows = history(
      [
        { id: "p", on: "2026-01-01", text: "I want to do a PhD", type: "goal" },
        { id: "p2", on: "2026-01-10", text: "I want to do a PhD", claim: "p" },
        { id: "p3", on: "2026-01-20", text: "I want to do a PhD", claim: "p" },
        { id: "p4", on: "2026-06-01", text: "I want to do a PhD", claim: "p" },
      ],
      [["claim_ended", "p", "2026-02-01"], ["claim_ended", "p", "2026-07-01"]],
    );
    const [thread] = buildThreads(rows, NOW);
    expect(thread.steps.map((step) => [step.kind, step.times])).toEqual([["first", 1], ["again", 2], ["ended", 1], ["returned", 1], ["ended", 1]]);
    expect(thread.now).toBeNull();
  });

  it("does not run two subjects together because one doubt bears on both", () => {
    const rows = history([
      { id: "r", on: "2026-01-01", text: "I love research", type: "interest" },
      { id: "p", on: "2026-01-02", text: "I want to do a PhD", type: "goal" },
      { id: "d", on: "2026-02-01", text: "I'm not sure research is for me", links: [["casts_doubt_on", "r"], ["casts_doubt_on", "p"]] },
    ]);
    expect(told(rows)).toEqual([["first", "doubt"], ["first", "doubt"]]);
  });

  it("leaves out what Cortex worked out and what the user said was not them", () => {
    const rows = history([
      { id: "i", on: "2026-01-01", text: "inferred", type: "sustained_interest", assertedBy: "cortex" },
      { id: "n", on: "2026-01-01", text: "not me", status: "retracted" },
    ]);
    expect(buildThreads(rows, NOW)).toEqual([]);
  });

  it("does not depend on the order rows arrive in", () => {
    const flipped = Object.fromEntries(Object.entries(tests).map(([key, value]) => [key, [...value].reverse()])) as unknown as HistoryRows;
    expect(buildThreads(flipped, NOW)).toEqual(buildThreads(tests, NOW));
  });
});

describe("a replaced view", () => {
  it("closes, and the new one stands on its own", () => {
    const states = deriveBeliefStates(tests, NOW);
    expect(states.get("a")).toMatchObject({ state: "closed", closeReason: "revised" });
    expect(states.get("b")?.state).toBe("active");
  });
  it("can be reopened by the user", () => {
    const rows = { ...tests, confirmations: [{ event_type: "claim_reaffirmed", source_id: "a", occurred_at: "2026-11-01T00:00:00Z" }] };
    expect(deriveBeliefStates(rows, NOW).get("a")?.state).toBe("active");
    const [thread] = buildThreads(rows, NOW);
    expect([thread.steps.at(-1)?.kind, thread.now?.claimId]).toEqual(["returned", "a"]);
  });
  it("comes back if the statement that replaced it is taken back", () => {
    const rows = { ...tests, claims: tests.claims.map((claim) => (claim.id === "b" ? { ...claim, status: "retracted" } : claim)) };
    expect(deriveBeliefStates(rows, NOW).get("a")?.state).toBe("contested");
  });
});

describe("standingOn", () => {
  it("answers for a day in the past, and says what became of it", () => {
    const day = standingOn(tests, "2026-06-01T23:59:59Z", NOW);
    expect(day.map((item) => [item.claimId, item.quote, item.since.kind])).toEqual([
      ["x", "I like tea", "same"],
      ["a", "I still think tests are a waste of time", "changed"],
    ]);
  });
  it("is empty before anything was said", () => expect(standingOn(tests, "2025-01-01T00:00:00Z", NOW)).toEqual([]));
  it("no longer lists what had been replaced by then", () =>
    expect(standingOn(tests, NOW, NOW).map((item) => item.claimId).sort()).toEqual(["b", "x"]));
});

describe("why", () => {
  it("gives only the user's own words", () => {
    expect(statedReason("I changed my mind about tests because they caught two bugs. Lunch was good.")).toBe("because they caught two bugs");
    expect(statedReason("I now like naps after reading the Walker book")).toBe("after reading the Walker book");
  });
  it.each(["I changed my mind about tests.", "I want to work after college", SURE])("invents none for: %s", (text) =>
    expect(statedReason(text)).toBeNull());
});

describe("answering how a view changed", () => {
  it.each(["how has my thinking on tests changed?", "what did I use to think about tests before", "do I still want a PhD?", "what did I believe in September?"])(
    "looks it up for: %s", (text) => expect(asksAboutChange(text)).toBe(true));
  it.each(["What are tides?", "how does climate change affect tides", "summarize my essay"])("does not for: %s", (text) =>
    expect(asksAboutChange(text)).toBe(false));

  const threads = buildThreads(tests, NOW);
  it("finds the subject, or gives the latest when none is named", () => {
    expect(threadsAbout(threads, "how has my view on tests changed?")).toHaveLength(1);
    expect(threadsAbout(threads, "how has my view on whales changed?")).toHaveLength(0);
    expect(threadsAbout(threads, "how has my thinking changed over time?")).toHaveLength(1);
  });
  it.each([
    ["what did I think in March?", "2026-03-31"],
    ["what did I believe in September 2025", "2025-09-30"],
    ["what did I want in 2025?", "2025-12-31"],
    ["what did I think last December?", "2026-12-30"],
    ["may I still do a PhD?", null],
    ["what will I think in 2031?", null],
  ])("knows when is meant by: %s", (text, day) => {
    const named = timeNamed(text, new Date(2026, 11, 30, 12));
    expect(named && `${named.getFullYear()}-${String(named.getMonth() + 1).padStart(2, "0")}-${String(named.getDate()).padStart(2, "0")}`).toBe(day);
  });
  it("says what they held at that time, and what became of it", () => {
    const at = "2026-06-30T23:00:00Z";
    const text = describeStanding(standingOn(tests, at, NOW), "what did I think about tests in June?", at, (value) => value.slice(0, 10));
    expect(text).toBe(
      'What the user held on 2026-06-30:\n- "I still think tests are a waste of time" (last said by then on 2026-03-09). Changed on 2026-10-01: "I used to think tests were a waste, now I think they save me"',
    );
    expect(describeStanding(standingOn(tests, at, NOW), "what did I think about whales in June?", at, String)).toBeNull();
  });
  it("writes the path out in the user's words", () => {
    const text = describeThread(threads[0], new Map([["m-b", "because they caught bugs"]]), (at) => at.slice(0, 10));
    expect(text).toContain('- 2026-03-01. You said: "I think tests are a waste of time".');
    expect(text).toContain('Their reason: "because they caught bugs"');
    expect(text).toContain('They hold now: "I used to think tests were a waste, now I think they save me"');
  });
});
