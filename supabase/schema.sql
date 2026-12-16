-- Run once in Supabase SQL Editor to enable MISTMAP Cloud Sync (Kakao & Google Login)

CREATE TABLE IF NOT EXISTS public.mistmap_user_data (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.mistmap_user_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own mistmap data"
  ON public.mistmap_user_data FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own mistmap data"
  ON public.mistmap_user_data FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own mistmap data"
  ON public.mistmap_user_data FOR UPDATE
  USING (auth.uid() = user_id);
