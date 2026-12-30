/**
 * Links what was said before claim links existed.
 *
 * Replays a user's old messages oldest first, so each is compared only with
 * beliefs stated before it. Claims already recorded are reused as they are.
 * Messages that produced no claim are read again, because the older guards
 * dropped statements such as "I'm done with research".
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isBeliefClaimType } from "@/lib/claims/belief-state";
import { extractClaimCandidates } from "@/lib/claims/extractor";
import { linkClaimCandidates } from "@/lib/claims/linker";
import { fetchAll } from "@/lib/claims/queries";
import { embedClaimCandidates } from "@/lib/claims/sync";
import type { ClaimCandidate, ClaimType } from "@/lib/claims/types";

export type BackfillMessage = {
  id: string;
  content: string;
  created_at: string;
  /** A claim was once recorded from this message, whether or not it survives. */
  hasStatedObservation: boolean;
};

export type BackfillClaim = {
  id: string;
  claimType: ClaimType;
  statement: string;
  canonicalKey: string;
  status: string;
  firstStatedAt: string;
  spans: Array<{ messageId: string; excerpt: string; charStart: number; charEnd: number }>;
};

export type BackfillStep = { message: BackfillMessage; extract: boolean; recorded: ClaimCandidate[] };

/** Pure: which messages to process, in order, and what is already known of each. */
export function planBackfill({
  messages,
  claims,
  linkedMessageIds,
}: {
  messages: BackfillMessage[];
  claims: BackfillClaim[];
  linkedMessageIds: Set<string>;
}): BackfillStep[] {
  const recorded = new Map<string, ClaimCandidate[]>();
  for (const claim of claims) {
    if (claim.status !== "active") continue;
    for (const { messageId, ...span } of claim.spans) {
      const list = recorded.get(messageId) ?? [];
      list.push({
        claimType: claim.claimType,
        statement: claim.statement,
        canonicalKey: claim.canonicalKey,
        ...span,
      });
      recorded.set(messageId, list);
    }
  }
  return messages
    .filter((message) => !linkedMessageIds.has(message.id))
    .map((message) => ({
      message,
      // Had a claim and no longer does: the user erased or withdrew it. Reading
      // the message again would bring it back.
      extract: !message.hasStatedObservation,
      recorded: recorded.get(message.id) ?? [],
    }))
    .filter((step) => step.extract || step.recorded.length > 0)
    .sort(
      (a, b) =>
        Date.parse(a.message.created_at) - Date.parse(b.message.created_at) ||
        a.message.id.localeCompare(b.message.id),
    );
}

async function loadUser(supabase: SupabaseClient, userId: string) {
  const [messages, claims, evidence, links, stated] = await Promise.all([
    fetchAll<{ id: string; content: string; created_at: string }>((from, to) =>
      supabase
        .from("messages")
        .select("id, content, created_at, conversations!inner(user_id)")
        .eq("conversations.user_id", userId)
        .eq("role", "user")
        .order("id")
        .range(from, to),
    ),
    fetchAll<Record<string, string>>((from, to) =>
      supabase
        .from("user_claims")
        .select("id, claim_type, statement, canonical_key, status, first_stated_at")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    fetchAll<{
      claim_id: string;
      source_message_id: string;
      excerpt: string;
      char_start: number;
      char_end: number;
    }>((from, to) =>
      supabase
        .from("claim_evidence")
        .select("claim_id, source_message_id, excerpt, char_start, char_end")
        .eq("user_id", userId)
        .eq("relation", "originates")
        .not("source_message_id", "is", null)
        .not("char_start", "is", null)
        .order("id")
        .range(from, to),
    ),
    fetchAll<{ from_claim_id: string; relation: string; source_message_id: string | null }>((from, to) =>
      supabase
        .from("claim_links")
        .select("from_claim_id, relation, source_message_id")
        .eq("user_id", userId)
        .order("id")
        .range(from, to),
    ),
    fetchAll<{ source_id: string }>((from, to) =>
      supabase
        .from("observations")
        .select("source_id")
        .eq("user_id", userId)
        .eq("event_type", "claim_stated")
        .order("id")
        .range(from, to),
    ),
  ]);

  const statedIds = new Set(stated.map((row) => row.source_id));
  return {
    messages: messages.map((row) => ({
      id: row.id,
      content: row.content,
      created_at: row.created_at,
      hasStatedObservation: statedIds.has(row.id),
    })),
    claims: claims.map(
      (row): BackfillClaim => ({
        id: row.id,
        claimType: row.claim_type as ClaimType,
        statement: row.statement,
        canonicalKey: row.canonical_key,
        status: row.status,
        firstStatedAt: row.first_stated_at,
        spans: evidence
          .filter((item) => item.claim_id === row.id)
          .map((item) => ({
            messageId: item.source_message_id,
            excerpt: item.excerpt,
            charStart: item.char_start,
            charEnd: item.char_end,
          })),
      }),
    ),
    doubting: new Set(links.filter((row) => row.relation !== "supports").map((row) => row.from_claim_id)),
    linkedMessageIds: new Set(links.flatMap((row) => row.source_message_id ?? [])),
  };
}

export type BackfillReport = {
  messages: number;
  claimsCreated: number;
  linksWritten: number;
  failures: number;
};

/**
 * Backfills one user. Needs a service-role client.
 *
 * With `apply` false nothing is written, and each proposal goes to `onStep`.
 * A dry run compares only with beliefs already recorded, so it can show fewer
 * links than a real run, where recovered claims become targets in turn.
 */
export async function backfillUserLinks(
  supabase: SupabaseClient,
  userId: string,
  {
    apply,
    onStep,
  }: { apply: boolean; onStep?: (message: BackfillMessage, candidates: ClaimCandidate[]) => void },
): Promise<BackfillReport> {
  let state = await loadUser(supabase, userId);
  const plan = planBackfill(state);
  const report: BackfillReport = { messages: plan.length, claimsCreated: 0, linksWritten: 0, failures: 0 };

  for (const step of plan) {
    try {
      const candidates = step.extract
        ? (await extractClaimCandidates(step.message.content)).candidates
        : step.recorded;
      if (candidates.length === 0) continue;

      const own = new Set(candidates.map((item) => `${item.claimType}:${item.canonicalKey}`));
      const beliefs = state.claims.filter(
        (claim) =>
          claim.status === "active" &&
          isBeliefClaimType(claim.claimType) &&
          Date.parse(claim.firstStatedAt) < Date.parse(step.message.created_at) &&
          !state.doubting.has(claim.id) &&
          !own.has(`${claim.claimType}:${claim.canonicalKey}`),
      );
      await linkClaimCandidates(step.message.content, candidates, beliefs);
      onStep?.(step.message, candidates);
      if (!apply || (!step.extract && !candidates.some((item) => item.links?.length))) continue;

      if (step.extract) await embedClaimCandidates(candidates);
      const { data, error } = await supabase.rpc("record_claims_for_user", {
        target_user_id: userId,
        target_message_id: step.message.id,
        candidates,
      });
      if (error) throw new Error(error.message);
      const written = data as { claimsCreated: number; linksWritten: number };
      report.claimsCreated += written.claimsCreated;
      report.linksWritten += written.linksWritten;
      // Later messages may bear on what was just recovered.
      if (written.claimsCreated + written.linksWritten > 0) state = await loadUser(supabase, userId);
    } catch (error) {
      report.failures += 1;
      console.error(`[backfill] message ${step.message.id} skipped:`, (error as Error).message);
    }
  }
  return report;
}
