-- The ideas in what the user types, so the map holds them beside their documents'.
--
-- Additive. One row per message or memory once it has been read, even when it
-- held no ideas, so anything without a row is still to be read. Kept apart from
-- `concepts`, whose rule is that every concept is grounded in a document.

CREATE TABLE public.typed_ideas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  -- Deleting what was typed takes its ideas off the map.
  message_id UUID UNIQUE REFERENCES public.messages(id) ON DELETE CASCADE,
  memory_id UUID UNIQUE REFERENCES public.memories(id) ON DELETE CASCADE,
  -- [{ key, label, surfaceForm }]
  ideas JSONB NOT NULL CHECK (jsonb_typeof(ideas) = 'array' AND pg_column_size(ideas) < 16384),
  prompt_version TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (num_nonnulls(message_id, memory_id) = 1)
);
CREATE INDEX typed_ideas_user_created_idx ON public.typed_ideas (user_id, created_at DESC);

ALTER TABLE public.typed_ideas ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own typed ideas"
ON public.typed_ideas FOR SELECT USING (auth.uid() = user_id);
-- Only for something they typed themselves: never an answer, nor another's words.
CREATE POLICY "Users can add ideas from what they typed"
ON public.typed_ideas FOR INSERT WITH CHECK (
  auth.uid() = user_id
  AND (message_id IS NULL OR EXISTS (
    SELECT 1 FROM public.messages m
    JOIN public.conversations c ON c.id = m.conversation_id
    WHERE m.id = message_id AND m.role = 'user' AND c.user_id = auth.uid()
  ))
  AND (memory_id IS NULL OR EXISTS (
    SELECT 1 FROM public.memories r WHERE r.id = memory_id AND r.user_id = auth.uid()
  ))
);
REVOKE ALL ON public.typed_ideas FROM anon;
REVOKE UPDATE, DELETE ON public.typed_ideas FROM authenticated;
