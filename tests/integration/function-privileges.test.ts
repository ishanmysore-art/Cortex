/**
 * Who may call each privileged function, under Supabase's real default grants.
 *
 * SECURITY DEFINER functions bypass row-level security, so each must be listed
 * here on purpose. A new one fails this test until someone decides.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

/** Take the owner from the session. */
const SIGNED_IN = [
  "close_user_claim",
  "confirm_claim_state",
  "consume_rate_limit",
  "mark_my_notices_surfaced",
  "prune_orphan_concepts",
  "raise_belief_check",
  "record_user_claims",
  "refresh_my_inferences",
  "refresh_my_knowledge_states",
  "refresh_my_notices",
  "respond_to_notice",
  "sync_memory_claim",
];
/** Trust the id they are given, or act across users. */
const SERVICE_ONLY = [
  "claim_ingestion_jobs",
  "detect_notices",
  "infer_sustained_interest",
  "rebuild_concept_projections",
  "rebuild_knowledge_states",
  "reclaim_stale_ingestion_jobs",
  "record_claims_for_user",
  "sync_document_concepts",
];

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
}, 120_000);
afterAll(() => db?.close());

const callableBy = async (role: string) =>
  (
    await db.sql.query<{ name: string }>(
      `SELECT DISTINCT p.proname AS name
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege($1, p.oid, 'EXECUTE')
       ORDER BY 1`,
      [role],
    )
  ).rows.map((row) => row.name);

it("lets nobody call a privileged function without signing in", async () => {
  expect(await callableBy("anon")).toEqual([]);
});

it("lets signed-in users call only the functions scoped to their session", async () => {
  expect(await callableBy("authenticated")).toEqual(SIGNED_IN);
});

it("keeps every function the background worker needs available to it", async () => {
  expect(await callableBy("service_role")).toEqual(expect.arrayContaining(SERVICE_ONLY));
});
