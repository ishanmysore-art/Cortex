-- Folders: documents added together, read together, and synthesised together.
--
-- Additive. Existing documents keep folder_id NULL and behave as before.

CREATE TABLE public.folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),

  -- adding   files are still being sent
  -- waiting  everything is here; synthesise once it has all been read
  -- working  a worker is synthesising, since working_since
  status TEXT NOT NULL DEFAULT 'adding'
    CHECK (status IN ('adding', 'waiting', 'working', 'ready', 'failed')),
  working_since TIMESTAMPTZ,

  -- Derived entirely from the folder's documents, and thrown away when one goes.
  synthesis JSONB,
  synthesized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Lets a document's folder be checked to belong to the document's owner.
  UNIQUE (id, user_id)
);
CREATE INDEX folders_user_created_idx ON public.folders (user_id, created_at DESC);
CREATE INDEX folders_unfinished_idx ON public.folders (created_at) WHERE status IN ('waiting', 'working');

ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own folders"
ON public.folders FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create their own folders"
ON public.folders FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own folders"
ON public.folders FOR DELETE USING (auth.uid() = user_id);

-- Status and synthesis belong to the worker, as with documents.
REVOKE INSERT, UPDATE ON public.folders FROM anon, authenticated;
GRANT INSERT (user_id, name) ON public.folders TO authenticated;

ALTER TABLE public.documents
  ADD COLUMN folder_id UUID,
  ADD CONSTRAINT documents_folder_fkey FOREIGN KEY (folder_id, user_id)
    REFERENCES public.folders (id, user_id) ON DELETE SET NULL (folder_id);
CREATE INDEX documents_folder_idx ON public.documents (folder_id) WHERE folder_id IS NOT NULL;

-- What one document says, with the quotes that show it. Kept so that adding or
-- removing a file does not mean reading the whole folder again.
CREATE TABLE public.document_digests (
  document_id UUID PRIMARY KEY REFERENCES public.documents(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  digest JSONB NOT NULL,
  model TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX document_digests_user_idx ON public.document_digests (user_id);
ALTER TABLE public.document_digests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own document digests"
ON public.document_digests FOR SELECT USING (auth.uid() = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.document_digests FROM anon, authenticated;

-- Deleting a document must not leave its words behind in a synthesis. Setting
-- 'waiting' also makes a synthesis already under way discard its result.
CREATE FUNCTION public.reset_folder_synthesis()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.folders
  SET synthesis = NULL,
      synthesized_at = NULL,
      working_since = NULL,
      status = CASE WHEN status = 'adding' THEN 'adding' ELSE 'waiting' END
  WHERE id = OLD.folder_id;
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reset_folder_synthesis() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER documents_reset_folder_synthesis
AFTER DELETE ON public.documents
FOR EACH ROW WHEN (OLD.folder_id IS NOT NULL)
EXECUTE FUNCTION public.reset_folder_synthesis();

-- Which ideas each document in a folder mentions. One JSON value, because a
-- large folder has more rows than an API read returns. Runs as the caller, so
-- row-level security decides what is visible.
CREATE FUNCTION public.folder_ideas(target_folder_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'documentId', dc.document_id,
    'conceptId', dc.concept_id,
    'label', dc.label,
    'mentions', dc.mention_count
  ) ORDER BY dc.mention_count DESC, dc.label), '[]'::jsonb)
  FROM public.document_concepts dc
  JOIN public.documents d ON d.id = dc.document_id
  WHERE d.folder_id = target_folder_id;
$$;
REVOKE EXECUTE ON FUNCTION public.folder_ideas(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.folder_ideas(UUID) TO authenticated;

-- Uploads go from 10 to 60 a minute, so a folder is not refused part way.
-- Otherwise unchanged. CREATE OR REPLACE keeps the existing grants.
CREATE OR REPLACE FUNCTION public.consume_rate_limit(operation_name TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_user_id UUID := auth.uid();
  request_limit INTEGER;
  accepted BOOLEAN := FALSE;
BEGIN
  IF current_user_id IS NULL THEN
    RETURN FALSE;
  END IF;

  request_limit := CASE operation_name
    WHEN 'ask' THEN 30
    WHEN 'search' THEN 60
    WHEN 'upload' THEN 60
    WHEN 'memory' THEN 30
    WHEN 'synthesize' THEN 10
    ELSE 0
  END;

  IF request_limit = 0 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.rate_limit_buckets (user_id, operation, window_started_at, request_count)
  VALUES (current_user_id, operation_name, NOW(), 1)
  ON CONFLICT (user_id, operation) DO UPDATE
    SET window_started_at = CASE
          WHEN public.rate_limit_buckets.window_started_at <= NOW() - INTERVAL '1 minute' THEN NOW()
          ELSE public.rate_limit_buckets.window_started_at
        END,
        request_count = CASE
          WHEN public.rate_limit_buckets.window_started_at <= NOW() - INTERVAL '1 minute' THEN 1
          ELSE public.rate_limit_buckets.request_count + 1
        END
    WHERE public.rate_limit_buckets.window_started_at <= NOW() - INTERVAL '1 minute'
       OR public.rate_limit_buckets.request_count < request_limit
  RETURNING TRUE INTO accepted;

  RETURN COALESCE(accepted, FALSE);
END;
$$;
