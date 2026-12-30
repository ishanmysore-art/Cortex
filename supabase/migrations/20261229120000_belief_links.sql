-- Claim-to-claim links, and the inputs a belief's state is derived from.
--
-- New evidence can now cast doubt on a claim without overwriting or closing it.
-- A belief's state (active, contested, dormant, closed) is deliberately NOT
-- stored: it depends on today's date, so a column would go stale. It is computed
-- by lib/claims/belief-state.ts from the rows below. `user_claims.status` keeps
-- its meaning: what the user chose to archive or retract.
--
-- Additive: no existing row is changed. Apply before deploying the code that
-- uses it. Reverse with supabase/rollbacks/20261229120000_belief_links.sql.

SET search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- When something was true, as opposed to when it was said or recorded
-- ---------------------------------------------------------------------------

-- "I work at Google" said on March 10 does not mean it began on March 10.
-- `user_claims.valid_from` remains the date something was first SAID.
ALTER TABLE public.claim_evidence
  ADD COLUMN true_from DATE,
  ADD COLUMN true_to DATE,
  ADD COLUMN true_time_text TEXT
    CHECK (true_time_text IS NULL OR char_length(true_time_text) BETWEEN 1 AND 200);

COMMENT ON COLUMN public.claim_evidence.occurred_at IS 'When the user said it.';
COMMENT ON COLUMN public.claim_evidence.created_at IS 'When Cortex recorded it.';
COMMENT ON COLUMN public.claim_evidence.true_from IS
  'When it became true, only if the user gave a complete date. NULL means unknown.';
COMMENT ON COLUMN public.claim_evidence.true_time_text IS
  'The user''s own words for when it was true, such as "since summer".';
COMMENT ON COLUMN public.user_claims.valid_from IS
  'When the user first said this. NOT when it became true; see claim_evidence.true_from.';

-- ---------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------

-- Separate from `claim_evidence`, whose rows raise `evidence_count` and keep a
-- claim alive: evidence AGAINST a claim must never prop it up.
CREATE TABLE public.claim_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- The newer statement, and the belief it bears on.
  from_claim_id UUID NOT NULL REFERENCES public.user_claims(id) ON DELETE CASCADE,
  to_claim_id UUID NOT NULL REFERENCES public.user_claims(id) ON DELETE CASCADE,
  relation TEXT NOT NULL CHECK (relation IN ('supports', 'casts_doubt_on', 'contradicts')),

  -- Cascades for the same reason claim_evidence does: erasure is a right.
  observation_id UUID NOT NULL REFERENCES public.observations(id) ON DELETE CASCADE,
  source_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  char_start INTEGER NOT NULL CHECK (char_start >= 0),
  char_end INTEGER NOT NULL,
  excerpt TEXT NOT NULL CHECK (char_length(excerpt) BETWEEN 1 AND 2000),
  -- The user's words for something already done about it ("I told my PI ...").
  action_excerpt TEXT CHECK (action_excerpt IS NULL OR char_length(action_excerpt) BETWEEN 1 AND 2000),

  occurred_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT claim_links_not_self CHECK (from_claim_id <> to_claim_id),
  CONSTRAINT claim_links_span_valid CHECK (char_end > char_start),
  UNIQUE (from_claim_id, to_claim_id, relation, observation_id)
);

CREATE INDEX claim_links_to_idx ON public.claim_links (to_claim_id, occurred_at DESC);
CREATE INDEX claim_links_user_idx ON public.claim_links (user_id);
CREATE INDEX claim_links_observation_idx ON public.claim_links (observation_id);

ALTER TABLE public.claim_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own claim links"
ON public.claim_links FOR SELECT USING (auth.uid() = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.claim_links FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.claim_links FROM anon;

COMMENT ON TABLE public.claim_links IS
  'How one statement bears on an earlier one, with the words that show it. Never changes either claim.';
COMMENT ON COLUMN public.claim_links.occurred_at IS 'When the user said it.';
COMMENT ON COLUMN public.claim_links.created_at IS 'When Cortex recorded the link.';

-- ---------------------------------------------------------------------------
-- What a claim says never changes
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reject_claim_rewording()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'user_claims wording, type and author are immutable'
    USING ERRCODE = 'restrict_violation';
END;
$$;

-- Binds the service role too, which RLS does not.
CREATE TRIGGER user_claims_reject_rewording
BEFORE UPDATE ON public.user_claims
FOR EACH ROW
WHEN ((OLD.user_id, OLD.claim_type, OLD.asserted_by, OLD.statement, OLD.canonical_key)
      IS DISTINCT FROM
      (NEW.user_id, NEW.claim_type, NEW.asserted_by, NEW.statement, NEW.canonical_key))
EXECUTE FUNCTION public.reject_claim_rewording();

-- ---------------------------------------------------------------------------
-- Recording: as before, plus links and true time
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_claims_for_user(
  target_user_id UUID,
  target_message_id UUID,
  candidates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  candidate JSONB;
  message_content TEXT;
  stated_at TIMESTAMPTZ;
  conversation UUID;
  resolved_observation_id UUID;
  resolved_claim_id UUID;
  span_start INTEGER;
  span_end INTEGER;
  excerpt_text TEXT;
  canonical TEXT;
  claims_created INTEGER := 0;
  claims_reinforced INTEGER := 0;
  evidence_written INTEGER := 0;
  affected INTEGER;
  link JSONB;
  link_target UUID;
  links_written INTEGER := 0;
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT m.content, m.created_at, m.conversation_id
  INTO message_content, stated_at, conversation
  FROM public.messages m
  JOIN public.conversations c ON c.id = m.conversation_id
  WHERE m.id = target_message_id
    AND c.user_id = target_user_id
    AND m.role = 'user';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message % is not a user message belonging to %',
      target_message_id, target_user_id;
  END IF;

  IF candidates IS NULL OR jsonb_typeof(candidates) <> 'array' THEN
    RAISE EXCEPTION 'candidates must be a JSON array';
  END IF;

  FOR candidate IN SELECT * FROM jsonb_array_elements(candidates)
  LOOP
    span_start := (candidate->>'charStart')::INTEGER;
    span_end := (candidate->>'charEnd')::INTEGER;
    excerpt_text := candidate->>'excerpt';
    canonical := candidate->>'canonicalKey';

    IF span_start IS NULL OR span_end IS NULL OR span_end <= span_start THEN
      RAISE EXCEPTION 'Claim candidate has an invalid span';
    END IF;

    -- The grounding guarantee, restated in SQL: the user's own words must be
    -- exactly where the candidate says they are.
    IF substring(message_content FROM span_start + 1 FOR span_end - span_start)
       IS DISTINCT FROM excerpt_text THEN
      RAISE EXCEPTION 'Claim excerpt does not match message % at [%, %]',
        target_message_id, span_start, span_end;
    END IF;

    IF candidate->>'trueTimeText' IS NOT NULL
       AND position(candidate->>'trueTimeText' IN message_content) = 0 THEN
      RAISE EXCEPTION 'Claim true-time text is not in message %', target_message_id;
    END IF;

    -- The immutable record that the user said this. Written before the claim so
    -- the claim always has evidence available within the transaction.
    INSERT INTO public.observations (
      user_id, event_type, event_category, actor, source_type, source_id,
      occurred_at, context, payload, dedupe_key
    )
    VALUES (
      target_user_id, 'claim_stated', 'explicit_signal', 'user', 'message',
      target_message_id, stated_at,
      jsonb_build_object('conversationId', conversation, 'messageId', target_message_id),
      jsonb_build_object(
        'claimType', candidate->>'claimType',
        'canonicalKey', canonical,
        'statement', candidate->>'statement',
        'excerpt', excerpt_text,
        'charStart', span_start,
        'charEnd', span_end
      ),
      'claim_stated:' || target_message_id::TEXT || ':' || left(md5(canonical), 32)
    )
    ON CONFLICT (user_id, dedupe_key) DO NOTHING
    RETURNING id INTO resolved_observation_id;

    IF resolved_observation_id IS NULL THEN
      SELECT o.id INTO resolved_observation_id
      FROM public.observations o
      WHERE o.user_id = target_user_id
        AND o.dedupe_key =
          'claim_stated:' || target_message_id::TEXT || ':' || left(md5(canonical), 32);
    END IF;

    SELECT c.id INTO resolved_claim_id
    FROM public.user_claims c
    WHERE c.user_id = target_user_id
      AND c.claim_type = candidate->>'claimType'
      AND c.canonical_key = canonical;

    IF resolved_claim_id IS NULL THEN
      INSERT INTO public.user_claims (
        user_id, claim_type, asserted_by, statement, canonical_key,
        statement_embedding, embedding_model,
        valid_from, first_stated_at, last_stated_at
      )
      VALUES (
        target_user_id,
        candidate->>'claimType',
        'user',
        candidate->>'statement',
        canonical,
        public.jsonb_to_vector(candidate->'embedding'),
        candidate->>'embeddingModel',
        stated_at, stated_at, stated_at
      )
      RETURNING id INTO resolved_claim_id;
      claims_created := claims_created + 1;
    ELSE
      -- Saying it again is more evidence, not a new claim and not a rewrite.
      UPDATE public.user_claims
      SET last_stated_at = GREATEST(last_stated_at, stated_at),
          first_stated_at = LEAST(first_stated_at, stated_at),
          valid_from = LEAST(valid_from, stated_at),
          statement_embedding = COALESCE(statement_embedding, public.jsonb_to_vector(candidate->'embedding')),
          embedding_model = COALESCE(embedding_model, candidate->>'embeddingModel')
      WHERE id = resolved_claim_id;
      claims_reinforced := claims_reinforced + 1;
    END IF;

    INSERT INTO public.claim_evidence (
      user_id, claim_id, observation_id, relation,
      source_message_id, char_start, char_end, excerpt, occurred_at,
      true_from, true_to, true_time_text
    )
    VALUES (
      target_user_id, resolved_claim_id, resolved_observation_id, 'originates',
      target_message_id, span_start, span_end, excerpt_text, stated_at,
      (candidate->>'trueFrom')::DATE, (candidate->>'trueTo')::DATE, candidate->>'trueTimeText'
    )
    ON CONFLICT (claim_id, observation_id, relation) DO NOTHING;

    GET DIAGNOSTICS affected = ROW_COUNT;
    evidence_written := evidence_written + affected;

    -- Links to beliefs stated earlier. Written with the claim, so doubt can
    -- never be recorded without the words that justify it.
    FOR link IN SELECT * FROM jsonb_array_elements(COALESCE(candidate->'links', '[]'::jsonb))
    LOOP
      IF substring(message_content FROM (link->>'charStart')::INTEGER + 1
                   FOR (link->>'charEnd')::INTEGER - (link->>'charStart')::INTEGER)
         IS DISTINCT FROM link->>'excerpt' THEN
        RAISE EXCEPTION 'Link excerpt does not match message %', target_message_id;
      END IF;
      IF link->>'actionExcerpt' IS NOT NULL
         AND position(link->>'actionExcerpt' IN message_content) = 0 THEN
        RAISE EXCEPTION 'Link action excerpt is not in message %', target_message_id;
      END IF;

      -- Skipped rather than raised when absent: the user may have erased the
      -- target since, and another user's claim must look the same as no claim.
      SELECT c.id INTO link_target
      FROM public.user_claims c
      WHERE c.id = (link->>'targetClaimId')::UUID
        AND c.user_id = target_user_id
        AND c.id <> resolved_claim_id;
      CONTINUE WHEN link_target IS NULL;

      INSERT INTO public.claim_links (
        user_id, from_claim_id, to_claim_id, relation, observation_id,
        source_message_id, char_start, char_end, excerpt, action_excerpt, occurred_at
      )
      VALUES (
        target_user_id, resolved_claim_id, link_target, link->>'relation', resolved_observation_id,
        target_message_id, (link->>'charStart')::INTEGER, (link->>'charEnd')::INTEGER,
        link->>'excerpt', link->>'actionExcerpt', stated_at
      )
      ON CONFLICT (from_claim_id, to_claim_id, relation, observation_id) DO NOTHING;
      GET DIAGNOSTICS affected = ROW_COUNT;
      links_written := links_written + affected;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'claimsCreated', claims_created,
    'claimsReinforced', claims_reinforced,
    'evidenceWritten', evidence_written,
    'linksWritten', links_written
  );
END;
$$;

-- Trusts the user id it is given, so only the service role may call it (the
-- backfill). Named roles are revoked too: Supabase grants EXECUTE on new
-- functions to them directly, which revoking from PUBLIC does not undo.
REVOKE ALL ON FUNCTION public.record_claims_for_user(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_claims_for_user(UUID, UUID, JSONB) TO service_role;

/** Records for the signed-in user. The owner comes from the session. */
CREATE OR REPLACE FUNCTION public.record_user_claims(
  target_message_id UUID,
  candidates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  RETURN public.record_claims_for_user(auth.uid(), target_message_id, candidates);
END;
$$;

-- ---------------------------------------------------------------------------
-- The user's own word on whether a belief still holds
-- ---------------------------------------------------------------------------

/**
 * Records that a belief ended, or still holds.
 *
 * Only logs what the user said; the claim row is untouched. Distinct from
 * retracting, which says Cortex was wrong to hold it and, for an inference,
 * refuses it permanently. Something that was true and ended may come back.
 */
CREATE OR REPLACE FUNCTION public.confirm_claim_state(
  target_claim_id UUID,
  new_state TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  updated INTEGER;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF new_state IS NULL OR new_state NOT IN ('ended', 'still_holds') THEN
    RAISE EXCEPTION 'Unsupported claim state %', new_state;
  END IF;

  INSERT INTO public.observations (
    user_id, event_type, event_category, actor, source_type, source_id,
    occurred_at, context, payload
  )
  SELECT current_user_id,
         CASE new_state WHEN 'ended' THEN 'claim_ended' ELSE 'claim_reaffirmed' END,
         'explicit_signal', 'user', 'claim', c.id, NOW(), '{}'::jsonb,
         jsonb_build_object('claimType', c.claim_type, 'canonicalKey', left(c.canonical_key, 500))
  FROM public.user_claims c
  WHERE c.id = target_claim_id AND c.user_id = current_user_id;
  GET DIAGNOSTICS updated = ROW_COUNT;

  RETURN jsonb_build_object('updated', updated);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_claim_state(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_claim_state(UUID, TEXT) TO authenticated;

/**
 * Asks one neutral question about a contested belief.
 *
 * Stores the user's own words and the belief; the page phrases the question
 * from them (lib/notices/question.ts), so a client cannot choose the text. The unique key on notices is what stops it being asked again: `episode`
 * is how many times the belief has closed and reopened, and nothing else can
 * bring the question back.
 */
CREATE OR REPLACE FUNCTION public.raise_belief_check(
  target_claim_id UUID,
  episode INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  belief RECORD;
  raised INTEGER;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT c.id, c.claim_type, c.canonical_key, c.statement, l.excerpt
  INTO belief
  FROM public.user_claims c
  JOIN public.claim_links l ON l.to_claim_id = c.id
  WHERE c.id = target_claim_id
    AND c.user_id = current_user_id
    AND l.relation IN ('casts_doubt_on', 'contradicts')
  ORDER BY l.occurred_at DESC, l.id
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('raised', 0);
  END IF;

  INSERT INTO public.notices (user_id, kind, subject_key, payload, confidence_method)
  VALUES (
    current_user_id,
    'belief_check',
    'belief_check:' || belief.claim_type || ':' || md5(belief.canonical_key)
      || ':' || GREATEST(COALESCE(episode, 0), 0)::TEXT,
    jsonb_build_object('claimId', belief.id, 'statement', belief.statement),
    format('You said "%s".', rtrim(left(belief.excerpt, 300), '. '))
  )
  ON CONFLICT (user_id, kind, subject_key) DO NOTHING;
  GET DIAGNOSTICS raised = ROW_COUNT;

  RETURN jsonb_build_object('raised', raised);
END;
$$;

REVOKE ALL ON FUNCTION public.raise_belief_check(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.raise_belief_check(UUID, INTEGER) TO authenticated;

-- ---------------------------------------------------------------------------
-- Inference: a negation is no longer counted as support
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.infer_sustained_interest(
  target_user_id UUID,
  min_claims INTEGER DEFAULT 3,
  min_span_days INTEGER DEFAULT 14
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rule CONSTANT TEXT := 'sustained_interest_v1';
  candidate RECORD;
  existing RECORD;
  resolved_claim_id UUID;
  statement_text TEXT;
  canonical TEXT;
  method TEXT;
  score NUMERIC;
  created INTEGER := 0;
  reactivated INTEGER := 0;
  refreshed INTEGER := 0;
  skipped_rejected INTEGER := 0;
  evidence_written INTEGER := 0;
  affected INTEGER;
BEGIN
  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  min_claims := GREATEST(min_claims, 2);

  FOR candidate IN
    WITH links AS (
      SELECT DISTINCT
        con.id AS concept_id,
        con.label,
        con.canonical_key AS concept_key,
        uc.id AS claim_id,
        ce.observation_id,
        ce.occurred_at,
        o.context->>'messageId' AS message_id,
        o.context->>'conversationId' AS conversation_id,
        (ce.occurred_at AT TIME ZONE 'UTC')::DATE AS stated_on
      FROM public.user_claims uc
      JOIN public.claim_evidence ce ON ce.claim_id = uc.id
      JOIN public.observations o ON o.id = ce.observation_id
      JOIN public.concepts con ON con.user_id = uc.user_id
      WHERE uc.user_id = target_user_id
        AND uc.asserted_by = 'user'
        AND uc.status = 'active'
        AND uc.claim_type IN ('interest', 'goal', 'open_question')
        AND o.event_type = 'claim_stated'
        -- A statement that doubts or ends something is not support for it.
        AND NOT EXISTS (
          SELECT 1 FROM public.claim_links l
          WHERE l.from_claim_id = uc.id
            AND l.relation IN ('casts_doubt_on', 'contradicts')
        )
        AND uc.canonical_key !~ '(^| )(done with|finished with|no longer|not sure|not interested|lost interest|stopped|quit|quitting|gave up|giving up|dont want|do not want|doesnt want|does not want)( |$)'
        AND (
          -- The claim names the concept by its canonical label...
          (' ' || uc.canonical_key || ' ') LIKE ('% ' || con.canonical_key || ' %')
          -- ...or by a form the user's own documents used for it, which is how
          -- "ADHD" reaches a concept labelled with the expanded name.
          OR EXISTS (
            SELECT 1
            FROM public.concept_mentions m
            WHERE m.concept_id = con.id
              AND char_length(
                trim(regexp_replace(lower(m.surface_form), '[^a-z0-9]+', ' ', 'g'))
              ) >= 3
              AND (' ' || uc.canonical_key || ' ') LIKE
                  ('% ' || trim(regexp_replace(lower(m.surface_form), '[^a-z0-9]+', ' ', 'g')) || ' %')
          )
        )
    ),
    contradicted AS (
      -- Any retracted claim naming the concept, or an active claim carrying an
      -- explicit reversal, disqualifies it. Cortex never overrides the user.
      SELECT DISTINCT con.id AS concept_id
      FROM public.user_claims uc
      JOIN public.concepts con ON con.user_id = uc.user_id
      WHERE uc.user_id = target_user_id
        AND uc.asserted_by = 'user'
        AND (' ' || uc.canonical_key || ' ') LIKE ('% ' || con.canonical_key || ' %')
        AND (
          uc.status = 'retracted'
          OR uc.canonical_key ~ '(^| )(no longer|not interested|stopped|gave up|moved away|dont want|do not want)( |$)'
        )
    )
    SELECT
      l.concept_id,
      l.label,
      l.concept_key,
      COUNT(DISTINCT l.claim_id) AS claim_count,
      COUNT(DISTINCT l.conversation_id) AS conversation_count,
      MIN(l.occurred_at) AS first_at,
      MAX(l.occurred_at) AS last_at,
      EXTRACT(DAY FROM MAX(l.occurred_at) - MIN(l.occurred_at))::INTEGER AS span_days,
      array_agg(DISTINCT l.observation_id) AS observation_ids
    FROM links l
    WHERE l.concept_id NOT IN (SELECT concept_id FROM contradicted)
    GROUP BY l.concept_id, l.label, l.concept_key
    HAVING COUNT(DISTINCT l.claim_id) >= min_claims
       -- Independence: distinct messages, conversations, and days. Several
       -- claims pulled from one message are one occasion, not three.
       AND COUNT(DISTINCT l.message_id) >= min_claims
       AND COUNT(DISTINCT l.conversation_id) >= min_claims
       AND COUNT(DISTINCT l.stated_on) >= min_claims
       AND MAX(l.occurred_at) - MIN(l.occurred_at) >= make_interval(days => min_span_days)
  LOOP
    canonical := left('sustained interest in ' || candidate.concept_key, 500);

    -- A standing refusal outranks any amount of fresh evidence.
    IF EXISTS (
      SELECT 1 FROM public.claim_rejections r
      WHERE r.user_id = target_user_id
        AND r.claim_type = 'sustained_interest'
        AND r.canonical_key = canonical
    ) THEN
      skipped_rejected := skipped_rejected + 1;
      CONTINUE;
    END IF;

    statement_text := left(
      format('User has repeatedly said they are working on or trying to understand %s.',
             candidate.label),
      500
    );

    -- Confidence is a published function of the evidence counts, not a model
    -- output, and is capped below certainty because this is an inference.
    score := LEAST(0.9, 0.5 + 0.1 * (candidate.claim_count - min_claims));

    method := format(
      '%s independent explicit claims naming "%s" across %s conversations over %s days (%s to %s); no contradicting claim',
      candidate.claim_count,
      candidate.label,
      candidate.conversation_count,
      candidate.span_days,
      to_char(candidate.first_at AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
      to_char(candidate.last_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
    );

    SELECT c.id, c.status INTO existing
    FROM public.user_claims c
    WHERE c.user_id = target_user_id
      AND c.claim_type = 'sustained_interest'
      AND c.canonical_key = canonical;

    IF NOT FOUND THEN
      INSERT INTO public.user_claims (
        user_id, claim_type, asserted_by, statement, canonical_key,
        status, confidence, confidence_method, inference_rule, inference_min_evidence,
        valid_from, first_stated_at, last_stated_at
      )
      VALUES (
        target_user_id, 'sustained_interest', 'cortex', statement_text, canonical,
        'active', score, method, rule, min_claims,
        candidate.first_at, candidate.first_at, candidate.last_at
      )
      RETURNING id INTO resolved_claim_id;
      created := created + 1;
    ELSE
      resolved_claim_id := existing.id;
      -- A user-closed claim stays closed; only a system withdrawal reactivates.
      IF existing.status = 'unsupported' THEN
        UPDATE public.user_claims
        SET status = 'active', valid_to = NULL,
            confidence = score, confidence_method = method,
            last_stated_at = candidate.last_at
        WHERE id = resolved_claim_id;
        reactivated := reactivated + 1;
      ELSIF existing.status = 'active' THEN
        UPDATE public.user_claims
        SET confidence = score, confidence_method = method,
            last_stated_at = GREATEST(last_stated_at, candidate.last_at)
        WHERE id = resolved_claim_id;
        refreshed := refreshed + 1;
      ELSE
        CONTINUE;
      END IF;
    END IF;

    INSERT INTO public.claim_evidence (
      user_id, claim_id, observation_id, relation, occurred_at
    )
    SELECT target_user_id, resolved_claim_id, o.id, 'supports', o.occurred_at
    FROM public.observations o
    WHERE o.id = ANY (candidate.observation_ids)
    ON CONFLICT (claim_id, observation_id, relation) DO NOTHING;

    GET DIAGNOSTICS affected = ROW_COUNT;
    evidence_written := evidence_written + affected;
  END LOOP;

  RETURN jsonb_build_object(
    'rule', rule,
    'claimsCreated', created,
    'claimsReactivated', reactivated,
    'claimsRefreshed', refreshed,
    'skippedRejected', skipped_rejected,
    'evidenceWritten', evidence_written
  );
END;
$$;
