import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BELIEF_CLAIM_TYPES,
  CONFIRMATION_EVENTS,
  deriveBeliefStates,
  type BeliefState,
  type ConfirmationRow,
  type EvidenceRow,
  type LinkRow,
} from "@/lib/claims/belief-state";
import type { DoubtLink } from "@/lib/claims/doubts";
import type { PriorBelief } from "@/lib/claims/linker";
import type {
  ClaimEvidenceRecord,
  ClaimStatus,
  ClaimType,
  UserClaim,
} from "@/lib/claims/types";

const CLAIM_COLUMNS =
  "id, claim_type, asserted_by, statement, status, confidence, confidence_method, valid_from, valid_to, first_stated_at, last_stated_at, evidence_count, inference_rule, inference_min_evidence";

/**
 * Reads the user's claims.
 *
 * Scoping is enforced by RLS on `user_claims`; passing a user-scoped client is
 * what makes this safe.
 */
export async function listUserClaims(
  supabase: SupabaseClient,
  { statuses = ["active"], limit = 100 }: { statuses?: ClaimStatus[]; limit?: number } = {},
): Promise<{ claims: UserClaim[]; error?: string }> {
  const { data, error } = await supabase
    .from("user_claims")
    .select(CLAIM_COLUMNS)
    .in("status", statuses)
    .order("last_stated_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 500));

  if (error) {
    console.error("[claims] list failed:", error.message);
    return { claims: [], error: error.message };
  }
  return { claims: (data ?? []).map(toUserClaim) };
}

/** Evidence for a set of claims, for the inspection UI's "why" view. */
export async function listClaimEvidence(
  supabase: SupabaseClient,
  claimIds: string[],
): Promise<{ evidence: ClaimEvidenceRecord[]; error?: string }> {
  if (claimIds.length === 0) return { evidence: [] };

  const { data, error } = await supabase
    .from("claim_evidence")
    .select("id, claim_id, observation_id, relation, excerpt, source_message_id, occurred_at")
    .in("claim_id", claimIds)
    .order("occurred_at", { ascending: false });

  if (error) {
    console.error("[claims] evidence lookup failed:", error.message);
    return { evidence: [], error: error.message };
  }

  return {
    evidence: (data ?? []).map((row) => ({
      id: row.id as string,
      claimId: row.claim_id as string,
      observationId: row.observation_id as string,
      relation: row.relation as ClaimEvidenceRecord["relation"],
      excerpt: (row.excerpt as string | null) ?? null,
      sourceMessageId: (row.source_message_id as string | null) ?? null,
      occurredAt: row.occurred_at as string,
    })),
  };
}

export function toUserClaim(row: Record<string, unknown>): UserClaim {
  return {
    id: row.id as string,
    claimType: row.claim_type as ClaimType,
    assertedBy: row.asserted_by as UserClaim["assertedBy"],
    statement: row.statement as string,
    status: row.status as ClaimStatus,
    confidence: Number(row.confidence ?? 1),
    confidenceMethod: row.confidence_method as string,
    validFrom: row.valid_from as string,
    validTo: (row.valid_to as string | null) ?? null,
    firstStatedAt: row.first_stated_at as string,
    lastStatedAt: row.last_stated_at as string,
    evidenceCount: Number(row.evidence_count ?? 0),
    inferenceRule: (row.inference_rule as string | null) ?? null,
    inferenceMinEvidence:
      row.inference_min_evidence === null || row.inference_min_evidence === undefined
        ? null
        : Number(row.inference_min_evidence),
  };
}

/**
 * Runs the inference pass for the signed-in user.
 *
 * Never throws: an inference failing must not break the page that triggered it.
 */
export async function refreshInferences(supabase: SupabaseClient) {
  const { error } = await supabase.rpc("refresh_my_inferences");
  if (error) {
    console.error("[claims] inference refresh failed:", error.message);
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

const PAGE_SIZE = 1_000;

/**
 * Reads every row of a query. PostgREST silently caps a response, and a state
 * derived from part of the evidence would be wrong without looking wrong.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await page(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length === 0) return rows;
  }
}

/**
 * Derives the state of each of the signed-in user's beliefs. RLS scopes every
 * read. On failure returns null rather than a guess.
 */
export async function listBeliefStates(
  supabase: SupabaseClient,
  asOf: string = new Date().toISOString(),
): Promise<Map<string, BeliefState> | null> {
  try {
    const [claims, evidence, links, confirmations] = await Promise.all([
      fetchAll<{ id: string; claim_type: ClaimType; status: string; statement: string }>((from, to) =>
        supabase.from("user_claims").select("id, claim_type, status, statement").order("id").range(from, to),
      ),
      fetchAll<EvidenceRow>((from, to) =>
        supabase
          .from("claim_evidence")
          .select("claim_id, observation_id, occurred_at, true_time_text, observations(context)")
          .order("id")
          .range(from, to),
      ),
      fetchAll<LinkRow>((from, to) =>
        supabase
          .from("claim_links")
          .select(
            "from_claim_id, to_claim_id, relation, observation_id, occurred_at, excerpt, action_excerpt, observations(context)",
          )
          .order("id")
          .range(from, to),
      ),
      fetchAll<ConfirmationRow>((from, to) =>
        supabase
          .from("observations")
          .select("source_id, event_type, occurred_at")
          .in("event_type", Object.keys(CONFIRMATION_EVENTS))
          .order("id")
          .range(from, to),
      ),
    ]);
    return deriveBeliefStates(
      {
        claims: claims.map((row) => ({
          id: row.id,
          claimType: row.claim_type,
          status: row.status,
          statement: row.statement,
        })),
        evidence,
        links,
        confirmations,
      },
      asOf,
    );
  } catch (error) {
    console.error("[claims] belief state failed:", error);
    return null;
  }
}

/**
 * Links from a statement to a belief it doubts. RLS scopes the read. Used only to
 * lay out the page, so a failure returns none and every claim shows on its own.
 */
export async function listDoubtLinks(supabase: SupabaseClient): Promise<DoubtLink[]> {
  try {
    const rows = await fetchAll<{
      from_claim_id: string;
      to_claim_id: string;
      relation: DoubtLink["relation"];
    }>((from, to) =>
      supabase
        .from("claim_links")
        .select("from_claim_id, to_claim_id, relation")
        .neq("relation", "supports")
        .order("id")
        .range(from, to),
    );
    return rows.map((row) => ({
      fromClaimId: row.from_claim_id,
      toClaimId: row.to_claim_id,
      relation: row.relation,
    }));
  } catch (error) {
    console.error("[claims] doubt links failed:", error);
    return [];
  }
}

/**
 * Beliefs a new statement could bear on, most recently stated first. Statements
 * that exist to doubt another are evidence, not beliefs, so they are left out.
 */
export async function listPriorBeliefs(supabase: SupabaseClient): Promise<PriorBelief[]> {
  const doubting = await fetchAll<{ from_claim_id: string }>((from, to) =>
    supabase
      .from("claim_links")
      .select("from_claim_id")
      .neq("relation", "supports")
      .order("id")
      .range(from, to),
  );
  const excluded = new Set(doubting.map((row) => row.from_claim_id));
  const claims = await fetchAll<{ id: string; claim_type: ClaimType; statement: string }>((from, to) =>
    supabase
      .from("user_claims")
      .select("id, claim_type, statement")
      .in("claim_type", [...BELIEF_CLAIM_TYPES])
      .eq("status", "active")
      .order("last_stated_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return claims
    .filter((row) => !excluded.has(row.id))
    .map((row) => ({ id: row.id, claimType: row.claim_type, statement: row.statement }));
}

/**
 * Asks about newly doubted beliefs that are contested. The database allows one
 * question per belief until it has closed and reopened.
 */
export async function raiseBeliefChecks(supabase: SupabaseClient, claimIds: string[]) {
  if (claimIds.length === 0) return;
  const states = await listBeliefStates(supabase);
  for (const id of claimIds) {
    const belief = states?.get(id);
    if (belief?.state !== "contested") continue;
    const { error } = await supabase.rpc("raise_belief_check", {
      target_claim_id: id,
      episode: belief.reopenCount,
    });
    if (error) console.error("[claims] belief check failed:", error.message);
  }
}
