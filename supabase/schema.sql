-- Run in Supabase SQL Editor to enable MISTMAP v2.0 Polygon Turf War & Weekly League Sync

CREATE TABLE IF NOT EXISTS public.polygon_territories (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '러너',
  color TEXT NOT NULL DEFAULT '#10b981',
  geometry_json JSONB NOT NULL,
  area_m2 INTEGER NOT NULL DEFAULT 0,
  week_key TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_polygon_territories_week
  ON public.polygon_territories (week_key, updated_at DESC);

ALTER TABLE public.polygon_territories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view polygon territories" ON public.polygon_territories;
CREATE POLICY "Anyone can view polygon territories"
  ON public.polygon_territories FOR SELECT USING (true);

DROP POLICY IF EXISTS "Authenticated users can claim polygons" ON public.polygon_territories;
DROP POLICY IF EXISTS "Authenticated users can claim own polygons" ON public.polygon_territories;
CREATE POLICY "Authenticated users can claim own polygons"
  ON public.polygon_territories FOR INSERT TO authenticated
  WITH CHECK (auth.uid()::text = owner_id);

DROP POLICY IF EXISTS "Authenticated users can update polygons" ON public.polygon_territories;
DROP POLICY IF EXISTS "Authenticated users can update own polygons" ON public.polygon_territories;
CREATE POLICY "Authenticated users can update own polygons"
  ON public.polygon_territories FOR UPDATE TO authenticated
  USING (auth.uid()::text = owner_id)
  WITH CHECK (auth.uid()::text = owner_id);
