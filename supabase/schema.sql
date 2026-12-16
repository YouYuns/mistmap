-- Run in Supabase SQL Editor to enable MISTMAP Multiplayer Hex Turf War & Cloud Sync

CREATE TABLE IF NOT EXISTS public.mistmap_user_data (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.mistmap_user_data ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own mistmap data"
  ON public.mistmap_user_data FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own mistmap data"
  ON public.mistmap_user_data FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own mistmap data"
  ON public.mistmap_user_data FOR UPDATE USING (auth.uid() = user_id);

-- Shared Real-Time Hex Territory Table (Running-Only Turf War!)
CREATE TABLE IF NOT EXISTS public.hex_territories (
  hex_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '러너',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hex_territories ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view hex territories"
  ON public.hex_territories FOR SELECT USING (true);
CREATE POLICY "Authenticated users can capture hexes"
  ON public.hex_territories FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can overwrite hexes"
  ON public.hex_territories FOR UPDATE TO authenticated USING (true);
