-- Reverses supabase/migrations/20261229120000_belief_links.sql.
--
-- Redeploy the previous application code first. Claims and evidence are kept.
-- Links, true dates and belief questions are lost. The user's
-- claim_ended / claim_reaffirmed observations stay in the append-only log.
-- Kept outside migrations/ so `supabase db push` never applies it.

SET search_path = public, extensions;

DROP TRIGGER IF EXISTS user_claims_reject_rewording ON public.user_claims;
DROP FUNCTION IF EXISTS public.reject_claim_rewording();
DROP FUNCTION IF EXISTS public.raise_belief_check(UUID, INTEGER);
DROP FUNCTION IF EXISTS public.confirm_claim_state(UUID, TEXT);
DELETE FROM public.notices WHERE kind = 'belief_check';

-- The two replaced functions, exactly as they were.
CREATE OR REPLACE FUNCTION public.record_user_claims(
  target_message_id UUID,
  candidates JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Derived from the session rather than taken as a parameter. A definer
  -- function that trusts a caller-supplied user id can be pointed at anyone.
  target_user_id UUID := auth.uid();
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
      source_message_id, char_start, char_end, excerpt, occurred_at
    )
    VALUES (
      target_user_id, resolved_claim_id, resolved_observation_id, 'originates',
      target_message_id, span_start, span_end, excerpt_text, stated_at
    )
    ON CONFLICT (claim_id, observation_id, relation) DO NOTHING;

    GET DIAGNOSTICS affected = ROW_COUNT;
    evidence_written := evidence_written + affected;
  END LOOP;

  RETURN jsonb_build_object(
    'claimsCreated', claims_created,
    'claimsReinforced', claims_reinforced,
    'evidenceWritten', evidence_written
  );
END;
$$;

DROP FUNCTION IF EXISTS public.record_claims_for_user(UUID, UUID, JSONB);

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

DROP TABLE IF EXISTS public.claim_links;
ALTER TABLE public.claim_evidence
  DROP COLUMN IF EXISTS true_from,
  DROP COLUMN IF EXISTS true_to,
  DROP COLUMN IF EXISTS true_time_text;
COMMENT ON COLUMN public.claim_evidence.occurred_at IS NULL;
COMMENT ON COLUMN public.claim_evidence.created_at IS NULL;
COMMENT ON COLUMN public.user_claims.valid_from IS NULL;
