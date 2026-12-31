import type { DoubtRelation } from "@/lib/claims/types";

/**
 * Which statements to show as doubts about a belief, rather than on their own.
 *
 * "I'm not sure I want to do a PhD" is recorded as a claim, but it is about the
 * PhD goal and reads oddly as a goal of its own.
 */
export type DoubtLink = {
  fromClaimId: string;
  toClaimId: string;
  relation: DoubtRelation;
};

export type Doubt = { claimId: string; relation: DoubtLink["relation"] };

/**
 * Pure: the doubts to show under each belief, in the order `claims` are given.
 *
 * A statement is grouped only under a belief that is itself shown on its own.
 * Anything else stays where it was, so grouping never hides what was said.
 */
export function groupDoubts(
  claims: Array<{ id: string; status: string }>,
  links: DoubtLink[],
): Map<string, Doubt[]> {
  const active = new Set(claims.filter((claim) => claim.status === "active").map((claim) => claim.id));
  const usable = links.filter((link) => active.has(link.fromClaimId) && active.has(link.toClaimId));
  const doubting = new Set(usable.map((link) => link.fromClaimId));

  const grouped = new Map<string, Doubt[]>();
  for (const { id } of claims) {
    const relations = new Map<string, DoubtLink["relation"]>();
    for (const link of usable) {
      if (link.fromClaimId !== id || doubting.has(link.toClaimId)) continue;
      if (relations.get(link.toClaimId) !== "contradicts") relations.set(link.toClaimId, link.relation);
    }
    for (const [beliefId, relation] of relations) {
      grouped.set(beliefId, [...(grouped.get(beliefId) ?? []), { claimId: id, relation }]);
    }
  }
  return grouped;
}
