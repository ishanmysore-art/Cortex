-- Closes privileged functions that were open to everyone.
--
-- Earlier migrations ran REVOKE ALL ... FROM PUBLIC. Supabase also grants EXECUTE
-- on every new function directly to `anon` and `authenticated`, and revoking from
-- PUBLIC leaves those grants in place. These functions bypass row-level security,
-- so anyone holding the public key could call them.
--
-- Changes permissions only: no data, and no function bodies. Independent of the
-- belief_links migration, so it can be applied on its own.

-- Trust the user id they are given, or act across users: background worker only.
REVOKE EXECUTE ON FUNCTION public.claim_ingestion_jobs(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reclaim_stale_ingestion_jobs(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_document_concepts(UUID, UUID, JSONB, DOUBLE PRECISION) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rebuild_concept_projections(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.rebuild_knowledge_states(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.infer_sustained_interest(UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.detect_notices(UUID, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;

-- Take the owner from the session: signed-in users keep them, anonymous callers
-- do not. `sync_memory_claim` skips its ownership check when there is no session.
REVOKE EXECUTE ON FUNCTION public.close_user_claim(UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.consume_rate_limit(TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_my_notices_surfaced() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.prune_orphan_concepts() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_user_claims(UUID, JSONB) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.refresh_my_inferences() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.refresh_my_knowledge_states() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.refresh_my_notices() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_notice(UUID, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.sync_memory_claim(UUID) FROM PUBLIC, anon;
