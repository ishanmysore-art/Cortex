-- Two more ways a statement can bear on an earlier one.
--
--   revises  the user now holds a different view in its place
--   settles  the user became sure of something tentative, or answered a question
--
-- Until now a new view could only count against an old one, so a change of mind
-- looked like a doubt. Like the other links, these never change either claim.
--
-- Additive: no existing row is changed. Apply before deploying the code that
-- uses it. Reverse with supabase/rollbacks/20270101100000_belief_changes.sql.

SET search_path = public;

ALTER TABLE public.claim_links DROP CONSTRAINT claim_links_relation_check;
ALTER TABLE public.claim_links ADD CONSTRAINT claim_links_relation_check
  CHECK (relation IN ('supports', 'casts_doubt_on', 'contradicts', 'revises', 'settles'));

COMMENT ON COLUMN public.claim_links.relation IS
  'supports, casts_doubt_on, contradicts: evidence for or against the earlier claim. revises, settles: the newer claim takes its place.';
