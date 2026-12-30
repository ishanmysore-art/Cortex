/**
 * What extraction may turn into a claim or a link. The model's output is always
 * a fixture here; the closing rule is tested separately in belief-state.test.ts.
 */
import { describe, expect, it } from "vitest";
import { groundClaimCandidates, hasStanceMarker } from "../lib/claims";
import {
  groundLinkProposals,
  isCompletedAction,
  parseLinkResponse,
  selectLinkTargets,
  type PriorBelief,
  type RawLinkProposal,
} from "../lib/claims/linker";
import { groundTrueTime, namesSameSpecific } from "../lib/claims/grounding";

const PHD: PriorBelief = { id: "phd", claimType: "goal", statement: "User wants to do a PhD." };
const RESEARCH: PriorBelief = {
  id: "research",
  claimType: "interest",
  statement: "User is interested in research.",
};
const STANFORD: PriorBelief = {
  id: "stanford",
  claimType: "goal",
  statement: "User wants to apply to Stanford.",
};
const PHD_PROGRAMS: PriorBelief = {
  id: "programs",
  claimType: "goal",
  statement: "User wants to apply to PhD programs.",
};

const said = (message: string, statement = "User said something.") => ({
  statement,
  excerpt: message,
  charStart: 0,
  charEnd: message.length,
});

function link(
  message: string,
  beliefs: PriorBelief[],
  raw: Partial<RawLinkProposal>,
  statement?: string,
) {
  const result = groundLinkProposals(
    [
      {
        claimIndex: 0,
        targetIndex: 0,
        relation: "contradicts",
        excerpt: message,
        coversWholeTarget: true,
        completedActionExcerpt: null,
        ...raw,
      },
    ],
    { message, claims: [said(message, statement)], beliefs },
  );
  return result.links.map((entry) => entry.link);
}

describe("which statements are recorded", () => {
  it.each([
    "I'm done with research.",
    "I’m done with research.",
    "I’m not applying to Stanford",
    "I no longer want to do a PhD.",
    "I don't want to do research anymore.",
    "I work at Google",
    "I still believe remote work is better",
    "I really want to do a PhD",
    "I'm wondering whether a PhD makes sense for me",
    "I'm having second thoughts about law school",
    "I might quit research someday",
    "I've stopped playing piano.",
    "I've lost interest in piano",
  ])("accepts %s", (message) => expect(hasStanceMarker(message)).toBe(true));

  it.each([
    "I might be late to the meeting",
    "I've uploaded the paper",
    "I still can't open the file",
    "I'm wondering what a transformer is",
  ])("still ignores %s", (message) => expect(hasStanceMarker(message)).toBe(false));

  it("still ignores a message with no explicit statement about the user's thinking", () => {
    expect(hasStanceMarker("starting my second year at Stripe, loving it")).toBe(false);
  });

  it("accepts a claim about only the user and an idea", () => {
    const { candidates } = groundClaimCandidates(
      [{ claimType: "interest", statement: "User is interested in consciousness.", excerpt: "I'm interested in consciousness" }],
      "I'm interested in consciousness",
    );
    expect(candidates[0].statement).toBe("User is interested in consciousness.");
  });

  it("never stores an inference as the user's claim; it quotes them instead", () => {
    const message = "I'm not sure research is for me";
    const { candidates } = groundClaimCandidates(
      [{ claimType: "self_description", statement: "User needs more guidance.", excerpt: message }],
      message,
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0].statement).toBe(`User said: "${message}"`);
  });

  it("does not let a statement drop the user's negation", () => {
    const message = "I don't want to do research";
    const { candidates } = groundClaimCandidates(
      [{ claimType: "goal", statement: "User wants to do research.", excerpt: "do research" }],
      message,
    );
    expect(candidates[0].statement).toBe(`User said: "${message}"`);
  });
});

describe("when something was true", () => {
  it("leaves an unstated start date unknown", () => {
    expect(groundTrueTime("I work at Google", null)).toEqual({});
    expect(groundTrueTime("I work at Google", "since March 10")).toEqual({});
  });

  it("keeps a vague period as words, without inventing a date", () => {
    expect(groundTrueTime("I've been unsure since summer", "since summer")).toEqual({
      trueTimeText: "since summer",
    });
    expect(groundTrueTime("I've worked here since 2024", "since 2024")).toEqual({
      trueTimeText: "since 2024",
    });
  });

  it("resolves only a complete date", () => {
    expect(groundTrueTime("I've worked at Google since 2025-03-10", "since 2025-03-10")).toEqual({
      trueTimeText: "since 2025-03-10",
      trueFrom: "2025-03-10",
    });
    expect(groundTrueTime("I worked there until March 10, 2025", "until March 10, 2025")).toEqual({
      trueTimeText: "until March 10, 2025",
      trueTo: "2025-03-10",
    });
    expect(groundTrueTime("since 2025-02-31", "since 2025-02-31")).toEqual({
      trueTimeText: "since 2025-02-31",
    });
  });
});

describe("linking a message to earlier beliefs", () => {
  it("a hedge casts doubt, even if the model calls it a contradiction", () => {
    const [result] = link("I'm not sure research is for me", [RESEARCH], {});
    expect(result.relation).toBe("casts_doubt_on");
  });

  it("a hedge can cast doubt on a goal it does not name", () => {
    const [result] = link("I'm not sure research is for me", [PHD], { relation: "casts_doubt_on" });
    expect(result).toMatchObject({ targetClaimId: "phd", relation: "casts_doubt_on" });
  });

  it("doubt it does not name reaches only a general goal, never an interest or a named goal", () => {
    const doubt = { relation: "casts_doubt_on" };
    expect(link("I'm not sure a PhD is for me", [RESEARCH], doubt)).toEqual([]);
    expect(link("I might quit research someday", [STANFORD], doubt)).toEqual([]);
    expect(link("I might quit research someday", [PHD], doubt)).toHaveLength(1);
  });

  it("an explicit negation contradicts, with no action attached", () => {
    const [result] = link("I'm done with research.", [RESEARCH], {});
    expect(result).toMatchObject({ relation: "contradicts", excerpt: "I'm done with research." });
    expect(result.actionExcerpt).toBeUndefined();
  });

  it("carries a completed action quoted from the message", () => {
    const message =
      "I'm done with research. I've been thinking about it since summer, and I told my PI today that I'm leaving the lab.";
    const [result] = link(message, [RESEARCH], {
      excerpt: "I'm done with research.",
      completedActionExcerpt: "I told my PI today that I'm leaving the lab",
    });
    expect(result.relation).toBe("contradicts");
    expect(result.actionExcerpt).toBe("I told my PI today that I'm leaving the lab");
  });

  it("finds the action when the model paraphrases it, but only if there is exactly one", () => {
    const one = "I'm not going to law school. I turned down my offer yesterday.";
    const LAW: PriorBelief = { id: "law", claimType: "goal", statement: "User wants to go to law school." };
    const paraphrase = { excerpt: "I'm not going to law school", completedActionExcerpt: "turned down their offer" };
    expect(link(one, [LAW], paraphrase)[0].actionExcerpt).toBe("I turned down my offer yesterday.");
    expect(link(`${one} I quit my prep class.`, [LAW], paraphrase)[0].actionExcerpt).toBeUndefined();
    expect(link("I'm not going to law school.", [LAW], paraphrase)[0].actionExcerpt).toBeUndefined();
  });

  it("reads 'than I used to believe' as doubt", () => {
    const REMOTE: PriorBelief = { id: "r", claimType: "belief", statement: "User believes remote work is better than office work." };
    const [result] = link("I think remote work is worse than I used to believe", [REMOTE], {});
    expect(result.relation).toBe("casts_doubt_on");
  });

  it("creates no link from good news about something else", () => {
    const message = "starting my second year at Stripe, loving it";
    expect(link(message, [PHD], { relation: "casts_doubt_on" })).toEqual([]);
    expect(link(message, [PHD], { relation: "contradicts" })).toEqual([]);
  });

  it("'I'm not applying to Stanford' reaches Stanford and not the PhD", () => {
    const message = "I'm not applying to Stanford";
    expect(link(message, [STANFORD], {})[0]).toMatchObject({
      targetClaimId: "stanford",
      relation: "contradicts",
    });
    // Even if the model wrongly says it covers the whole goal.
    expect(link(message, [PHD], {})).toEqual([]);
    expect(link(message, [PHD_PROGRAMS], {})).toEqual([]);
    expect(link(message, [PHD], { relation: "casts_doubt_on" })).toEqual([]);
  });

  it("drops a negation the model says is only partly in scope", () => {
    expect(link("I'm done with lab research", [RESEARCH], { coversWholeTarget: false })).toEqual([]);
  });

  it("does not read 'not giving up' as a contradiction", () => {
    expect(link("I'm not giving up on research", [RESEARCH], {})).toEqual([]);
    expect(link("I'm not giving up on research", [RESEARCH], { relation: "supports" })).toHaveLength(1);
  });

  it("drops invented quotes, unknown targets and unknown relations", () => {
    const message = "I'm done with research.";
    expect(link(message, [RESEARCH], { excerpt: "I hate research" })).toEqual([]);
    expect(link(message, [RESEARCH], { targetIndex: 4 })).toEqual([]);
    expect(link(message, [RESEARCH], { claimIndex: 3 })).toEqual([]);
    expect(link(message, [RESEARCH], { relation: "implies" })).toEqual([]);
  });

  it("uses the claim's own quote when the model quotes its restatement instead", () => {
    // What the live model does with short messages.
    const restated = "User is done with research.";
    const [result] = link("I'm done with research.", [RESEARCH], { excerpt: restated }, restated);
    expect(result).toMatchObject({ relation: "contradicts", excerpt: "I'm done with research." });
    // A narrower name in the restatement still counts.
    const narrower = "User is not applying to PhD programs at Stanford.";
    expect(
      link("I'm not applying to PhD programs at Stanford", [PHD_PROGRAMS], { excerpt: narrower }, narrower),
    ).toEqual([]);
  });

  it("parses defensively", () => {
    expect(parseLinkResponse("nope")).toEqual([]);
    expect(parseLinkResponse(JSON.stringify({ links: [null, { relation: 1 }] }))).toEqual([]);
  });

  it("offers beliefs that share the message's subject first", () => {
    const others = Array.from({ length: 5 }, (_, i) => ({ ...PHD, id: `o${i}` }));
    expect(selectLinkTargets([...others, RESEARCH], "I'm done with research", 2)[0].id).toBe("research");
  });
});

describe("what counts as a completed action", () => {
  it.each([
    "I told my PI today that I'm leaving the lab",
    "I quit the lab",
    "I've withdrawn my application",
    "I finally resigned",
    "I handed my notice in this morning",
    "I pulled out of the program",
    "I gave up my lab bench last week",
    "I walked away from the lab in May",
    "I returned my keys and badge",
    "I've moved out of the lab",
    "I let my advisor know I'm not coming back",
    "Yesterday was my last day in the lab",
    "We shut down the project",
    "I deleted the repo",
    "I took a leave from the program",
    "I'm no longer enrolled",
  ])("yes: %s", (text) => expect(isCompletedAction(text)).toBe(true));

  it.each([
    "I told my friend I'm done",
    "I let my mom know I'm done",
    "I'm going to tell my PI",
    "I might quit",
    "I wish I quit the lab",
    "I haven't told my PI",
    "I didn't quit",
    "I'm leaving the lab",
    "I plan to resign",
    "I decided to leave",
    "I've decided to quit",
    "I thought about quitting",
    "I've been thinking about it since summer",
    "I realized it isn't for me",
    "I wanted to quit",
    "I talked to my roommate about it",
    "I felt done with it",
    "I nearly walked away",
    "If I quit the lab I'd be happier",
    "tomorrow is my last day",
  ])("no: %s", (text) => expect(isCompletedAction(text)).toBe(false));
});

describe("naming a specific thing", () => {
  it.each([
    ["User wants to apply to Stanford.", "I'm not applying to Stanford"],
    ["User wants to apply to Stanford.", "i'm not applying to stanford anymore"],
    ["User wants to join OpenAI.", "I no longer want to join OpenAI"],
    ["User wants to study at MIT.", "I'm not going to MIT"],
  ])("%s / %s", (goal, said) => expect(namesSameSpecific(goal, said)).toBe(true));

  it.each([
    ["User wants to do a PhD.", "I'm not doing a PhD"],
    ["User wants to work in AI.", "I'm done with AI"],
    ["User wants to do research.", "I'm done with research."],
    ["User wants to apply to Stanford.", "I'm not applying to grad school"],
    ["User wants to go to law school in March.", "I'm not going in March"],
  ])("not %s / %s", (goal, said) => expect(namesSameSpecific(goal, said)).toBe(false));
});
