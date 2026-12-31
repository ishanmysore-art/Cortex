import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BELIEF_CLAIM_TYPES,
  CONFIRMATION_EVENTS,
  deriveBeliefStates,
  type BeliefState,
  type ConfirmationRow,
} from "@/lib/claims/belief-state";
import type { DoubtLink } from "@/lib/claims/doubts";
import { statedReason, type HistoryRows, type Thread } from "@/lib/claims/history";
import type { PriorBelief } from "@/lib/claims/linker";
import {
  doubtingClaimIds,
  isDoubt,
  type ClaimEvidenceRecord,
  type ClaimLinkRelation,
  type ClaimStatus,
  type ClaimType,
  type UserClaim,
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
 * Everything the user's beliefs and their history are derived from. RLS scopes
 * every read. Throws rather than return part of it.
 */
export async function loadHistoryRows(supabase: SupabaseClient): Promise<HistoryRows> {
  const [claims, evidence, links, confirmations] = await Promise.all([
    fetchAll<{ id: string; claim_type: ClaimType; status: string; statement: string; asserted_by: "user" | "cortex" }>((from, to) =>
      supabase.from("user_claims").select("id, claim_type, status, statement, asserted_by").order("id").range(from, to),
    ),
    fetchAll<HistoryRows["evidence"][number]>((from, to) =>
      supabase
        .from("claim_evidence")
        .select("claim_id, observation_id, occurred_at, true_time_text, excerpt, source_message_id, observations(context)")
        .order("id")
        .range(from, to),
    ),
    fetchAll<HistoryRows["links"][number]>((from, to) =>
      supabase
        .from("claim_links")
        .select(
          "from_claim_id, to_claim_id, relation, observation_id, occurred_at, excerpt, action_excerpt, source_message_id, observations(context)",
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
  return {
    claims: claims.map((row) => ({
      id: row.id,
      claimType: row.claim_type,
      status: row.status,
      statement: row.statement,
      assertedBy: row.asserted_by,
    })),
    evidence,
    links,
    confirmations,
  };
}

/**
 * Derives the state of each of the signed-in user's beliefs. On failure returns
 * null rather than a guess.
 */
export async function listBeliefStates(
  supabase: SupabaseClient,
  asOf: string = new Date().toISOString(),
): Promise<Map<string, BeliefState> | null> {
  try {
    return deriveBeliefStates(await loadHistoryRows(supabase), asOf);
  } catch (error) {
    console.error("[claims] belief state failed:", error);
    return null;
  }
}

/** The reasons the user gave, by message. Missing ones are simply not shown. */
export async function loadStatedReasons(supabase: SupabaseClient, threads: Thread[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      threads.flatMap((thread) =>
        thread.steps.flatMap((step) => (step.messageId && step.kind !== "first" && step.kind !== "again" ? [step.messageId] : [])),
      ),
    ),
  ];
  const reasons = new Map<string, string>();
  // In batches, because the ids travel in the address of the request.
  for (let n = 0; n < ids.length; n += 100) {
    const { data, error } = await supabase.from("messages").select("id, content").in("id", ids.slice(n, n + 100));
    if (error) console.error("[claims] reasons lookup failed:", error.message);
    for (const row of (data ?? []) as Array<{ id: string; content: string }>) {
      const reason = statedReason(row.content);
      if (reason) reasons.set(row.id, reason);
    }
  }
  return reasons;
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
      relation: ClaimLinkRelation;
    }>((from, to) =>
      supabase
        .from("claim_links")
        .select("from_claim_id, to_claim_id, relation")
        .order("id")
        .range(from, to),
    );
    const doubting = doubtingClaimIds(rows);
    return rows.flatMap((row) =>
      isDoubt(row.relation) && doubting.has(row.from_claim_id)
        ? [{ fromClaimId: row.from_claim_id, toClaimId: row.to_claim_id, relation: row.relation }]
        : [],
    );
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
  const excluded = doubtingClaimIds(
    await fetchAll<{ from_claim_id: string; relation: ClaimLinkRelation }>((from, to) =>
      supabase.from("claim_links").select("from_claim_id, relation").order("id").range(from, to),
    ),
  );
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
