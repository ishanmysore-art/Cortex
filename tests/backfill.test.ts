/** Planning the backfill: which old messages are linked, re-read, or left alone. */
import { describe, expect, it } from "vitest";
import { planBackfill, type BackfillClaim, type BackfillMessage } from "../lib/claims/backfill";

const message = (id: string, day: number, hasStatedObservation = false): BackfillMessage => ({
  id,
  content: `text ${id}`,
  created_at: `2026-01-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  hasStatedObservation,
});
const claim = (id: string, day: number, messageIds: string[], extra: Partial<BackfillClaim> = {}): BackfillClaim => ({
  id,
  claimType: "interest",
  statement: `User likes ${id}.`,
  canonicalKey: `user likes ${id}`,
  status: "active",
  firstStatedAt: message("", day).created_at,
  spans: messageIds.map((messageId) => ({ messageId, excerpt: "text", charStart: 0, charEnd: 4 })),
  ...extra,
});

describe("planBackfill", () => {
  it("works oldest first and reuses recorded claims rather than re-extracting them", () => {
    const plan = planBackfill({
      messages: [message("b", 2, true), message("a", 1, true)],
      claims: [claim("x", 1, ["a"]), claim("y", 2, ["b"])],
      linkedMessageIds: new Set(),
    });
    expect(plan.map((step) => step.message.id)).toEqual(["a", "b"]);
    expect(plan[1].recorded.map((item) => item.canonicalKey)).toEqual(["user likes y"]);
    expect(plan.every((step) => !step.extract)).toBe(true);
  });

  it("re-reads messages the old guards dropped", () => {
    const [step] = planBackfill({ messages: [message("a", 1)], claims: [], linkedMessageIds: new Set() });
    expect(step.extract).toBe(true);
  });

  it("never brings back a claim the user erased or withdrew", () => {
    const plan = planBackfill({
      messages: [message("erased", 1, true), message("withdrawn", 2, true)],
      claims: [claim("w", 2, ["withdrawn"], { status: "retracted" })],
      linkedMessageIds: new Set(),
    });
    expect(plan).toEqual([]);
  });

  it("skips messages that already have links, so it can be resumed", () => {
    const plan = planBackfill({
      messages: [message("a", 1, true)],
      claims: [claim("x", 1, ["a"])],
      linkedMessageIds: new Set(["a"]),
    });
    expect(plan).toEqual([]);
  });
});
