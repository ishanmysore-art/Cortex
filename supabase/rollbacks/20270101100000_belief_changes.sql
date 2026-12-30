-- Reverses supabase/migrations/20270101100000_belief_changes.sql.
--
-- Redeploy the previous application code first. Every statement and its evidence
-- is kept; what is lost is which statement took the place of which.
-- Kept outside migrations/ so `supabase db push` never applies it.

SET search_path = public;

DELETE FROM public.claim_links WHERE relation IN ('revises', 'settles');
ALTER TABLE public.claim_links DROP CONSTRAINT claim_links_relation_check;
ALTER TABLE public.claim_links ADD CONSTRAINT claim_links_relation_check
  CHECK (relation IN ('supports', 'casts_doubt_on', 'contradicts'));
